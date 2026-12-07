-- Team invite rewards and daily team commission (database-backed)
-- Run this once in the Supabase SQL Editor. Safe to re-run.
--
-- Adds:
--   1) Commission rate settings (editable in public.platform_settings).
--   2) team_commission_earned() -> commission from the team's REAL claims.
--   3) team_commission_due()    -> unpaid commission (earned minus paid).
--   4) team_commission_today()  -> commission from today's team claims.
--   5) claim_team_commission()  -> credits wallet, once/day, never loses a day.
--   6) handle_recruitment_bonus() trigger -> pays inviter 10% once when a
--      direct recruit's package is approved.
--
-- Commission is a percentage of the daily income the downline ACTUALLY
-- claimed, so an inviter is never paid for a day a recruit skipped. Every
-- package pays out `recycle_duration_days` claim days, so each package keeps
-- contributing for its own claims — a later, bigger package starts a fresh
-- stream immediately. There is no VIP gate: any inviter earns 8% / 3% / 1%.
-- Missed days are not lost: due = earned minus already paid, so anything
-- claimed after today's payout stays owed until the next claim.

reset role;

-- Settings table (already created by SUPABASE_AUTH_SETUP.sql in most projects).
create table if not exists public.platform_settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

alter table public.platform_settings enable row level security;

drop policy if exists "Platform settings are public" on public.platform_settings;
create policy "Platform settings are public"
  on public.platform_settings for select
  to anon, authenticated
  using (true);

drop policy if exists "Admins manage platform settings" on public.platform_settings;
create policy "Admins manage platform settings"
  on public.platform_settings for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Default rates (change these values in Supabase to customise).
insert into public.platform_settings (key, value) values
  ('invite_reward_percent', '10'),
  ('team_commission_level1_percent', '8'),
  ('team_commission_level2_percent', '3'),
  ('team_commission_level3_percent', '1'),
  ('team_commission_duration_days', '45')
on conflict (key) do nothing;

-- One claim per user per day, plus one recruitment bonus per purchase.
alter table public.wallet_ledger
  add column if not exists claim_date date;

create unique index if not exists wallet_ledger_team_commission_unique
  on public.wallet_ledger (user_id, claim_date)
  where type = 'team_commission';

create unique index if not exists wallet_ledger_recruitment_unique
  on public.wallet_ledger (reference_id)
  where type = 'recruitment_bonus';

-- Fast lookups for commission earned per claimed day.
create index if not exists wallet_ledger_daily_income_idx
  on public.wallet_ledger (user_id, claim_date)
  where type = 'daily_income';

-- The caller's A / B / C downline, each member at their closest level.
create or replace function public.team_members_with_level()
returns table (downline_id uuid, downline_level integer)
language sql
security definer
stable
set search_path = public
as $tc$
  with recursive
  me as (
    select
      p.id,
      upper(regexp_replace(coalesce(p.member_id, ''), '[^a-zA-Z0-9]', '', 'g')) as my_code
    from public.profiles p
    where p.id = auth.uid()
  ),
  downline as (
    select p.id, p.member_id, 1 as level
    from public.profiles p
    join me on true
    where me.my_code <> ''
      and p.id <> me.id
      and upper(btrim(coalesce(p.referral_code, ''))) = me.my_code

    union all

    select p.id, p.member_id, d.level + 1
    from public.profiles p
    join downline d
      on upper(btrim(coalesce(p.referral_code, ''))) =
         upper(regexp_replace(coalesce(d.member_id, ''), '[^a-zA-Z0-9]', '', 'g'))
    where d.level < 3 and p.id <> d.id
  )
  select distinct on (id) id, level
  from downline
  order by id, level;
$tc$;

-- Commission the caller has EARNED from their team's real daily-income
-- claims. Each claim day pays once, so nothing is paid for a day a recruit
-- skipped. Pass a date to get one day only; omit it for all time.
create or replace function public.team_commission_earned(p_day date default null)
returns numeric
language sql
security definer
stable
set search_path = public
as $tc$
  with params as (
    select
      coalesce((select value::numeric from public.platform_settings where key = 'team_commission_level1_percent'), 8) as l1,
      coalesce((select value::numeric from public.platform_settings where key = 'team_commission_level2_percent'), 3) as l2,
      coalesce((select value::numeric from public.platform_settings where key = 'team_commission_level3_percent'), 1) as l3
  )
  select coalesce(round(sum(
    w.amount * case m.downline_level
      when 1 then p.l1
      when 2 then p.l2
      else p.l3
    end / 100
  ), 2), 0)
  from public.team_members_with_level() m
  join public.wallet_ledger w
    on w.user_id = m.downline_id
   and w.type = 'daily_income'
   and lower(coalesce(w.status, '')) = 'completed'
  cross join params p
  where p_day is null
     or coalesce(
          w.claim_date,
          (w.created_at at time zone 'Africa/Addis_Ababa')::date
        ) = p_day;
