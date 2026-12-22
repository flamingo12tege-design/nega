-- Withdrawal eligibility: deposit + active package + earned income only
-- Run this in the Supabase SQL Editor. Safe to re-run.
--
-- New rule: deposited money cannot be withdrawn. A member must have a verified
-- CBE deposit, an ACTIVE package (an approved purchase that still has payout
-- days left), and wallet credits to withdraw. While the package is active,
-- every credited reward counts: daily income, team commission, referral and
-- recruitment bonuses, free-task rewards, lucky wheel wins and admin balance
-- adjustments. Only deposits/recharges and welcome credits are excluded.
-- Pending AND completed withdrawals are reserved so an approved payout cannot
-- be requested a second time. The requested amount must also be covered by
-- the member's actual wallet balance, so income already spent on a package
-- cannot be requested again.
-- Withdrawals use fixed whole-ETB amounts only:
-- 200, 1500, 3000, 8000, 15000, 40000, 100000.
-- The minimum is ETB 200 for EVERY VIP level. A member can take the small
-- ETB 200 withdrawal each day (once per day), or choose a larger fixed amount
-- such as ETB 1,500 as soon as their withdrawable income covers it. No
-- in-between/custom amounts are accepted. A 10% whole-birr fee is retained by
-- CAS; the member receives net. No withdrawals on Sunday, 3:00 AM -
-- 11:00 PM EAT only, once/day.
--
-- Direct client INSERTs into wallet_ledger for withdrawals are blocked: every
-- request must go through request_withdrawal(), so the eligibility checks
-- below cannot be bypassed.
--
-- Payout account: the 13-digit CBE number is always required. The account
-- holder name becomes mandatory from payout_name_required_from (default
-- 2026-12-08, EAT) so members who already saved a number are not blocked
-- before then.

-- Supabase SQL Editor may be impersonating "authenticated".
-- Reset to the session owner (session_user = postgres) so DDL is allowed.
reset role;

-- ---------------------------------------------------------------------------
-- Wallet ledger types
-- Free-task rewards, lucky wheel wins and admin adjustments must all be able
-- to write a wallet_ledger row so they count as withdrawable credits. Older
-- installs may have a type allow-list CHECK that predates some of them; any
-- plain allow-list on wallet_ledger.type is replaced by the full known list.
-- ---------------------------------------------------------------------------
do $$
declare
  c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.wallet_ledger'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ~* '^CHECK \(*type\)*(::text)?\)* (= ANY|IN)'
  loop
    execute format(
      'alter table public.wallet_ledger drop constraint %I', c.conname
    );
  end loop;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.wallet_ledger'::regclass
      and conname = 'wallet_ledger_type_allowed'
  ) then
    alter table public.wallet_ledger
      add constraint wallet_ledger_type_allowed check (
        type in (
          'recharge', 'deposit', 'withdrawal', 'purchase', 'adjustment',
          'daily_income', 'team_commission', 'referral_bonus',
          'recruitment_bonus', 'commission', 'pay_income',
          'registration_bonus', 'task_reward', 'lucky_wheel', 'monthly_salary', 'gift_code'
        )
      );
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Payout account holder name
-- The admin must see WHO owns the payout account and compare it with the saved
-- profile before approving a withdrawal. The name is captured with the account
-- number in one call so the two can never drift apart.
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists payout_account text;

alter table public.profiles
  add column if not exists payout_account_name text;

-- Drop the old single-argument version so PostgREST never reports
-- "function is not unique" for set_payout_account.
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

create table if not exists public.platform_settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

-- Fixed-amount rules are canonical; align the min/max even if they were edited
-- before this rule change. Other settings keep any admin edits.
insert into public.platform_settings (key, value)
values
  ('minimum_withdrawal_amount', '200'),
  ('maximum_withdrawal_amount', '100000')
on conflict (key) do update
  set value = excluded.value, updated_at = now();

-- The fixed choices are canonical and must match
-- rewardRules.withdrawalAmounts in the app.
insert into public.platform_settings (key, value)
values
  ('withdrawal_fixed_amounts', '200,1500,3000,8000,15000,40000,100000')
on conflict (key) do update
  set value = excluded.value, updated_at = now();

insert into public.platform_settings (key, value)
values
  ('withdrawal_fee_percent', '10')
on conflict (key) do nothing;

