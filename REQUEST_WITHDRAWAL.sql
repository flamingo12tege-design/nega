-- Legacy payout-account helper
-- Run this in the Supabase SQL Editor only if the set_payout_account RPC is
-- missing. Safe to re-run.
--
-- This file used to create an insecure request_withdrawal() that allowed
-- deposited funds to be withdrawn. That function is no longer defined here.
-- WITHDRAWAL_ELIGIBILITY.sql is the single source of truth for withdrawals,
-- so always run it after this file.

reset role;

drop function if exists public.request_withdrawal(numeric, text, text);

alter table public.profiles
  add column if not exists payout_account text;

alter table public.profiles
  add column if not exists payout_account_name text;

-- Save the account number and the holder name together. The admin needs the
-- name to compare it with the member's profile before approving a payout.
-- The single-argument version is dropped so PostgREST never reports
-- "function is not unique".
drop function if exists public.set_payout_account(text);

create or replace function public.set_payout_account(
  p_account text,
  p_name text default null
)
returns text
language plpgsql
security definer
set search_path = public
as $acct$
declare
  v_user_id uuid := auth.uid();
  v_account text := btrim(coalesce(p_account, ''));
  v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_existing_name text;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;
  if v_account !~ '^[0-9]{13}$' then
    raise exception 'Enter a valid 13-digit CBE account number';
  end if;

  select nullif(btrim(coalesce(payout_account_name, '')), '')
  into v_existing_name
  from public.profiles
  where id = v_user_id;

  -- Older clients send only the number; keep an already saved name.
  if v_name = '' then
    v_name := coalesce(v_existing_name, '');
  end if;

  -- The name is optional while payout_name_required_from has not passed;
  -- request_withdrawal() enforces it from that date on. A supplied name must
  -- still look like a real holder name.
  if v_name <> '' then
    if length(v_name) < 2 or length(v_name) > 80 then
      raise exception 'Enter the full account holder name as printed on the bank account';
    end if;
    if v_name ~ '[0-9]' then
      raise exception 'The account holder name cannot contain numbers';
    end if;
  end if;

  update public.profiles
  set payout_account = v_account,
      payout_account_name = nullif(v_name, '')
  where id = v_user_id;

  return v_account;
end;
$acct$;

revoke all on function public.set_payout_account(text, text) from public;
grant execute on function public.set_payout_account(text, text) to authenticated;

notify pgrst, 'reload schema';
