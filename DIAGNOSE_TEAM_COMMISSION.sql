-- Diagnose team commission for one member (the INVITER).
-- READ-ONLY: this script changes nothing.
--
-- Run TEAM_COMMISSION.sql first. Commission is now credited automatically on
-- every downline daily-income claim, so `commission_due` should normally be 0
-- after the one-time backfill. This script shows where every number came from.
--
-- 1. Change the value below to the inviter you are checking: member ID,
--    phone number, or auth user UUID.
-- 2. Run the whole file in the Supabase SQL Editor.
--
-- It shows the A / B / C downline, every daily-income claim they made, the
-- commission each claim earns, what has already been paid, and what is still
-- owed. Commission is paid on the income a downline member ACTUALLY claimed,
-- so a recruit with no claims earns their inviter nothing.

-- >>> EDIT THIS VALUE <<<
with params as (
  select 'CAS-248114'::text as target
),
target as (
  select
    p.id,
    p.member_id,
    p.phone,
    upper(regexp_replace(coalesce(p.member_id, ''), '[^a-zA-Z0-9]', '', 'g')) as my_code
  from public.profiles p
  cross join params
  where p.member_id = params.target
     or p.id::text = params.target
     or p.phone = params.target
  limit 1
)

-- 1) Inviter found, and their shareable code.
select
  t.member_id,
  t.id as user_id,
  t.phone,
  t.my_code as shareable_code
from target t;

-- 2) A / B / C downline with real claims and the commission they generate.
with recursive params as (
  select 'CAS-248114'::text as target
),
target as (
  select
    p.id,
    upper(regexp_replace(coalesce(p.member_id, ''), '[^a-zA-Z0-9]', '', 'g')) as my_code
  from public.profiles p
  cross join params
  where p.member_id = params.target
     or p.id::text = params.target
     or p.phone = params.target
  limit 1
),
rates as (
  select
    coalesce((select value::numeric from public.platform_settings where key = 'team_commission_level1_percent'), 8) as l1,
    coalesce((select value::numeric from public.platform_settings where key = 'team_commission_level2_percent'), 3) as l2,
    coalesce((select value::numeric from public.platform_settings where key = 'team_commission_level3_percent'), 1) as l3
),
downline as (
  select p.id, p.member_id, 1 as level
  from public.profiles p
  cross join target t
  where t.my_code <> ''
    and p.id <> t.id
    and upper(btrim(coalesce(p.referral_code, ''))) = t.my_code

  union all

  select p.id, p.member_id, d.level + 1
  from public.profiles p
  join downline d
    on upper(btrim(coalesce(p.referral_code, ''))) =
       upper(regexp_replace(coalesce(d.member_id, ''), '[^a-zA-Z0-9]', '', 'g'))
  where d.level < 3 and p.id <> d.id
),
ranked as (
  select distinct on (id) id, level
  from downline
  order by id, level
),
claims as (
  select
    r.id,
    r.level,
    count(w.id) as claim_days,
    coalesce(sum(w.amount), 0) as claimed_total
  from ranked r
  left join public.wallet_ledger w
    on w.user_id = r.id
   and w.type = 'daily_income'
   and lower(coalesce(w.status, '')) = 'completed'
  group by r.id, r.level
)
select
  c.level,
  m.member_id,
  m.phone,
  c.claim_days,
  c.claimed_total,
  case c.level when 1 then rt.l1 when 2 then rt.l2 else rt.l3 end as rate_percent,
  round(c.claimed_total * case c.level when 1 then rt.l1 when 2 then rt.l2 else rt.l3 end / 100, 2)
    as commission_earned,
  coalesce((
    select max(pk.tier)
    from public.purchases pu
    join public.packages pk on pk.id = pu.package_id
    where pu.user_id = c.id
      and lower(coalesce(pu.status, '')) in ('approved', 'completed')
  ), 0) as current_vip,
  coalesce((
    select max((pu.created_at at time zone 'Africa/Addis_Ababa')::date)
    from public.purchases pu
    where pu.user_id = c.id
      and lower(coalesce(pu.status, '')) in ('approved', 'completed')
  ), null) as last_package_approved_on
from claims c
join public.profiles m on m.id = c.id
cross join rates rt
order by c.level, m.member_id;