$tc$;

-- Commission already credited to the caller.
create or replace function public.team_commission_paid()
returns numeric
language sql
security definer
stable
set search_path = public
as $tc$
  select coalesce(sum(amount), 0)
  from public.wallet_ledger
  where user_id = auth.uid()
    and type = 'team_commission'
    and lower(coalesce(status, '')) = 'completed';
$tc$;

-- Everything still owed: earned minus already paid. Missed days are kept
-- here, so skipping a claim never loses commission.
create or replace function public.team_commission_due()
returns numeric
language sql
security definer
stable
set search_path = public
as $tc$
  select greatest(
    round(public.team_commission_earned() - public.team_commission_paid(), 2),
    0
  );
$tc$;

-- Commission earned from today's claims, for the Team page.
create or replace function public.team_commission_today()
returns numeric
language sql
security definer
stable
set search_path = public
as $tc$
  select public.team_commission_earned((now() at time zone 'Africa/Addis_Ababa')::date);
$tc$;

-- Claim once per day: pays the full unpaid balance, including earlier days.
create or replace function public.claim_team_commission()
returns numeric
language plpgsql
security definer
set search_path = public
as $tc$
declare
  v_user_id uuid := auth.uid();
  v_today date := (now() at time zone 'Africa/Addis_Ababa')::date;
  v_amount numeric;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  -- Sunday closes team commission for everyone, active packages included.
  if extract(dow from v_today) = 0 then
    raise exception 'No claim on Sunday';
  end if;

  if exists (
    select 1 from public.wallet_ledger
    where user_id = v_user_id and type = 'team_commission' and claim_date = v_today
  ) then
    raise exception 'Already claimed today';
  end if;

  select public.team_commission_due() into v_amount;
  if v_amount is null or v_amount <= 0 then
    raise exception 'No team commission due';
  end if;

  insert into public.wallet_ledger (
    user_id, amount, type, status, claim_date, description
  ) values (
    v_user_id, v_amount, 'team_commission', 'completed', v_today, 'Daily team commission'
  );

  update public.profiles
  set wallet_balance = coalesce(wallet_balance, 0) + v_amount
  where id = v_user_id;

  return v_amount;
end;
$tc$;

-- One-time 10% reward to the inviter when a direct recruit's package is approved.
create or replace function public.handle_recruitment_bonus()
returns trigger
language plpgsql
security definer
set search_path = public
as $rb$
declare
  v_inviter_id uuid;
  v_rate numeric;
  v_bonus numeric;
  v_base numeric;
begin
  if lower(coalesce(new.status, '')) not in ('approved', 'completed') then
    return new;
  end if;
  if tg_op = 'UPDATE' and lower(coalesce(old.status, '')) in ('approved', 'completed') then
    return new;
  end if;

  select p.id into v_inviter_id
  from public.profiles p
  join public.profiles buyer on upper(btrim(coalesce(buyer.referral_code, ''))) =
    upper(regexp_replace(coalesce(p.member_id, ''), '[^a-zA-Z0-9]', '', 'g'))
  where buyer.id = new.user_id
    and p.id <> new.user_id
  limit 1;

  if v_inviter_id is null then
    return new;
  end if;

  v_rate := coalesce((select value::numeric from public.platform_settings where key = 'invite_reward_percent'), 10);
  -- Older rows may not carry an amount, so fall back to the package price.
  v_base := coalesce(
    nullif(new.amount, 0),
    (select pk.price from public.packages pk where pk.id = new.package_id)
  );
  v_bonus := round(coalesce(v_base, 0) * v_rate / 100);
  if v_bonus <= 0 then
    return new;
  end if;

  insert into public.wallet_ledger (
    user_id, amount, type, status, reference_id, description
  ) values (
    v_inviter_id, v_bonus, 'recruitment_bonus', 'completed', new.id, 'Invite reward'
  )
  on conflict do nothing;

  if found then
    update public.profiles
    set wallet_balance = coalesce(wallet_balance, 0) + v_bonus
    where id = v_inviter_id;
  end if;

  return new;
end;
$rb$;

drop trigger if exists on_purchase_approved on public.purchases;
create trigger on_purchase_approved
  after insert or update of status on public.purchases
  for each row execute function public.handle_recruitment_bonus();

revoke all on function public.team_members_with_level() from public;
revoke all on function public.team_commission_earned(date) from public;
revoke all on function public.team_commission_paid() from public;
revoke all on function public.team_commission_due() from public;
revoke all on function public.team_commission_today() from public;
revoke all on function public.claim_team_commission() from public;

grant execute on function public.team_members_with_level() to authenticated;
grant execute on function public.team_commission_earned(date) to authenticated;
grant execute on function public.team_commission_paid() to authenticated;
grant execute on function public.team_commission_due() to authenticated;
grant execute on function public.team_commission_today() to authenticated;
grant execute on function public.claim_team_commission() to authenticated;

notify pgrst, 'reload schema';
