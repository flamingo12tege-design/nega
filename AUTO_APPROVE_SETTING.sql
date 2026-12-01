-- Deposit approval mode switch
-- Run this in the Supabase SQL Editor. Safe to re-run.
--
-- Server-verified CBE deposits are auto-approved by default. The trusted
-- finalize_verified_recharge RPC still enforces phone, amount caps, whole
-- birr, duplicate reference and proof rules before crediting a wallet.
--
-- To pause automatic approval later, run:
--   update public.platform_settings set value = 'false'
--   where key = 'auto_approve_deposits';
-- To re-enable it:
--   update public.platform_settings set value = 'true'
--   where key = 'auto_approve_deposits';

reset role;

create table if not exists public.platform_settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

-- Seed only when missing, then explicitly enable. Re-running this file turns
-- auto-approval back on; an admin can pause it later with the false update.
insert into public.platform_settings (key, value)
values ('auto_approve_deposits', 'true')
on conflict (key) do nothing;

update public.platform_settings
set value = 'true', updated_at = now()
where key = 'auto_approve_deposits';

notify pgrst, 'reload schema';
