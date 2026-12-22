-- Free new user task
-- Run this once in the Supabase SQL Editor. Safe to re-run.
--
-- Every account in its first 3 days can claim 40 ETB once per day
-- (40 x 3 = 120 ETB total). Requires a valid Ethiopian phone number —
-- the same gate as the welcome bonus — so bot signups cannot farm it.
-- Claims are paused on Sunday (EAT): the RPC raises 'No claim on Sunday'.
-- Credits wallet_ledger + profiles.wallet_balance immediately; the app's
-- Tasks page renders the card while the account is inside the window.
-- Amounts are editable in public.platform_settings.

-- Supabase SQL Editor may be impersonating "authenticated" so DDL needs the
-- session owner role.
reset role;

-- Editable rules (same table used by TEAM_COMMISSION.sql / REGISTRATION_BONUS.sql).
create table if not exists public.platform_settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

insert into public.platform_settings (key, value)
values
  ('new_user_task_amount', '40'),
  ('new_user_task_days', '3')
-- Seed only: do not reset admin-edited values on re-run.
on conflict (key) do nothing;

-- Standalone: other feature files add this column, but this file must work on
-- its own. claim_date is stored in EAT by the claim function below.
alter table public.wallet_ledger
  add column if not exists claim_date date;

-- Phone gate helpers, mirrored from PHONE_GUARD.sql so this file is standalone.
create or replace function public.normalized_ethiopian_phone(p_phone text)
returns text
language plpgsql
immutable
security definer
set search_path = public
as $task_phone$
declare
  v_phone text := regexp_replace(btrim(coalesce(p_phone, '')), '[^0-9+]', '', 'g');
begin
  if v_phone ~ '^\+251[79][0-9]{8}$' then
    return v_phone;
  elsif v_phone ~ '^251[79][0-9]{8}$' then
    return '+' || v_phone;
  elsif v_phone ~ '^0[79][0-9]{8}$' then
    return '+251' || substring(v_phone from 2);
  end if;
  return null;
end;
$task_phone$;

create or replace function public.has_valid_deposit_phone(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $task_phone$
  select coalesce((
    select public.normalized_ethiopian_phone(p.phone) is not null
    from public.profiles p
    where p.id = p_user_id
  ), false);
$task_phone$;

revoke all on function public.normalized_ethiopian_phone(text) from public;
grant execute on function public.normalized_ethiopian_phone(text) to authenticated;
revoke all on function public.has_valid_deposit_phone(uuid) from public;
grant execute on function public.has_valid_deposit_phone(uuid) to authenticated;

-- Fixed reference_id used by both this SQL and src/lib/new-user-task.ts so
-- these claims are exactly countable and one-per-day is enforced.
-- One claim per user per EAT day (backstop against double taps).
create unique index if not exists wallet_ledger_new_user_task_daily_unique
  on public.wallet_ledger (user_id, claim_date)
  where type = 'task_reward'
    and reference_id = 'f0000000-0000-4000-8000-000000000007';

-- Claim RPC: phone gate + 3-day window + once per day, then credits the wallet.
create or replace function public.claim_new_user_task()
returns numeric
language plpgsql
security definer
set search_path = public
as $task$
declare
  v_user_id uuid := auth.uid();
  v_reference uuid := 'f0000000-0000-4000-8000-000000000007';
  v_amount numeric := coalesce((
    select nullif(value, '')::numeric
    from public.platform_settings
    where key = 'new_user_task_amount'
  ), 40);
  v_days int := coalesce((
    select nullif(value, '')::integer
    from public.platform_settings
    where key = 'new_user_task_days'
  ), 3);
  v_created timestamptz;
  v_claims int;
  v_today date := (now() at time zone 'Africa/Addis_Ababa')::date;
  v_min_withdrawal numeric;
  v_invested boolean;
  v_free_before numeric;
  v_free_cap numeric;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  -- Same phone gate as claim_registration_bonus (defined in REGISTRATION_BONUS.sql).
  if not public.has_valid_deposit_phone(v_user_id) then
    raise exception 'A valid phone number is required before claiming the free task';
  end if;

  select created_at into v_created
  from public.profiles
  where id = v_user_id;

  -- The task only exists for an account's first 3 days.
  if v_created is null or now() >= v_created + make_interval(days => v_days) then
    raise exception 'Free task expired';
  end if;

  -- Claims are paused on Sunday (EAT): extract(dow) is 0 for Sunday.
  if extract(dow from v_today) = 0 then
    raise exception 'No claim on Sunday';
  end if;

  select count(*) into v_claims
  from public.wallet_ledger
  where user_id = v_user_id
    and type = 'task_reward'
    and reference_id = v_reference;

  if v_claims >= v_days then
    raise exception 'All days claimed';
  end if;

  if exists (
    select 1
    from public.wallet_ledger
    where user_id = v_user_id
      and type = 'task_reward'
      and reference_id = v_reference
      and claim_date = v_today
  ) then
    raise exception 'Already claimed today';
  end if;

  -- Free credits (the old ETB 50 welcome bonus plus free-task claims) must
  -- stay below the ETB 200 withdrawal minimum until the member invests in an
  -- approved package. Members who already claimed the welcome bonus get their
  -- next free-task payout trimmed to whatever still fits below the minimum.
  select exists (
    select 1
    from public.purchases pu
    where pu.user_id = v_user_id
      and lower(coalesce(pu.status, '')) in ('approved', 'completed')
  ) into v_invested;

  if not coalesce(v_invested, false) then
    v_min_withdrawal := coalesce((
      select nullif(value, '')::numeric
      from public.platform_settings
      where key = 'minimum_withdrawal_amount'
    ), 200);

    select coalesce(sum(l.amount), 0)
    into v_free_before
    from public.wallet_ledger l
    where l.user_id = v_user_id
      and lower(coalesce(l.status, '')) = 'completed'
      and (
        l.type = 'registration_bonus'
        or (l.type = 'task_reward' and l.reference_id = v_reference)
      );

    v_free_cap := v_min_withdrawal - 1 - v_free_before;
    if v_free_cap <= 0 then
      raise exception 'Free task limit reached. Buy a package to continue earning.';
    end if;

    -- Never pay more than what is left below the withdrawal minimum.
    v_amount := least(v_amount, v_free_cap);
  end if;

  insert into public.wallet_ledger (
    user_id, amount, type, status, reference_id, claim_date, description
  ) values (
    v_user_id, v_amount, 'task_reward', 'completed', v_reference, v_today,
    'Free Water Bottle'
  );

  update public.profiles
  set wallet_balance = coalesce(wallet_balance, 0) + v_amount
  where id = v_user_id;

  return v_amount;
end;
$task$;

revoke all on function public.claim_new_user_task() from public;
grant execute on function public.claim_new_user_task() to authenticated;

notify pgrst, 'reload schema';
