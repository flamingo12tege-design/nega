-- Admin money totals RPC
-- Run this in the Supabase SQL Editor. Safe to re-run.
--
-- Powers the Overview money card: all-time deposited/withdrawn, the number of
-- approved deposits (not just members), what is still sitting in member
-- wallets, and how much was APPROVED today (EAT).
--
-- "Today" uses the audit trail's approval time, not the member's request time,
-- so a deposit submitted yesterday but approved today still counts today. When
-- the audit table is missing it falls back to the ledger's created_at.
--
-- Summing on the server avoids the 1000-row PostgREST cap that silently
-- truncates client-side totals.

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
  v_today date := (now() at time zone 'Africa/Addis_Ababa')::date;
  v_deposited numeric;
  v_depositors integer;
  v_deposit_count integer;
  v_deposited_today numeric := 0;
  v_depositors_today integer := 0;
  v_deposits_today integer := 0;
  v_withdrawn numeric;
  v_payouts integer;
  v_withdrawn_today numeric := 0;
  v_payouts_today integer := 0;
  v_balance numeric;
  v_members integer;
  v_new_members_today integer := 0;
begin
  select lower(coalesce(role, '')) into v_role
  from public.profiles
  where id = auth.uid();

  if coalesce(v_role, '') <> 'admin' then
    raise exception 'Admin access required';
  end if;

  -- All-time totals. The count is the number of approved deposits, which can
  -- be higher than the number of members when someone deposits more than once.
  select coalesce(sum(abs(amount)), 0), count(distinct user_id), count(*)
    into v_deposited, v_depositors, v_deposit_count
  from public.wallet_ledger
  where lower(coalesce(type, '')) in ('deposit', 'recharge')
    and lower(coalesce(status, '')) = 'completed';

  select coalesce(sum(abs(amount)), 0), count(*)
    into v_withdrawn, v_payouts
  from public.wallet_ledger
  where lower(coalesce(type, '')) = 'withdrawal'
    and lower(coalesce(status, '')) = 'completed';

  -- Approved today, from the audit trail when it exists.
  if to_regclass('public.admin_audit_logs') is not null then
    select
      coalesce(sum(abs(l.amount)), 0),
      count(distinct l.user_id),
      count(*)
      into v_deposited_today, v_depositors_today, v_deposits_today
    from public.admin_audit_logs a
    join public.wallet_ledger l on l.id::text = a.target_id
    where a.action in ('deposit.approved', 'deposit.auto_approved')
      and (a.created_at at time zone 'Africa/Addis_Ababa')::date = v_today
      and lower(coalesce(l.type, '')) in ('deposit', 'recharge')
      and lower(coalesce(l.status, '')) = 'completed';

    select
      coalesce(sum(abs(l.amount)), 0),
      count(*)
      into v_withdrawn_today, v_payouts_today
    from public.admin_audit_logs a
    join public.wallet_ledger l on l.id::text = a.target_id
    where a.action = 'withdrawal.approved'
      and (a.created_at at time zone 'Africa/Addis_Ababa')::date = v_today
      and lower(coalesce(l.type, '')) = 'withdrawal'
      and lower(coalesce(l.status, '')) = 'completed';
  else
    select
      coalesce(sum(abs(amount)), 0),
      count(distinct user_id),
      count(*)
      into v_deposited_today, v_depositors_today, v_deposits_today
    from public.wallet_ledger
    where lower(coalesce(type, '')) in ('deposit', 'recharge')
      and lower(coalesce(status, '')) = 'completed'
      and (created_at at time zone 'Africa/Addis_Ababa')::date = v_today;

    select
      coalesce(sum(abs(amount)), 0),
      count(*)
      into v_withdrawn_today, v_payouts_today
    from public.wallet_ledger
    where lower(coalesce(type, '')) = 'withdrawal'
      and lower(coalesce(status, '')) = 'completed'
      and (created_at at time zone 'Africa/Addis_Ababa')::date = v_today;
  end if;

  select coalesce(sum(wallet_balance), 0), count(*)
    into v_balance, v_members
  from public.profiles
  where lower(coalesce(role, '')) = 'user';

  -- New registrations today, counted on the EAT calendar day so the Overview
  -- matches what members see.
  select count(*)
    into v_new_members_today
  from public.profiles
  where lower(coalesce(role, '')) = 'user'
    and (created_at at time zone 'Africa/Addis_Ababa')::date = v_today;

  return jsonb_build_object(
    'deposited', v_deposited,
    'depositors', v_depositors,
    'deposit_count', v_deposit_count,
    'deposited_today', v_deposited_today,
    'depositors_today', v_depositors_today,
    'deposits_today', v_deposits_today,
    'withdrawn', v_withdrawn,
    'payouts', v_payouts,
    'withdrawn_today', v_withdrawn_today,
    'payouts_today', v_payouts_today,
    'balance', v_balance,
    'members', v_members,
    'new_members_today', v_new_members_today
  );
end;
$money$;

revoke all on function public.get_admin_money_totals() from public;
grant execute on function public.get_admin_money_totals() to authenticated;

-- Live counters: stream wallet_ledger changes to the admin console so the
-- Overview updates the moment another admin approves a deposit. Harmless when
-- the publication is missing; the app also polls while the tab is open.
do $realtime$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.wallet_ledger;
    exception
      when duplicate_object then null;
      when others then
        raise warning 'Could not add wallet_ledger to supabase_realtime: %', sqlerrm;
    end;
  end if;
end;
$realtime$;

notify pgrst, 'reload schema';
