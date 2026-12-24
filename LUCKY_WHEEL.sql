-- Lucky wheel: record spins and show recent winners
-- Run this in the Supabase SQL Editor. Safe to re-run.
--
-- The server picks the prize with weighted odds, so the client cannot choose
-- ETB 5 every time. Spin eligibility is checked inside the secure functions.
--
-- Wheel prizes: Try again / ETB 5 / 100 / 200 / 500 / 1,000 / 2,000.
-- EVERY win is capped at ETB 2,000 in the backend. Weighting favors
-- ETB 5 and Try again. Historic spins keep their original labels/amounts.

reset role;

create table if not exists public.lucky_wheel_spins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  prize_label text not null,
  amount numeric not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists lucky_wheel_spins_created_at_idx
  on public.lucky_wheel_spins (created_at desc);

create index if not exists lucky_wheel_spins_user_id_idx
  on public.lucky_wheel_spins (user_id);

-- Make sure wallet_ledger accepts the lucky_wheel type (older installs may
-- still have a type allow-list that predates it). Any plain allow-list CHECK
-- on wallet_ledger.type is replaced by the full list of known ledger types.
do $$
declare
  c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.wallet_ledger'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ~* '^CHECK \(*type\)*(::text)?\)* (= ANY|IN)'
  loop
    execute format(
      'alter table public.wallet_ledger drop constraint %I', c.conname
    );
  end loop;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.wallet_ledger'::regclass
      and conname = 'wallet_ledger_type_allowed'
  ) then
    alter table public.wallet_ledger
      add constraint wallet_ledger_type_allowed check (
        type in (
          'recharge', 'deposit', 'withdrawal', 'purchase', 'adjustment',
          'daily_income', 'team_commission', 'referral_bonus',
          'recruitment_bonus', 'commission', 'pay_income',
          'registration_bonus', 'task_reward', 'lucky_wheel', 'monthly_salary', 'gift_code'
        )
      );
  end if;
end $$;

alter table public.lucky_wheel_spins enable row level security;

-- Winners are public; writes go through the recording RPC only.
drop policy if exists "Wheel winners are public" on public.lucky_wheel_spins;
create policy "Wheel winners are public"
  on public.lucky_wheel_spins for select
  to anon, authenticated
  using (true);

-- VIP tier that unlocks the ETB 2,000 prize. Locked packages always unlock it.
-- VIP2+ get the better odds at ETB 20-50. Jackpot chance is a percentage.
insert into public.platform_settings (key, value) values
  ('lucky_wheel_jackpot_min_vip_tier', '5'),
  ('lucky_wheel_boost_min_vip_tier', '2'),
  ('lucky_wheel_jackpot_chance_percent', '1')
on conflict (key) do nothing;

-- Repair historic labels and spoofed amounts before adding the guard.
-- Unknown labels become "Try again" so they satisfy the strict constraint.
update public.lucky_wheel_spins
set prize_label = case btrim(prize_label)
      when 'ETB 1' then 'ETB 1'
      when 'ETB 2' then 'ETB 2'
      when 'ETB 3' then 'ETB 3'
      when 'ETB 4' then 'ETB 4'
      when 'ETB 5' then 'ETB 5'
      when 'ETB 10' then 'ETB 10'
      when 'ETB 20' then 'ETB 20'
      when 'ETB 30' then 'ETB 30'
      when 'ETB 40' then 'ETB 40'
      when 'ETB 50' then 'ETB 50'
      when 'ETB 100' then 'ETB 100'
      when 'ETB 200' then 'ETB 200'
      when 'ETB 500' then 'ETB 500'
      when 'ETB 1,000' then 'ETB 1,000'
      when 'ETB 2,000' then 'ETB 2,000'
      when 'ETB 80' then 'ETB 80'
      when 'ETB 150' then 'ETB 150'
      when 'ETB 300' then 'ETB 300'
      else 'Try again'
    end,
    amount = case btrim(prize_label)
      when 'ETB 1' then 1
      when 'ETB 2' then 2
      when 'ETB 3' then 3
      when 'ETB 4' then 4
      when 'ETB 5' then 5
      when 'ETB 10' then 10
      when 'ETB 20' then 20
      when 'ETB 30' then 30
      when 'ETB 40' then 40
      when 'ETB 50' then 50
      when 'ETB 100' then 100
      when 'ETB 200' then 200
      when 'ETB 500' then 500
      when 'ETB 1,000' then 1000
      when 'ETB 2,000' then 2000
      when 'ETB 80' then 80
      when 'ETB 150' then 150
      when 'ETB 300' then 300
      else 0
    end;

alter table public.lucky_wheel_spins
  drop constraint if exists lucky_wheel_spins_amount_label_check;
