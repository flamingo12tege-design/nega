-- Payout holder-name follow-up - READ-ONLY
-- Run in the Supabase SQL Editor. Changes nothing.
--
-- Lists every member who saved a CBE payout account but has no account holder
-- name. Since payout_name_required_from (2026-12-08 EAT by default) these
-- members are blocked from requesting a withdrawal until they add the holder
-- name themselves on Profile -> Payout Account or on the Withdraw form.
-- The admin must not backfill the name: it has to come from the member so it
-- can be checked against the bank account at approval time.
--
-- The columns on the right show who is actually affected right now, so calls
-- or SMS can go to the members with money waiting first.

reset role;

with missing as (
  select p.id, p.member_id, p.phone, p.payout_account, p.payout_account_name,
         p.wallet_balance, p.created_at
  from public.profiles p
  where coalesce(btrim(p.payout_account), '') <> ''
    and coalesce(btrim(p.payout_account_name), '') = ''
),
first_purchase as (
  select user_id, min(created_at) as invested_at
  from public.purchases
  where lower(coalesce(status, '')) in ('approved', 'completed')
  group by user_id
),
stats as (
  select
    m.id,
    coalesce((
      select sum(abs(l.amount))
      from public.wallet_ledger l
      where l.user_id = m.id
        and l.type = 'withdrawal'
        and lower(coalesce(l.status, '')) in ('pending', 'completed')
    ), 0) as requested_withdrawals,
    coalesce((
      select sum(abs(l.amount))
      from public.wallet_ledger l
      where l.user_id = m.id
        and l.type = 'withdrawal'
        and lower(coalesce(l.status, '')) = 'pending'
    ), 0) as pending_withdrawals,
    coalesce((
      select sum(l.amount)
      from public.wallet_ledger l
      cross join first_purchase fp
      where l.user_id = m.id
        and fp.user_id = m.id
        and l.status = 'completed'
        and l.amount > 0
        and lower(coalesce(l.type, '')) in (
          'daily_income', 'team_commission', 'recruitment_bonus',
          'referral_bonus', 'task_reward', 'commission', 'pay_income',
          'lucky_wheel', 'adjustment', 'monthly_salary'
        )
    ), 0) as earned_income,
    exists (
      select 1
      from public.purchases pu
      where pu.user_id = m.id
        and lower(coalesce(pu.status, '')) in ('approved', 'completed')
    ) as has_package
  from missing m
)
select
  m.member_id,
  m.phone,
  m.payout_account,
  m.payout_account_name,
  m.created_at as account_saved_at,
  round(m.wallet_balance, 2) as wallet_balance,
  round(s.pending_withdrawals, 2) as pending_withdrawals,
  round(greatest(0, least(
    s.earned_income - s.requested_withdrawals,
    m.wallet_balance - s.pending_withdrawals
  )), 2) as available_if_named,
  s.has_package,
  now()::date >= coalesce((
    select nullif(value, '')::date
    from public.platform_settings
    where key = 'payout_name_required_from'
  ), 'infinity'::date) as name_now_required,
  case
    when s.pending_withdrawals > 0
      then 'PENDING PAYOUT - check one first'
    when s.has_package
      and greatest(0, least(
        s.earned_income - s.requested_withdrawals,
        m.wallet_balance - s.pending_withdrawals
      )) >= 200
      then 'BLOCKED WITH FUNDS - contact first'
    when s.has_package
      then 'active package, not yet at minimum'
    else 'no active package yet'
  end as follow_up
from missing m
join stats s on s.id = m.id
order by
  (s.pending_withdrawals > 0) desc,
  greatest(0, least(
    s.earned_income - s.requested_withdrawals,
    m.wallet_balance - s.pending_withdrawals
  )) desc,
  m.created_at desc;
