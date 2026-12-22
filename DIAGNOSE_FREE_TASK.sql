-- Diagnose free-task claiming for every member.
-- READ-ONLY: this script changes nothing.
-- Run in the Supabase SQL Editor after NEW_USER_FREE_TASK.sql.
--
-- The free task pays the configured amount once per day for the configured
-- number of days (default 40 ETB x 3 days). A member cannot claim when:
--   * their account is older than the window,
--   * they have no valid Ethiopian phone number,
--   * they already claimed today, or
--   * they already used every day.
--
-- Section 1 counts members per reason. Section 2 lists everyone who cannot
-- claim right now. Section 3 looks up one member (edit the value at the bottom).

reset role;

-- 1) How many members are in each state?
with rules as (
  select
    coalesce((
      select nullif(value, '')::numeric
      from public.platform_settings
      where key = 'new_user_task_amount'
    ), 40) as amount,
    coalesce((
      select nullif(value, '')::integer
      from public.platform_settings
      where key = 'new_user_task_days'
    ), 3) as days,
    coalesce((
      select nullif(value, '')::numeric
      from public.platform_settings
      where key = 'minimum_withdrawal_amount'
    ), 200) as min_withdrawal
),
base as (
  select
    p.id,
    p.created_at,
    r.days,
    r.min_withdrawal,
    public.normalized_ethiopian_phone(p.phone) as normalized_phone,
    (
      select count(*)
      from public.wallet_ledger l
      where l.user_id = p.id
        and l.type = 'task_reward'
        and l.reference_id::text = 'f0000000-0000-4000-8000-000000000007'
    ) as claims_used,
    exists (
      select 1
      from public.wallet_ledger l
      where l.user_id = p.id
        and l.type = 'task_reward'
        and l.reference_id::text = 'f0000000-0000-4000-8000-000000000007'
        and l.claim_date = (now() at time zone 'Africa/Addis_Ababa')::date
    ) as claimed_today,
    exists (
      select 1
      from public.purchases pu
      where pu.user_id = p.id
        and lower(coalesce(pu.status, '')) in ('approved', 'completed')
    ) as has_package,
    (
      select coalesce(sum(l.amount), 0)
      from public.wallet_ledger l
      where l.user_id = p.id
        and l.status = 'completed'
        and (
          l.type = 'registration_bonus'
          or (
            l.type = 'task_reward'
            and l.reference_id::text = 'f0000000-0000-4000-8000-000000000007'
          )
        )
    ) as free_credits
  from public.profiles p
  cross join rules r
),
report as (
  select
    case
      when normalized_phone is null
        then 'BLOCKED: no valid Ethiopian phone'
      when now() >= created_at + make_interval(days => days)
        then 'BLOCKED: claim window ended'
      when claims_used >= days
        then 'DONE: all days claimed'
      when claimed_today
        then 'WAIT: already claimed today'
      when not has_package and free_credits >= min_withdrawal - 1
        then 'LIMIT: free credits capped below minimum'
      else 'CAN CLAIM'
    end as status
  from base
)
select status, count(*) as members
from report
group by status
order by status;