-- The account holder name only becomes mandatory from this EAT date. Before it,
-- members who already saved an account number can still withdraw; from it on,
-- request_withdrawal() refuses a request without a name. Set once: re-running
-- this file never moves the date. Change the value deliberately with
--   update public.platform_settings
--   set value = 'YYYY-MM-DD', updated_at = now()
--   where key = 'payout_name_required_from';
insert into public.platform_settings (key, value)
values ('payout_name_required_from', '2026-12-08')
on conflict (key) do nothing;

-- One-time grandfather cutoff. Members whose package was already approved
-- before this moment are treated as verified, so existing earners are not
-- locked out. Anything approved after it must be backed by an approved deposit.
-- Set once: re-running this file never moves the cutoff.
insert into public.platform_settings (key, value)
values (
  'payout_grandfather_cutoff',
  to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
)
on conflict (key) do nothing;

-- 0) An active package is an approved purchase that still has payout days
-- left. Claims are counted per purchase, matching claim_daily_income(). The
-- optional p_at lets callers check the state when a request was created.
create or replace function public.has_active_package_at(
  p_user_id uuid,
  p_at timestamptz
)
returns boolean
language sql
stable
security definer
set search_path = public
as $active$
  select exists (
    select 1
    from public.purchases pu
    where pu.user_id = p_user_id
      and lower(coalesce(pu.status, '')) in ('approved', 'completed')
      and pu.created_at <= p_at
      and (
        select count(*)
        from public.wallet_ledger wl
        where wl.user_id = pu.user_id
          and wl.type = 'daily_income'
          and wl.reference_id::text = pu.id::text
          and wl.created_at <= p_at
      ) < coalesce((
        select nullif(value, '')::integer
        from public.platform_settings
        where key = 'recycle_duration_days'
      ), 45)
  );
$active$;

revoke all on function public.has_active_package_at(uuid, timestamptz) from public;

