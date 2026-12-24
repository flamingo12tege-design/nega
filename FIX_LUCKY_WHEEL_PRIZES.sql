-- Lucky wheel prize fix (standalone, safe to run on its own)
-- Run this in the Supabase SQL Editor if the wheel still pays old prizes
-- (ETB 10/20/30/40/50) or only lands on Try again / ETB 5.
--
-- Sets the live prizes to: Try again / ETB 5 / 100 / 200 / 500 / 1,000 /
-- 2,000, hard-capped at ETB 2,000 in the backend. Contains ONLY the spin
-- table constraint and spin_lucky_wheel(), so there is nothing earlier in
-- the script that can fail and stop it.

reset role;

-- 1) Allow every prize label the wheel has ever used (incl. ETB 1,000).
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

-- 2) The spin itself: new prizes, rebalanced odds, ETB 2,000 hard cap.
drop function if exists public.spin_lucky_wheel();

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
  v_labels constant text[] := array[
    'Try again', 'ETB 5', 'ETB 100', 'ETB 200', 'ETB 500', 'ETB 1,000', 'ETB 2,000'
  ];
  -- Regular: >=ETB 100 on 30% of spins. VIP-boosted: 44%.
  v_regular_weights constant integer[] := array[36, 34, 12, 8, 5, 3, 2];
  v_vip_weights constant integer[] := array[28, 28, 15, 11, 8, 6, 4];
  v_weights integer[];
  v_draw numeric;
  v_cumulative numeric;
  v_index integer;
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

  v_weights := case
    when v_vip_tier >= v_boost_tier then v_vip_weights
    else v_regular_weights
  end;
  v_draw := random() * 100;
  v_cumulative := 0;
  for v_index in 1 .. array_length(v_labels, 1) loop
    v_cumulative := v_cumulative + v_weights[v_index];
    if v_draw < v_cumulative then
      v_label := v_labels[v_index];
      exit;
    end if;
  end loop;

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

  -- Credit real prizes to the wallet straight away. "Try again" writes none.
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

revoke all on function public.spin_lucky_wheel() from public;
grant execute on function public.spin_lucky_wheel() to authenticated;

notify pgrst, 'reload schema';

-- 3) Proof: paste this result back - it must say the NEW prize set is live.
select
  case
    when src like '%ETB 2,000%' and src like '%ETB 100%'
      then 'NEW prizes (5/100/200/500/1,000/2,000) - LUCKY_WHEEL FIX IS LIVE'
    else 'STILL OLD backend - tell support the script above errored'
  end as live_backend,
  (src like '%array[36, 34, 12, 8, 5, 3, 2]%') as rebalanced_weights_live,
  (src like '%least(greatest(v_amount, 0), 2000)%') as cap_2000_live
from (
  select prosrc as src
  from pg_proc
  where pronamespace = 'public'::regnamespace
    and proname = 'spin_lucky_wheel'
) f;
