-- Overclaim audit — READ-ONLY (changes nothing)
-- Run in the Supabase SQL Editor. Safe to run anytime.
--
-- Checks every member for free-task and active-package daily-income claims
-- that exceed the allowed default:
--   * Free task  : at most new_user_task_days claims AND at most
--                  new_user_task_days x new_user_task_amount ETB (3 x 40 = 120).
--   * Daily income: at most recycle_duration_days claims per purchase (45).
--
-- "Excess" rows are the ones beyond the earliest allowed claims, ordered by
-- claim_date then created_at. Only rows with status = completed are counted.
-- Members whose retained free-task total still exceeds the ETB cap are flagged
-- with an amount-only excess (no extra rows to delete).

reset role;

with rules as (
  select
    coalesce((select nullif(value, '')::int from public.platform_settings
              where key = 'new_user_task_days'), 3) as ft_days,
    coalesce((select nullif(value, '')::numeric from public.platform_settings
              where key = 'new_user_task_amount'), 40) as ft_amount,
    coalesce((select nullif(value, '')::int from public.platform_settings
              where key = 'recycle_duration_days'), 45) as pkg_days
),
ft_ranked as (
  select
    l.id, l.user_id, l.amount,
    row_number() over (
      partition by l.user_id
      order by coalesce(l.claim_date, (l.created_at at time zone 'Africa/Addis_Ababa')::date),
               l.created_at, l.id
    ) as rn,
    sum(l.amount) over (
      partition by l.user_id
      order by coalesce(l.claim_date, (l.created_at at time zone 'Africa/Addis_Ababa')::date),
               l.created_at, l.id
      rows between unbounded preceding and current row
    ) as running_total
  from public.wallet_ledger l
  where l.type = 'task_reward'
    and l.reference_id = 'f0000000-0000-4000-8000-000000000007'::uuid
    and lower(coalesce(l.status, '')) = 'completed'
),
ft as (
  select
    user_id,
    count(*) as claims,
    sum(amount) as total_amount,
    count(*) filter (
      where rn > (select ft_days from rules)
         or running_total > (select ft_days * ft_amount from rules)
    ) as excess_claims,
    coalesce(sum(case when rn > (select ft_days from rules)
                       or running_total > (select ft_days * ft_amount from rules)
                      then amount else 0 end), 0) as excess_amount
  from ft_ranked
  group by user_id
),
di_ranked as (
  select
    l.id, l.user_id, l.reference_id, l.amount,
    row_number() over (
      partition by l.user_id, l.reference_id
      order by coalesce(l.claim_date, (l.created_at at time zone 'Africa/Addis_Ababa')::date),
               l.created_at, l.id
    ) as rn
  from public.wallet_ledger l
  where l.type = 'daily_income'
    and lower(coalesce(l.status, '')) = 'completed'
),
di as (
  select
    user_id,
    reference_id as purchase_id,
    count(*) as claims,
    sum(amount) as total_amount,
    count(*) filter (where rn > (select pkg_days from rules)) as excess_claims,
    coalesce(sum(case when rn > (select pkg_days from rules)
                      then amount else 0 end), 0) as excess_amount
  from di_ranked
  group by user_id, reference_id
)
select
  'free_task' as kind,
  p.member_id,
  p.phone,
  null::uuid as purchase_id,
  f.claims,
  f.total_amount,
  r.ft_days as allowed_days,
  (r.ft_days * r.ft_amount) as allowed_amount,
  f.excess_claims,
  f.excess_amount,
  p.wallet_balance as current_balance
from ft f
join public.profiles p on p.id = f.user_id
cross join rules r
where f.excess_claims > 0
   or f.total_amount > (r.ft_days * r.ft_amount)

union all

select
  'daily_income' as kind,
  p.member_id,
  p.phone,
  d.purchase_id,
  d.claims,
  d.total_amount,
  r.pkg_days as allowed_days,
  null::numeric as allowed_amount,
  d.excess_claims,
  d.excess_amount,
  p.wallet_balance as current_balance
from di d
join public.profiles p on p.id = d.user_id
cross join rules r
where d.excess_claims > 0

order by kind, excess_amount desc;
