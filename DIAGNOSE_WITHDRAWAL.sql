-- Diagnose why a member is blocked from withdrawing.
-- READ-ONLY: this script changes nothing.
--
-- 1. Change the value below to the member you are checking: member ID,
--    phone number, or auth user UUID.
-- 2. Run the whole file in the Supabase SQL Editor.
--
-- It shows every deposit row with its real status, then the four withdrawal
-- gates exactly as request_withdrawal() evaluates them.

-- >>> EDIT THIS VALUE <<<
with params as (
  select 'CAS-276215'::text as target
),
target as (
  select
    p.id,
    p.member_id,
    p.phone,
    p.wallet_balance,
    p.created_at
  from public.profiles p
  cross join params
  where p.member_id = params.target
     or p.id::text = params.target
     or p.phone = params.target
  limit 1
)

-- 1) Profile found.
select
  t.member_id,
  t.id as user_id,
  t.phone,
  t.wallet_balance,
  t.created_at as joined_at
from target t;

-- 2) Deposit rows. `counts_as_verified_deposit` is exactly what the
--    withdrawal gate looks for.
with params as (
  select 'CAS-276215'::text as target
),
target as (
  select p.id
  from public.profiles p
  cross join params
  where p.member_id = params.target
     or p.id::text = params.target
     or p.phone = params.target
  limit 1
)
select
  l.id,
  l.type,
  l.status,
  l.amount,
  l.approval_source,
  l.transaction_ref,
  l.created_at,
  (
    lower(coalesce(l.type, '')) in ('recharge', 'deposit')
    and lower(coalesce(l.status, '')) in (
      'completed', 'complete', 'approved', 'success', 'successful',
      'verified', 'confirmed', 'paid'
    )
    and l.amount > 0
  ) as counts_as_verified_deposit,
  case
    when l.amount <= 0 then 'Amount is not a positive credit'
    when lower(coalesce(l.type, '')) not in ('recharge', 'deposit')
      then 'Type is not recharge/deposit'
    when lower(coalesce(l.status, '')) = 'pending'
      then 'Still pending — an admin must approve it'
    when lower(coalesce(l.status, '')) = 'rejected'
      then 'Rejected — this deposit will not count'
    when lower(coalesce(l.status, '')) in (
      'completed', 'complete', 'approved', 'success', 'successful',
      'verified', 'confirmed', 'paid'
    ) then 'Verified'
    else 'Unrecognised status: ' || coalesce(l.status, 'null')
  end as why
from public.wallet_ledger l
join target t on t.id = l.user_id
where lower(coalesce(l.type, '')) in ('recharge', 'deposit')
order by l.created_at desc;

-- 3) The four withdrawal gates, evaluated at this moment.
with params as (
  select 'CAS-276215'::text as target
),
target as (
  select p.id, p.wallet_balance
  from public.profiles p
  cross join params
  where p.member_id = params.target
     or p.id::text = params.target
     or p.phone = params.target
  limit 1
),
gates as (
  select
    t.id,
    t.wallet_balance,
    exists (
      select 1
      from public.wallet_ledger l
      where l.user_id = t.id
        and lower(coalesce(l.type, '')) in ('recharge', 'deposit')
        and lower(coalesce(l.status, '')) in (
          'completed', 'complete', 'approved', 'success', 'successful',
          'verified', 'confirmed', 'paid'
        )
        and l.amount > 0
    ) as has_verified_deposit,
    exists (
      select 1
      from public.purchases pu
      where pu.user_id = t.id
        and lower(coalesce(pu.status, '')) in ('approved', 'completed')
        and (
          select count(*)
          from public.wallet_ledger c
          where c.user_id = pu.user_id
            and c.type = 'daily_income'
            and c.reference_id::text = pu.id::text
        ) < coalesce((
          select nullif(value, '')::integer
          from public.platform_settings
          where key = 'recycle_duration_days'
        ), 45)
    ) as has_active_package,
    coalesce((
      select sum(l.amount)
      from public.wallet_ledger l
      where l.user_id = t.id
        and l.status = 'completed'
        and l.amount > 0
        and l.created_at >= (
          select min(pu.created_at)
          from public.purchases pu
          where pu.user_id = t.id
            and lower(coalesce(pu.status, '')) in ('approved', 'completed')
        )
        and lower(coalesce(l.type, '')) in (
          'daily_income', 'team_commission', 'recruitment_bonus',
          'referral_bonus', 'task_reward', 'commission', 'pay_income'
        )
    ), 0) as earned_income,
    coalesce((
      select sum(abs(x.amount))
      from public.wallet_ledger x
      where x.user_id = t.id
        and x.type = 'withdrawal'
        and lower(coalesce(x.status, '')) in ('pending', 'completed')
    ), 0) as outstanding_withdrawals
  from target t
)
select
  has_verified_deposit,
  has_active_package,
  earned_income,
  outstanding_withdrawals,
  greatest(0, least(earned_income - outstanding_withdrawals, wallet_balance)) as available,
  wallet_balance,
  concat_ws(' · ',
    case when not has_verified_deposit
      then 'BLOCKED: no verified deposit' end,
    case when not has_active_package
      then 'BLOCKED: no active package' end,
    case when earned_income - outstanding_withdrawals < 200
      then 'BLOCKED: withdrawable income below the ETB 200 minimum' end,
    case when greatest(0, least(earned_income - outstanding_withdrawals, wallet_balance)) < 200
      then 'BLOCKED: wallet balance below the ETB 200 minimum' end
  ) as gate_result
from gates;
