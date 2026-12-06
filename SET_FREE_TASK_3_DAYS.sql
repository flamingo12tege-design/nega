-- Force the free daily task back to 3 days
-- Run this once in the Supabase SQL Editor. Safe to re-run.
--
-- The Tasks page and the claim_new_user_task() RPC both read the window
-- length from public.platform_settings.new_user_task_days. The setup file
-- (NEW_USER_FREE_TASK.sql) only seeds that row with ON CONFLICT DO NOTHING,
-- so a changed value is never reset by re-running setup. This file overwrites
-- it explicitly so every account is back to a 3-day window
-- (40 ETB/day x 3 days = 120 ETB total).

reset role;

create table if not exists public.platform_settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

-- Force the value to 3 (overwrites any earlier edit).
insert into public.platform_settings (key, value, updated_at)
values ('new_user_task_days', '3', now())
on conflict (key) do update
  set value = excluded.value,
      updated_at = now();

-- Keep the per-day amount at 40 so the total stays 120 ETB.
insert into public.platform_settings (key, value, updated_at)
values ('new_user_task_amount', '40', now())
on conflict (key) do update
  set value = excluded.value,
      updated_at = now();

-- Show the result so the operator can confirm.
select key, value
from public.platform_settings
where key in ('new_user_task_days', 'new_user_task_amount')
order by key;

notify pgrst, 'reload schema';
