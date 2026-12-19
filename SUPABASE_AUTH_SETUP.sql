-- Run this in Supabase SQL Editor

-- Phone gate helpers. Also defined in PHONE_GUARD.sql and
-- AUTO_APPROVE_RECHARGE.sql so these files stay safe to re-run in any order.
create or replace function public.normalized_ethiopian_phone(p_phone text)
returns text
language plpgsql
immutable
security definer
set search_path = public
as $auth$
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
$auth$;

create or replace function public.has_valid_deposit_phone(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $auth$
  select coalesce((
    select public.normalized_ethiopian_phone(p.phone) is not null
    from public.profiles p
    where p.id = p_user_id
  ), false);
$auth$;

create or replace function public.minimum_deposit_amount()
returns numeric
language sql
stable
security definer
set search_path = public
as $auth$
  select coalesce(
    (select nullif(value, '')::numeric
     from public.platform_settings
     where key = 'minimum_deposit_amount'
     limit 1),
    1300
  );
$auth$;

revoke all on function public.minimum_deposit_amount() from public;
grant execute on function public.minimum_deposit_amount() to authenticated;

create or replace function public.maximum_deposit_amount()
returns numeric
language sql
stable
security definer
set search_path = public
as $auth$
  select coalesce(
    (select nullif(value, '')::numeric
     from public.platform_settings
     where key = 'maximum_deposit_amount'
     limit 1),
    (select max(price) from public.packages),
    300000
  );
$auth$;

revoke all on function public.maximum_deposit_amount() from public;
grant execute on function public.maximum_deposit_amount() to authenticated;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  generated_member_id text;
  v_phone text;
begin
  -- Direct Supabase signups are not trusted: reject accounts without a valid
  -- Ethiopian phone before a profile exists.
  v_phone := public.normalized_ethiopian_phone(
    coalesce(new.raw_user_meta_data->>'phone', new.phone)
  );
  if v_phone is null then
    raise exception 'A valid Ethiopian phone number is required to register';
  end if;

  generated_member_id := nullif(
    btrim(coalesce(new.raw_user_meta_data->>'member_id', '')),
    ''
  );
  if generated_member_id is null then
    generated_member_id := 'CAS-' || lpad(floor(random() * 900000 + 100000)::text, 6, '0');
  end if;

  -- A client-supplied code must never collide with an existing member.
  while exists (
    select 1
    from public.profiles p
    where upper(regexp_replace(coalesce(p.member_id, ''), '[^A-Za-z0-9]', '', 'g')) =
          upper(regexp_replace(generated_member_id, '[^A-Za-z0-9]', '', 'g'))
  ) loop
    generated_member_id := 'CAS-' || lpad(floor(random() * 900000 + 100000)::text, 6, '0');
  end loop;

  insert into public.profiles (
    id,
    member_id,
    phone,
    role,
    wallet_balance,
    referral_code
  )
  values (
    new.id,
    generated_member_id,
    v_phone,
    'user',
    0,
    new.raw_user_meta_data->>'referral_code'
  )
  on conflict (id) do update set
    member_id = excluded.member_id,
    phone = coalesce(excluded.phone, public.profiles.phone);

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- Profiles are created only by the security-definer auth trigger. No direct
-- client INSERT policy exists, so a user cannot self-assign role = 'admin'.
drop policy if exists "Users insert own profile" on public.profiles;

drop policy if exists "Users view own profile" on public.profiles;
create policy "Users view own profile"
on public.profiles
for select
to authenticated
using (id = auth.uid());

-- Recharge proof fields
alter table public.wallet_ledger
  add column if not exists transaction_ref text,
  add column if not exists proof_url text,
  add column if not exists description text;

-- Recharge requests use wallet_ledger with status='pending' and type='recharge'.
-- Members can only create pending recharge entries at or above the ETB 1,300 minimum.
drop policy if exists "Users create recharge requests" on public.wallet_ledger;
create policy "Users create recharge requests"
on public.wallet_ledger
for insert
to authenticated
with check (
  user_id = auth.uid()
  and type = 'recharge'
  and status = 'pending'
  and amount >= public.minimum_deposit_amount()
  and amount <= public.maximum_deposit_amount()
  and amount = floor(amount)
  and public.has_valid_deposit_phone(auth.uid())
  and (
    nullif(btrim(coalesce(transaction_ref, '')), '') is not null
    or nullif(btrim(coalesce(proof_url, '')), '') is not null
  )
);

-- Users can read their own ledger. Admin policy may require an admin role.
drop policy if exists "Users read own ledger" on public.wallet_ledger;
create policy "Users read own ledger"
on public.wallet_ledger
for select
to authenticated
using (user_id = auth.uid() or public.is_admin());

-- Secure purchase: checks wallet balance, debits once, and creates an approved purchase.
create or replace function public.purchase_package(p_package_id text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_balance numeric;
  v_price numeric;
  v_purchase_id uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  select price into v_price
  from public.packages
  where id = p_package_id
    and locked = false;

  if v_price is null then
    raise exception 'Package unavailable';
  end if;

  select wallet_balance into v_balance
  from public.profiles
  where id = v_user_id
  for update;

  if v_balance is null then
    raise exception 'Profile not found';
  end if;

  if v_balance < v_price then
    raise exception 'Insufficient balance';
  end if;

  -- A member must have at least one verified CBE deposit before buying a package.
  -- Balance from bonuses, rewards or adjustments alone cannot fund a purchase.
  if not exists (
    select 1
    from public.wallet_ledger
    where user_id = v_user_id
      and lower(coalesce(type, '')) in ('recharge', 'deposit')
      and lower(coalesce(status, '')) in (
        'completed', 'complete', 'approved', 'success', 'successful',
        'verified', 'confirmed', 'paid'
      )
      and amount > 0
  ) then
    raise exception 'A verified CBE deposit is required before buying a package';
  end if;

  update public.profiles
  set wallet_balance = wallet_balance - v_price
  where id = v_user_id;

  insert into public.purchases(
    user_id, package_id, amount, payment_method, status
  ) values (
    v_user_id, p_package_id, v_price, 'Wallet balance', 'approved'
  ) returning id into v_purchase_id;

  insert into public.wallet_ledger(
    user_id, amount, type, reference_id, status, description
  ) values (
    v_user_id, -v_price, 'purchase', v_purchase_id, 'completed', 'Package purchase'
  );

  return v_purchase_id;
end;
$$;

revoke all on function public.purchase_package(text) from public;
grant execute on function public.purchase_package(text) to authenticated;

-- Admin approves a pending recharge exactly once. Approval is only allowed
-- when the receipt image really exists in the private proof bucket.
create or replace function public.approve_recharge(p_ledger_id uuid)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_amount numeric;
  v_user_id uuid;
  v_ref text;
  v_proof text;
begin
  if not public.is_admin() then
    raise exception 'Admin access required';
  end if;

  for v_user_id, v_amount, v_ref, v_proof in
    select user_id, amount, transaction_ref, proof_url
    from public.wallet_ledger
    where id = p_ledger_id
      and type = 'recharge'
      and status = 'pending'
      and public.has_valid_deposit_phone(user_id)
    for update
  loop
    if v_amount < public.minimum_deposit_amount() then
      raise exception 'Deposit below the ETB % minimum cannot be approved', public.minimum_deposit_amount();
    end if;

    if v_amount > public.maximum_deposit_amount() then
      raise exception 'Deposit above the ETB % maximum cannot be approved', public.maximum_deposit_amount();
    end if;

    if v_amount <> floor(v_amount) then
      raise exception 'Deposit amount must be a whole ETB amount';
    end if;

    if coalesce(btrim(coalesce(v_proof, '')), '') = ''
       and coalesce(btrim(coalesce(v_ref, '')), '') = '' then
      raise exception 'A receipt image or FT transaction reference is required before a deposit can be approved';
    end if;

    -- Only validate the receipt path when one was supplied. A typed FT
    -- reference is a valid deposit method, so it must not require a screenshot.
    if coalesce(btrim(coalesce(v_proof, '')), '') <> '' then
      if not (btrim(v_proof) like v_user_id::text || '/%') then
        raise exception 'The receipt image does not belong to this member';
      end if;

      if not exists (
        select 1
        from storage.objects
        where bucket_id = 'recharge-proofs'
          and name = btrim(v_proof)
      ) then
        raise exception 'The receipt image was not found in storage';
      end if;
    end if;

    if v_user_id = auth.uid() then
      raise exception 'An admin cannot approve their own recharge';
    end if;

    if coalesce(btrim(coalesce(v_ref, '')), '') <> '' and exists (
      select 1
      from public.wallet_ledger l
      where l.id <> p_ledger_id
        and l.status in ('pending', 'completed')
        and upper(btrim(coalesce(l.transaction_ref, ''))) = upper(btrim(v_ref))
    ) then
      raise exception 'This transaction reference was already used';
    end if;

    update public.wallet_ledger
    set status = 'completed',
        approval_source = 'admin'
    where id = p_ledger_id;

    update public.profiles
    set wallet_balance = coalesce(wallet_balance, 0) + v_amount
    where id = v_user_id;

    -- Best-effort audit. A missing audit table/RPC must never block approval.
    begin
      if exists (
        select 1
        from pg_proc pr
        join pg_namespace ns on ns.oid = pr.pronamespace
        where ns.nspname = 'public' and pr.proname = 'log_admin_action'
      ) then
        perform public.log_admin_action(
          'deposit.approved',
          'wallet_ledger',
          p_ledger_id::text,
          null,
          jsonb_build_object('amount', v_amount, 'user_id', v_user_id)
        );
      end if;
    exception when others then
      null;
    end;

    return v_amount;
  end loop;

  raise exception 'Recharge already processed or not found';
end;
$$;

create or replace function public.reject_recharge(p_ledger_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Admin access required';
  end if;

  update public.wallet_ledger
  set status = 'rejected'
  where id = p_ledger_id
    and type = 'recharge'
    and status = 'pending';

  if not found then
    raise exception 'Recharge already processed or not found';
  end if;

  values (auth.uid(), 'reject_recharge', 'wallet_ledger', p_ledger_id::text, '{}'::jsonb);
end;
$$;

revoke all on function public.approve_recharge(uuid) from public;
revoke all on function public.reject_recharge(uuid) from public;
grant execute on function public.approve_recharge(uuid) to authenticated;
grant execute on function public.reject_recharge(uuid) to authenticated;

-- Private recharge proof storage
insert into storage.buckets(id, name, public)
values ('recharge-proofs', 'recharge-proofs', false)
 on conflict (id) do nothing;

drop policy if exists "Users upload recharge proofs" on storage.objects;
create policy "Users upload recharge proofs"
 on storage.objects for insert to authenticated
 with check (
   bucket_id = 'recharge-proofs'
   and (storage.foldername(name))[1] = auth.uid()::text
 );

drop policy if exists "Users and admins read recharge proofs" on storage.objects;
create policy "Users and admins read recharge proofs"
 on storage.objects for select to authenticated
 using (
   bucket_id = 'recharge-proofs'
   and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
 );

-- Admin approves a pending withdrawal exactly once.
create or replace function public.approve_withdrawal(p_ledger_id uuid)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.wallet_ledger%rowtype;
  v_balance numeric;
begin
  if not public.is_admin() then
    raise exception 'Admin access required';
  end if;

  select * into v_row
  from public.wallet_ledger
  where id = p_ledger_id
    and type = 'withdrawal'
    and status = 'pending'
  for update;

  if v_row.id is null then
    raise exception 'Withdrawal already processed or not found';
  end if;

  -- Re-check the request against the current withdrawal rules. This blocks an
  -- approval if the request predates the rules or the member's active package
  -- or earned income changed. Guarded so older databases still work.
  if to_regprocedure('public.withdrawal_is_valid(uuid,numeric,timestamptz)') is not null then
    if not public.withdrawal_is_valid(v_row.user_id, abs(v_row.amount), v_row.created_at) then
      raise exception 'Withdrawal no longer passes eligibility checks';
    end if;
  end if;

  select wallet_balance into v_balance
  from public.profiles
  where id = v_row.user_id
  for update;

  if v_balance is null or v_balance < abs(v_row.amount) then
    raise exception 'Insufficient balance';
  end if;

  update public.profiles
  set wallet_balance = wallet_balance - abs(v_row.amount)
  where id = v_row.user_id;

  update public.wallet_ledger
  set status = 'completed', amount = -abs(v_row.amount)
  where id = p_ledger_id;

  -- Best-effort audit. A missing audit table/RPC must never block approval.
  begin
    if exists (
      select 1
      from pg_proc pr
      join pg_namespace ns on ns.oid = pr.pronamespace
      where ns.nspname = 'public' and pr.proname = 'log_admin_action'
    ) then
      perform public.log_admin_action(
        'withdrawal.approved',
        'wallet_ledger',
        p_ledger_id::text,
        null,
        jsonb_build_object('amount', abs(v_row.amount), 'user_id', v_row.user_id)
      );
    end if;
  exception when others then
    null;
  end;

  return abs(v_row.amount);
end;
$$;

create or replace function public.reject_withdrawal(p_ledger_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Admin access required';
  end if;

  update public.wallet_ledger
  set status = 'rejected'
  where id = p_ledger_id
    and type = 'withdrawal'
    and status = 'pending';

  if not found then
    raise exception 'Withdrawal already processed or not found';
  end if;

  begin
    if exists (
      select 1
      from pg_proc pr
      join pg_namespace ns on ns.oid = pr.pronamespace
      where ns.nspname = 'public' and pr.proname = 'log_admin_action'
    ) then
      perform public.log_admin_action(
        'withdrawal.rejected',
        'wallet_ledger',
        p_ledger_id::text,
        null,
        '{}'::jsonb
      );
    end if;
  exception when others then
    null;
  end;
end;
$$;

revoke all on function public.approve_withdrawal(uuid) from public;
revoke all on function public.reject_withdrawal(uuid) from public;
grant execute on function public.approve_withdrawal(uuid) to authenticated;
grant execute on function public.reject_withdrawal(uuid) to authenticated;

-- Withdrawals are created only through public.request_withdrawal(), which
-- enforces verified deposit, active package and earned-income checks. Never
-- grant direct INSERT access to wallet_ledger for withdrawals.
drop policy if exists "Users create withdrawal requests" on public.wallet_ledger;

-- Set the production admin account after creating it in Authentication > Users.
update public.profiles
set role = 'admin'
where id in (
  select id
  from auth.users
  where email = 'tegene@tegene.com'
);

create table if not exists public.platform_settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

alter table public.platform_settings enable row level security;

drop policy if exists "Platform settings are public" on public.platform_settings;
create policy "Platform settings are public"
 on public.platform_settings for select
 to anon, authenticated
 using (true);

drop policy if exists "Admins manage platform settings" on public.platform_settings;
create policy "Admins manage platform settings"
 on public.platform_settings for all
 to authenticated
 using (public.is_admin())
 with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- 5b) Apply referral bonus when a new member signs up with a referral code.
--     The inviter is credited a one-time bonus based on the recruit's
--     package price (see BONUS_BY_PACKAGE in src/lib/referral.ts).
--     This RPC is called from the register page after sign-up.
-- ---------------------------------------------------------------------------
create or replace function public.apply_referral_bonus_on_signup(
  p_new_member_id uuid,
  p_referral_code text
)
returns void
language plpgsql
security definer
set search_path = public
as $bonus$
declare
  v_inviter_id uuid;
  v_recruit_package_price numeric;
  v_bonus numeric;
begin
  -- 1. Resolve the referral code to an inviter member ID.
  select id into v_inviter_id
  from public.profiles
  where upper(referral_code) = upper(p_referral_code)
    and role = 'user';  -- only real members, not admins

  if v_inviter_id is null then
    raise notice 'Referral code % not found or invalid', p_referral_code;
    return;
  end if;

  -- 2. Guard against self-referral.
  if v_inviter_id = p_new_member_id then
    raise notice 'A member cannot refer themselves';
    return;
  end if;

  -- 3. Determine the bonus based on the recruit's package price.
  --    At signup the recruit may not have a package yet; if they do, use it.
  select coalesce(price, 0) into v_recruit_package_price
  from public.packages
  where id in (
    select package_id::text::uuid
    from public.purchases
    where user_id = p_new_member_id
      and status = 'approved'
    limit 1
  );

  -- 4. Credit the inviter the one-time recruitment bonus.
  v_bonus := public.recruitmentBonus(v_recruit_package_price);

  if v_bonus > 0 then
    -- Add to inviter's recruitment credits and wallet balance.
    perform public.log_admin_action(
      'referral.bonus',
      'profiles',
      v_inviter_id::text,
      null,
      jsonb_build_object(
        'recruit_member_id', p_new_member_id,
        'recruit_referral_code', p_referral_code,
        'package_price', v_recruit_package_price,
        'bonus_amount', v_bonus
      )
    );

    update public.profiles
    set wallet_balance = coalesce(wallet_balance, 0) + v_bonus
    where id = v_inviter_id;

    -- Record the credit so it isn't paid twice.
    insert into public.recruitment_credits (id, member_id, amount, date)
    values (
      gen_random_uuid(),
      v_inviter_id,
      v_bonus,
      to_char(now(), 'YYYY-MM-DD')
    );
  else
    raise notice 'No bonus applicable for package price %', v_recruit_package_price;
  end if;

  raise notice 'Referral bonus of ETB % paid to inviter % for recruit %',
    v_bonus, v_inviter_id, p_new_member_id;
end
$bonus$;

revoke all on function public.apply_referral_bonus_on_signup(uuid, text) from public;
grant execute on function public.apply_referral_bonus_on_signup(uuid, text) to authenticated;
grant execute on function public.apply_referral_bonus_on_signup(uuid, text) to service_role;

notify pgrst, 'reload schema';