-- 2) Members who cannot claim, with the exact reason.
with rules as (
  select
    coalesce((
      select nullif(value, '')::numeric
      from public.platform_settings
      where key = 'new_user_task_amount'
    ), 40) as amount,
    coalesce((
      select nullif(value, '')::integer
      from public.platform_settings
      where key = 'new_user_task_days'
    ), 3) as days,
    coalesce((
      select nullif(value, '')::numeric
      from public.platform_settings
      where key = 'minimum_withdrawal_amount'
    ), 200) as min_withdrawal
),
base as (
  select
    p.id as user_id,
    p.member_id,
    p.phone,
    p.created_at,
    r.days,
    r.min_withdrawal,
    public.normalized_ethiopian_phone(p.phone) as normalized_phone,
    (
      select count(*)
      from public.wallet_ledger l
      where l.user_id = p.id
        and l.type = 'task_reward'
        and l.reference_id::text = 'f0000000-0000-4000-8000-000000000007'
    ) as claims_used,
    exists (
      select 1
      from public.wallet_ledger l
      where l.user_id = p.id
        and l.type = 'task_reward'
        and l.reference_id::text = 'f0000000-0000-4000-8000-000000000007'
        and l.claim_date = (now() at time zone 'Africa/Addis_Ababa')::date
    ) as claimed_today,
    exists (
      select 1
      from public.purchases pu
      where pu.user_id = p.id
        and lower(coalesce(pu.status, '')) in ('approved', 'completed')
    ) as has_package,
    (
      select coalesce(sum(l.amount), 0)
      from public.wallet_ledger l
      where l.user_id = p.id
        and l.status = 'completed'
        and (
          l.type = 'registration_bonus'
          or (
            l.type = 'task_reward'
            and l.reference_id::text = 'f0000000-0000-4000-8000-000000000007'
          )
        )
    ) as free_credits
  from public.profiles p
  cross join rules r
),
report as (
  select
    b.*,
    b.created_at + make_interval(days => b.days) as window_ends,
    case
      when b.normalized_phone is null
        then 'BLOCKED: no valid Ethiopian phone'
      when now() >= b.created_at + make_interval(days => b.days)
        then 'BLOCKED: claim window ended'
      when b.claims_used >= b.days
        then 'DONE: all days claimed'
      when b.claimed_today
        then 'WAIT: already claimed today'
      when not b.has_package and b.free_credits >= b.min_withdrawal - 1
        then 'LIMIT: free credits capped below minimum'
      else 'CAN CLAIM'
    end as status
  from base b
)
select
  member_id,
  user_id,
  phone,
  created_at,
  days,
  claims_used,
  claimed_today,
  window_ends,
  status
from report
where status <> 'CAN CLAIM'
order by created_at desc
limit 500;

-- 3) One member. Change the value below to a member ID, phone or auth UUID.
with params as (
  select 'CAS-276215'::text as target
),
rules as (
  select
    coalesce((
      select nullif(value, '')::numeric
      from public.platform_settings
      where key = 'new_user_task_amount'
    ), 40) as amount,
    coalesce((
      select nullif(value, '')::integer
      from public.platform_settings
      where key = 'new_user_task_days'
    ), 3) as days,
    coalesce((
      select nullif(value, '')::numeric
      from public.platform_settings
      where key = 'minimum_withdrawal_amount'
    ), 200) as min_withdrawal
),
target as (
  select p.*
  from public.profiles p
  cross join params
  where p.member_id = params.target
     or p.id::text = params.target
     or p.phone = params.target
  limit 1
),
base as (
  select
    t.id as user_id,
    t.member_id,
    t.phone,
    t.created_at,
    r.amount,
    r.days,
    r.min_withdrawal,
    public.normalized_ethiopian_phone(t.phone) as normalized_phone,
    (
      select count(*)
      from public.wallet_ledger l
      where l.user_id = t.id
        and l.type = 'task_reward'
        and l.reference_id::text = 'f0000000-0000-4000-8000-000000000007'
    ) as claims_used,
    exists (
      select 1
      from public.wallet_ledger l
      where l.user_id = t.id
        and l.type = 'task_reward'
        and l.reference_id::text = 'f0000000-0000-4000-8000-000000000007'
        and l.claim_date = (now() at time zone 'Africa/Addis_Ababa')::date
    ) as claimed_today,
    exists (
      select 1
      from public.purchases pu
      where pu.user_id = t.id
        and lower(coalesce(pu.status, '')) in ('approved', 'completed')
    ) as has_package,
    (
      select coalesce(sum(l.amount), 0)
      from public.wallet_ledger l
      where l.user_id = t.id
        and l.status = 'completed'
        and (
          l.type = 'registration_bonus'
          or (
            l.type = 'task_reward'
            and l.reference_id::text = 'f0000000-0000-4000-8000-000000000007'
          )
        )
    ) as free_credits
  from target t
  cross join rules r
)
select
  member_id,
  user_id,
  phone,
  normalized_phone,
  created_at,
  amount,
  days,
  claims_used,
  claimed_today,
  created_at + make_interval(days => days) as window_ends,
  case
    when normalized_phone is null
      then 'BLOCKED: no valid Ethiopian phone'
    when now() >= created_at + make_interval(days => days)
      then 'BLOCKED: claim window ended'
    when claims_used >= days
      then 'DONE: all days claimed'
    when claimed_today
      then 'WAIT: already claimed today'
    when not has_package and free_credits >= min_withdrawal - 1
      then 'LIMIT: free credits capped below minimum'
    else 'CAN CLAIM'
  end as status
from base;
