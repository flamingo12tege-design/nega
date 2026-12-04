-- Delete one test withdrawal and restore the deducted wallet balance.
-- Run this in the Supabase SQL Editor. Safe to re-run (it becomes a no-op).
--
-- Target row (from the admin ledger):
--   Member   CAS-276215
--   Account  1000604178669 (CBE)
--   Amount   ETB 200 (fee 20, payout 180)
--   Status   completed
--   Date     30 Nov 2026 (Africa/Addis_Ababa)
--
-- Why refund: approve_withdrawal() deducted the gross ETB 200 from
-- profiles.wallet_balance when it completed this test request. Deleting the
-- ledger row without crediting it back would leave the member 200 short.
-- If any real money was actually paid out, skip the UPDATE and only delete.

reset role;

-- 1) Preview the exact row and the member's current balance.
select
  wl.id,
  wl.user_id,
  p.member_id,
  wl.amount,
  wl.status,
  wl.description,
  wl.created_at,
  p.wallet_balance
from public.wallet_ledger wl
join public.profiles p on p.id = wl.user_id
where wl.type = 'withdrawal'
  and wl.status = 'completed'
  and abs(wl.amount) = 200
  and p.member_id = 'CAS-276215'
  and wl.description ilike '%1000604178669%'
  and (wl.created_at at time zone 'Africa/Addis_Ababa')::date = date '2026-11-30';

-- 2) Delete the row and refund the gross amount, only if exactly one matches.
do $$
declare
  v_id uuid;
  v_user_id uuid;
  v_amount numeric;
  v_count integer;
begin
  select count(*) into v_count
  from public.wallet_ledger wl
  join public.profiles p on p.id = wl.user_id
  where wl.type = 'withdrawal'
    and wl.status = 'completed'
    and abs(wl.amount) = 200
    and p.member_id = 'CAS-276215'
    and wl.description ilike '%1000604178669%'
    and (wl.created_at at time zone 'Africa/Addis_Ababa')::date = date '2026-11-30';

  if v_count = 0 then
    raise notice 'No matching completed test withdrawal found; nothing to do.';
    return;
  end if;

  if v_count > 1 then
    raise exception 'Expected 1 matching test withdrawal, found % — resolve manually', v_count;
  end if;

  select wl.id, wl.user_id, abs(wl.amount)
  into v_id, v_user_id, v_amount
  from public.wallet_ledger wl
  join public.profiles p on p.id = wl.user_id
  where wl.type = 'withdrawal'
    and wl.status = 'completed'
    and abs(wl.amount) = 200
    and p.member_id = 'CAS-276215'
    and wl.description ilike '%1000604178669%'
    and (wl.created_at at time zone 'Africa/Addis_Ababa')::date = date '2026-11-30';

  -- Credit back the amount approve_withdrawal() deducted.
  update public.profiles
  set wallet_balance = wallet_balance + v_amount
  where id = v_user_id;

  delete from public.wallet_ledger where id = v_id;

  raise notice 'Deleted test withdrawal % and credited ETB % back', v_id, v_amount;
end;
$$;

-- 3) Verify: no matching row remains and the balance reflects the credit.
select
  p.member_id,
  p.wallet_balance,
  (
    select count(*)
    from public.wallet_ledger wl
    where wl.user_id = p.id
      and wl.type = 'withdrawal'
      and wl.status = 'completed'
      and abs(wl.amount) = 200
      and (wl.created_at at time zone 'Africa/Addis_Ababa')::date = date '2026-11-30'
  ) as matching_rows
from public.profiles p
where p.member_id = 'CAS-276215';

notify pgrst, 'reload schema';
