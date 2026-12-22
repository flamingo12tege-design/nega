-- CAS member balance explainer - READ-ONLY
-- Run in the Supabase SQL Editor. Changes nothing.
--
-- Answers: "why is the admin Deposits - paid figure different from the wallet
-- balance?" It splits the wallet into completed deposits, paid withdrawals,
-- pending withdrawals, earned income and other credits for one member.
--
-- Replace CAS-830301 below with a member id, phone number or profile uuid.

reset role;

with params as (
  select 'CAS-830301'::text as target
),
target as (
  select p.id, p.member_id, p.phone, p.wallet_balance
  from public.profiles p
  cross join params
  where p.member_id = params.target
     or p.id::text = params.target
     or p.phone = params.target
  limit 1
),
first_purchase as (
  select min(pu.created_at) as invested_at
  from public.purchases pu
  where pu.user_id = (select id from target)
    and lower(coalesce(pu.status, '')) in ('approved', 'completed')
),
totals as (
  select
    t.wallet_balance,
    coalesce((
      select sum(abs(l.amount))
      from public.wallet_ledger l
      where l.user_id = t.id
        and lower(coalesce(l.type, '')) in ('recharge', 'deposit')
        and lower(coalesce(l.status, '')) = 'completed'
    ), 0) as completed_deposits,
    coalesce((
      select sum(abs(l.amount))
      from public.wallet_ledger l
      where l.user_id = t.id
        and l.type = 'withdrawal'
        and lower(coalesce(l.status, '')) = 'completed'
    ), 0) as paid_withdrawals,
    coalesce((
      select sum(abs(l.amount))
      from public.wallet_ledger l
      where l.user_id = t.id
        and l.type = 'withdrawal'
        and lower(coalesce(l.status, '')) = 'pending'
    ), 0) as pending_withdrawals,
    coalesce((
      select sum(l.amount)
      from public.wallet_ledger l
      cross join first_purchase fp
      where l.user_id = t.id
        and l.status = 'completed'
        and l.amount > 0
        and fp.invested_at is not null
        and lower(coalesce(l.type, '')) in (
          'daily_income', 'team_commission', 'recruitment_bonus',
          'referral_bonus', 'task_reward', 'commission', 'pay_income',
          'lucky_wheel', 'adjustment', 'monthly_salary'
        )
    ), 0) as earned_income,
    coalesce((
      select sum(l.amount)
      from public.wallet_ledger l
      where l.user_id = t.id
        and lower(coalesce(l.status, '')) = 'completed'
    ), 0) as ledger_completed_net,
    (
      select count(*)
      from public.purchases pu
      where pu.user_id = t.id
        and lower(coalesce(pu.status, '')) = 'approved'
    ) as approved_packages
  from target t
)
select
  t.member_id,
  t.phone,
  totals.wallet_balance,
  totals.ledger_completed_net as ledger_completed_net,
  totals.wallet_balance - totals.ledger_completed_net as wallet_minus_ledger,
  totals.completed_deposits,
  totals.paid_withdrawals,
  totals.pending_withdrawals,
  totals.completed_deposits - totals.paid_withdrawals as deposits_minus_paid,
  totals.earned_income,
  totals.earned_income
    - (totals.paid_withdrawals + totals.pending_withdrawals) as earned_not_withdrawn,
  totals.wallet_balance - totals.pending_withdrawals as wallet_after_reserve,
  greatest(0, least(
    totals.earned_income
      - (totals.paid_withdrawals + totals.pending_withdrawals),
    totals.wallet_balance - totals.pending_withdrawals
  )) as available_for_withdrawal,
  totals.approved_packages
from target t
cross join totals;

-- Where the wallet balance came from: every ledger type and status.
select
  l.type,
  l.status,
  count(*) as ledger_rows,
  sum(l.amount) as total
from public.wallet_ledger l
where l.user_id = (select id from target)
group by l.type, l.status
order by l.type, l.status;

-- Withdrawal history for this member.
select
  l.created_at,
  l.amount,
  l.status,
  l.description
from public.wallet_ledger l
where l.user_id = (select id from target)
  and l.type = 'withdrawal'
order by l.created_at;

-- Active packages and how many daily claims each one has used.
select
  pk.tier,
  pk.name,
  pu.amount,
  pu.status,
  pu.created_at,
  (
    select count(*)
    from public.wallet_ledger wl
    where wl.user_id = pu.user_id
      and wl.type = 'daily_income'
      and wl.reference_id::text = pu.id::text
  ) as claims_used,
  coalesce((
    select nullif(value, '')::integer
    from public.platform_settings
    where key = 'recycle_duration_days'
  ), 45) as recycle_days
from public.purchases pu
left join public.packages pk on pk.id = pu.package_id
where pu.user_id = (select id from target)
order by pu.created_at desc;
