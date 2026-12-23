-- Password reset diagnostics - READ-ONLY.
-- Run in the Supabase SQL Editor after PASSWORD_RESET.sql. Changes nothing.

reset role;

-- 1) Is everything installed?
select 'pgcrypto extension' as item,
  coalesce((
    select n.nspname
    from pg_extension e
    join pg_namespace n on n.oid = e.extnamespace
    where e.extname = 'pgcrypto'
  ), 'MISSING - run PASSWORD_RESET.sql') as value
union all
select 'password_reset_codes table',
  case when to_regclass('public.password_reset_codes') is null
    then 'MISSING - run PASSWORD_RESET.sql' else 'ok' end
union all
select 'admin_create_member_reset_code()',
  case when to_regprocedure(
    'public.admin_create_member_reset_code(uuid)'
  ) is null then 'MISSING - run PASSWORD_RESET.sql' else 'ok' end
union all
select 'reset_password_with_code()',
  case when to_regprocedure(
    'public.reset_password_with_code(text,text,text)'
  ) is null then 'MISSING - run PASSWORD_RESET.sql' else 'ok' end
union all
select 'can update auth.users',
  case when has_table_privilege(current_user, 'auth.users', 'update')
    then 'yes' else 'NO - the reset RPC cannot change the password' end
union all
select 'database role', current_user;

-- 2) Recent reset codes per member (the code itself is never shown).
select
  p.member_id,
  p.phone,
  c.created_at,
  c.expires_at,
  c.used_at,
  c.attempts,
  case
    when c.used_at is not null then 'used / invalidated'
    when c.expires_at <= now() then 'expired'
    when c.attempts >= 5 then 'burned (5 wrong tries)'
    else 'active'
  end as status
from public.password_reset_codes c
join public.profiles p on p.id = c.user_id
order by c.created_at desc
limit 50;

-- 3) Members whose stored phone will not match the Forgot password form.
-- The form accepts +251..., 251..., 09... and 9... and normalizes them; a
-- stored value that is not an Ethiopian mobile number can never match.
select member_id, phone
from public.profiles
where case
  when regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g') ~ '^(251|0)?[79][0-9]{8}$'
    then false
  else true
end
order by member_id
limit 100;
