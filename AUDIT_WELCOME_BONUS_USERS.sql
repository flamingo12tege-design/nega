-- Welcome-bonus claimers vs the ETB 200 withdrawal minimum - READ-ONLY.
-- Run in the Supabase SQL Editor. Changes nothing.
--
-- Lists every member who received the old ETB 50 welcome bonus, how much free
-- task they have claimed, whether they own an approved package, and how much
-- their NEXT free-task claim is allowed to be. From NEW_USER_FREE_TASK.sql a
-- member without an approved package can never hold ETB 200+ of free credits
-- (welcome bonus + free task), so they cannot reach the withdrawal minimum
-- without investing.
--
-- at_risk = true means free credits already reached ETB 200 with no package;
-- those members only stop earning from further claims (nothing is clawed back).

reset role;

with settings as (
  select
    coalesce((
      select nullif(value, '')::numeric
      from public.platform_settings
      where key = 'minimum_withdrawal_amount'
    ), 200) as min_withdrawal,
    coalesce((
      select nullif(value, '')::numeric
      from public.platform_settings
      where key = 'new_user_task_amount'
    ), 40) as task_amount
),
welcome as (
  select
    l.user_id,
    sum(l.amount) filter (where l.type = 'registration_bonus') as welcome_bonus,
    sum(l.amount) filter (
      where l.type = 'task_reward'
        and l.reference_id = 'f0000000-0000-4000-8000-000000000007'
    ) as free_task_claimed
  from public.wallet_ledger l
  where lower(coalesce(l.status, '')) = 'completed'
    and l.type in ('registration_bonus', 'task_reward')
  group by l.user_id
),
flagged as (
  select
    p.id,
    p.member_id,
    p.phone,
    p.created_at,
    p.wallet_balance,
    coalesce(w.welcome_bonus, 0) as welcome_bonus,
    coalesce(w.free_task_claimed, 0) as free_task_claimed,
    exists (
      select 1
      from public.purchases pu
      where pu.user_id = p.id
        and lower(coalesce(pu.status, '')) in ('approved', 'completed')
    ) as has_package,
    s.min_withdrawal,
    s.task_amount
  from public.profiles p
  cross join settings s
  left join welcome w on w.user_id = p.id
  where coalesce(w.welcome_bonus, 0) > 0
)
select
  member_id,
  phone,
  created_at,
  round(wallet_balance, 2) as wallet_balance,
  round(welcome_bonus, 2) as welcome_bonus,
  round(free_task_claimed, 2) as free_task_claimed,
  round(welcome_bonus + free_task_claimed, 2) as free_credits_total,
  has_package,
  greatest(0, min_withdrawal - 1 - welcome_bonus - free_task_claimed) as room_below_minimum,
  case
    when has_package then task_amount
    else greatest(0, least(task_amount,
      min_withdrawal - 1 - welcome_bonus - free_task_claimed))
  end as next_task_amount,
  (not has_package and welcome_bonus + free_task_claimed >= min_withdrawal) as at_risk
from flagged
order by at_risk desc, free_task_claimed desc, created_at desc;