create or replace function public.has_active_package(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $active_now$
  select public.has_active_package_at(p_user_id, now());
$active_now$;

revoke all on function public.has_active_package(uuid) from public;

-- Per-member exception to the deposit requirement. Empty by default; a row is
-- added by WITHDRAWAL_EXCEPTION.sql when an admin approved a package with no
-- deposit and that one member must still be able to withdraw.
create table if not exists public.withdrawal_deposit_exceptions (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  member_id text,
  phone text,
  note text,
  granted_at timestamptz not null default now()
);

alter table public.withdrawal_deposit_exceptions enable row level security;

drop policy if exists "Admins manage withdrawal exceptions"
  on public.withdrawal_deposit_exceptions;
create policy "Admins manage withdrawal exceptions"
  on public.withdrawal_deposit_exceptions for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Has this member been verified for payouts? A real completed CBE deposit
-- always counts. A package that was already approved before the one-time
-- grandfather cutoff also counts, so members who were earning before the strict
-- deposit flow are not locked out. Packages approved after the cutoff do NOT
-- count: from then on a member must have an approved deposit first.
create or replace function public.has_verified_deposit_at(
  p_user_id uuid,
  p_at timestamptz
)
returns boolean
language sql
stable
security definer
set search_path = public
as $deposit$
  select
    exists (
      select 1
      from public.wallet_ledger d
      where d.user_id = p_user_id
        and lower(coalesce(d.type, '')) in ('recharge', 'deposit')
        and lower(coalesce(d.status, '')) in (
          'completed', 'complete', 'approved', 'success', 'successful',
          'verified', 'confirmed', 'paid'
        )
        and d.amount > 0
        and d.created_at <= p_at
    )
    or exists (
      select 1
      from public.purchases pu
      where pu.user_id = p_user_id
        and lower(coalesce(pu.status, '')) in ('approved', 'completed')
        and pu.created_at <= p_at
        and pu.created_at < coalesce((
          select nullif(value, '')::timestamptz
          from public.platform_settings
          where key = 'payout_grandfather_cutoff'
        ), '-infinity'::timestamptz)
    )
    or exists (
      select 1
      from public.withdrawal_deposit_exceptions e
      where e.user_id = p_user_id
    );
$deposit$;

revoke all on function public.has_verified_deposit_at(uuid, timestamptz) from public;

create or replace function public.has_verified_deposit(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $deposit_now$
  select public.has_verified_deposit_at(p_user_id, now());
$deposit_now$;

revoke all on function public.has_verified_deposit(uuid) from public;

-- Is an existing pending withdrawal still covered by earned income and the
-- member's wallet balance? p_at is the request time so a package that expired
-- after the request does not invalidate it, and so earlier requests are
-- evaluated against the income/withdrawals that existed when they were made.
-- Used by the admin queue and the cleanup script.
create or replace function public.withdrawal_is_valid(
  p_user_id uuid,
  p_amount numeric,
  p_at timestamptz
)
returns boolean
language sql
stable
security definer
set search_path = public
as $valid$
  with first_purchase as (
    select min(created_at) as invested_at
    from public.purchases
    where user_id = p_user_id
      and lower(coalesce(status, '')) in ('approved', 'completed')
      and created_at <= p_at
  ),
  earned as (
    select coalesce(sum(l.amount), 0) as total
    from public.wallet_ledger l
    cross join first_purchase fp
    where l.user_id = p_user_id
      and l.status = 'completed'
      and l.amount > 0
      and fp.invested_at is not null
      and l.created_at <= p_at
      -- Any wallet credit counts once the member has a package: daily
      -- income, team commission, referral bonus, free task, lucky wheel and
      -- admin adjustments. Only deposits/recharges and welcome credits are
      -- excluded.
      and lower(coalesce(l.type, '')) in (
        'daily_income', 'team_commission', 'recruitment_bonus',
        'referral_bonus', 'task_reward', 'commission', 'pay_income',
        'lucky_wheel', 'adjustment', 'monthly_salary'
      )
  ),
  outstanding as (
    select coalesce(sum(abs(amount)), 0) as total
    from public.wallet_ledger
    where user_id = p_user_id
      and type = 'withdrawal'
      and lower(coalesce(status, '')) in ('pending', 'completed')
      and created_at <= p_at
  )
  select
    p_amount > 0
    and public.has_verified_deposit_at(p_user_id, p_at)
    and public.has_active_package_at(p_user_id, p_at)
    and p_amount <= coalesce((
      select wallet_balance from public.profiles where id = p_user_id
    ), 0)
    and (select total from outstanding) <= (select total from earned);
$valid$;

revoke all on function public.withdrawal_is_valid(uuid, numeric, timestamptz) from public;

-- 1) Eligibility summary used by the app. The return shape changed, so drop
-- the old function first (create or replace cannot change the OUT columns).
-- Drop the old eligibility function first so the per-VIP minimum helper it
-- referenced can be removed too: the floor is ETB 200 for everyone now.
drop function if exists public.withdraw_eligibility();
drop function if exists public.withdrawal_minimum_for(uuid);

create or replace function public.withdraw_eligibility()
returns table (
  has_package boolean,
  has_deposit boolean,
  earned numeric,
  pending numeric,
  available numeric,
  min_amount numeric
)
language sql
stable
security definer
set search_path = public
as $wd$
  with first_investment as (
    select min(created_at) as invested_at
    from public.purchases
    where user_id = auth.uid()
      and lower(coalesce(status, '')) in ('approved', 'completed')
  ),
  earned_income as (
    select coalesce(sum(l.amount), 0) as total
    from public.wallet_ledger l
    cross join first_investment fi
    where l.user_id = auth.uid()
      and l.status = 'completed'
      and l.amount > 0
      and fi.invested_at is not null
      -- Everything credited to the wallet counts once the member has an
      -- approved package (the active-package gate is checked separately):
      -- daily income, team commission, referral bonus, free task, lucky wheel,
      -- admin adjustments. Deposits/recharges and welcome credits are excluded.
      and lower(coalesce(l.type, '')) in (
        'daily_income', 'team_commission', 'recruitment_bonus',
        'referral_bonus', 'task_reward', 'commission', 'pay_income',
        'lucky_wheel', 'adjustment', 'monthly_salary'
      )
  ),
  outstanding_withdrawals as (
    select coalesce(sum(abs(amount)), 0) as total
    from public.wallet_ledger
    where user_id = auth.uid()
      and type = 'withdrawal'
      and lower(coalesce(status, '')) in ('pending', 'completed')
  ),
  -- Pending requests are still sitting in profiles.wallet_balance because the
  -- balance is only debited when an admin approves the payout. Reserve them so
  -- a member cannot request the same money twice while it is processing.
  pending_withdrawals as (
    select coalesce(sum(abs(amount)), 0) as total
    from public.wallet_ledger
    where user_id = auth.uid()
      and type = 'withdrawal'
      and lower(coalesce(status, '')) = 'pending'
  )
  select
    public.has_active_package(auth.uid()),
    public.has_verified_deposit(auth.uid()),
    (select total from earned_income),
    (select total from outstanding_withdrawals),
    greatest(0, least(
      (select total from earned_income) - (select total from outstanding_withdrawals),
      coalesce((select wallet_balance from public.profiles where id = auth.uid()), 0)
        - (select total from pending_withdrawals)
    )),
    coalesce((select nullif(value, '')::numeric from public.platform_settings where key = 'minimum_withdrawal_amount'), 200);
$wd$;

revoke all on function public.withdraw_eligibility() from public;
grant execute on function public.withdraw_eligibility() to authenticated;

-- 2) Drop every old overload so this becomes the ONLY request_withdrawal.
--    Older scripts recreated weaker 3-arg / balance-based versions.
drop function if exists public.request_withdrawal(numeric, text, text);
drop function if exists public.request_withdrawal(numeric, text, text, text);

