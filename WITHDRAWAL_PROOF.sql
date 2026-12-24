-- Withdrawal proof screenshots: upload -> admin review -> +1 lucky spin
-- Run this in the Supabase SQL Editor. Safe to re-run.
--
-- Flow:
--   1) A withdrawal is approved by an admin (money already sent, up to 48h).
--   2) The member uploads ONE screenshot image for that approved withdrawal
--      from the Wallet page / /withdrawal-proof.
--   3) The proof sits in 'pending' - nothing is credited yet.
--   4) An admin reviews it in the member profile and approves or rejects it.
--      Approval grants exactly 1 lucky-wheel spin (counted in
--      lucky_wheel_spins_available()); rejection grants nothing and the
--      member may upload a different image.
--
-- The spin is NOT instant on submit: like the withdrawal itself, the proof
-- is only honoured after an admin sees and approves it.

reset role;

-- ---------------------------------------------------------------------------
-- Private proof storage (same pattern as recharge-proofs)
-- ---------------------------------------------------------------------------
insert into storage.buckets(id, name, public)
values ('withdrawal-proofs', 'withdrawal-proofs', false)
on conflict (id) do nothing;

drop policy if exists "Users upload withdrawal proofs" on storage.objects;
create policy "Users upload withdrawal proofs"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'withdrawal-proofs'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users and admins read withdrawal proofs" on storage.objects;
create policy "Users and admins read withdrawal proofs"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'withdrawal-proofs'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
  );

