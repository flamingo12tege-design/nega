-- CAS Monthly Salary Structure (auto-credited, immediately withdrawable)
-- Run this in the Supabase SQL Editor. Safe to re-run.
--
-- Positions and fixed monthly salaries:
--   1 Team Leader            A >= 7,  B+C >= 5,  total = 12    ETB   1,000
--   2 Senior Team Leader     A >= 10, B+C >= 10, total = 20    ETB   2,500
--   3 Reserver Supervisor    total = 50                        ETB   5,000
--   4 Senior Supervisor      total = 120                       ETB  12,000
--   5 Marketing Manager      total = 250                       ETB  30,000
--   6 General Manager        total = 500                       ETB 100,000
--   7 Executive Director     total = 1200                      ETB 200,000
--
-- "Active" means a downline member in the caller's A / B / C chain whose
-- package is currently active (has payout days left), using the same
-- has_active_package() rule as withdrawal eligibility.
--
-- The highest qualified position pays once per calendar month (EAT). There is
-- no Claim button: credit_my_monthly_salary() credits the signed-in member
-- automatically (called by the app), and a daily pg_cron job runs
-- credit_all_monthly_salaries() for everyone else when pg_cron is available.
-- The salary is written to wallet_ledger as type 'monthly_salary' and added to
-- wallet_balance immediately; WITHDRAWAL_ELIGIBILITY.sql counts it as
-- withdrawable income (subject to the normal active-package/deposit gates).
--
-- Prerequisites (already installed by earlier scripts):
--   TEAM_COMMISSION.sql      -> team_members_with_level_for()
--   WITHDRAWAL_ELIGIBILITY.sql -> has_active_package()

reset role;

-- ---------------------------------------------------------------------------
-- Wallet ledger types: make sure monthly_salary is accepted.
-- ---------------------------------------------------------------------------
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
          'registration_bonus', 'task_reward', 'lucky_wheel',
          'monthly_salary', 'gift_code'
        )
      );
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Payout history: one row per member per month (idempotency guard).
-- ---------------------------------------------------------------------------
create table if not exists public.monthly_salary_payouts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  period_month date not null,
  rank_no integer not null,
  position_name text not null,
  direct_active integer not null default 0,
  subordinate_active integer not null default 0,
  total_active integer not null default 0,
  amount numeric not null,
  created_at timestamptz not null default now(),
  unique (user_id, period_month)
);

create index if not exists monthly_salary_payouts_period_idx
  on public.monthly_salary_payouts (period_month desc);

create index if not exists monthly_salary_payouts_user_idx
  on public.monthly_salary_payouts (user_id, period_month desc);

alter table public.monthly_salary_payouts enable row level security;

drop policy if exists "Members read own monthly salary"
  on public.monthly_salary_payouts;
create policy "Members read own monthly salary"
  on public.monthly_salary_payouts
  for select
  to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- One wallet credit per payout row.
create unique index if not exists wallet_ledger_monthly_salary_unique
  on public.wallet_ledger (reference_id)
  where type = 'monthly_salary';

-- ---------------------------------------------------------------------------
-- Active team counts: Level A = direct recruits, B+C = subordinate teams,
-- total = A + B + C. Only members with an active package count.
-- ---------------------------------------------------------------------------
create or replace function public.team_active_counts_for(p_user uuid)
returns table (
  direct_active integer,
  subordinate_active integer,
  total_active integer
)
language sql
stable
security definer
set search_path = public
as $sal$
  with active as (
    select d.downline_level
    from public.team_members_with_level_for(p_user) d
    where public.has_active_package(d.downline_id)
  )
  select
    (count(*) filter (where downline_level = 1))::integer as direct_active,
    (count(*) filter (where downline_level > 1))::integer as subordinate_active,
    count(*)::integer as total_active
  from active;
$sal$;

-- Highest salary position that the active team qualifies for.
create or replace function public.monthly_salary_position(
  p_direct integer,
  p_subordinate integer,
  p_total integer
)
returns table (
  rank_no integer,
  position_name text,
  monthly_salary numeric
)
language sql
immutable
security definer
set search_path = public
as $sal$
  select r.rank_no, r.position_name, r.monthly_salary
  from (
    values
      (7, 'Executive Director', 200000::numeric, 0, 0, 1200),
      (6, 'General Manager', 100000::numeric, 0, 0, 500),
      (5, 'Marketing Manager', 30000::numeric, 0, 0, 250),
      (4, 'Senior Supervisor', 12000::numeric, 0, 0, 120),
      (3, 'Reserver Supervisor', 5000::numeric, 0, 0, 50),
      (2, 'Senior Team Leader', 2500::numeric, 10, 10, 20),
      (1, 'Team Leader', 1000::numeric, 7, 5, 12)
  ) as r(rank_no, position_name, monthly_salary, min_direct, min_sub, min_total)
  where coalesce(p_direct, 0) >= r.min_direct
    and coalesce(p_subordinate, 0) >= r.min_sub
    and coalesce(p_total, 0) >= r.min_total
  order by r.rank_no desc
  limit 1;
