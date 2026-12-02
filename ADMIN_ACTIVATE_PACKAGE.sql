-- Admin activates a package for a member of their choice.
-- Run this once in the Supabase SQL Editor. Safe to re-run.
--
-- The package is created as an approved purchase, so the member can start
-- claiming daily income immediately. By default nothing is charged; pass
-- p_charge = true to deduct the package price from the member's wallet.

reset role;

create or replace function public.admin_activate_package(
  p_user_id uuid,
  p_package_id text,
  p_charge boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = public
as $pkg$
declare
  v_price numeric;
  v_name text;
  v_member_id text;
  v_balance numeric;
  v_purchase_id uuid;
  v_charge boolean := coalesce(p_charge, false);
begin
  if not public.is_admin() then
    raise exception 'Admin access required';
  end if;

  select price, name into v_price, v_name
  from public.packages
  where id = p_package_id;

  if not found then
    raise exception 'Package not found';
  end if;

  select member_id, wallet_balance into v_member_id, v_balance
  from public.profiles
  where id = p_user_id
  for update;

  if not found then
    raise exception 'Member not found';
  end if;

  if v_charge then
    if coalesce(v_balance, 0) < v_price then
      raise exception 'Member balance is below the package price';
    end if;

    update public.profiles
    set wallet_balance = coalesce(wallet_balance, 0) - v_price
    where id = p_user_id;
  end if;

  insert into public.purchases (
    user_id, package_id, amount, payment_method, status
  ) values (
    p_user_id,
    p_package_id,
    v_price,
    case when v_charge then 'Wallet balance' else 'Admin activation' end,
    'approved'
  ) returning id into v_purchase_id;

  if v_charge then
    insert into public.wallet_ledger (
      user_id, amount, type, reference_id, status, description
    ) values (
      p_user_id,
      -v_price,
      'purchase',
      v_purchase_id,
      'completed',
      'Package purchase (admin activation)'
    );
  end if;

  -- Auditing must never block the activation.
  begin
    perform public.log_admin_action(
      'package.activated',
      'purchases',
      v_purchase_id::text,
      v_member_id,
      jsonb_build_object(
        'package_id', p_package_id,
        'package_name', v_name,
        'price', v_price,
        'charged', v_charge
      )
    );
  exception when others then
    raise warning 'admin_activate_package audit log skipped: %', sqlerrm;
  end;

  return v_purchase_id;
end;
$pkg$;

revoke all on function public.admin_activate_package(uuid, text, boolean) from public;
revoke all on function public.admin_activate_package(uuid, text, boolean) from anon;
grant execute on function public.admin_activate_package(uuid, text, boolean) to authenticated;
grant execute on function public.admin_activate_package(uuid, text, boolean) to service_role;

notify pgrst, 'reload schema';
