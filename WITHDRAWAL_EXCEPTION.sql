-- One-member withdrawal exception: waive the deposit check
-- Run this in the Supabase SQL Editor. Safe to re-run.
--
-- Use this when an admin approved a package directly, with no CBE deposit.
-- That member earns income but `has_verified_deposit()` is false, so
-- request_withdrawal() refuses them. This file exempts ONE member from the
-- deposit requirement and nothing else.
--
-- What still applies to them, unchanged:
--   * an active package with payout days left
--   * only income earned after their first approved package
--   * available income limited by their real wallet balance
--   * fixed whole-ETB amounts and the 10% fee
--   * Monday-Saturday, 3:00 AM - 11:00 PM EAT, once per day
--   * the 13-digit CBE account and the holder name from 8 Dec 2026
--
-- HOW TO USE
--   1. Change v_target below to the member's phone number
--      (09…, 07… or +251… all work).
--   2. Run the whole file.
--   3. Check the result table at the bottom: deposit_ok should be true.
--
-- TO REMOVE THE EXCEPTION LATER
--   delete from public.withdrawal_deposit_exceptions
--   where user_id = (
--     select id from public.profiles
--     where right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 9)
--       = right(regexp_replace('09XXXXXXXXX', '\D', '', 'g'), 9)
--   );
--
-- Note: WITHDRAWAL_ELIGIBILITY.sql already knows about this table, so
-- re-running it later does not remove the exception.

reset role;

-- ---------------------------------------------------------------------------
-- 1) Allow-list table. One row = one member who may withdraw without a deposit.
--    Empty by default, so every other member keeps the normal rules.
-- ---------------------------------------------------------------------------
create table if not exists public.withdrawal_deposit_exceptions (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  member_id text,
  phone text,
  note text,
  granted_at timestamptz not null default now()
);

comment on table public.withdrawal_deposit_exceptions is
  'Members exempt from the deposit requirement for payouts (admin-approved packages without a deposit).';

alter table public.withdrawal_deposit_exceptions enable row level security;

drop policy if exists "Admins manage withdrawal exceptions"
  on public.withdrawal_deposit_exceptions;
create policy "Admins manage withdrawal exceptions"
  on public.withdrawal_deposit_exceptions for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- No direct client access: reads and writes only through the SQL above.

-- ---------------------------------------------------------------------------
-- 2) Teach the deposit check about the allow-list. Same signature and return
--    type as before, so request_withdrawal(), withdraw_eligibility(),
--    withdrawal_is_valid() and the admin queue all pick it up immediately.
-- ---------------------------------------------------------------------------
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
    -- The one exception: this member was approved by an admin with no deposit.
    or exists (
      select 1
      from public.withdrawal_deposit_exceptions e
      where e.user_id = p_user_id
    );
$deposit$;

revoke all on function public.has_verified_deposit_at(uuid, timestamptz) from public;

-- ---------------------------------------------------------------------------
-- 3) Grant the exception. Change v_target to the member's phone number.
-- ---------------------------------------------------------------------------
do $grant$
declare
  v_target text := '09XXXXXXXXX';  -- <<< CHANGE THIS PHONE NUMBER
  v_digits text;
  v_matches uuid[];
  v_user record;
begin
  v_digits := right(regexp_replace(coalesce(v_target, ''), '\D', '', 'g'), 9);

  if length(v_digits) <> 9 then
    raise exception 'Set v_target to the member''s full phone number';
  end if;

  select array_agg(p.id)
    into v_matches
  from public.profiles p
  where right(regexp_replace(coalesce(p.phone, ''), '\D', '', 'g'), 9) = v_digits;

  if v_matches is null then
    raise exception 'No member found for phone %', v_target;
  end if;

  if array_length(v_matches, 1) > 1 then
    raise exception 'More than one member matches phone %', v_target;
  end if;

  select id, member_id, phone
    into v_user
  from public.profiles
  where id = v_matches[1];

  insert into public.withdrawal_deposit_exceptions (
    user_id, member_id, phone, note
  )
  values (
    v_user.id,
    v_user.member_id,
    v_user.phone,
    'Admin-approved package without a deposit · withdrawal deposit check waived'
  )
  on conflict (user_id) do update
    set member_id = excluded.member_id,
        phone = excluded.phone,
        note = excluded.note,
        granted_at = now();

  raise notice 'Withdrawal exception granted to % (%)', v_user.member_id, v_user.phone;
end
$grant$;

notify pgrst, 'reload schema';

-- ---------------------------------------------------------------------------
-- 4) Verify: only members listed here skip the deposit check.
-- ---------------------------------------------------------------------------
select
  p.member_id,
  p.phone,
  e.granted_at,
  e.note,
  public.has_verified_deposit(p.id) as deposit_ok,
  public.has_active_package(p.id) as package_ok,
  p.wallet_balance,
  p.payout_account,
  p.payout_account_name
from public.withdrawal_deposit_exceptions e
join public.profiles p on p.id = e.user_id
order by e.granted_at desc;