-- 3) Withdrawal request with eligibility, account and password checks.
create or replace function public.request_withdrawal(
  p_amount numeric,
  p_account text default null,
  p_method text default 'CBE',
  p_password text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, extensions
as $wd$
declare
  v_user_id uuid := auth.uid();
  v_amount numeric := coalesce(p_amount, 0);
  v_account text := nullif(btrim(coalesce(p_account, '')), '');
  v_saved_account text := nullif(btrim(coalesce((
    select payout_account from public.profiles where id = auth.uid()
  ), '')), '');
  v_saved_name text := nullif(btrim(coalesce((
    select payout_account_name from public.profiles where id = auth.uid()
  ), '')), '');
  v_method text := coalesce(nullif(btrim(p_method), ''), 'CBE');
  v_password text := btrim(coalesce(p_password, ''));
  v_earned numeric;
  v_outstanding numeric;
  v_pending numeric;
  v_available numeric;
  v_balance numeric;
  v_deposit_status text;
  v_member_id text;
  v_hash text;
  v_min numeric;
  v_max numeric;
  v_fee_percent numeric := coalesce((
    select nullif(value, '')::numeric
    from public.platform_settings
    where key = 'withdrawal_fee_percent'
  ), 10);
  v_fee numeric;
  v_net numeric;
  v_id uuid;
  v_now timestamp := (now() at time zone 'Africa/Addis_Ababa');
  v_dow integer := extract(isodow from v_now)::integer; -- 1=Mon ... 7=Sun
  v_hour integer := extract(hour from v_now)::integer;
  -- The holder name is only enforced from this date; before it the account
  -- number alone is enough so existing members are not blocked overnight.
  v_name_required_from date := coalesce((
    select nullif(value, '')::date
    from public.platform_settings
    where key = 'payout_name_required_from'
  ), 'infinity'::date);
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  -- Flat ETB 200 minimum for every VIP level; the maximum is the largest
  -- fixed choice. Larger fixed choices (starting at 1,500) are available once
  -- withdrawable income covers them.
  v_min := coalesce((
    select nullif(value, '')::numeric
    from public.platform_settings
    where key = 'minimum_withdrawal_amount'
  ), 200);
  v_max := coalesce((
    select nullif(value, '')::numeric
    from public.platform_settings
    where key = 'maximum_withdrawal_amount'
  ), 100000);

  -- Serialize requests from the same member so two simultaneous calls cannot
  -- both pass the once/day and available-income checks. Read the real wallet
  -- balance in the same lock so income already spent cannot be withdrawn.
  select coalesce(wallet_balance, 0), member_id
  into v_balance, v_member_id
  from public.profiles
  where id = v_user_id
  for update;

  if v_balance is null then
    raise exception 'Profile not found';
  end if;

  -- A member must be verified for payouts before withdrawing: either a real
  -- completed CBE deposit, or an admin-activated package. admin_activate_package
  -- deliberately creates an approved package with no deposit, so without the
  -- second check those members could earn but never withdraw.
  if not public.has_verified_deposit(v_user_id) then
    select lower(coalesce(status, '')) into v_deposit_status
    from public.wallet_ledger
    where user_id = v_user_id
      and lower(coalesce(type, '')) in ('recharge', 'deposit')
      and amount > 0
    order by created_at desc
    limit 1;

    if v_deposit_status is null then
      raise exception 'A verified CBE deposit is required before requesting a withdrawal (member: %)', v_member_id;
    end if;

    raise exception 'Your deposit is not verified yet (status: %, member: %). Ask an admin to approve it before withdrawing.', v_deposit_status, v_member_id;
  end if;

  if v_amount <= 0 then
    raise exception 'Enter a valid withdrawal amount';
  end if;
  -- Fixed whole-ETB amounts only; no custom or in-between values.
  if v_amount <> floor(v_amount) then
    raise exception 'Withdrawal amount must be a whole ETB amount';
  end if;
  if v_amount not in (200, 1500, 3000, 8000, 15000, 40000, 100000) then
    raise exception 'Choose one of the fixed withdrawal amounts: 200, 1500, 3000, 8000, 15000, 40000 or 100000';
  end if;
  if v_amount > v_max then
    raise exception 'Maximum withdrawal is ETB %', v_max;
  end if;

  -- Withdrawal schedule: Monday-Saturday, 3:00 AM - 11:00 PM (EAT).
  if v_dow = 7 then
    raise exception 'Withdrawals are not available on Sunday';
  end if;
  if v_hour < 3 or v_hour >= 23 then
    raise exception 'Withdrawals are available from 3:00 AM to 11:00 PM';
  end if;

  -- One withdrawal request per day (EAT).
  if exists (
    select 1
    from public.wallet_ledger
    where user_id = v_user_id
      and type = 'withdrawal'
      and (created_at at time zone 'Africa/Addis_Ababa')::date = v_now::date
  ) then
    raise exception 'You can only request one withdrawal per day';
  end if;

  -- The package must still be active (payout days remaining), not merely
  -- approved at some point in the past.
  if not public.has_active_package(v_user_id) then
    raise exception 'An active package is required before requesting a withdrawal (member: %)', v_member_id;
  end if;

  -- Everything credited to the wallet counts while the member has an active
  -- package: daily income, team commission, referral bonus, free task, lucky
  -- wheel and admin adjustments. Deposits, recharges and welcome credits are
  -- excluded. The active-package gate above is what unlocks withdrawals, not
  -- the credit date, so a free-task reward claimed before buying a package
  -- still becomes withdrawable once the package is active.
  v_earned := coalesce((
    select sum(l.amount)
    from public.wallet_ledger l
    where l.user_id = v_user_id
      and l.status = 'completed'
      and l.amount > 0
      and exists (
        select 1
        from public.purchases pu
        where pu.user_id = v_user_id
          and lower(coalesce(pu.status, '')) in ('approved', 'completed')
      )
      and lower(coalesce(l.type, '')) in (
        'daily_income', 'team_commission', 'recruitment_bonus',
        'referral_bonus', 'task_reward', 'commission', 'pay_income',
        'lucky_wheel', 'adjustment', 'monthly_salary'
      )
  ), 0);

  v_outstanding := coalesce((
    select sum(abs(amount))
    from public.wallet_ledger
    where user_id = v_user_id
      and type = 'withdrawal'
      and lower(coalesce(status, '')) in ('pending', 'completed')
  ), 0);

  -- Pending requests have not been debited from the wallet yet: approval does
  -- that. Reserve them here so two open requests cannot spend the same balance.
  v_pending := coalesce((
    select sum(abs(amount))
    from public.wallet_ledger
    where user_id = v_user_id
      and type = 'withdrawal'
      and lower(coalesce(status, '')) = 'pending'
  ), 0);

  -- Available = earned income not already requested, capped by the real
  -- wallet balance minus any payout still processing, so income already spent
  -- on a package or reserved for a pending request cannot be withdrawn again.
  v_available := greatest(0, least(v_earned - v_outstanding, v_balance - v_pending));

  -- Minimum earned income / minimum withdrawal amount.
  if v_available < v_min then
    raise exception 'Withdrawals unlock at ETB % of earned income', v_min;
  end if;
  if v_amount < v_min then
    raise exception 'Minimum withdrawal is ETB %', v_min;
  end if;
  if v_amount > v_available then
    raise exception 'Amount exceeds your withdrawable income';
  end if;

  -- CAS keeps the fee; the member receives the whole-birr net amount.
  v_fee := round(v_amount * v_fee_percent / 100);
  v_net := v_amount - v_fee;

  -- The payout account must be the one saved on the member's profile. A caller
  -- must not be able to redirect funds with a request parameter.
  if v_account is null then
    v_account := v_saved_account;
  elsif v_account <> v_saved_account then
    raise exception 'Payout account does not match your saved account';
  end if;

  if v_account is null then
    raise exception 'Add a bank account before withdrawing';
  end if;
  if v_account !~ '^[0-9]{13}$' then
    raise exception 'Enter a valid 13-digit CBE account number';
  end if;

  -- The account holder name is required from payout_name_required_from so the
  -- admin can compare it with the member's profile before releasing money.
  if v_saved_name is null and v_now::date >= v_name_required_from then
    raise exception 'Add the account holder name for your bank account before withdrawing';
  end if;

  -- Optional withdrawal security password (table may not exist yet).
  if to_regclass('public.withdrawal_security') is not null then
    v_hash := (
      select password_hash
      from public.withdrawal_security
      where user_id = v_user_id
    );
    if v_hash is not null then
      if v_password = '' then
        raise exception 'Enter your withdrawal password';
      end if;
      if crypt(v_password, v_hash) <> v_hash then
        raise exception 'Incorrect withdrawal password';
      end if;
    end if;
  end if;

  insert into public.wallet_ledger (
    user_id, amount, type, status, description
  ) values (
    v_user_id,
    -v_amount,
    'withdrawal',
    'pending',
    format(
      'CBE withdrawal to %s%s via %s Â· Fee ETB %s Â· Payout ETB %s',
      v_account,
      -- Only stamp the name when one is on file, so a grace-period request
      -- does not carry a fake holder name into the admin queue.
      case when v_saved_name is null then '' else format(' (%s)', v_saved_name) end,
      v_method,
      v_fee,
      v_net
    )
  )
  returning id into v_id;

  return v_id;
end;
$wd$;

revoke all on function public.request_withdrawal(numeric, text, text, text) from public;
grant execute on function public.request_withdrawal(numeric, text, text, text) to authenticated;

-- Admin queue: only pending withdrawals that still pass the rules. Invalid
-- legacy rows stay hidden here; run REJECT_INVALID_WITHDRAWALS.sql to clear
-- them from the table as well. Dropped first because the OUT columns changed.
drop function if exists public.get_admin_pending_withdrawals();

create or replace function public.get_admin_pending_withdrawals()
returns table (
  id uuid,
  user_id uuid,
  amount numeric,
  description text,
  created_at timestamptz,
  member_id text,
  phone text,
  payout_account text,
  payout_account_name text,
  joined_at timestamptz,
  -- True once payout_name_required_from has passed, so the admin knows whether
  -- a missing holder name must block approval or is still in the grace period.
  name_required boolean
)
language plpgsql
security definer
set search_path = public
as $adminwd$
declare
  v_name_required boolean;
begin
  if not public.is_admin() then
    raise exception 'Admin access required';
  end if;

  v_name_required :=
    (now() at time zone 'Africa/Addis_Ababa')::date >= coalesce((
      select nullif(value, '')::date
      from public.platform_settings
      where key = 'payout_name_required_from'
    ), 'infinity'::date);

  return query
  select
    wl.id,
    wl.user_id,
    wl.amount,
    wl.description,
    wl.created_at,
    p.member_id,
    p.phone,
    p.payout_account,
    p.payout_account_name,
    p.created_at,
    v_name_required
  from public.wallet_ledger wl
  join public.profiles p on p.id = wl.user_id
  where wl.type = 'withdrawal'
    and wl.status = 'pending'
    and public.withdrawal_is_valid(wl.user_id, abs(wl.amount), wl.created_at)
  order by wl.created_at desc;
end;
$adminwd$;

revoke all on function public.get_admin_pending_withdrawals() from public;
grant execute on function public.get_admin_pending_withdrawals() to authenticated;

-- Withdrawals may only be created by request_withdrawal(). Remove the legacy
-- direct-insert policy so a member cannot bypass the eligibility checks above.
drop policy if exists "Users create withdrawal requests" on public.wallet_ledger;

notify pgrst, 'reload schema';
