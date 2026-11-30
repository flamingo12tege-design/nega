-- Run this in the Lovable/Supabase SQL editor.
-- Closes the bypass that allowed pending recharge rows with no receipt image
-- and no transaction reference. Safe to re-run.

reset role;

-- 1) Authoritative table guard. NOT VALID starts enforcing new writes
-- immediately without failing on historical rows. See the diagnostic query at
-- the bottom before validating it.
alter table public.wallet_ledger
  drop constraint if exists wallet_ledger_recharge_has_proof;

alter table public.wallet_ledger
  add constraint wallet_ledger_recharge_has_proof
  check (
    type <> 'recharge'
    or status <> 'pending'
    or nullif(btrim(coalesce(transaction_ref, '')), '') is not null
    or nullif(btrim(coalesce(proof_url, '')), '') is not null
  )
  not valid;

-- 2) A proof path is only valid when the file actually exists in the private
-- bucket and belongs to the depositing member. Without this, a caller could
-- satisfy the check constraint with a made-up path such as "<uuid>/fake.webp".
create or replace function public.validate_recharge_proof_path()
returns trigger
language plpgsql
security definer
set search_path = public
as $proof$
begin
  if new.type <> 'recharge' then
    return new;
  end if;

  if coalesce(btrim(coalesce(new.proof_url, '')), '') = '' then
    return new;
  end if;

  if not (btrim(new.proof_url) like new.user_id::text || '/%') then
    raise exception 'The receipt image does not belong to this member';
  end if;

  if not exists (
    select 1
    from storage.objects
    where bucket_id = 'recharge-proofs'
      and name = btrim(new.proof_url)
  ) then
    raise exception 'The receipt image was not found in storage';
  end if;

  return new;
end;
$proof$;

revoke all on function public.validate_recharge_proof_path() from public;

drop trigger if exists wallet_ledger_recharge_proof_guard on public.wallet_ledger;
create trigger wallet_ledger_recharge_proof_guard
before insert or update of type, user_id, proof_url on public.wallet_ledger
for each row execute function public.validate_recharge_proof_path();

-- 3) Keep the browser INSERT policy aligned with the guard so direct REST
-- inserts get a clear policy violation instead of relying only on the guard.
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

-- Diagnostic: historical pending rows with neither proof nor reference.
-- select id, user_id, amount, status, created_at
-- from public.wallet_ledger
-- where type = 'recharge'
--   and status = 'pending'
--   and nullif(btrim(coalesce(transaction_ref, '')), '') is null
--   and nullif(btrim(coalesce(proof_url, '')), '') is null;

-- Once the diagnostic returns no rows, validate the constraint for existing data:
-- alter table public.wallet_ledger validate constraint wallet_ledger_recharge_has_proof;
