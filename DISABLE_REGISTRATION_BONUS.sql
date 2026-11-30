-- Disable the ETB 50 registration welcome bonus
-- Run this once in the Supabase SQL Editor. Safe to re-run.
--
-- New members no longer receive the free welcome bonus. The original claim
-- function stays in place (sleeping) below an early return guard, so it can
-- be re-enabled later with a single UPDATE — no code change or deploy.
--
-- To re-enable: update public.platform_settings set value = 'true' where key = 'registration_bonus_enabled';
-- To disable again: update public.platform_settings set value = 'false' where key = 'registration_bonus_enabled';

reset role;

create table if not exists public.platform_settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

-- Seed only when missing: re-running never overwrites an admin's choice.
insert into public.platform_settings (key, value)
values ('registration_bonus_enabled', 'false')
on conflict (key) do nothing;

-- Phone-gate helpers (also defined in REGISTRATION_BONUS.sql / PHONE_GUARD.sql).
create or replace function public.normalized_ethiopian_phone(p_phone text)
returns text
language plpgsql
immutable
security definer
set search_path = public
as $bonus$
declare
  v_phone text := regexp_replace(btrim(coalesce(p_phone, '')), '[^0-9+]', '', 'g');
begin
  if v_phone ~ '^\+251[79][0-9]{8}$' then
    return v_phone;
  elsif v_phone ~ '^251[79][0-9]{8}$' then
    return '+251' || substring(v_phone from 2);
  elsif v_phone ~ '^0[79][0-9]{8}$' then
    return '+251' || substring(v_phone from 2);
  end if;
  return null;
end;
$bonus$;

create or replace function public.has_valid_deposit_phone(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $bonus$
  select coalesce((
    select public.normalized_ethiopian_phone(p.phone) is not null
    from public.profiles p
    where p.id = p_user_id
  ), false);
$bonus$;

-- Claim function with the master switch. The original body is untouched
-- below the guard; it only runs when an admin explicitly enables it.
create or replace function public.claim_registration_bonus()
returns numeric
language plpgsql
security definer
set search_path = public
as $bonus$
declare
  v_user_id uuid := auth.uid();
  v_amount numeric := coalesce((
    select nullif(value, '')::numeric
    from public.platform_settings
    where key = 'registration_bonus_amount'
  ), 50);
  v_claimed boolean;
  v_enabled boolean := coalesce((
    select lower(btrim(value)) = 'true'
    from public.platform_settings
    where key = 'registration_bonus_enabled'
  ), false);
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  -- MASTER SWITCH: sleep. No credit, no claimed flag, no ledger row.
  if not v_enabled then
    return 0;
  end if;

  if not public.has_valid_deposit_phone(v_user_id) then
    raise exception 'A valid phone number is required before claiming the welcome bonus';
  end if;

  -- Original claim body (sleeping while the flag is false).
  v_claimed := (
    select registration_bonus_claimed
    from public.profiles
    where id = v_user_id
    for update
  );

  if v_claimed is null then
    return 0;
  end if;

  if v_claimed then
    return 0;
  end if;

  insert into public.wallet_ledger (
    user_id, amount, type, status, description
  ) values (
    v_user_id, v_amount, 'registration_bonus', 'completed', 'Welcome bonus'
  );

  update public.profiles
  set wallet_balance = coalesce(wallet_balance, 0) + v_amount,
      registration_bonus_claimed = true
  where id = v_user_id;

  return v_amount;
end;
$bonus$;

revoke all on function public.claim_registration_bonus() from public;
grant execute on function public.claim_registration_bonus() to authenticated;

notify pgrst, 'reload schema';