alter table public.lucky_wheel_spins
  add constraint lucky_wheel_spins_amount_label_check
  check (
    (btrim(prize_label) = 'Try again' and amount = 0)
    or (
      btrim(prize_label) in (
        'ETB 1', 'ETB 2', 'ETB 3', 'ETB 4', 'ETB 5',
        'ETB 10', 'ETB 20', 'ETB 30', 'ETB 40', 'ETB 50',
        'ETB 100', 'ETB 200', 'ETB 500', 'ETB 1,000', 'ETB 2,000',
        'ETB 80', 'ETB 150', 'ETB 300'
      )
      and amount = case btrim(prize_label)
        when 'ETB 1' then 1
        when 'ETB 2' then 2
        when 'ETB 3' then 3
        when 'ETB 4' then 4
        when 'ETB 5' then 5
        when 'ETB 10' then 10
        when 'ETB 20' then 20
        when 'ETB 30' then 30
        when 'ETB 40' then 40
        when 'ETB 50' then 50
        when 'ETB 100' then 100
        when 'ETB 200' then 200
        when 'ETB 500' then 500
        when 'ETB 1,000' then 1000
        when 'ETB 2,000' then 2000
        when 'ETB 80' then 80
        when 'ETB 150' then 150
        when 'ETB 300' then 300
        else 0
      end
    )
  );

-- The ETB 2,000 prize is only available to members who hold an approved
-- locked package or a package at/above the configured upper VIP tier.
drop function if exists public.lucky_wheel_jackpot_unlocked();
create or replace function public.lucky_wheel_jackpot_unlocked()
returns boolean
language sql
security definer
stable
set search_path = public
as $wheel$
  select exists (
    select 1
    from public.purchases pu
    join public.packages pk on pk.id = pu.package_id
    where pu.user_id = auth.uid()
      and lower(coalesce(pu.status, '')) in ('approved', 'completed')
      and (
        coalesce(pk.locked, false)
        or coalesce(pk.tier, 0) >= coalesce((
          select case when value ~ '^[0-9]+$' then value::integer end
          from public.platform_settings
          where key = 'lucky_wheel_jackpot_min_vip_tier'
        ), 5)
      )
  );
$wheel$;

-- Spin availability:
--   +1 for the caller's first approved package
--   +1 for each direct recruit with at least one approved package
--   +1 for each admin-approved withdrawal proof (WITHDRAWAL_PROOF.sql -
--      run that script after this one; both define the same function)
-- Every recorded spin (including "Try again") consumes one spin.
drop function if exists public.lucky_wheel_spins_available();
create or replace function public.lucky_wheel_spins_available()
returns integer
language sql
security definer
stable
set search_path = public
as $wheel$
  with me as (
    select
      p.id,
      upper(regexp_replace(coalesce(p.member_id, ''), '[^a-zA-Z0-9]', '', 'g')) as code
    from public.profiles p
    where p.id = auth.uid()
  ),
  earned as (
    select
      case when exists (
        select 1
        from public.purchases pu
        where pu.user_id = me.id
          and lower(coalesce(pu.status, '')) in ('approved', 'completed')
      ) then 1 else 0 end
      + (
        select count(distinct friend.id)
        from public.profiles friend
        join me on me.code <> ''
          and upper(regexp_replace(coalesce(friend.referral_code, ''), '[^a-zA-Z0-9]', '', 'g')) = me.code
        where friend.id <> me.id
          and exists (
            select 1
            from public.purchases pu
            where pu.user_id = friend.id
              and lower(coalesce(pu.status, '')) in ('approved', 'completed')
          )
      )
      -- +1 spin per admin-approved withdrawal proof screenshot.
      + (
        select count(*)
        from public.withdrawal_proofs wp
        where wp.user_id = me.id
          and wp.status = 'approved'
      ) as total
    from me
  )
  select greatest(
    coalesce((select total from earned), 0)
      - (select count(*)::integer from public.lucky_wheel_spins where user_id = auth.uid()),
    0
  );
$wheel$;

-- Drop the old version that trusted a client-supplied amount.
drop function if exists public.record_lucky_wheel_win(text, numeric);
drop function if exists public.spin_lucky_wheel();

