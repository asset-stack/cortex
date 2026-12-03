-- Cortex 0020 (docs/PHASE2.md §33): the AI inbox. Each person may connect their own Gmail (read only); Cortex reads their
-- new mail with Claude and suggests tasks they Accept, edit or Dismiss on their Dashboard.
-- Run in the Supabase SQL editor whenever you like: the app live before it works with it (inbox_suggestions is a
-- `since: '0020_inbox.sql'` table, so the app leaves the inbox out until it exists). Safe to re-run, also statement by
-- statement.
--
-- - Why (owner, 2026-12-03): "read our emails, create tasks if need be". The owner signed off on reading mail bodies
--   for this, in memory only.
-- - What is kept: per suggestion, who wrote (name and address), Claude's one-line summary, the suggested task (name, due,
--   priority, owner, company / contact / deal it matched), the Gmail message and thread ids (for the link back) and
--   when it arrived. Never the subject, body, snippet or attachments. Bodies are read by the google function in memory,
--   sent to Claude, and dropped.
-- - private.google_accounts.inbox: the person opted in (set only by an inbox connect's callback, rpc inbox_share, as
--   calendar_share); inbox_checked_at: how far their mail has been read.
-- - inbox_suggestions: private to its person, admins included (RLS user_id = auth.uid()): they read, change (Accept,
--   Dismiss) and delete their own; the google function adds them (rpc inbox_save, secret key).
-- - inbox_status() (the caller: connected, checked_at) and inbox_stop() (the caller stops: the flag off, their
--   suggestions deleted; a token that only read Gmail for this is removed).

begin;

alter table private.google_accounts add column if not exists inbox boolean not null default false;
alter table private.google_accounts add column if not exists inbox_checked_at timestamptz;

create table if not exists public.inbox_suggestions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  message_id text not null,
  thread_id text not null default '',
  from_name text not null default '',
  from_email text not null default '',
  summary text not null default '',
  task text not null default '',
  due date,
  priority text not null default '' check (priority in ('', 'Urgent', 'High', 'Medium', 'Low')),
  owner_id uuid references public.profiles (id) on delete set null,
  company_id uuid references public.clients (id) on delete set null,
  contact_id uuid references public.client_contacts (id) on delete set null,
  deal_id uuid references public.deals (id) on delete set null,
  status text not null default 'new' check (status in ('new', 'accepted', 'dismissed')),
  item_id text not null default '',
  received_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, message_id)
);
create index if not exists inbox_suggestions_user_idx on public.inbox_suggestions (user_id, status, received_at desc);
alter table public.inbox_suggestions enable row level security;
revoke all on public.inbox_suggestions from anon;

do $$
declare
  p record;
begin
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'inbox_suggestions' loop
    execute format('drop policy %I on public.inbox_suggestions', p.policyname);
  end loop;
end $$;
-- Only its person (admins included): it is their mail. The app saves Accept / Dismiss as an upsert, which Postgres checks
-- as an insert too, so a person may write their own rows (never someone else's); new ones come from the function.
create policy inbox_insert on public.inbox_suggestions for insert to authenticated
  with check (public.is_staff() and user_id = auth.uid());
create policy inbox_select on public.inbox_suggestions for select to authenticated
  using (public.is_staff() and user_id = auth.uid());
create policy inbox_update on public.inbox_suggestions for update to authenticated
  using (public.is_staff() and user_id = auth.uid()) with check (public.is_staff() and user_id = auth.uid());
create policy inbox_delete on public.inbox_suggestions for delete to authenticated
  using (public.is_staff() and user_id = auth.uid());

-- Accept / Dismiss change only the status and the task it became; the rest is what Claude suggested.
create or replace function public.inbox_protect() returns trigger
language plpgsql as $$
begin
  if auth.uid() is not null then
    new.id := old.id; new.user_id := old.user_id; new.message_id := old.message_id; new.thread_id := old.thread_id;
    new.from_name := old.from_name; new.from_email := old.from_email; new.summary := old.summary; new.received_at := old.received_at;
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;
drop trigger if exists inbox_protect on public.inbox_suggestions;
create trigger inbox_protect before update on public.inbox_suggestions for each row execute function public.inbox_protect();

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'inbox_suggestions') then
    alter publication supabase_realtime add table public.inbox_suggestions;
  end if;
