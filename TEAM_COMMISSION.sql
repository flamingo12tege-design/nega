-- Team invite rewards and automatic daily team commission (database-backed)
-- Run this once in the Supabase SQL Editor. Safe to re-run.
--
-- Adds:
--   1) Commission rate settings (editable in public.platform_settings).
--   2) award_team_commission() trigger -> when a downline member claims daily
--      income, every A / B / C inviter is credited instantly. There is no task
--      claim and no VIP gate, whatever the inviter's or recruit's VIP level.
--   3) team_commission_earned() / team_commission_paid() -> reporting only.
--   4) A one-time backfill for claims made before this trigger existed.
--   5) handle_recruitment_bonus() trigger -> pays the inviter a fixed bonus
--      (200 / 500 / 1,000 / 1,500 ETB) once a direct recruit's package is
--      approved. The recruit must have an approved deposit first, so signing up
--      or a free admin activation never pays.
--
-- Every credit names the member it came from, for example:
--   Team commission · CAS-299233 (A-Level 8% of ETB 575)
-- Commission is a percentage of the daily income the downline ACTUALLY
-- claimed, so an inviter is never paid for a day a recruit skipped, and each
-- package keeps contributing for its own claim days.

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

-- Commission ledger support: one credit per source daily-income claim.
alter table public.wallet_ledger
  add column if not exists claim_date date;

-- The old "one team claim per day" index would block automatic per-claim
-- credits, so replace it with a per-source-claim uniqueness guard.
drop index if exists public.wallet_ledger_team_commission_unique;

create unique index if not exists wallet_ledger_team_commission_source
  on public.wallet_ledger (user_id, reference_id)
  where type = 'team_commission' and reference_id is not null;

create unique index if not exists wallet_ledger_recruitment_unique
  on public.wallet_ledger (reference_id)
  where type = 'recruitment_bonus';

-- Fast lookups for commission earned per claimed day.
create index if not exists wallet_ledger_daily_income_idx
  on public.wallet_ledger (user_id, claim_date)
  where type = 'daily_income';

-- The A / B / C downline of any member, each at their closest level.
create or replace function public.team_members_with_level_for(p_user uuid)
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
    where p.id = p_user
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

-- Same list for the caller.
create or replace function public.team_members_with_level()
returns table (downline_id uuid, downline_level integer)
language sql
security definer
stable
set search_path = public
as $tc$
  select * from public.team_members_with_level_for(auth.uid());
$tc$;

-- Commission a member has EARNED from their team's real daily-income claims.
create or replace function public.team_commission_earned_for(p_user uuid, p_day date default null)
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
  from public.team_members_with_level_for(p_user) m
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

-- Earned by the caller.
create or replace function public.team_commission_earned(p_day date default null)
returns numeric
language sql
security definer
stable
set search_path = public
as $tc$
  select public.team_commission_earned_for(auth.uid(), p_day);
$tc$;

-- Commission already credited to a member.
create or replace function public.team_commission_paid_for(p_user uuid)
returns numeric
language sql
security definer
stable
set search_path = public
as $tc$
  select coalesce(sum(amount), 0)
  from public.wallet_ledger
  where user_id = p_user
    and type = 'team_commission'
    and lower(coalesce(status, '')) = 'completed';
$tc$;

create or replace function public.team_commission_paid()
returns numeric
language sql
security definer
stable
set search_path = public
as $tc$
  select public.team_commission_paid_for(auth.uid());
$tc$;

