-- Cortex 0024 (docs/PHASE2.md §46–§48): emails on a deal's timeline, saved list views, proposals.
-- Run in the Supabase SQL editor whenever you like: the release before it works without it (the two tables are
-- `since` tables in src/data/backend/schema.js and the app hides what needs them; without crm_emails() a record just
-- shows no Emails). Safe to re-run, also statement by statement.
--
-- - Why (owner, 2026-12-04): emails with a contact on their deal like HubSpot, list views that stick, and proposals
--   made in Cortex instead of outside it.
-- 1. crm_emails(contact ids): the outreach threads (0010: headers only, never text) with those contacts, for anyone who
--    can see the contact (0018's crm_view_company: Clients view, or Pipeline view for a prospect or a loose contact),
--    so a deal's emails show to whoever sees the deal, not only to Outreach. Read only; nothing new is stored.
-- 2. list_views: each person's own saved views of Contacts, Companies and Deals (filters, sort, columns, search).
--    Private like my_list (0017): only its owner reads or writes a view, admins and the SuperAdmin too.
-- 3. proposals: a deal's proposals (number, title, intro, line items, terms, status draft → sent → accepted / declined).
--    Pipeline access, as deals: view reads, edit writes.

begin;

-- 1. Emails with a CRM contact -------------------------------------------------------------------------------------

create or replace function public.crm_emails(p_contacts uuid[])
returns table (contact_id uuid, mailbox_id uuid, thread_id text, sender text, prospect_email text, subject text,
  first_at timestamptz, last_sent_at timestamptz, sent_count int, reply_at timestamptz, reply_kind text,
  auto_at timestamptz, bounce_at timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id, t.mailbox_id, t.thread_id, t.sender, t.prospect_email, t.subject, t.first_at, t.last_sent_at,
         t.sent_count, t.reply_at, t.reply_kind, t.auto_at, t.bounce_at
  from public.client_contacts c
  join public.outreach_threads t on lower(t.prospect_email) = lower(btrim(c.email))
  where public.is_staff()
    and c.id = any(coalesce(p_contacts, '{}'::uuid[]))
    and btrim(c.email) <> ''
    and public.crm_view_company(c.client_id)
  order by greatest(t.first_at, coalesce(t.last_sent_at, t.first_at), coalesce(t.reply_at, t.first_at)) desc, t.thread_id
  limit 200;
$$;

revoke all on function public.crm_emails(uuid[]) from public, anon;
grant execute on function public.crm_emails(uuid[]) to authenticated;

-- 2. Saved list views ----------------------------------------------------------------------------------------------

create table if not exists public.list_views (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  list text not null check (list in ('contacts', 'companies', 'deals')),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  config jsonb not null default '{}'::jsonb check (jsonb_typeof(config) = 'object' and pg_column_size(config) <= 8000),
  position int not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists list_views_user_idx on public.list_views (user_id, list, position);

create or replace function public.protect_list_view() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    new.user_id := old.user_id;
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_list_view on public.list_views;
create trigger protect_list_view before update on public.list_views
  for each row execute function public.protect_list_view();

alter table public.list_views enable row level security;
revoke all on public.list_views from anon;
grant select, insert, update, delete on public.list_views to authenticated;

do $$
declare
  p record;
begin
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'list_views' loop
    execute format('drop policy %I on public.list_views', p.policyname);
  end loop;
end $$;

create policy list_views_select on public.list_views for select to authenticated
  using (public.is_staff() and user_id = auth.uid());
create policy list_views_insert on public.list_views for insert to authenticated
  with check (public.is_staff() and user_id = auth.uid());
create policy list_views_update on public.list_views for update to authenticated
  using (public.is_staff() and user_id = auth.uid())
  with check (public.is_staff() and user_id = auth.uid());
create policy list_views_delete on public.list_views for delete to authenticated
  using (public.is_staff() and user_id = auth.uid());

-- 3. Proposals -----------------------------------------------------------------------------------------------------

create table if not exists public.proposals (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid references public.deals (id) on delete set null,
  client_id uuid references public.clients (id) on delete set null,
  number text not null default '' check (char_length(number) <= 30),
  title text not null default '' check (char_length(title) <= 200),
  status text not null default 'draft' check (status in ('draft', 'sent', 'accepted', 'declined')),
  issued_on date,
  valid_until date,
  intro text not null default '' check (char_length(intro) <= 4000),
  terms text not null default '' check (char_length(terms) <= 4000),
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array' and pg_column_size(items) <= 32000),
  gst boolean not null default true,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  sent_at timestamptz,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);

create index if not exists proposals_deal_idx on public.proposals (deal_id);

drop trigger if exists touch on public.proposals;
create trigger touch before update on public.proposals for each row execute function public.touch();

-- Who made it and when stay as they were.
create or replace function public.protect_proposal() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_proposal on public.proposals;
create trigger protect_proposal before update on public.proposals
  for each row execute function public.protect_proposal();

alter table public.proposals enable row level security;
revoke all on public.proposals from anon;
grant select, insert, update, delete on public.proposals to authenticated;

do $$
declare
  p record;
begin
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'proposals' loop
    execute format('drop policy %I on public.proposals', p.policyname);
  end loop;
end $$;

create policy proposals_select on public.proposals for select to authenticated using (public.can_view('pipeline'));
create policy proposals_insert on public.proposals for insert to authenticated with check (public.can_edit('pipeline'));
create policy proposals_update on public.proposals for update to authenticated
  using (public.can_edit('pipeline')) with check (public.can_edit('pipeline'));
create policy proposals_delete on public.proposals for delete to authenticated using (public.can_edit('pipeline'));

-- Synced: both tables go out over realtime.
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'list_views') then
    alter publication supabase_realtime add table public.list_views;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'proposals') then
    alter publication supabase_realtime add table public.proposals;
  end if;
end $$;

commit;

select 'Cortex 0024 applied' as done;