-- ---------------------------------------------------------------------------
-- One proof per approved withdrawal.
-- ---------------------------------------------------------------------------
create table if not exists public.withdrawal_proofs (
  id uuid primary key default gen_random_uuid(),
  withdrawal_id uuid not null unique
    references public.wallet_ledger (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  image_path text not null,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  spin_granted boolean not null default false,
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Optional words the member adds when uploading (shown with the proof).
alter table public.withdrawal_proofs
  add column if not exists caption text
    check (caption is null or char_length(caption) <= 200);

create index if not exists withdrawal_proofs_user_idx
  on public.withdrawal_proofs (user_id, submitted_at desc);

alter table public.withdrawal_proofs enable row level security;

drop policy if exists "Members read own withdrawal proofs"
  on public.withdrawal_proofs;
create policy "Members read own withdrawal proofs"
  on public.withdrawal_proofs
  for select
  to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- Writes go through the RPCs below only.

-- ---------------------------------------------------------------------------
-- Submit (or, after a rejection, replace) a proof image for an approved
-- withdrawal. The image must already be uploaded to the member's own folder
-- in the withdrawal-proofs bucket.
-- ---------------------------------------------------------------------------
drop function if exists public.submit_withdrawal_proof(uuid, text);
create or replace function public.submit_withdrawal_proof(
  p_withdrawal_id uuid,
  p_image_path text,
  p_caption text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $proof$
declare
  v_user_id uuid := auth.uid();
  v_row public.withdrawal_proofs%rowtype;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  if coalesce(btrim(p_image_path), '') = ''
     or btrim(p_image_path) not like v_user_id::text || '/%' then
    raise exception 'Invalid proof image';
  end if;

  if char_length(btrim(coalesce(p_caption, ''))) > 200 then
    raise exception 'Caption must be 200 characters or less';
  end if;

  if not exists (
    select 1
    from public.wallet_ledger l
    where l.id = p_withdrawal_id
      and l.user_id = v_user_id
      and l.type = 'withdrawal'
      and lower(coalesce(l.status, '')) = 'completed'
  ) then
    raise exception 'Only an approved withdrawal can have a proof';
  end if;

  if not exists (
    select 1
    from storage.objects o
    where o.bucket_id = 'withdrawal-proofs'
      and o.name = btrim(p_image_path)
  ) then
    raise exception 'Proof image was not uploaded';
  end if;

  select * into v_row
  from public.withdrawal_proofs
  where withdrawal_id = p_withdrawal_id
  for update;

  if found then
    if v_row.status = 'approved' then
      raise exception 'This withdrawal already has an approved proof';
    end if;
    if v_row.status = 'pending' then
      raise exception 'Proof already submitted - waiting for admin review';
    end if;

    -- Rejected: the member may upload a corrected image.
    update public.withdrawal_proofs
    set image_path = btrim(p_image_path),
        caption = nullif(btrim(coalesce(p_caption, '')), ''),
        status = 'pending',
        spin_granted = false,
        submitted_at = now(),
        updated_at = now(),
        reviewed_at = null,
        reviewed_by = null
    where id = v_row.id
    returning * into v_row;
  else
    insert into public.withdrawal_proofs (
      withdrawal_id, user_id, image_path, caption, status
    ) values (
      p_withdrawal_id, v_user_id, btrim(p_image_path),
      nullif(btrim(coalesce(p_caption, '')), ''), 'pending'
    )
    returning * into v_row;
  end if;

  return jsonb_build_object(
    'id', v_row.id,
    'withdrawal_id', v_row.withdrawal_id,
    'status', v_row.status,
    'spin_granted', v_row.spin_granted
  );
end;
$proof$;

-- ---------------------------------------------------------------------------
-- Admin review. Approval is what earns the spin - submitting alone never
-- credits anything. Idempotent: approving twice grants one spin total.
-- ---------------------------------------------------------------------------
create or replace function public.review_withdrawal_proof(
  p_proof_id uuid,
  p_approve boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $proof$
declare
  v_row public.withdrawal_proofs%rowtype;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Admin access required';
  end if;

  select * into v_row
  from public.withdrawal_proofs
  where id = p_proof_id
  for update;

  if not found then
    raise exception 'Proof not found';
  end if;

  if v_row.status = 'approved' and p_approve then
    return jsonb_build_object(
      'id', v_row.id,
      'status', 'approved',
      'spin_granted', v_row.spin_granted
    );
  end if;

  if v_row.status = 'approved' and not p_approve then
    raise exception 'An approved proof cannot be rejected';
  end if;

  update public.withdrawal_proofs
  set status = case when p_approve then 'approved' else 'rejected' end,
      spin_granted = p_approve,
      reviewed_at = now(),
      reviewed_by = auth.uid(),
      updated_at = now()
  where id = v_row.id
  returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id,
    'status', v_row.status,
    'spin_granted', v_row.spin_granted
  );
end;
$proof$;

-- ---------------------------------------------------------------------------
-- Lucky wheel spins: approved withdrawal proofs earn +1 spin each.
-- (Kept identical in LUCKY_WHEEL.sql - run WITHDRAWAL_PROOF.sql last, or
-- re-run LUCKY_WHEEL.sql afterwards; both definitions include the bonus.)
-- ---------------------------------------------------------------------------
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

revoke all on function public.submit_withdrawal_proof(uuid, text, text) from public;
revoke all on function public.review_withdrawal_proof(uuid, boolean) from public;
revoke all on function public.lucky_wheel_spins_available() from public;

grant execute on function public.submit_withdrawal_proof(uuid, text, text)
  to authenticated;
grant execute on function public.review_withdrawal_proof(uuid, boolean)
  to authenticated;
grant execute on function public.lucky_wheel_spins_available()
  to authenticated;

-- ---------------------------------------------------------------------------
-- Public gallery: every signed-in customer can see APPROVED proofs.
-- Pending/rejected screenshots stay private (own folder + admins only);
-- an approved image becomes viewable by all authenticated members.
-- ---------------------------------------------------------------------------
drop policy if exists "Approved proofs are viewable by members"
  on storage.objects;
create policy "Approved proofs are viewable by members"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'withdrawal-proofs'
    and exists (
      select 1
      from public.withdrawal_proofs wp
      where wp.image_path = name
        and wp.status = 'approved'
    )
  );

-- Recent approved proofs for the gallery, with the member masked the same
-- way as lucky-wheel winners (CAS-1234). The client turns image_path into a
-- signed URL through the policy above.
create or replace function public.get_approved_withdrawal_proofs()
returns jsonb
language sql
security definer
stable
set search_path = public
as $proof$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', wp.id,
        'member_id', case
          when coalesce(p.member_id, '') = '' then 'CAS member'
          else 'CAS-' || right(p.member_id, 4)
        end,
        'amount', abs(coalesce(l.amount, 0)),
        'date', l.created_at,
        'approved_at', wp.reviewed_at,
        'caption', wp.caption,
        'image_path', wp.image_path
      )
      order by coalesce(wp.reviewed_at, wp.submitted_at) desc
    ),
    '[]'::jsonb
  )
  from (
    select *
    from public.withdrawal_proofs
    where status = 'approved'
    order by coalesce(reviewed_at, submitted_at) desc
    limit 30
  ) wp
  join public.wallet_ledger l on l.id = wp.withdrawal_id
  left join public.profiles p on p.id = wp.user_id;
