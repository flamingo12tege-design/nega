-- Admin money totals RPC
-- Run this in the Supabase SQL Editor. Safe to re-run.
--
-- Powers the Overview money card: total deposited, total withdrawn and the
-- balance still sitting in member wallets. Summing on the server avoids the
-- 1000-row PostgREST cap that silently truncates client-side totals.

reset role;

drop function if exists public.get_admin_money_totals();

create or replace function public.get_admin_money_totals()
returns jsonb
language plpgsql
security definer
set search_path = public
as $money$
declare
  v_role text;
  v_deposited numeric;
  v_depositors integer;
  v_withdrawn numeric;
  v_payouts integer;
  v_balance numeric;
  v_members integer;
begin
  select lower(coalesce(role, '')) into v_role
  from public.profiles
  where id = auth.uid();

  if coalesce(v_role, '') <> 'admin' then
    raise exception 'Admin access required';
  end if;

  select coalesce(sum(abs(amount)), 0), count(distinct user_id)
    into v_deposited, v_depositors
  from public.wallet_ledger
  where lower(coalesce(type, '')) in ('deposit', 'recharge')
    and lower(coalesce(status, '')) = 'completed';

  select coalesce(sum(abs(amount)), 0), count(*)
    into v_withdrawn, v_payouts
  from public.wallet_ledger
  where lower(coalesce(type, '')) = 'withdrawal'
    and lower(coalesce(status, '')) = 'completed';

  select coalesce(sum(wallet_balance), 0), count(*)
    into v_balance, v_members
  from public.profiles
  where lower(coalesce(role, '')) = 'user';

  return jsonb_build_object(
    'deposited', v_deposited,
    'depositors', v_depositors,
    'withdrawn', v_withdrawn,
    'payouts', v_payouts,
    'balance', v_balance,
    'members', v_members
  );
end;
$money$;

revoke all on function public.get_admin_money_totals() from public;
grant execute on function public.get_admin_money_totals() to authenticated;

notify pgrst, 'reload schema';
