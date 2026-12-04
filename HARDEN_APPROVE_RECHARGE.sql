-- Run this in the Lovable/Supabase SQL editor. Safe to re-run.
-- Blocks manual approval of recharge rows that have neither a receipt image
-- nor an FT transaction reference, or a receipt path that does not belong to
-- the depositing member. The server-side audit entry is kept; the browser no
-- longer writes a second one.

reset role;

create or replace function public.approve_recharge(p_ledger_id uuid)
returns numeric
language plpgsql
security definer
set search_path = public
as $dep$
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

    begin
      perform public.log_admin_action(
        'deposit.approved',
        'wallet_ledger',
        p_ledger_id::text,
        null,
        jsonb_build_object('amount', v_amount, 'user_id', v_user_id)
      );
    exception when others then
      raise warning 'Deposit approved but audit log could not be written: %', sqlerrm;
    end;

    return v_amount;
  end loop;

  raise exception 'Recharge already processed or not found';
end;
$dep$;

revoke all on function public.approve_recharge(uuid) from public;
grant execute on function public.approve_recharge(uuid) to authenticated;

notify pgrst, 'reload schema';