$sal$;

-- ---------------------------------------------------------------------------
-- Credit one member for one month (idempotent). Returns the current status
-- plus credited = true only when this call added the salary.
-- ---------------------------------------------------------------------------
create or replace function public.credit_monthly_salary_for(
  p_user uuid,
  p_period date default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $sal$
declare
  v_period date := date_trunc(
    'month',
    coalesce(
      p_period,
      (now() at time zone 'Africa/Addis_Ababa')::date
    )
  )::date;
  v_member_id text;
  v_direct integer := 0;
  v_subordinate integer := 0;
  v_total integer := 0;
  v_rank integer;
  v_position text;
  v_salary numeric := 0;
  v_payout_id uuid;
  v_existing_amount numeric;
  v_existing_position text;
begin
  if p_user is null then
    return jsonb_build_object(
      'credited', false,
      'already_credited', false,
      'period', to_char(v_period, 'YYYY-MM'),
      'rank_no', 0,
      'position_name', null,
      'direct_active', 0,
      'subordinate_active', 0,
      'total_active', 0,
      'amount', 0,
      'credited_amount', 0,
      'credited_position', null
    );
  end if;

  -- Serialise credits for this member.
  select member_id into v_member_id
  from public.profiles
  where id = p_user
  for update;

  if not found then
    return jsonb_build_object(
      'credited', false,
      'already_credited', false,
      'period', to_char(v_period, 'YYYY-MM'),
      'rank_no', 0,
      'position_name', null,
      'direct_active', 0,
      'subordinate_active', 0,
      'total_active', 0,
      'amount', 0,
      'credited_amount', 0,
      'credited_position', null
    );
  end if;

  select
    coalesce(c.direct_active, 0),
    coalesce(c.subordinate_active, 0),
    coalesce(c.total_active, 0)
  into v_direct, v_subordinate, v_total
  from public.team_active_counts_for(p_user) c;

  select r.rank_no, r.position_name, r.monthly_salary
  into v_rank, v_position, v_salary
  from public.monthly_salary_position(
    v_direct, v_subordinate, v_total
  ) r
  limit 1;

  -- Already paid for this month?
  select p.amount, p.position_name
  into v_existing_amount, v_existing_position
  from public.monthly_salary_payouts p
  where p.user_id = p_user
    and p.period_month = v_period;

  if found then
    return jsonb_build_object(
      'credited', false,
      'already_credited', true,
      'period', to_char(v_period, 'YYYY-MM'),
      'rank_no', coalesce(v_rank, 0),
      'position_name', v_position,
      'direct_active', v_direct,
      'subordinate_active', v_subordinate,
      'total_active', v_total,
      'amount', coalesce(v_salary, 0),
      'credited_amount', v_existing_amount,
      'credited_position', v_existing_position
    );
  end if;

  -- Not qualified this month: nothing to credit.
  if v_rank is null or coalesce(v_salary, 0) <= 0 then
    return jsonb_build_object(
      'credited', false,
      'already_credited', false,
      'period', to_char(v_period, 'YYYY-MM'),
      'rank_no', 0,
      'position_name', null,
      'direct_active', v_direct,
      'subordinate_active', v_subordinate,
      'total_active', v_total,
      'amount', 0,
      'credited_amount', 0,
      'credited_position', null
    );
  end if;

  insert into public.monthly_salary_payouts (
    user_id, period_month, rank_no, position_name,
    direct_active, subordinate_active, total_active, amount
  ) values (
    p_user, v_period, v_rank, v_position,
    v_direct, v_subordinate, v_total, v_salary
  )
  on conflict (user_id, period_month) do nothing
  returning id into v_payout_id;

  -- A concurrent call credited this month first.
  if v_payout_id is null then
    select p.amount, p.position_name
    into v_existing_amount, v_existing_position
    from public.monthly_salary_payouts p
    where p.user_id = p_user
      and p.period_month = v_period;

    return jsonb_build_object(
      'credited', false,
      'already_credited', true,
      'period', to_char(v_period, 'YYYY-MM'),
      'rank_no', v_rank,
      'position_name', v_position,
      'direct_active', v_direct,
      'subordinate_active', v_subordinate,
      'total_active', v_total,
      'amount', v_salary,
      'credited_amount', coalesce(v_existing_amount, 0),
      'credited_position', v_existing_position
    );
  end if;

  insert into public.wallet_ledger (
    user_id, amount, type, status, reference_id, claim_date, description
  ) values (
    p_user,
    v_salary,
    'monthly_salary',
    'completed',
    v_payout_id,
    v_period,
    format(
      '%s monthly salary - %s',
      v_position,
      to_char(v_period, 'FMMonth YYYY')
    )
  );

  update public.profiles
  set wallet_balance = coalesce(wallet_balance, 0) + v_salary
  where id = p_user;

  return jsonb_build_object(
    'credited', true,
    'already_credited', false,
    'period', to_char(v_period, 'YYYY-MM'),
    'rank_no', v_rank,
    'position_name', v_position,
    'direct_active', v_direct,
    'subordinate_active', v_subordinate,
    'total_active', v_total,
    'amount', v_salary,
    'credited_amount', v_salary,
    'credited_position', v_position
  );
end;
$sal$;

-- Auto-credit the signed-in member. The app calls this automatically; it is
-- the only salary RPC exposed to members.
create or replace function public.credit_my_monthly_salary()
returns jsonb
language sql
security definer
set search_path = public
as $sal$
  select case
    when auth.uid() is null then jsonb_build_object(
      'credited', false,
      'already_credited', false,
      'period', to_char(
        date_trunc('month', (now() at time zone 'Africa/Addis_Ababa')::date),
        'YYYY-MM'
      ),
      'rank_no', 0,
      'position_name', null,
      'direct_active', 0,
      'subordinate_active', 0,
      'total_active', 0,
      'amount', 0,
      'credited_amount', 0,
      'credited_position', null
    )
    else public.credit_monthly_salary_for(auth.uid())
  end;
$sal$;

-- Credit every qualified member for a month (used by the scheduled job and
-- once at the end of this script). Safe to re-run: each month is paid once.
create or replace function public.credit_all_monthly_salaries(
  p_period date default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $sal$
declare
  v_period date := date_trunc(
    'month',
    coalesce(
      p_period,
      (now() at time zone 'Africa/Addis_Ababa')::date
    )
  )::date;
  v_user record;
  v_result jsonb;
  v_count integer := 0;
  v_total numeric := 0;
begin
  for v_user in select p.id from public.profiles p loop
    begin
      v_result := public.credit_monthly_salary_for(v_user.id, v_period);
      if coalesce((v_result ->> 'credited')::boolean, false) then
        v_count := v_count + 1;
        v_total := v_total + coalesce((v_result ->> 'credited_amount')::numeric, 0);
      end if;
    exception when others then
      raise warning 'Monthly salary skipped for %: %', v_user.id, sqlerrm;
    end;
  end loop;

  return jsonb_build_object(
    'period', to_char(v_period, 'YYYY-MM'),
    'credited_members', v_count,
    'total_amount', v_total
  );
end;
$sal$;

revoke all on function public.team_active_counts_for(uuid) from public;
revoke all on function public.monthly_salary_position(integer, integer, integer) from public;
revoke all on function public.credit_monthly_salary_for(uuid, date) from public;
revoke all on function public.credit_all_monthly_salaries(date) from public;
revoke all on function public.credit_my_monthly_salary() from public;

grant execute on function public.credit_my_monthly_salary() to authenticated;

-- ---------------------------------------------------------------------------
-- Automatic monthly credit: daily job at 00:10 EAT (21:10 UTC). Idempotent,
-- so running daily catches anyone who becomes qualified mid-month and pays
-- each member at most once per month. If pg_cron is unavailable the script
-- keeps working; the app still auto-credits on open via
-- credit_my_monthly_salary().
-- ---------------------------------------------------------------------------
do $$
begin
  begin
    execute 'create extension if not exists pg_cron';
  exception when others then
    raise notice 'pg_cron is not available (%); members are still auto-credited when they open the app.', sqlerrm;
  end;

  begin
    perform cron.unschedule(jobid)
    from cron.job
    where jobname = 'cas-monthly-salary';

    perform cron.schedule(
      'cas-monthly-salary',
      '10 21 * * *',
      'select public.credit_all_monthly_salaries();'
    );
  exception when others then
    raise notice 'Could not schedule the monthly salary job (%); members are still auto-credited when they open the app.', sqlerrm;
  end;
end $$;

notify pgrst, 'reload schema';

-- Pay the current month's salary right away to everyone already qualified.
select public.credit_all_monthly_salaries();
