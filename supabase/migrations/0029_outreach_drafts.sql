-- Cortex 0029 (docs/PHASE2.md §66): first emails written by Kimi and saved as Gmail drafts.
-- Run in the Supabase SQL editor whenever you like: the app is live before it (the tables are `since` this file in
-- src/data/backend/schema.js, so First emails stays hidden until it has run). Safe to re-run, also statement by statement.
--
-- 1. outreach_voice (one row): the fixed wording every first email uses word for word (client lines, the "show you" line,
--    the opt-out line, asks, soft closes, sign-off), the capability sentences, extra banned phrases, how old a hook may be,
--    the sender's name and the default mailbox drafts are saved in. Read by Outreach view, changed by the SuperAdmin only
--    (the playbook's "only the operator edits the tone guide").
-- 2. outreach_drafts: each first email (the company, its recipients, subject, body, the researched hook and where it was
--    checked). One per organisation, ever, unless dropped (a unique domain). Outreach edit writes them; only the google
--    function (secret key, outreach_draft_saved) marks one saved in Gmail.
-- 3. outreach_suppress (addresses or domains never emailed, with a reason and an end date) and outreach_aliases (a mail
--    domain that is the same organisation as another): Outreach view reads, edit writes.
-- 4. outreach_check(domain, emails): why an organisation can't get a first email (suppressed, customer, warm, contacted,
--    drafted), one rule set for the app and the google function.
-- 5. The mailbox connect now asks for gmail.compose too (drafts only; Cortex never sends outreach): outreach_draft_mailboxes()
--    says which mailboxes can take drafts, outreach_draft_job() gives the function a mailbox's token, outreach_draft_for_gmail()
--    the draft and its blocks, outreach_draft_saved() records it.

begin;

-- 0. Which scopes write drafts --------------------------------------------------------------------------------------

create or replace function private.has_gmail_compose(p_scopes text) returns boolean
language sql immutable set search_path = public as $$
  select 'https://www.googleapis.com/auth/gmail.compose' = any (regexp_split_to_array(coalesce(p_scopes, ''), '\s+'));
$$;
revoke all on function private.has_gmail_compose(text) from public, anon, authenticated;

-- 1. The voice ------------------------------------------------------------------------------------------------------

create table if not exists public.outreach_voice (
  id int primary key default 1 check (id = 1),
  sender_name text not null default '' check (char_length(sender_name) <= 80),
  mailbox_id uuid references public.outreach_mailboxes (id) on delete set null,
  home_tld text not null default '' check (char_length(home_tld) <= 20),
  client_line text not null default '' check (char_length(client_line) <= 600),
  client_line_other text not null default '' check (char_length(client_line_other) <= 600),
  show_line text not null default 'I''d love the chance to show you how that could work for [company].' check (char_length(show_line) <= 300),
  opt_out text not null default 'If this isn''t for you, just say and I won''t write again.' check (char_length(opt_out) <= 300),
  asks text[] not null default '{"Worth a short chat?"}',
  closes text[] not null default '{}',
  signoff text not null default '' check (char_length(signoff) <= 300),
  capabilities jsonb not null default '[]'::jsonb check (jsonb_typeof(capabilities) = 'array'),
  banned text[] not null default '{}',
  hook_months int not null default 18 check (hook_months between 1 and 36),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);
insert into public.outreach_voice (id) values (1) on conflict (id) do nothing;

-- 2. Drafts -----------------------------------------------------------------------------------------------------------

create table if not exists public.outreach_drafts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.clients (id) on delete set null,
  company_name text not null default '' check (char_length(company_name) <= 200),
  domain text not null default '' check (char_length(domain) <= 200),
  contact_ids uuid[] not null default '{}',
  recipients jsonb not null default '[]'::jsonb check (jsonb_typeof(recipients) = 'array'),
  mailbox_id uuid references public.outreach_mailboxes (id) on delete set null,
  subject text not null default '' check (char_length(subject) <= 200),
  body text not null default '' check (char_length(body) <= 4000),
  hook jsonb not null default '{}'::jsonb check (jsonb_typeof(hook) = 'object'),
  capability text not null default '' check (char_length(capability) <= 400),
  market text not null default 'other' check (market in ('home', 'other')),
  status text not null default 'draft' check (status in ('draft', 'saved', 'sent', 'dropped')),
  gmail_draft_id text not null default '',
  saved_at timestamptz,
  sent_at timestamptz,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);