-- 3) Totals for the inviter: earned, already paid, still owed.
with recursive params as (
  select 'CAS-248114'::text as target
),
target as (
  select
    p.id,
    upper(regexp_replace(coalesce(p.member_id, ''), '[^a-zA-Z0-9]', '', 'g')) as my_code
  from public.profiles p
  cross join params
  where p.member_id = params.target
     or p.id::text = params.target
     or p.phone = params.target
  limit 1
),
rates as (
  select
    coalesce((select value::numeric from public.platform_settings where key = 'team_commission_level1_percent'), 8) as l1,
    coalesce((select value::numeric from public.platform_settings where key = 'team_commission_level2_percent'), 3) as l2,
    coalesce((select value::numeric from public.platform_settings where key = 'team_commission_level3_percent'), 1) as l3
),
downline as (
  select p.id, p.member_id, 1 as level
  from public.profiles p
  cross join target t
  where t.my_code <> ''
    and p.id <> t.id
    and upper(btrim(coalesce(p.referral_code, ''))) = t.my_code

  union all

  select p.id, p.member_id, d.level + 1
  from public.profiles p
  join downline d
    on upper(btrim(coalesce(p.referral_code, ''))) =
       upper(regexp_replace(coalesce(d.member_id, ''), '[^a-zA-Z0-9]', '', 'g'))
  where d.level < 3 and p.id <> d.id
),
ranked as (
  select distinct on (id) id, level
  from downline
  order by id, level
),
earned as (
  select coalesce(round(sum(
    w.amount * case r.level when 1 then rt.l1 when 2 then rt.l2 else rt.l3 end / 100
  ), 2), 0) as total
  from ranked r
  join public.wallet_ledger w
    on w.user_id = r.id
   and w.type = 'daily_income'
   and lower(coalesce(w.status, '')) = 'completed'
  cross join rates rt
),
paid as (
  select coalesce(sum(w.amount), 0) as total
  from public.wallet_ledger w
  cross join target t
  where w.user_id = t.id
    and w.type = 'team_commission'
    and lower(coalesce(w.status, '')) = 'completed'
)
select
  e.total as commission_earned,
  p.total as commission_paid,
  greatest(round(e.total - p.total, 2), 0) as commission_due
from earned e
cross join paid p;

-- 4) Team commission already credited to the inviter.
with params as (
  select 'CAS-248114'::text as target
),
target as (
  select p.id
  from public.profiles p
  cross join params
  where p.member_id = params.target
     or p.id::text = params.target
     or p.phone = params.target
  limit 1
)
select
  w.id,
  w.claim_date,
  w.amount,
  w.status,
  w.description,
  w.created_at
from public.wallet_ledger w
cross join target t
where w.user_id = t.id
  and w.type = 'team_commission'
order by w.created_at desc
limit 30;

-- 5) The most recent daily-income claims in the downline, with the commission
--    each one earns. Use this to trace a specific recruit (e.g. CAS-299233).
with recursive params as (
  select 'CAS-248114'::text as target
),
target as (
  select
    p.id,
    upper(regexp_replace(coalesce(p.member_id, ''), '[^a-zA-Z0-9]', '', 'g')) as my_code
  from public.profiles p
  cross join params
  where p.member_id = params.target
     or p.id::text = params.target
     or p.phone = params.target
  limit 1
),
rates as (
  select
    coalesce((select value::numeric from public.platform_settings where key = 'team_commission_level1_percent'), 8) as l1,
    coalesce((select value::numeric from public.platform_settings where key = 'team_commission_level2_percent'), 3) as l2,
    coalesce((select value::numeric from public.platform_settings where key = 'team_commission_level3_percent'), 1) as l3
),
downline as (
  select p.id, p.member_id, 1 as level
  from public.profiles p
  cross join target t
  where t.my_code <> ''
    and p.id <> t.id
    and upper(btrim(coalesce(p.referral_code, ''))) = t.my_code

  union all

  select p.id, p.member_id, d.level + 1
  from public.profiles p
  join downline d
    on upper(btrim(coalesce(p.referral_code, ''))) =
       upper(regexp_replace(coalesce(d.member_id, ''), '[^a-zA-Z0-9]', '', 'g'))
  where d.level < 3 and p.id <> d.id
),
ranked as (
  select distinct on (id) id, level
  from downline
  order by id, level
)
select
  r.level,
  m.member_id,
  w.claim_date,
  w.amount as daily_income,
  case r.level when 1 then rt.l1 when 2 then rt.l2 else rt.l3 end as rate_percent,
  round(w.amount * case r.level when 1 then rt.l1 when 2 then rt.l2 else rt.l3 end / 100, 2)
    as commission
from ranked r
join public.profiles m on m.id = r.id
join public.wallet_ledger w
  on w.user_id = r.id
 and w.type = 'daily_income'
 and lower(coalesce(w.status, '')) = 'completed'
cross join rates rt
order by w.created_at desc
limit 50;
