-- Audit every withdrawal request against the current rules.
-- READ-ONLY: this script changes nothing.
-- Run in the Supabase SQL Editor after WITHDRAWAL_ELIGIBILITY.sql.
--
-- It lists PENDING, COMPLETED and REJECTED withdrawals, with the exact reason
-- each one fails. Completed rows already had the gross amount deducted from
-- the wallet, so the balance is reconstructed from the ledger at the moment of
-- the request (`balance_at_request`) instead of using today's balance. Using
-- today's balance would wrongly flag completed payouts as invalid.
--
-- "Invalid" means the request did not have, at that moment:
--   1. a verified CBE deposit,
--   2. an active package (payout days left),
--   3. enough earned income after outstanding withdrawals,
--   4. an amount covered by the wallet balance.

reset role;

with base as (
  select
    wl.id,
    wl.user_id,
    wl.status,
    abs(wl.amount) as gross,
    wl.description,
    wl.created_at,
    (wl.created_at at time zone 'Africa/Addis_Ababa')::date as request_date,
    p.member_id,
    p.phone,
    p.payout_account,
    p.wallet_balance as current_balance,
    (regexp_match(coalesce(wl.description, ''), '\d{13}'))[1] as requested_account
  from public.wallet_ledger wl
  left join public.profiles p on p.id = wl.user_id
  where wl.type = 'withdrawal'
),
calc as (
  select
    b.*,
    exists (
      select 1
      from public.wallet_ledger d
      where d.user_id = b.user_id
        and lower(coalesce(d.type, '')) in ('recharge', 'deposit')
        and lower(coalesce(d.status, '')) in (
          'completed', 'complete', 'approved', 'success', 'successful',
          'verified', 'confirmed', 'paid'
        )
        and d.amount > 0
        and d.created_at <= b.created_at
    ) as has_deposit,
    exists (
      select 1
      from public.purchases pu
      where pu.user_id = b.user_id
        and lower(coalesce(pu.status, '')) in ('approved', 'completed')
        and pu.created_at <= b.created_at
        and (
          select count(*)
          from public.wallet_ledger c
          where c.user_id = pu.user_id
            and c.type = 'daily_income'
            and c.reference_id::text = pu.id::text
            and c.created_at <= b.created_at
        ) < coalesce((
          select nullif(value, '')::integer
          from public.platform_settings
          where key = 'recycle_duration_days'
        ), 45)
    ) as has_active_package,
    coalesce((
      select sum(l.amount)
      from public.wallet_ledger l
      where l.user_id = b.user_id
        and l.status = 'completed'
        and l.amount > 0
        and l.created_at <= b.created_at
        and l.created_at >= (
          select min(pu.created_at)
          from public.purchases pu
          where pu.user_id = b.user_id
            and lower(coalesce(pu.status, '')) in ('approved', 'completed')
            and pu.created_at <= b.created_at
        )
        and lower(coalesce(l.type, '')) in (
          'daily_income', 'team_commission', 'recruitment_bonus',
          'referral_bonus', 'task_reward', 'commission', 'pay_income'
        )
    ), 0) as earned_at_request,
    coalesce((
      select sum(abs(x.amount))
      from public.wallet_ledger x
      where x.user_id = b.user_id
        and x.type = 'withdrawal'
        and lower(coalesce(x.status, '')) in ('pending', 'completed')
        and x.created_at <= b.created_at
    ), 0) as outstanding_at_request,
    coalesce((
      select sum(x.amount)
      from public.wallet_ledger x
      where x.user_id = b.user_id
        and x.status = 'completed'
        and (
          x.created_at < b.created_at
          or (x.created_at = b.created_at and x.id < b.id)
        )
    ), 0) as balance_at_request
  from base b
),
report as (
  select
    c.*,
    (
      c.has_deposit
      and c.has_active_package
      and c.gross <= c.balance_at_request
      and c.outstanding_at_request <= c.earned_at_request
    ) as valid_at_request,
    case
      when c.status = 'pending' then (
        c.has_deposit
        and c.has_active_package
        and c.gross <= c.current_balance
        and c.outstanding_at_request <= c.earned_at_request
      )
      else null
    end as valid_now_pending,
    concat_ws(' · ',
      case when not c.has_deposit
        then 'No verified deposit before request' end,
      case when not c.has_active_package
        then 'No active package at request' end,
      case when c.gross > c.balance_at_request
        then 'Amount exceeded balance at request' end,
      case when c.outstanding_at_request > c.earned_at_request
        then 'Withdrawals exceeded earned income at request' end,
      case when c.status = 'pending' and c.gross > c.current_balance
        then 'Wallet balance no longer covers the amount' end
    ) as reasons
  from calc c
),
priced as (
  select
    r.*,
    r.gross - round(
      r.gross * coalesce((
        select nullif(value, '')::numeric
        from public.platform_settings
        where key = 'withdrawal_fee_percent'
      ), 10) / 100
    ) as payout
  from report r
)
-- Summary first (this result tab may be hidden after the detail runs).
select
  status,
  count(*) as requests,
  count(*) filter (where not valid_at_request) as invalid,
  coalesce(sum(gross) filter (where not valid_at_request), 0) as invalid_gross,
  coalesce(sum(payout) filter (where not valid_at_request), 0) as invalid_payout
from priced
group by status
order by case status
  when 'pending' then 1
  when 'completed' then 2
  else 3
end;

-- Detail: invalid rows first. This is the grid you want.
select
  status,
  valid_at_request,
  valid_now_pending as valid_for_approval_now,
  member_id,
  phone,
  gross as amount,
  payout,
  request_date,
  created_at,
  earned_at_request,
  outstanding_at_request,
  balance_at_request,
  current_balance,
  has_deposit,
  has_active_package,
  requested_account,
  payout_account as saved_account,
  reasons,
  case
    when status = 'pending' and valid_now_pending is false
      then 'Reject — run REJECT_INVALID_WITHDRAWALS.sql'
    when valid_at_request and status = 'completed' then 'OK'
    when valid_at_request and status = 'pending' then 'OK — still eligible'
    when valid_at_request then 'OK — already rejected'
    when status = 'completed'
      then 'Approved while ineligible — review payout'
    when status = 'pending'
      then 'Reject — run REJECT_INVALID_WITHDRAWALS.sql'
    else 'No action'
  end as suggested_action,
  id,
  user_id,
  description
from priced
order by
  valid_at_request asc,
  case status
    when 'pending' then 1
    when 'completed' then 2
    else 3
  end,
  created_at desc;