$proof$;

revoke all on function public.get_approved_withdrawal_proofs() from public;
grant execute on function public.get_approved_withdrawal_proofs()
  to authenticated;

-- ---------------------------------------------------------------------------
-- Comments on approved proofs (text only, signed-in customers).
-- ---------------------------------------------------------------------------
create table if not exists public.withdrawal_proof_comments (
  id uuid primary key default gen_random_uuid(),
  proof_id uuid not null
    references public.withdrawal_proofs (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 500),
  created_at timestamptz not null default now()
);

create index if not exists withdrawal_proof_comments_proof_idx
  on public.withdrawal_proof_comments (proof_id, created_at asc);

alter table public.withdrawal_proof_comments enable row level security;

drop policy if exists "Anyone signed in reads comments on approved proofs"
  on public.withdrawal_proof_comments;
create policy "Anyone signed in reads comments on approved proofs"
  on public.withdrawal_proof_comments
  for select
  to authenticated
  using (
    user_id = auth.uid()
    or public.is_admin()
    or exists (
      select 1
      from public.withdrawal_proofs wp
      where wp.id = proof_id
        and wp.status = 'approved'
    )
  );

drop policy if exists "Members comment on approved proofs"
  on public.withdrawal_proof_comments;
create policy "Members comment on approved proofs"
  on public.withdrawal_proof_comments
  for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1
      from public.withdrawal_proofs wp
      where wp.id = proof_id
        and wp.status = 'approved'
    )
  );

drop policy if exists "Members delete own proof comments"
  on public.withdrawal_proof_comments;
create policy "Members delete own proof comments"
  on public.withdrawal_proof_comments
  for delete
  to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- Add a comment. Only approved proofs can be commented on.
create or replace function public.add_withdrawal_proof_comment(
  p_proof_id uuid,
  p_body text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $proof$
declare
  v_body text := btrim(coalesce(p_body, ''));
  v_member text;
  v_row public.withdrawal_proof_comments%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if char_length(v_body) < 1 or char_length(v_body) > 500 then
    raise exception 'Comment must be between 1 and 500 characters';
  end if;

  if not exists (
    select 1
    from public.withdrawal_proofs wp
    where wp.id = p_proof_id
      and wp.status = 'approved'
  ) then
    raise exception 'Comments are only open on approved payment proofs';
  end if;

  select p.member_id into v_member
  from public.profiles p
  where p.id = auth.uid();

  insert into public.withdrawal_proof_comments (proof_id, user_id, body)
  values (p_proof_id, auth.uid(), v_body)
  returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id,
    'member_id', case
      when coalesce(v_member, '') = '' then 'CAS member'
      else 'CAS-' || right(v_member, 4)
    end,
    'body', v_row.body,
    'created_at', v_row.created_at,
    'is_own', true
  );
end;
$proof$;

