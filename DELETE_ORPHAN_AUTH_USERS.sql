-- Delete Supabase Auth accounts whose public.profiles row was already removed.
-- Run this in the Lovable/Supabase SQL editor. DESTRUCTIVE AND IRREVERSIBLE.
--
-- Deleting a row from public.profiles does NOT delete the login: the identity
-- lives in auth.users. Those orphaned accounts can still sign in but cannot
-- deposit because the recharge checks read profiles.phone.
--
-- Safe to re-run: only IDs with no profile row are touched, and admins are
-- always refused. Related app rows and the auth user are deleted together.
--
-- PREVIEW FIRST (uncomment and run before the final call at the bottom):
-- select u.id, u.email, u.created_at
-- from auth.users u
-- left join public.profiles p on p.id = u.id
-- where p.id is null
--   and u.id = any (array[
--     '510f244f-123e-411b-991c-3f00d65a251f'::uuid,
--     'd760ecb3-04f9-4f8d-8803-92c0fa7082c4'::uuid
--   ]::uuid[])
-- order by u.created_at desc;

reset role;

create or replace function public.delete_orphan_auth_users(p_user_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $delete$
declare
  v_target uuid[];
  v_count int;
  v_ledger int := 0;
  v_purchases int := 0;
  v_redemptions int := 0;
  v_spins int := 0;
  v_logs int := 0;
  v_security int := 0;
begin
  if p_user_ids is null or cardinality(p_user_ids) = 0 then
    return jsonb_build_object('deleted_auth_users', 0, 'message', 'No IDs supplied');
  end if;

  if exists (
    select 1
    from public.profiles p
    where p.id = any (p_user_ids)
      and lower(coalesce(p.role, '')) = 'admin'
  ) then
    raise exception 'Refusing to delete an admin account';
  end if;

  select coalesce(array_agg(u.id), '{}'::uuid[])
  into v_target
  from auth.users u
  where u.id = any (p_user_ids)
    and not exists (select 1 from public.profiles p where p.id = u.id);

  if cardinality(v_target) = 0 then
    return jsonb_build_object('deleted_auth_users', 0, 'message', 'No orphaned auth accounts found');
  end if;

  if to_regclass('public.admin_audit_logs') is not null then
    insert into public.admin_audit_logs (
      admin_id, action, target_table, target_type, target_id, metadata
    ) values (
      auth.uid(),
      'member.cleanup.deleted',
      'auth.users',
      'user',
      array_to_string(v_target, ','),
      jsonb_build_object(
        'deleted_users', cardinality(v_target),
        'reason', 'Profile already deleted; auth account was orphaned'
      )
    );
  end if;

  delete from public.wallet_ledger where user_id = any (v_target);
  get diagnostics v_ledger = row_count;

  delete from public.purchases where user_id = any (v_target);
  get diagnostics v_purchases = row_count;

  if to_regclass('public.gift_code_redemptions') is not null then
    execute 'delete from public.gift_code_redemptions where user_id = any ($1)' using v_target;
    get diagnostics v_redemptions = row_count;
  end if;

  if to_regclass('public.lucky_wheel_spins') is not null then
    execute 'delete from public.lucky_wheel_spins where user_id = any ($1)' using v_target;
    get diagnostics v_spins = row_count;
  end if;

  if to_regclass('public.deposit_verification_logs') is not null then
    execute 'delete from public.deposit_verification_logs where user_id = any ($1)' using v_target;
    get diagnostics v_logs = row_count;
  end if;

  if to_regclass('public.withdrawal_security') is not null then
    execute 'delete from public.withdrawal_security where user_id = any ($1)' using v_target;
    get diagnostics v_security = row_count;
  end if;

  delete from auth.users where id = any (v_target);
  get diagnostics v_count = row_count;

  return jsonb_build_object(
    'deleted_auth_users', v_count,
    'wallet_ledger_rows', v_ledger,
    'purchases', v_purchases,
    'gift_redemptions', v_redemptions,
    'lucky_wheel_spins', v_spins,
    'verification_logs', v_logs,
    'withdrawal_security_rows', v_security
  );
end;
$delete$;

revoke all on function public.delete_orphan_auth_users(uuid[]) from public;
revoke all on function public.delete_orphan_auth_users(uuid[]) from authenticated;

-- Final call: remove only the two orphaned accounts found in the live data.
select public.delete_orphan_auth_users(array[
  '510f244f-123e-411b-991c-3f00d65a251f'::uuid,
  'd760ecb3-04f9-4f8d-8803-92c0fa7082c4'::uuid
]::uuid[]);