-- The server picks the prize with weighted odds, so the client cannot choose
-- the ETB 2,000 slice every time. Every win is hard-capped at ETB 2,000.
create or replace function public.spin_lucky_wheel()
returns jsonb
language plpgsql
security definer
set search_path = public
as $wheel$
declare
  v_user_id uuid := auth.uid();
  v_profile_id uuid;
  v_vip_tier integer := coalesce((
    select max(pk.tier)
    from public.purchases pu
    join public.packages pk on pk.id = pu.package_id
    where pu.user_id = v_user_id
      and lower(coalesce(pu.status, '')) in ('approved', 'completed')
  ), 0);
  v_boost_tier integer := coalesce((
    select case when value ~ '^[0-9]+$' then value::integer end
    from public.platform_settings
    where key = 'lucky_wheel_boost_min_vip_tier'
  ), 2);
  v_draw numeric;
  v_label text := 'Try again';
  v_amount numeric := 0;
  v_id uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  perform pg_advisory_xact_lock(hashtext(v_user_id::text));
  select id into v_profile_id from public.profiles where id = v_user_id for update;

  if public.lucky_wheel_spins_available() <= 0 then
    raise exception 'No spins available. Activate your package or invite a friend who activates theirs to earn one.';
  end if;

  -- Explicit cumulative thresholds, no array indexing:
  -- regular  Try again <36, ETB 5 <70, 100 <82, 200 <90, 500 <95, 1,000 <98
  -- VIP      Try again <28, ETB 5 <56, 100 <71, 200 <82, 500 <90, 1,000 <96
  v_draw := random() * 100;
  v_label := case
    when v_vip_tier >= v_boost_tier then case
      when v_draw < 28 then 'Try again'
      when v_draw < 56 then 'ETB 5'
      when v_draw < 71 then 'ETB 100'
      when v_draw < 82 then 'ETB 200'
      when v_draw < 90 then 'ETB 500'
      when v_draw < 96 then 'ETB 1,000'
      else 'ETB 2,000'
    end
    else case
      when v_draw < 36 then 'Try again'
      when v_draw < 70 then 'ETB 5'
      when v_draw < 82 then 'ETB 100'
      when v_draw < 90 then 'ETB 200'
      when v_draw < 95 then 'ETB 500'
      when v_draw < 98 then 'ETB 1,000'
      else 'ETB 2,000'
    end
  end;

  v_amount := case v_label
    when 'ETB 5' then 5
    when 'ETB 100' then 100
    when 'ETB 200' then 200
    when 'ETB 500' then 500
    when 'ETB 1,000' then 1000
    when 'ETB 2,000' then 2000
    else 0
  end;

  -- Hard backend cap: no spin can ever pay more than ETB 2,000.
  v_amount := least(greatest(v_amount, 0), 2000);

  insert into public.lucky_wheel_spins (user_id, prize_label, amount)
  values (v_user_id, v_label, v_amount)
  returning id into v_id;

  -- Credit real prizes to the wallet straight away. Lucky wheel wins are
  -- withdrawable once the member has an active package (see
  -- WITHDRAWAL_ELIGIBILITY.sql). "Try again" (0) writes no ledger row.
  if v_amount > 0 then
    insert into public.wallet_ledger (
      user_id, amount, type, reference_id, status, description
    ) values (
      v_user_id, v_amount, 'lucky_wheel', v_id, 'completed',
      format('Lucky wheel prize - %s', v_label)
    );

    update public.profiles
    set wallet_balance = coalesce(wallet_balance, 0) + v_amount
    where id = v_user_id;
  end if;

  return jsonb_build_object(
    'id', v_id,
    'prize_label', v_label,
    'amount', v_amount
  );
end;
$wheel$;

-- Older clients keep working, but the label they submit is ignored so it can
-- no longer force a prize.
create or replace function public.record_lucky_wheel_win(p_prize_label text)
returns uuid
language sql
security definer
set search_path = public
as $wheel$
  select (public.spin_lucky_wheel() ->> 'id')::uuid;
$wheel$;

-- Public list of recent real wins (excludes "Try again").
create or replace function public.get_lucky_wheel_winners()
returns jsonb
language sql
security definer
stable
set search_path = public
as $wheel$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', w.id,
        'member_id', case
          when coalesce(p.member_id, '') = '' then 'CAS member'
          else 'CAS-' || right(p.member_id, 4)
        end,
        'prize', w.prize_label,
        'amount', w.amount,
        'created_at', w.created_at
      )
      order by w.created_at desc
    ),
    '[]'::jsonb
  )
  from (
    select s.id, s.prize_label, s.amount, s.created_at, s.user_id
    from public.lucky_wheel_spins s
    where s.amount > 0
    order by s.created_at desc
    limit 30
  ) w
  left join public.profiles p on p.id = w.user_id;
$wheel$;

revoke all on function public.spin_lucky_wheel() from public;
revoke all on function public.record_lucky_wheel_win(text) from public;
revoke all on function public.lucky_wheel_spins_available() from public;
revoke all on function public.lucky_wheel_jackpot_unlocked() from public;
revoke all on function public.get_lucky_wheel_winners() from public;
grant execute on function public.spin_lucky_wheel() to authenticated;
grant execute on function public.record_lucky_wheel_win(text) to authenticated;
grant execute on function public.lucky_wheel_spins_available() to authenticated;
grant execute on function public.lucky_wheel_jackpot_unlocked() to authenticated;
grant execute on function public.get_lucky_wheel_winners() to anon, authenticated;

-- One-time backfill: older spins were recorded without a wallet credit. Pay
-- every positive spin that has no matching lucky_wheel ledger row. Safe to
-- re-run: rows already credited are skipped by the NOT EXISTS check.
reset role;

with inserted as (
  insert into public.wallet_ledger (
    user_id, amount, type, reference_id, status, description
  )
  select
    s.user_id,
    s.amount,
    'lucky_wheel',
    s.id,
    'completed',
    format('Lucky wheel prize - %s', s.prize_label)
  from public.lucky_wheel_spins s
  where s.amount > 0
    and not exists (
      select 1
      from public.wallet_ledger l
      where l.type = 'lucky_wheel'
        and l.reference_id = s.id
    )
  returning user_id, amount
),
credited as (
  select user_id, sum(amount) as total
  from inserted
  group by user_id
)
update public.profiles p
set wallet_balance = coalesce(p.wallet_balance, 0) + c.total
from credited c
where p.id = c.user_id;

notify pgrst, 'reload schema';