-- List comments for one proof (member masked like the winners list).
create or replace function public.get_withdrawal_proof_comments(
  p_proof_id uuid
)
returns jsonb
language sql
security definer
stable
set search_path = public
as $proof$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', c.id,
        'member_id', case
          when coalesce(p.member_id, '') = '' then 'CAS member'
          else 'CAS-' || right(p.member_id, 4)
        end,
        'body', c.body,
        'created_at', c.created_at,
        'is_own', c.user_id = auth.uid()
      )
      order by c.created_at asc
    ),
    '[]'::jsonb
  )
  from (
    select *
    from public.withdrawal_proof_comments
    where proof_id = p_proof_id
    order by created_at asc
    limit 100
  ) c
  join public.withdrawal_proofs wp
    on wp.id = c.proof_id
    and (
      wp.status = 'approved'
      or wp.user_id = auth.uid()
      or public.is_admin()
    )
  left join public.profiles p on p.id = c.user_id;
$proof$;

-- Delete your own comment.
create or replace function public.delete_withdrawal_proof_comment(
  p_comment_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public
as $proof$
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  delete from public.withdrawal_proof_comments
  where id = p_comment_id
    and (user_id = auth.uid() or public.is_admin());

  if not found then
    raise exception 'Comment not found';
  end if;

  return true;
end;
$proof$;

-- Paginated gallery for /proofs (scroll down to load more).
create or replace function public.get_approved_withdrawal_proofs_page(
  p_limit integer default 12,
  p_offset integer default 0
)
returns jsonb
language sql
security definer
stable
set search_path = public
as $proof$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', wp.id,
        'member_id', case
          when coalesce(p.member_id, '') = '' then 'CAS member'
          else 'CAS-' || right(p.member_id, 4)
        end,
        'amount', abs(coalesce(l.amount, 0)),
        'date', l.created_at,
        'approved_at', wp.reviewed_at,
        'caption', wp.caption,
        'image_path', wp.image_path,
        'comment_count', (
          select count(*)
          from public.withdrawal_proof_comments c
          where c.proof_id = wp.id
        )
      )
      order by coalesce(wp.reviewed_at, wp.submitted_at) desc
    ),
    '[]'::jsonb
  )
  from (
    select *
    from public.withdrawal_proofs
    where status = 'approved'
    order by coalesce(reviewed_at, submitted_at) desc
    limit greatest(1, least(coalesce(p_limit, 12), 50))
    offset greatest(0, coalesce(p_offset, 0))
  ) wp
  join public.wallet_ledger l on l.id = wp.withdrawal_id
  left join public.profiles p on p.id = wp.user_id;
$proof$;

revoke all on function public.add_withdrawal_proof_comment(uuid, text) from public;
revoke all on function public.get_withdrawal_proof_comments(uuid) from public;
revoke all on function public.delete_withdrawal_proof_comment(uuid) from public;
revoke all on function public.get_approved_withdrawal_proofs_page(integer, integer) from public;

grant execute on function public.add_withdrawal_proof_comment(uuid, text)
  to authenticated;
grant execute on function public.get_withdrawal_proof_comments(uuid)
  to authenticated;
grant execute on function public.delete_withdrawal_proof_comment(uuid)
  to authenticated;
grant execute on function public.get_approved_withdrawal_proofs_page(integer, integer)
  to authenticated;

-- View-only for customers: the comment RPCs above stay in the database for
-- history but are no longer callable - the only words on a proof are the
-- uploader's optional caption.
revoke all on function public.add_withdrawal_proof_comment(uuid, text) from public;
revoke all on function public.get_withdrawal_proof_comments(uuid) from public;
revoke all on function public.delete_withdrawal_proof_comment(uuid) from public;
revoke execute on function public.add_withdrawal_proof_comment(uuid, text) from authenticated;
revoke execute on function public.get_withdrawal_proof_comments(uuid) from authenticated;
revoke execute on function public.delete_withdrawal_proof_comment(uuid) from authenticated;

notify pgrst, 'reload schema';
