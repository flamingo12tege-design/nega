-- Reject legacy pending withdrawals that fail the current eligibility rules.
-- Run this ONCE in the Supabase SQL Editor AFTER WITHDRAWAL_ELIGIBILITY.sql.
--
-- Why: before the rules were enforced in request_withdrawal(), a client could
-- insert a pending withdrawal directly. This clears those rows from the admin
-- queue. Rejected rows stay in history and can never be approved.
--
-- Running this whole file previews nothing and rejects immediately. To preview
-- first, highlight and run only the SELECT below, then run the whole file.

reset role;

-- Preview: pending withdrawals that do not pass the deposit + active package +
-- earned income + wallet balance checks.
select
  wl.id,
  wl.user_id,
  p.member_id,
  p.phone,
  abs(wl.amount) as amount,
  wl.created_at,
  public.withdrawal_is_valid(wl.user_id, abs(wl.amount), wl.created_at) as still_valid
from public.wallet_ledger wl
left join public.profiles p on p.id = wl.user_id
where wl.type = 'withdrawal'
  and wl.status = 'pending'
  and not public.withdrawal_is_valid(wl.user_id, abs(wl.amount), wl.created_at)
order by wl.created_at;

-- Reject every invalid pending withdrawal.
update public.wallet_ledger wl
set status = 'rejected',
    description = coalesce(wl.description, '') || ' · Rejected: failed eligibility re-check'
where wl.type = 'withdrawal'
  and wl.status = 'pending'
  and not public.withdrawal_is_valid(wl.user_id, abs(wl.amount), wl.created_at);

notify pgrst, 'reload schema';
