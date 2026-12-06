-- Overclaim fix — TRANSACTIONAL (deletes extra claims and deducts the excess)
-- Run in the Supabase SQL Editor AFTER reviewing AUDIT_OVERCLAIMS.sql.
-- Safe to re-run: once a member is inside the limit, nothing is touched.
--
-- What it does, in one transaction:
--   1. Finds excess free-task claims (beyond new_user_task_days OR past the
--      3 x 40 = 120 ETB cap) and excess per-purchase daily-income claims
--      (beyond recycle_duration_days, default 45).
--   2. Copies each removed row into public.overclaim_backup so it can be
--      restored, then deletes the extra wallet_ledger rows.
--   3. Deducts the removed amounts from profiles.wallet_balance, never going
--      below 0. If a member already spent the over-claimed money, the balance
--      is clamped at 0 and the shortfall is shown in the report.
--
-- It does NOT touch withdrawals, deposits, team commission or referrals.
-- Review the final report before running COMMIT in a real deployment; this
-- script already wraps everything in a transaction for you.

reset role;

begin;

create table if not exists public.overclaim_backup (
  id uuid primary key,
  user_id uuid,
  amount numeric,
  type text,
  reference_id uuid,
  claim_date date,
  created_at timestamptz,
  kind text,
  backed_up_at timestamptz not null default now()
);

create temp table _excess on commit drop as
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
di_ranked as (
  select
    l.id, l.user_id, l.amount,
    row_number() over (
      partition by l.user_id, l.reference_id
      order by coalesce(l.claim_date, (l.created_at at time zone 'Africa/Addis_Ababa')::date),
               l.created_at, l.id
    ) as rn
  from public.wallet_ledger l
  where l.type = 'daily_income'
    and lower(coalesce(l.status, '')) = 'completed'
)
select 'free_task'::text as kind, f.id, f.user_id, f.amount
from ft_ranked f
cross join rules r
where f.rn > r.ft_days
   or f.running_total > (r.ft_days * r.ft_amount)
union all
select 'daily_income'::text as kind, d.id, d.user_id, d.amount
from di_ranked d
cross join rules r
where d.rn > r.pkg_days;

-- 1) Preserve every row that is about to be deleted.
insert into public.overclaim_backup
  (id, user_id, amount, type, reference_id, claim_date, created_at, kind)
select l.id, l.user_id, l.amount, l.type, l.reference_id, l.claim_date,
       l.created_at, e.kind
from _excess e
join public.wallet_ledger l on l.id = e.id
on conflict (id) do nothing;

-- 2) Remove the extra ledger rows so claim counts return to the allowed limit.
delete from public.wallet_ledger l
using _excess e
where l.id = e.id;

-- 3) Snapshot the deduction before changing balances (for the report).
create temp table _deduct on commit drop as
select
  p.id as user_id,
  p.member_id,
  p.phone,
  coalesce(p.wallet_balance, 0) as old_balance,
  e.excess,
  greatest(coalesce(p.wallet_balance, 0) - e.excess, 0) as new_balance,
  greatest(e.excess - coalesce(p.wallet_balance, 0), 0) as shortfall
from (
  select user_id, sum(amount) as excess
  from _excess
  group by user_id
) e
join public.profiles p on p.id = e.user_id;

-- 4) Deduct the excess from each member's wallet balance (never below 0).
update public.profiles p
set wallet_balance = d.new_balance
from _deduct d
where p.id = d.user_id;

-- 5) Report what was removed and deducted.
select
  kind,
  count(*) as rows_removed,
  sum(amount) as amount_removed
from public.overclaim_backup b
join _excess e on e.id = b.id
group by kind
order by kind;

select
  member_id,
  phone,
  old_balance,
  excess as amount_deducted,
  new_balance,
  shortfall
from _deduct
order by excess desc;

commit;