-- Kept for older clients and diagnostics. Automatic credits keep it at 0.
create or replace function public.team_commission_due()
returns numeric
language sql
security definer
stable
set search_path = public
as $tc$
  select greatest(
    round(
      public.team_commission_earned_for(auth.uid())
      - public.team_commission_paid_for(auth.uid()),
      2
    ),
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
  select public.team_commission_earned_for(
    auth.uid(),
    (now() at time zone 'Africa/Addis_Ababa')::date
  );
$tc$;

-- On every real daily-income claim, credit each A / B / C inviter instantly.
create or replace function public.award_team_commission()
returns trigger
language plpgsql
security definer
set search_path = public
as $tc$
declare
  v_caller_code text;
  v_inviter record;
  v_rate numeric;
  v_amount numeric;
  v_level_label text;
begin
  if new.type <> 'daily_income'
     or lower(coalesce(new.status, '')) <> 'completed'
     or coalesce(new.amount, 0) <= 0 then
    return new;
  end if;

  select coalesce(nullif(btrim(p.member_id), ''), 'member')
    into v_caller_code
  from public.profiles p
  where p.id = new.user_id;

  for v_inviter in
    with recursive chain as (
      select inv.id, inv.referral_code, 1 as level
      from public.profiles buyer
      join public.profiles inv
        on upper(btrim(coalesce(buyer.referral_code, ''))) =
           upper(regexp_replace(coalesce(inv.member_id, ''), '[^a-zA-Z0-9]', '', 'g'))
      where buyer.id = new.user_id
        and inv.id <> buyer.id

      union all

      select inv.id, inv.referral_code, c.level + 1
      from chain c
      join public.profiles inv
        on upper(btrim(coalesce(c.referral_code, ''))) =
           upper(regexp_replace(coalesce(inv.member_id, ''), '[^a-zA-Z0-9]', '', 'g'))
      where c.level < 3
        and inv.id <> new.user_id
    )
    select distinct on (id) id, level
    from chain
    order by id, level
  loop
    v_rate := case v_inviter.level
      when 1 then coalesce((select value::numeric from public.platform_settings where key = 'team_commission_level1_percent'), 8)
      when 2 then coalesce((select value::numeric from public.platform_settings where key = 'team_commission_level2_percent'), 3)
      else coalesce((select value::numeric from public.platform_settings where key = 'team_commission_level3_percent'), 1)
    end;
    v_level_label := case v_inviter.level
      when 1 then 'A'
      when 2 then 'B'
      else 'C'
    end;

    v_amount := round(new.amount * v_rate / 100, 2);
    if v_amount <= 0 then
      continue;
    end if;

    insert into public.wallet_ledger (
      user_id, amount, type, status, reference_id, claim_date, description
    ) values (
      v_inviter.id,
      v_amount,
      'team_commission',
      'completed',
      new.id,
      new.claim_date,
      format(
        'Team commission · %s (%s-Level %s%% of ETB %s)',
        coalesce(v_caller_code, 'member'),
        v_level_label,
        trim_scale(v_rate),
        trim_scale(new.amount)
      )
    )
    on conflict do nothing;

    if found then
      update public.profiles
      set wallet_balance = coalesce(wallet_balance, 0) + v_amount
      where id = v_inviter.id;
    end if;
  end loop;

  return new;
end;
$tc$;

drop trigger if exists on_daily_income_award_team on public.wallet_ledger;
create trigger on_daily_income_award_team
  after insert on public.wallet_ledger
  for each row execute function public.award_team_commission();

-- One-time invite reward to the inviter when a direct recruit's package is
-- approved. Fixed amounts by package price:
--   ETB 1,300 -> 200 | 4,200 -> 500 | 12,500 -> 1,000 | 18,000 -> 1,500
-- The recruit must have a real approved deposit: a free/admin activation with
-- no deposit pays nothing, and signup alone never pays.
create or replace function public.handle_recruitment_bonus()
returns trigger
language plpgsql
security definer
set search_path = public
as $rb$
declare
  v_inviter_id uuid;
  v_price numeric;
  v_bonus numeric;
begin
  if lower(coalesce(new.status, '')) not in ('approved', 'completed') then
    return new;
  end if;
  if tg_op = 'UPDATE' and lower(coalesce(old.status, '')) in ('approved', 'completed') then
    return new;
  end if;

  -- Paid only after the recruit actually deposited and the deposit was
  -- approved. Free invites / admin-only activations never pay.
  if not exists (
    select 1
    from public.wallet_ledger d
    where d.user_id = new.user_id
      and lower(coalesce(d.type, '')) in ('recharge', 'deposit')
      and lower(coalesce(d.status, '')) in (
        'completed', 'complete', 'approved', 'success', 'successful',
        'verified', 'confirmed', 'paid'
      )
      and d.amount > 0
  ) then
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

  -- Package price is the bonus base; older rows without an amount fall back.
  v_price := coalesce(
    (select pk.price from public.packages pk where pk.id = new.package_id),
    nullif(new.amount, 0)
  );

  v_bonus := case
    when v_price = 1300 then 200
    when v_price = 4200 then 500
    when v_price = 12500 then 1000
    when v_price = 18000 then 1500
    else 0
  end;

  if v_bonus <= 0 then
    return new;
  end if;

  -- One invite reward per approved purchase.
  if exists (
    select 1
    from public.wallet_ledger l
    where l.user_id = v_inviter_id
      and l.type = 'recruitment_bonus'
      and l.reference_id = new.id
  ) then
    return new;
  end if;

  insert into public.wallet_ledger (
    user_id, amount, type, status, reference_id, description
  ) values (
    v_inviter_id,
    v_bonus,
    'recruitment_bonus',
    'completed',
    new.id,
    format('Invite reward · ETB %s package', trim_scale(v_price))
  );

  update public.profiles
  set wallet_balance = coalesce(wallet_balance, 0) + v_bonus
  where id = v_inviter_id;

  return new;
end;
$rb$;

drop trigger if exists on_purchase_approved on public.purchases;
create trigger on_purchase_approved
  after insert or update of status on public.purchases
  for each row execute function public.handle_recruitment_bonus();

-- The old manual claim is gone: credits are automatic.
create or replace function public.claim_team_commission()
returns numeric
language plpgsql
security definer
set search_path = public
as $tc$
begin
  raise exception 'Team commission is credited automatically';
end;
$tc$;

revoke all on function public.team_members_with_level_for(uuid) from public;
revoke all on function public.team_commission_earned_for(uuid, date) from public;
revoke all on function public.team_commission_paid_for(uuid) from public;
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

-- Backfill: credit commission for claims made before the trigger existed.
-- Safe to re-run — the per-source index stops any double payment, and the
-- amount already paid manually is subtracted first.
do $bf$
declare
  v_inviter record;
  v_claim record;
  v_remaining numeric;
  v_rate numeric;
  v_amount numeric;
  v_level_label text;
begin
  for v_inviter in
    select p.id from public.profiles p
  loop
    v_remaining := greatest(
      round(
        public.team_commission_earned_for(v_inviter.id)
        - public.team_commission_paid_for(v_inviter.id),
        2
      ),
      0
    );
    continue when v_remaining <= 0;

    for v_claim in
      select
        w.id as ledger_id,
        w.amount,
        w.claim_date,
        w.created_at,
        m.member_id,
        d.downline_level
      from public.team_members_with_level_for(v_inviter.id) d
      join public.wallet_ledger w
        on w.user_id = d.downline_id
       and w.type = 'daily_income'
       and lower(coalesce(w.status, '')) = 'completed'
      join public.profiles m on m.id = d.downline_id
      where coalesce(w.amount, 0) > 0
        and not exists (
          select 1
          from public.wallet_ledger t
          where t.user_id = v_inviter.id
            and t.type = 'team_commission'
            and t.reference_id = w.id
        )
      order by w.created_at asc
    loop
      exit when v_remaining <= 0;

      v_rate := case v_claim.downline_level
        when 1 then coalesce((select value::numeric from public.platform_settings where key = 'team_commission_level1_percent'), 8)
        when 2 then coalesce((select value::numeric from public.platform_settings where key = 'team_commission_level2_percent'), 3)
        else coalesce((select value::numeric from public.platform_settings where key = 'team_commission_level3_percent'), 1)
      end;
      v_level_label := case v_claim.downline_level
        when 1 then 'A'
        when 2 then 'B'
        else 'C'
      end;

      v_amount := least(round(v_claim.amount * v_rate / 100, 2), v_remaining);
      if v_amount <= 0 then
        continue;
      end if;

      insert into public.wallet_ledger (
        user_id, amount, type, status, reference_id, claim_date, description
      ) values (
        v_inviter.id,
        v_amount,
        'team_commission',
        'completed',
        v_claim.ledger_id,
        v_claim.claim_date,
        format(
          'Team commission · %s (%s-Level %s%% of ETB %s)',
          coalesce(nullif(btrim(v_claim.member_id), ''), 'member'),
          v_level_label,
          trim_scale(v_rate),
          trim_scale(v_claim.amount)
        )
      )
      on conflict do nothing;

      if found then
        update public.profiles
        set wallet_balance = coalesce(wallet_balance, 0) + v_amount
        where id = v_inviter.id;
        v_remaining := round(v_remaining - v_amount, 2);
      end if;
    end loop;
  end loop;
end
$bf$;

notify pgrst, 'reload schema';
