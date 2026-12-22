-- Diagnose why a member is blocked from withdrawing.
-- READ-ONLY: this script changes nothing.
--
-- 1. Change the value below to the member you are checking: member ID,
--    phone number, or auth user UUID.
-- 2. Run the whole file in the Supabase SQL Editor.
--
-- It shows every deposit row with its real status, every package with its
-- payment method, and the withdrawal gates exactly as request_withdrawal()
-- evaluates them. A package approved before the one-time grandfather cutoff
-- counts as verification, so existing earners are not reported as "no deposit".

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

-- 2) Deposit rows. `counts_as_verified_deposit` is exactly what the deposit
--    half of the withdrawal gate looks for.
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
      then 'Still pending â€” an admin must approve it'
    when lower(coalesce(l.status, '')) = 'rejected'
      then 'Rejected â€” this deposit will not count'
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

-- 2b) Package rows. A package approved before the grandfather cutoff counts as
--     verification. After the cutoff, a real approved deposit is required.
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
),
cutoff as (
  select coalesce((
    select nullif(value, '')::timestamptz
    from public.platform_settings
    where key = 'payout_grandfather_cutoff'
  ), '-infinity'::timestamptz) as at
)
select
  pu.id,
  pu.package_id,
  pu.status,
  pu.payment_method,
  pu.amount,
  pu.created_at,
  (
    select count(*)
    from public.wallet_ledger c
    where c.user_id = pu.user_id
      and c.type = 'daily_income'
      and c.reference_id::text = pu.id::text
  ) as claims_done,
  (pu.created_at < (select at from cutoff)) as grandfathered,
  case
    when lower(coalesce(pu.status, '')) not in ('approved', 'completed')
      then 'Package not approved'
    when pu.created_at < (select at from cutoff)
      then 'Approved before the cutoff â€” grandfathered'
    else 'Approved after the cutoff â€” needs an approved deposit'
  end as why
from public.purchases pu
join target t on t.id = pu.user_id
order by pu.created_at desc;

-- 3) The withdrawal gates, evaluated at this moment.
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
    public.has_verified_deposit(t.id) as has_verified_deposit,
    exists (
      select 1
      from public.purchases pu
      where pu.user_id = t.id
        and lower(coalesce(pu.status, '')) in ('approved', 'completed')
        and pu.created_at < coalesce((
          select nullif(value, '')::timestamptz
          from public.platform_settings
          where key = 'payout_grandfather_cutoff'
        ), '-infinity'::timestamptz)
    ) as has_grandfathered_package,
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
        and l.created_at <= now()
        and exists (
          select 1
          from public.purchases pu
          where pu.user_id = t.id
            and lower(coalesce(pu.status, '')) in ('approved', 'completed')
        )
        and lower(coalesce(l.type, '')) in (
          'daily_income', 'team_commission', 'recruitment_bonus',
          'referral_bonus', 'task_reward', 'commission', 'pay_income',
          'lucky_wheel', 'adjustment', 'monthly_salary'
        )
    ), 0) as earned_income,
    coalesce((
      select sum(abs(x.amount))
      from public.wallet_ledger x
      where x.user_id = t.id
        and x.type = 'withdrawal'
        and lower(coalesce(x.status, '')) in ('pending', 'completed')
    ), 0) as outstanding_withdrawals,
    coalesce((
      select sum(abs(x.amount))
      from public.wallet_ledger x
      where x.user_id = t.id
        and x.type = 'withdrawal'
        and lower(coalesce(x.status, '')) = 'pending'
    ), 0) as pending_withdrawals,
    coalesce((
      select nullif(value, '')::numeric
      from public.platform_settings
      where key = 'minimum_withdrawal_amount'
    ), 200) as withdrawal_minimum
  from target t
)
select
  has_verified_deposit,
  has_grandfathered_package,
  has_active_package,
  earned_income,
  outstanding_withdrawals,
  pending_withdrawals,
  withdrawal_minimum,
  greatest(0, least(earned_income - outstanding_withdrawals, wallet_balance - pending_withdrawals)) as available,
  wallet_balance,
  concat_ws(' Â· ',
    case when not has_verified_deposit
      then 'BLOCKED: no verified deposit and no grandfathered package' end,
    case when not has_active_package
      then 'BLOCKED: no active package' end,
    case when earned_income - outstanding_withdrawals < withdrawal_minimum
      then 'BLOCKED: withdrawable income below the ETB ' || withdrawal_minimum || ' minimum' end,
    case when greatest(0, least(earned_income - outstanding_withdrawals, wallet_balance - pending_withdrawals)) < withdrawal_minimum
      then 'BLOCKED: wallet balance below the ETB ' || withdrawal_minimum || ' minimum' end
  ) as gate_result
from gates;

-- 4) Every profile that shares this phone number. Duplicate accounts are the
--    usual reason a member "has a deposit" on one login but not on the one they
--    are signed in with. If more than one row appears, check which user_id the
--    member is actually logged in as.
with params as (
  select 'CAS-276215'::text as target
),
target as (
  select p.id, p.phone
  from public.profiles p
  cross join params
  where p.member_id = params.target
     or p.id::text = params.target
     or p.phone = params.target
  limit 1
)
select
  p.member_id,
  p.id as user_id,
  p.phone,
  p.wallet_balance,
  p.created_at,
  (
    select count(*)
    from public.wallet_ledger l
    where l.user_id = p.id
      and lower(coalesce(l.type, '')) in ('recharge', 'deposit')
  ) as deposit_rows,
  (
    select count(*)
    from public.purchases pu
    where pu.user_id = p.id
      and lower(coalesce(pu.status, '')) in ('approved', 'completed')
  ) as approved_packages
from public.profiles p
cross join target t
where t.phone is not null
  and p.phone = t.phone
order by p.created_at;

-- 5) Payout account holder names. From payout_name_required_from (default
--    2026-12-08, EAT) these members cannot withdraw until they save the name,
--    and the admin cannot verify it. Before that date they can still withdraw.
select
  p.member_id,
  p.phone,
  p.payout_account,
  p.payout_account_name,
  p.created_at,
  (now() at time zone 'Africa/Addis_Ababa')::date >= coalesce((
    select nullif(value, '')::date
    from public.platform_settings
    where key = 'payout_name_required_from'
  ), 'infinity'::date) as name_now_required
from public.profiles p
where coalesce(btrim(p.payout_account), '') <> ''
  and coalesce(btrim(p.payout_account_name), '') = ''
order by p.created_at desc
limit 500;

-- 6) Pending withdrawals created before the holder name was stored in the
--    request text. The admin queue shows "Not in request" for these and falls
--    back to the name saved on the profile.
select
  wl.id,
  p.member_id,
  p.phone,
  wl.amount,
  wl.description,
  wl.created_at
from public.wallet_ledger wl
join public.profiles p on p.id = wl.user_id
where wl.type = 'withdrawal'
  and wl.status = 'pending'
  and position('(' in coalesce(wl.description, '')) = 0
order by wl.created_at desc
limit 500;
