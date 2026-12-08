-- Cortex 0030 (docs/PHASE2.md §67): the daily first-email run. Needs 0029. Run in the Supabase SQL editor whenever you
-- like: the app is live before it (outreach_engine is `since` this file in src/data/backend/schema.js). Safe to re-run.
--
-- 1. outreach_engine (one row): on/off, the day's target (200), weekdays only, and who to find in Apollo (locations, industry
--    keywords, job titles, company sizes, people per organisation). Outreach view reads; the SuperAdmin changes it. The run's
--    own numbers (the day, drafts made, credits used, last run and error, Apollo's page per search) are the google
--    function's alone (secret key); a person's write never changes them.
-- 2. Every 5 minutes pg_cron calls the google function's outreach-engine route (the schedule's own token, as 0022's tick).
--    outreach_engine_job() claims a run (one at a time) with everything it needs: the settings, the voice, the drafts
--    mailbox's connection, and the organisation names Cortex already has (to skip before paying for emails).
--    outreach_engine_check() says whether an organisation is blocked (0029's rules), outreach_engine_add() keeps the draft
--    (made by nobody: the run), outreach_engine_finish() adds up the run. Drafts go into Gmail as drafts; never sent.

begin;

create table if not exists public.outreach_engine (
  id int primary key default 1 check (id = 1),
  active boolean not null default false,
  daily_target int not null default 200 check (daily_target between 0 and 1000),
  weekdays_only boolean not null default true,
  locations text[] not null default '{}',
  keywords text[] not null default '{}',
  titles text[] not null default '{"asset manager","maintenance manager","engineering manager","operations manager"}',
  sizes text[] not null default '{}',
  per_org int not null default 2 check (per_org between 1 and 2),
  -- The run's own (the google function's): Sydney's day, drafts made and credits used that day, the last run and its error,
  -- Apollo's next page for each search, and the claim that keeps runs from overlapping.
  day date,
  day_count int not null default 0,
  day_credits int not null default 0,
  last_run timestamptz,
  last_error text not null default '',
  cursor jsonb not null default '{}'::jsonb,
  running_until timestamptz,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);
insert into public.outreach_engine (id) values (1) on conflict (id) do nothing;

create or replace function public.protect_outreach_engine() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    new.id := old.id;
    new.day := old.day;
    new.day_count := old.day_count;
    new.day_credits := old.day_credits;
    new.last_run := old.last_run;
    new.last_error := old.last_error;
    new.cursor := old.cursor;
    new.running_until := old.running_until;
  end if;
  return new;
end;
$$;
drop trigger if exists protect_outreach_engine on public.outreach_engine;
create trigger protect_outreach_engine before update on public.outreach_engine
  for each row execute function public.protect_outreach_engine();

-- The run (secret key only) ------------------------------------------------------------------------------------------

-- Claim a run: null when it's off, a weekend (weekdays only, Sydney), the day's target is met, or another run holds it.
-- A new Sydney day starts the counts again. The claim lasts 4 minutes (finish releases it).
create or replace function public.outreach_engine_job() returns jsonb
language plpgsql security definer set search_path = public, private as $$
declare
  e public.outreach_engine;
  v public.outreach_voice;
  g private.outreach_gmail;
  v_today date := (now() at time zone 'Australia/Sydney')::date;
  v_active boolean;
begin
  select * into e from public.outreach_engine where id = 1 for update;
  if e.id is null or not e.active then return null; end if;
  if e.weekdays_only and extract(isodow from v_today) > 5 then return null; end if;
  if e.running_until is not null and e.running_until > now() then return null; end if;
  if e.day is distinct from v_today then
    update public.outreach_engine set day = v_today, day_count = 0, day_credits = 0 where id = 1;
    e.day_count := 0;
    e.day_credits := 0;
  end if;
  if e.day_count >= e.daily_target then return null; end if;
  update public.outreach_engine set running_until = now() + interval '4 minutes' where id = 1;
  select * into v from public.outreach_voice where id = 1;
  select * into g from private.outreach_gmail where mailbox_id = v.mailbox_id;
  select active into v_active from public.outreach_mailboxes where id = v.mailbox_id;
  return jsonb_build_object(
    'left', e.daily_target - e.day_count, 'per_org', e.per_org, 'cursor', e.cursor,
    'locations', to_jsonb(e.locations), 'keywords', to_jsonb(e.keywords), 'titles', to_jsonb(e.titles), 'sizes', to_jsonb(e.sizes),
    'voice', to_jsonb(v) - 'updated_by' - 'updated_at',
    'mailbox', v.mailbox_id, 'active', coalesce(v_active, false), 'email', coalesce(g.email, ''), 'refresh_token', coalesce(g.refresh_token, ''),
    'client', coalesce(g.client, 'default'), 'compose', private.has_gmail_compose(g.scopes),
    'known', coalesce((select jsonb_agg(distinct n) from (
      select lower(trim(company_name)) as n from public.outreach_drafts where status <> 'dropped' and trim(company_name) <> ''
      union select lower(trim(name)) from public.clients where trim(name) <> ''
    ) k), '[]'::jsonb)
  );
end;
$$;

-- Whether an organisation can get a first email (0029's rules). → [{code, detail}].
create or replace function public.outreach_engine_check(p_domain text, p_emails text[]) returns jsonb
language sql stable security definer set search_path = public, private as $$
  select private.outreach_blocks(p_domain, p_emails, null);
$$;

-- Keep a draft the run made (no author: the run). → its id, or null when the organisation is blocked or already has one.
create or replace function public.outreach_engine_add(p_draft jsonb) returns uuid
language plpgsql security definer set search_path = public, private as $$
declare
  v_id uuid;
  v_domain text := lower(coalesce(p_draft->>'domain', ''));
  v_emails text[] := array(select lower(r->>'email') from jsonb_array_elements(coalesce(p_draft->'recipients', '[]'::jsonb)) r);
begin
  if v_domain = '' or jsonb_array_length(private.outreach_blocks(v_domain, v_emails, null)) > 0 then return null; end if;
  insert into public.outreach_drafts (company_name, domain, recipients, mailbox_id, subject, body, hook, capability, market, status, created_by)
  values (left(coalesce(p_draft->>'company_name', ''), 200), v_domain, coalesce(p_draft->'recipients', '[]'::jsonb),
          nullif(p_draft->>'mailbox_id', '')::uuid, left(coalesce(p_draft->>'subject', ''), 200), left(coalesce(p_draft->>'body', ''), 4000),
          coalesce(p_draft->'hook', '{}'::jsonb), left(coalesce(p_draft->>'capability', ''), 400),
          case when p_draft->>'market' = 'home' then 'home' else 'other' end, 'draft', null)
  on conflict do nothing
  returning id into v_id;
  return v_id;
end;
$$;

-- The run's totals: drafts saved, credits used, Apollo's next pages, and its error ('' when none). Releases the claim.
create or replace function public.outreach_engine_finish(p_count int, p_credits int, p_cursor jsonb, p_error text) returns void
language sql security definer set search_path = public as $$
  update public.outreach_engine
     set day_count = day_count + greatest(coalesce(p_count, 0), 0), day_credits = day_credits + greatest(coalesce(p_credits, 0), 0),
         cursor = case when jsonb_typeof(p_cursor) = 'object' then p_cursor else cursor end,
         last_run = now(), last_error = left(coalesce(p_error, ''), 300), running_until = null
   where id = 1;
$$;

revoke all on function public.outreach_engine_job() from public, anon, authenticated;
revoke all on function public.outreach_engine_check(text, text[]) from public, anon, authenticated;
revoke all on function public.outreach_engine_add(jsonb) from public, anon, authenticated;
revoke all on function public.outreach_engine_finish(int, int, jsonb, text) from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.outreach_engine_job() to service_role;
    grant execute on function public.outreach_engine_check(text, text[]) to service_role;
    grant execute on function public.outreach_engine_add(jsonb) to service_role;
    grant execute on function public.outreach_engine_finish(int, int, jsonb, text) to service_role;
  end if;
end $$;

-- Every 5 minutes: the run (0022's address and token; outreach-engine instead of cron). Nothing until the address is saved.
create or replace function private.outreach_engine_tick() returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v private.cron_settings;
begin
  select * into v from private.cron_settings where id = 1;
  if coalesce(v.function_url, '') = '' or not exists (select 1 from public.outreach_engine where id = 1 and active) then
    return;
  end if;
  perform net.http_post(url := replace(v.function_url, '/google/cron', '/google/outreach-engine'), body := jsonb_build_object('token', v.token),
    headers := '{"Content-Type": "application/json"}'::jsonb, timeout_milliseconds := 150000);
end;
$$;
revoke all on function private.outreach_engine_tick() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then -- pg_cron (0022 enabled it)
    perform cron.unschedule('cortex-outreach') where exists (select 1 from cron.job where jobname = 'cortex-outreach');
    perform cron.schedule('cortex-outreach', '*/5 * * * *', 'select private.outreach_engine_tick()');
  end if;
end $$;

-- RLS, touch(), grants and realtime -----------------------------------------------------------------------------------

alter table public.outreach_engine enable row level security;
drop policy if exists outreach_engine_select on public.outreach_engine;
drop policy if exists outreach_engine_update on public.outreach_engine;
create policy outreach_engine_select on public.outreach_engine for select to authenticated using (public.can_view('outreach'));
create policy outreach_engine_update on public.outreach_engine for update to authenticated
  using (public.is_staff() and public.is_superadmin()) with check (public.is_staff() and public.is_superadmin());
create or replace trigger touch before insert or update on public.outreach_engine for each row execute function public.touch();
revoke all on public.outreach_engine from anon;
grant select, update on public.outreach_engine to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'outreach_engine') then
    alter publication supabase_realtime add table public.outreach_engine;
  end if;
end $$;

commit;

select 'Cortex 0030 applied' as done;