-- One first email per organisation, ever: a domain has at most one draft that isn't dropped.
create unique index if not exists outreach_drafts_domain_key on public.outreach_drafts (domain) where status <> 'dropped' and domain <> '';

-- A person's write never says it's in Gmail (only outreach_draft_saved, secret key, does), never changes who wrote it
-- or when, and never changes the words of one that is (edit it in Gmail then). Sent and dropped are for people.
create or replace function public.protect_outreach_draft() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_at := now();
    new.gmail_draft_id := '';
    new.saved_at := null;
    if new.status = 'saved' then new.status := 'draft'; end if;
    return new;
  end if;
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  new.gmail_draft_id := old.gmail_draft_id;
  new.saved_at := old.saved_at;
  if new.status = 'saved' and old.status <> 'saved' then new.status := old.status; end if;
  if old.status <> 'draft' then
    new.subject := old.subject;
    new.body := old.body;
    new.recipients := old.recipients;
    new.contact_ids := old.contact_ids;
    new.mailbox_id := old.mailbox_id;
    new.domain := old.domain;
  end if;
  if new.status = 'sent' and old.status <> 'sent' then new.sent_at := now(); end if;
  return new;
end;
$$;
drop trigger if exists protect_outreach_draft on public.outreach_drafts;
create trigger protect_outreach_draft before insert or update on public.outreach_drafts
  for each row execute function public.protect_outreach_draft();

-- 3. Never email, and the same organisation ------------------------------------------------------------------------

create table if not exists public.outreach_suppress (
  id uuid primary key default gen_random_uuid(),
  value text not null unique check (value = lower(value) and (value ~ '^[^@\s]+@[a-z0-9.-]+\.[a-z]{2,}$' or value ~ '^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$')),
  reason text not null default '' check (char_length(reason) <= 200),
  until date,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);

create table if not exists public.outreach_aliases (
  id uuid primary key default gen_random_uuid(),
  alias text not null unique check (alias = lower(alias) and alias ~ '^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$'),
  canonical text not null check (canonical = lower(canonical) and canonical ~ '^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$' and canonical <> alias),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);

-- 4. Can we email this organisation? --------------------------------------------------------------------------------

-- A domain and its organisation's others (aliases either way), lower case, no www.
create or replace function private.outreach_group(p_domains text[]) returns text[]
language sql stable security definer set search_path = public as $$
  with given as (
    select distinct regexp_replace(lower(trim(d)), '^www\.', '') as d from unnest(coalesce(p_domains, '{}')) d where trim(coalesce(d, '')) <> ''
  ), canon as (
    select coalesce((select a.canonical from public.outreach_aliases a where a.alias = g.d), g.d) as c from given g
  )
  select coalesce(array_agg(distinct x), '{}') from (
    select c as x from canon
    union select a.alias from public.outreach_aliases a join canon on a.canonical = canon.c
    union select d from given
  ) s;
$$;
revoke all on function private.outreach_group(text[]) from public, anon, authenticated;

