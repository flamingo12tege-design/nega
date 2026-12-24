-- Lucky wheel diagnostic - READ-ONLY. Run in the Supabase SQL Editor.
-- Shows which prize set the LIVE backend spin_lucky_wheel() is using and
-- what it has actually been awarding. Changes nothing.

reset role;

-- 1) What is inside the live spin function right now?
select
  case
    when src like '%ETB 2,000%' and src like '%ETB 100%'
      then 'NEW prizes (5/100/200/500/1,000/2,000) - LUCKY_WHEEL.sql is live'
    when src like '%ETB 1%' and src like '%ETB 5%'
      then 'STILL OLD backend (ETB 1-5) - re-run LUCKY_WHEEL.sql in Supabase'
    else 'UNKNOWN prize set - inspect the function source below'
  end as live_backend,
  (src like '%array[36, 34, 12, 8, 5, 3, 2]%') as rebalanced_weights_live,
  (src like '%least(greatest(v_amount, 0), 2000)%') as cap_2000_live
from (
  select prosrc as src
  from pg_proc
  where pronamespace = 'public'::regnamespace
    and proname = 'spin_lucky_wheel'
) f;

-- 2) Prize labels the backend has actually awarded (newest 200 spins).
select prize_label, amount, count(*) as spins
from (
  select prize_label, amount
  from public.lucky_wheel_spins
  order by created_at desc
  limit 200
) recent
group by prize_label, amount
order by spins desc;

-- 3) The most recent spins, newest first.
select
  p.member_id,
  s.prize_label,
  s.amount,
  s.created_at
from public.lucky_wheel_spins s
left join public.profiles p on p.id = s.user_id
order by s.created_at desc
limit 30;
