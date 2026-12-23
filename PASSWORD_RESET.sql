-- Password reset for members who forgot their login password
-- Run this in the Supabase SQL Editor. Safe to re-run.
--
-- Members log in with a phone number; their auth email is an internal
-- placeholder (@phone.cas.app), so Supabase's "email me a reset link" cannot
-- reach them. Instead of a self-service email link:
--
--   1) An admin opens the member in the admin dashboard and taps
--      "Create reset code" -> admin_create_member_reset_code()
--   2) The admin shares the 6-digit code with the member through support.
--   3) The member opens /forgot-password, enters their phone number, the code
--      and a new password -> reset_password_with_code()
--
-- Codes are hashed, expire after 30 minutes, are single use and stop working
-- after 5 wrong attempts. The new password is stored as a bcrypt hash in
-- auth.users, the same format Supabase Auth verifies at login.

reset role;

create extension if not exists pgcrypto;

create table if not exists public.password_reset_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  code_hash text not null,
  attempts integer not null default 0,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now()
);

create index if not exists password_reset_codes_user_idx
  on public.password_reset_codes (user_id, created_at desc);

alter table public.password_reset_codes enable row level security;

-- No policies on purpose: only the security-definer functions below may read
-- or write codes, so a member can never see another member's code hash.

-- pgcrypto may live in public or in the extensions schema depending on the
-- project, so resolve it at run time instead of hard-coding a schema.
create or replace function public._pgcrypto_schema()
returns text
language sql
stable
as $$
  select n.nspname
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where p.proname = 'crypt'
  order by (n.nspname = 'extensions') desc, n.nspname
  limit 1;
$$;

revoke all on function public._pgcrypto_schema() from public;

-- Admin-only: create (or replace) a one-time reset code for one member.
-- Returns the plaintext code ONCE so the admin can share it; only the bcrypt
-- hash is stored.
create or replace function public.admin_create_member_reset_code(
  p_user_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $pr$
declare
  v_code text;
  v_hash text;
  v_expires timestamptz := now() + interval '30 minutes';
  v_member text;
  v_crypt text := public._pgcrypto_schema();
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Admin access required';
  end if;

  if v_crypt is null then
    raise exception 'pgcrypto extension is required';
  end if;

  select p.member_id into v_member
  from public.profiles p
  where p.id = p_user_id;

  if v_member is null then
    raise exception 'Member not found';
  end if;

  -- Six digits from a random UUID (PostgreSQL random() is not cryptographic).
  v_code := lpad(
    mod(abs(hashtext(gen_random_uuid()::text)::bigint), 1000000)::text,
    6,
    '0'
  );

  execute format(
    'select %I.crypt($1, %I.gen_salt(''bf'', 10))', v_crypt, v_crypt
  ) into v_hash using v_code;

  -- A new code invalidates every older unused code for this member.
  update public.password_reset_codes
  set used_at = now()
  where user_id = p_user_id
    and used_at is null;

  insert into public.password_reset_codes (
    user_id, code_hash, expires_at, created_by
  ) values (
    p_user_id, v_hash, v_expires, auth.uid()
  );

  return jsonb_build_object(
    'member_id', v_member,
    'code', v_code,
    'expires_at', v_expires
  );
end;
$pr$;

-- Member-facing: set a new login password with phone + one-time code.
-- No sign-in required. Every failure returns the same message so the function
-- cannot be used to discover which phone numbers are registered.
create or replace function public.reset_password_with_code(
  p_phone text,
  p_code text,
  p_new_password text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $pr$
declare
  v_phone text;
  v_user_id uuid;
  v_row record;
  v_check text;
  v_crypt text := public._pgcrypto_schema();
begin
  if length(coalesce(p_new_password, '')) < 8 then
    raise exception 'Password must be at least 8 characters';
  end if;

  -- Normalize to +251XXXXXXXXX (same rules as normalized_ethiopian_phone()).
  v_phone := regexp_replace(btrim(coalesce(p_phone, '')), '[^0-9+]', '', 'g');
  if v_phone ~ '^251[79][0-9]{8}$' then
    v_phone := '+' || v_phone;
  elsif v_phone ~ '^0[79][0-9]{8}$' then
    v_phone := '+251' || substring(v_phone from 2);
  elsif v_phone ~ '^[79][0-9]{8}$' then
    v_phone := '+251' || v_phone;
  elsif v_phone ~ '^\+251[79][0-9]{8}$' then
    v_phone := v_phone;
  else
    v_phone := null;
  end if;

  if v_phone is not null then
    select p.id into v_user_id
    from public.profiles p
    cross join lateral (
      select regexp_replace(coalesce(p.phone, ''), '[^0-9]', '', 'g') as d
    ) x
    where case
      when x.d ~ '^251[79][0-9]{8}$' then '+' || x.d
      when x.d ~ '^0[79][0-9]{8}$' then '+251' || substring(x.d from 2)
      when x.d ~ '^[79][0-9]{8}$' then '+251' || x.d
      else null
    end = v_phone
    limit 1;
  end if;

  if v_user_id is null then
    raise exception 'Invalid phone number or reset code';
  end if;

  select c.* into v_row
  from public.password_reset_codes c
  where c.user_id = v_user_id
    and c.used_at is null
    and c.expires_at > now()
  order by c.created_at desc
  limit 1
  for update;

  if not found then
    raise exception 'Invalid phone number or reset code';
  end if;

  if v_crypt is null then
    raise exception 'pgcrypto extension is required';
  end if;

  execute format('select %I.crypt($1, $2)', v_crypt)
  into v_check
  using p_code, v_row.code_hash;

  if v_check is distinct from v_row.code_hash then
    -- Five wrong guesses burn the code.
    update public.password_reset_codes
    set attempts = attempts + 1,
        used_at = case when attempts + 1 >= 5 then now() else used_at end
    where id = v_row.id;
    raise exception 'Invalid phone number or reset code';
  end if;

  update public.password_reset_codes
  set used_at = now()
  where id = v_row.id;

  -- Same bcrypt format Supabase Auth (GoTrue) verifies at login.
  execute format(
    'update auth.users set encrypted_password = %I.crypt($1, %I.gen_salt(''bf'', 10)), updated_at = now() where id = $2',
    v_crypt, v_crypt
  ) using p_new_password, v_user_id;

  -- Best effort: sign out every existing session of this account.
  begin
    if to_regclass('auth.sessions') is not null then
      execute 'delete from auth.sessions where user_id = $1'
      using v_user_id;
    end if;
  exception when others then
    null;
  end;

  return true;
end;
$pr$;

revoke all on function public.admin_create_member_reset_code(uuid) from public;
revoke all on function public.reset_password_with_code(text, text, text) from public;

grant execute on function public.admin_create_member_reset_code(uuid)
  to authenticated;
grant execute on function public.reset_password_with_code(text, text, text)
  to anon, authenticated;

notify pgrst, 'reload schema';