-- Why `p_domain` (with the recipients' `p_emails`) can't get a first email: [{code, detail}], [] when it can.
-- suppressed (an address or domain on the list, until its date), customer (a customer or former customer has the domain),
-- warm (anyone there ever replied), contacted (a first email already went), drafted (another live draft; not p_draft).
-- Free-mail domains never stand for an organisation.
create or replace function private.outreach_blocks(p_domain text, p_emails text[], p_draft uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_emails text[] := array(select lower(trim(e)) from unnest(coalesce(p_emails, '{}')) e where trim(coalesce(e, '')) <> '');
  v_free text := '^(gmail|googlemail|outlook|hotmail|live|yahoo|icloud|me|proton|protonmail|bigpond|optusnet)\.';
  v_group text[];
  v_out jsonb := '[]'::jsonb;
  v_row record;
begin
  v_group := private.outreach_group(array(
    select x from unnest(array_append(array(select split_part(e, '@', 2) from unnest(v_emails) e), lower(coalesce(p_domain, '')))) x
    where x <> '' and x !~ v_free
  ));
  for v_row in
    select s.value, s.reason, s.until from public.outreach_suppress s
     where (s.until is null or s.until >= current_date)
       and (s.value = any (v_emails) or s.value = any (v_group))
  loop
    v_out := v_out || jsonb_build_object('code', 'suppressed', 'detail', v_row.value || coalesce(': ' || nullif(v_row.reason, ''), '')
      || coalesce(' until ' || v_row.until::text, ''));
  end loop;
  if exists (select 1 from public.clients c where c.lifecycle in ('customer', 'former')
               and regexp_replace(lower(c.domain), '^www\.', '') = any (v_group)) then
    v_out := v_out || jsonb_build_object('code', 'customer', 'detail', '');
  end if;
  select min(t.first_at) as first_at, max(t.reply_at) as reply_at into v_row
    from public.outreach_threads t
   where exists (select 1 from unnest(v_group) g
                  where split_part(lower(t.prospect_email), '@', 2) = g or split_part(lower(t.prospect_email), '@', 2) like '%.' || g);
  if v_row.reply_at is not null then
    v_out := v_out || jsonb_build_object('code', 'warm', 'detail', to_char(v_row.reply_at at time zone 'Australia/Sydney', 'YYYY-MM-DD'));
  elsif v_row.first_at is not null then
    v_out := v_out || jsonb_build_object('code', 'contacted', 'detail', to_char(v_row.first_at at time zone 'Australia/Sydney', 'YYYY-MM-DD'));
  end if;
  select d.id, d.status into v_row from public.outreach_drafts d
   where d.status <> 'dropped' and d.domain = any (v_group) and d.id is distinct from p_draft limit 1;
  if v_row.id is not null then
    v_out := v_out || jsonb_build_object('code', 'drafted', 'detail', v_row.status);
  end if;
  return v_out;
end;
$$;
revoke all on function private.outreach_blocks(text, text[], uuid) from public, anon, authenticated;

-- For the app: Outreach view asks.
create or replace function public.outreach_check(p_domain text, p_emails text[] default '{}', p_draft uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.can_view('outreach') then return null; end if;
  return private.outreach_blocks(p_domain, p_emails, p_draft);
end;
$$;
revoke all on function public.outreach_check(text, text[], uuid) from public, anon;
grant execute on function public.outreach_check(text, text[], uuid) to authenticated;

-- 5. Gmail drafts ----------------------------------------------------------------------------------------------------

-- Which mailboxes' connections can write drafts: [{mailbox, email, compose}].
create or replace function public.outreach_draft_mailboxes() returns jsonb
language sql stable security definer set search_path = public, private as $$
  select case when public.can_view('outreach') then coalesce((
    select jsonb_agg(jsonb_build_object('mailbox', g.mailbox_id, 'email', g.email, 'compose', private.has_gmail_compose(g.scopes)))
      from private.outreach_gmail g
  ), '[]'::jsonb) end;
$$;
revoke all on function public.outreach_draft_mailboxes() from public, anon;
grant execute on function public.outreach_draft_mailboxes() to authenticated;

-- The google function (secret key) only: a draft as it will go into Gmail, with what blocks it, the sender's name and the
-- mailbox (the draft's, else the voice's default) with its connection. → null when there's no such draft.
create or replace function public.outreach_draft_for_gmail(p_draft uuid) returns jsonb
language plpgsql stable security definer set search_path = public, private as $$
declare
  d public.outreach_drafts;
  v public.outreach_voice;
  g private.outreach_gmail;
  v_box uuid;
  v_active boolean;
begin
  select * into d from public.outreach_drafts where id = p_draft;
  if d.id is null then return null; end if;
  select * into v from public.outreach_voice where id = 1;
  v_box := coalesce(d.mailbox_id, v.mailbox_id);
  select * into g from private.outreach_gmail where mailbox_id = v_box;
  select active into v_active from public.outreach_mailboxes where id = v_box;
  return jsonb_build_object(
    'id', d.id, 'status', d.status, 'subject', d.subject, 'body', d.body, 'recipients', d.recipients, 'domain', d.domain,
    'sender_name', coalesce(v.sender_name, ''), 'mailbox', v_box, 'active', coalesce(v_active, false),
    'email', coalesce(g.email, ''), 'refresh_token', coalesce(g.refresh_token, ''), 'client', coalesce(g.client, 'default'),
    'compose', private.has_gmail_compose(g.scopes),
    'blocks', private.outreach_blocks(d.domain, array(select lower(r->>'email') from jsonb_array_elements(d.recipients) r), d.id)
  );
end;
$$;

-- The google function only: the draft is in that mailbox's Gmail. → true when it was still a draft here.
create or replace function public.outreach_draft_saved(p_draft uuid, p_gmail text, p_mailbox uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  n int;
begin
  update public.outreach_drafts set status = 'saved', gmail_draft_id = left(coalesce(p_gmail, ''), 200), saved_at = now(), mailbox_id = p_mailbox
   where id = p_draft and status = 'draft';
  get diagnostics n = row_count;
  return n > 0;
end;
$$;
revoke all on function public.outreach_draft_for_gmail(uuid) from public, anon, authenticated;
revoke all on function public.outreach_draft_saved(uuid, text, uuid) from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.outreach_draft_for_gmail(uuid) to service_role;
    grant execute on function public.outreach_draft_saved(uuid, text, uuid) to service_role;
  end if;
end $$;

-- 6. RLS, touch(), grants and realtime -------------------------------------------------------------------------------

alter table public.outreach_voice enable row level security;
alter table public.outreach_drafts enable row level security;
alter table public.outreach_suppress enable row level security;
alter table public.outreach_aliases enable row level security;

drop policy if exists outreach_voice_select on public.outreach_voice;
drop policy if exists outreach_voice_update on public.outreach_voice;
create policy outreach_voice_select on public.outreach_voice for select to authenticated using (public.can_view('outreach'));
create policy outreach_voice_update on public.outreach_voice for update to authenticated
  using (public.is_staff() and public.is_superadmin()) with check (public.is_staff() and public.is_superadmin());

drop policy if exists outreach_drafts_select on public.outreach_drafts;
drop policy if exists outreach_drafts_insert on public.outreach_drafts;
drop policy if exists outreach_drafts_update on public.outreach_drafts;
drop policy if exists outreach_drafts_delete on public.outreach_drafts;
create policy outreach_drafts_select on public.outreach_drafts for select to authenticated using (public.can_view('outreach'));
create policy outreach_drafts_insert on public.outreach_drafts for insert to authenticated with check (public.can_edit('outreach'));
create policy outreach_drafts_update on public.outreach_drafts for update to authenticated
  using (public.can_edit('outreach')) with check (public.can_edit('outreach'));
create policy outreach_drafts_delete on public.outreach_drafts for delete to authenticated using (public.can_edit('outreach') and status = 'draft');

drop policy if exists outreach_suppress_select on public.outreach_suppress;
drop policy if exists outreach_suppress_write on public.outreach_suppress;
create policy outreach_suppress_select on public.outreach_suppress for select to authenticated using (public.can_view('outreach'));
create policy outreach_suppress_write on public.outreach_suppress for all to authenticated
  using (public.can_edit('outreach')) with check (public.can_edit('outreach'));

drop policy if exists outreach_aliases_select on public.outreach_aliases;
drop policy if exists outreach_aliases_write on public.outreach_aliases;
create policy outreach_aliases_select on public.outreach_aliases for select to authenticated using (public.can_view('outreach'));
create policy outreach_aliases_write on public.outreach_aliases for all to authenticated
  using (public.can_edit('outreach')) with check (public.can_edit('outreach'));

create or replace trigger touch before insert or update on public.outreach_voice for each row execute function public.touch();
create or replace trigger touch before insert or update on public.outreach_drafts for each row execute function public.touch();
create or replace trigger touch before insert or update on public.outreach_suppress for each row execute function public.touch();
create or replace trigger touch before insert or update on public.outreach_aliases for each row execute function public.touch();

revoke all on public.outreach_voice, public.outreach_drafts, public.outreach_suppress, public.outreach_aliases from anon;
grant select, update on public.outreach_voice to authenticated;
grant select, insert, update, delete on public.outreach_drafts, public.outreach_suppress, public.outreach_aliases to authenticated;

do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['outreach_voice', 'outreach_drafts', 'outreach_suppress', 'outreach_aliases'] loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;

commit;

select 'Cortex 0029 applied' as done;
