-- Member ban / restore (real, database-backed)
-- Run this in the Supabase SQL Editor. Safe to re-run.
--
-- Before this script the admin "Ban" button only changed an in-memory mock
-- store, so the toast said "banned" but nothing was saved and the button never
-- flipped. This script makes the ban real:
--
--   1) profiles.is_banned / banned_at / banned_reason
--   2) set_member_ban(p_user_id, p_banned, p_reason) - admin-only RPC
--   3) get_admin_members() returns is_banned, so the console can show it
--   4) A ledger guard so a banned member cannot claim daily income, claim the
--      free task, buy a package, redeem gift codes or request a withdrawal.
--      Team commission / invite rewards credited TO them, and admin balance
--      adjustments, are still allowed so banning never breaks other members.

reset role;

alter table public.profiles
  add column if not exists is_banned boolean not null default false;
alter table public.profiles
  add column if not exists banned_at timestamptz;
alter table public.profiles
  add column if not exists banned_reason text;

create index if not exists profiles_is_banned_idx
  on public.profiles (is_banned)
  where is_banned = true;

create or replace function public.set_member_ban(
  p_user_id uuid,
  p_banned boolean,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $ban$
declare
  v_role text;
  v_is_banned boolean;
begin
  if not public.is_admin() then
    raise exception 'Admin access required';
  end if;

  if p_user_id is null then
    raise exception 'Member is required';
  end if;

  if p_user_id = auth.uid() then
    raise exception 'You cannot ban or restore your own account';
  end if;

  select lower(coalesce(role, '')) into v_role
  from public.profiles
  where id = p_user_id;

  if v_role is null then
    raise exception 'Member not found';
  end if;

  if v_role = 'admin' then
    raise exception 'Admin accounts cannot be banned';
  end if;

  update public.profiles
  set
    is_banned = coalesce(p_banned, false),
    banned_at = case when coalesce(p_banned, false) then now() else null end,
    banned_reason = case
      when coalesce(p_banned, false) then nullif(btrim(coalesce(p_reason, '')), '')
      else null
    end
  where id = p_user_id
  returning is_banned into v_is_banned;

  return jsonb_build_object(
    'id', p_user_id,
    'is_banned', coalesce(v_is_banned, false)
  );
end;
$ban$;

revoke all on function public.set_member_ban(uuid, boolean, text) from public;
grant execute on function public.set_member_ban(uuid, boolean, text) to authenticated;

-- A suspended member cannot earn or move money out. Balance adjustments and
-- commission earned from their downline still post normally.
create or replace function public.block_banned_member_activity()
returns trigger
language plpgsql
security definer
set search_path = public
as $guard$
begin
  if lower(coalesce(new.type, '')) not in (
    'daily_income', 'task_reward', 'monthly_salary', 'withdrawal',
    'purchase', 'gift_code'
  ) then
    return new;
  end if;

  if exists (
    select 1
    from public.profiles p
    where p.id = new.user_id
      and coalesce(p.is_banned, false)
  ) then
    raise exception 'This account is suspended';
  end if;

  return new;
end;
$guard$;

drop trigger if exists block_banned_member_activity on public.wallet_ledger;
create trigger block_banned_member_activity
  before insert on public.wallet_ledger
  for each row execute function public.block_banned_member_activity();

-- Member directory, now carrying the ban flag.
drop function if exists public.get_admin_members();

create or replace function public.get_admin_members()
returns jsonb
language plpgsql
security definer
set search_path = public
as $admin$
declare
  v_role text;
begin
  select lower(coalesce(role, '')) into v_role
  from public.profiles
  where id = auth.uid();

  if coalesce(v_role, '') <> 'admin' then
    raise exception 'Admin access required';
  end if;

  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'member_id', p.member_id,
        'phone', p.phone,
        'role', p.role,
        'wallet_balance', p.wallet_balance,
        'created_at', p.created_at,
        'is_banned', coalesce(p.is_banned, false),
        'banned_at', p.banned_at,
        'banned_reason', p.banned_reason
      )
      order by p.created_at desc
    )
    from public.profiles p
    where lower(coalesce(p.role, '')) = 'user'
  ), '[]'::jsonb);
end;
$admin$;

revoke all on function public.get_admin_members() from public;
grant execute on function public.get_admin_members() to authenticated;

-- Realtime: an open tab signs out the moment a member is banned. Profiles RLS
-- only exposes a member's own row, so subscribers still see nothing else.
do $rt$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.profiles;
    exception
      when duplicate_object then null;
      when others then
        raise warning 'Could not add profiles to supabase_realtime: %', sqlerrm;
    end;
  end if;
end
$rt$;

notify pgrst, 'reload schema';
