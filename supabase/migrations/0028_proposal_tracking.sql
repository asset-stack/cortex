-- Cortex 0028 (docs/PHASE2.md §64): when an emailed proposal is opened.
-- Run in the Supabase SQL editor whenever you like: the app is live before it works with it (the new columns are the
-- proposals table's `serverColumns` in src/data/backend/schema.js, read when they exist and never written; until this has
-- run, Email sends the proposal without the tracking image). Safe to re-run, also statement by statement.
--
-- 1. proposals.opened_at (first open), last_opened_at and open_count: set only by proposal_opened() (the google function's
--    `open` route, with the secret key). A person's write never changes them.
-- 2. private.proposal_tracks: one random token per proposal, never readable from the app or the API. Email asks for it
--    (proposal_track_token(), Pipeline edit) and the function puts a 1×1 image with it in the email's HTML. Opening the
--    email loads the image; the function then calls proposal_opened(token). Nothing about the reader is kept (no
--    address, no IP, no device): only when. Opens within 10 minutes of the last one count once (mail apps reload images).

begin;

-- 1. The columns -----------------------------------------------------------------------------------------------------

alter table public.proposals add column if not exists opened_at timestamptz;
alter table public.proposals add column if not exists last_opened_at timestamptz;
alter table public.proposals add column if not exists open_count integer not null default 0;

-- Who made it and when stay as they were (0024), and so do the opens: only proposal_opened() (no signed-in person)
-- changes them.
create or replace function public.protect_proposal() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.opened_at := old.opened_at;
    new.last_opened_at := old.last_opened_at;
    new.open_count := old.open_count;
  end if;
  return new;
end;
$$;

-- A new proposal (a duplicate too) starts unopened.
create or replace function public.proposal_unopened() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    new.opened_at := null;
    new.last_opened_at := null;
    new.open_count := 0;
  end if;
  return new;
end;
$$;
drop trigger if exists proposal_unopened on public.proposals;
create trigger proposal_unopened before insert on public.proposals
  for each row execute function public.proposal_unopened();

-- 2. Tokens ------------------------------------------------------------------------------------------------------------

create schema if not exists private;
create table if not exists private.proposal_tracks (
  proposal_id uuid primary key references public.proposals (id) on delete cascade,
  token uuid not null unique default gen_random_uuid(),
  created_at timestamptz not null default now()
);
revoke all on private.proposal_tracks from public, anon, authenticated;

-- The proposal's token (made the first time), for whoever can edit Pipeline. → the token, or null.
create or replace function public.proposal_track_token(p_proposal uuid) returns uuid
language plpgsql security definer set search_path = public, private as $$
declare
  t uuid;
begin
  if not public.can_edit('pipeline') or not exists (select 1 from public.proposals where id = p_proposal) then
    return null;
  end if;
  insert into private.proposal_tracks (proposal_id) values (p_proposal) on conflict (proposal_id) do nothing;
  select token into t from private.proposal_tracks where proposal_id = p_proposal;
  return t;
end;
$$;
revoke all on function public.proposal_track_token(uuid) from public, anon;
grant execute on function public.proposal_track_token(uuid) to authenticated;

-- An open of the email with this token (the google function only). → 1 when it counted, else 0.
create or replace function public.proposal_opened(p_token uuid) returns integer
language plpgsql security definer set search_path = public, private as $$
declare
  n integer;
begin
  update public.proposals p
     set opened_at = coalesce(p.opened_at, now()), last_opened_at = now(), open_count = p.open_count + 1
    from private.proposal_tracks t
   where t.token = p_token and p.id = t.proposal_id
     and (p.last_opened_at is null or p.last_opened_at < now() - interval '10 minutes');
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function public.proposal_opened(uuid) from public, anon, authenticated;
grant execute on function public.proposal_opened(uuid) to service_role;

commit;

select 'Cortex 0028 applied' as done;