exception when undefined_object then null; -- no realtime publication (a bare Postgres)
end $$;

-- The google function's callback only (secret key), after google_save for an inbox connect: the person opts in, if the
-- connection just stored reads Gmail. True when it did.
create or replace function public.inbox_share(p_user uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update private.google_accounts set inbox = true where user_id = p_user and private.has_gmail_read(scopes);
  return found;
end;
$$;

-- The google function's inbox-triage only (secret key): whether the person is in, and how far their mail was read.
create or replace function public.inbox_job(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('on', coalesce(g.inbox, false) and private.has_gmail_read(g.scopes), 'checked_at', g.inbox_checked_at,
    'email', g.email)
  from private.google_accounts g where g.user_id = p_user;
$$;

-- The google function's inbox-triage only (secret key): new suggestions (a message already suggested stays as it is)
-- and how far the mail was read. → how many were added.
create or replace function public.inbox_save(p_user uuid, p_rows jsonb, p_checked timestamptz) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_added int;
begin
  insert into public.inbox_suggestions (user_id, message_id, thread_id, from_name, from_email, summary, task, due, priority,
    owner_id, company_id, contact_id, deal_id, received_at)
  select p_user, r->>'message_id', coalesce(r->>'thread_id', ''), left(coalesce(r->>'from_name', ''), 200),
    lower(left(coalesce(r->>'from_email', ''), 320)), left(coalesce(r->>'summary', ''), 400), left(coalesce(r->>'task', ''), 300),
    case when r->>'due' ~ '^\d{4}-\d{2}-\d{2}$' then (r->>'due')::date end,
    case when r->>'priority' in ('Urgent', 'High', 'Medium', 'Low') then r->>'priority' else '' end,
    (select id from public.profiles where id::text = r->>'owner_id' and active),
    (select id from public.clients where id::text = r->>'company_id'),
    (select id from public.client_contacts where id::text = r->>'contact_id'),
    (select id from public.deals where id::text = r->>'deal_id'),
    nullif(r->>'received_at', '')::timestamptz
  from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) r
  where coalesce(r->>'message_id', '') <> ''
  on conflict (user_id, message_id) do nothing;
  get diagnostics v_added = row_count;
  update private.google_accounts set inbox_checked_at = greatest(coalesce(inbox_checked_at, p_checked), p_checked) where user_id = p_user;
  return v_added;
end;
$$;

-- The caller's inbox: { connected, checked_at }.
create or replace function public.inbox_status() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  return coalesce((select jsonb_build_object('connected', g.inbox and private.has_gmail_read(g.scopes), 'checked_at', g.inbox_checked_at)
    from private.google_accounts g where g.user_id = auth.uid()), jsonb_build_object('connected', false, 'checked_at', null));
end;
$$;

-- Stop: the flag off and the caller's suggestions gone. A connection kept for something else (business, calendar or an
-- outreach mailbox's own) stays; one that only read Gmail for the inbox is removed.
create or replace function public.inbox_stop() returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_other boolean;
begin
  if not public.is_staff() then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  delete from public.inbox_suggestions where user_id = auth.uid();
  select coalesce(g.calendar, false) or regexp_split_to_array(g.scopes, '\s+') @> array['https://www.googleapis.com/auth/gmail.send']
    into v_other from private.google_accounts g where g.user_id = auth.uid() for update;
  if not found then
    return false;
  end if;
  if v_other then
    update private.google_accounts set inbox = false, inbox_checked_at = null where user_id = auth.uid();
  else
    delete from private.google_accounts where user_id = auth.uid();
  end if;
  return true;
end;
$$;

revoke all on function public.inbox_share(uuid) from public, anon, authenticated;
revoke all on function public.inbox_job(uuid) from public, anon, authenticated;
revoke all on function public.inbox_save(uuid, jsonb, timestamptz) from public, anon, authenticated;
revoke all on function public.inbox_status() from public, anon;
revoke all on function public.inbox_stop() from public, anon;
grant execute on function public.inbox_status() to authenticated;
grant execute on function public.inbox_stop() to authenticated;

commit;

select 'Cortex 0020 applied' as done;
