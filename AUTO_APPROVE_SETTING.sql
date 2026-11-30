-- Deposit approval mode switch
-- Run this once in the Supabase SQL Editor. Safe to re-run.
--
-- Login deposits are queued as "pending" for admin review by default.
-- The automatic CBE approval code (finalize_verified_recharge) stays in the
-- database and in recharge-server.ts, but sleeps unless this setting is
-- explicitly turned on.
--
-- To re-enable automatic approval later, run:
--   update public.platform_settings set value = 'true'
--   where key = 'auto_approve_deposits';
-- To send deposits back to manual review:
--   update public.platform_settings set value = 'false'
--   where key = 'auto_approve_deposits';

reset role;

create table if not exists public.platform_settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

-- Seed only when missing: re-running never overwrites an admin's choice.
insert into public.platform_settings (key, value)
values ('auto_approve_deposits', 'false')
on conflict (key) do nothing;

notify pgrst, 'reload schema';
