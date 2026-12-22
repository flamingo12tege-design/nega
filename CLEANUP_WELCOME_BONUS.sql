-- Welcome-bonus cleanup - READ-ONLY by default.
-- Run in the Supabase SQL Editor.
--
-- There is no signup welcome bonus any more. The 3-day free task (ETB 40/day,
-- ETB 120 total) replaces it. This script shows every historical ETB 50
-- "Welcome bonus" row that was credited before the switch was turned off.
--
-- The reversal block at the bottom is COMMENTED OUT. Uncomment it only if you
-- want to take the old welcome credits back out of those wallets. It never
-- pushes a wallet below zero and writes an audit ledger row for each reversal.

reset role;

-- 1) Preview: everyone who received the old welcome bonus.
select
  p.member_id,
  p.phone,
  p.wallet_balance,
  count(l.id) as bonus_rows,
  sum(l.amount) as bonus_total
from public.wallet_ledger l
join public.profiles p on p.id = l.user_id
where l.type = 'registration_bonus'
  and lower(coalesce(l.status, '')) = 'completed'
group by p.id, p.member_id, p.phone, p.wallet_balance
order by p.created_at desc;

-- 2) OPTIONAL reversal. Uncomment the whole block to remove the old credits.
--    Members whose balance is already below the bonus amount are skipped by
--    the WHERE guard and stay untouched.
/*
with bonus as (
  select
    l.id,
    l.user_id,
    l.amount,
    coalesce(l.description, 'Welcome bonus') as description
  from public.wallet_ledger l
  where l.type = 'registration_bonus'
    and lower(coalesce(l.status, '')) = 'completed'
    and not exists (
      select 1
      from public.wallet_ledger x
      where x.user_id = l.user_id
        and x.type = 'adjustment'
        and x.description = 'Reverse old welcome bonus'
    )
),
applied as (
  update public.profiles p
  set wallet_balance = p.wallet_balance - b.amount
  from bonus b
  where p.id = b.user_id
    and coalesce(p.wallet_balance, 0) >= b.amount
  returning p.id, b.amount
)
insert into public.wallet_ledger (user_id, amount, type, status, description)
select id, -amount, 'adjustment', 'completed', 'Reverse old welcome bonus'
from applied;
*/
