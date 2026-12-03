-- Cortex 0022 (docs/PHASE2.md §36): a schedule. Every 10 minutes the database calls the google function's `cron` route,
-- which reads everyone's connected inbox (the AI inbox, §33, without Cortex open) and, at 07:30 on weekdays in each
-- person's own time zone, emails them a digest of their day.
-- Run in the Supabase SQL editor once. Nothing to fill in: the schedule's address is saved by the first admin who opens
-- Cortex afterwards (rpc cron_set_url, the app's own Supabase URL), and the call carries a random token made here, which
-- the function checks against the database (rpc cron_check). Safe to re-run, also statement by statement.
--
-- - Why (owner, 2026-12-03): "do all now" (the inbox read overnight, a daily digest).
-- - The digest: your overdue tasks and today's (team boards and your own page, where you are the Owner), and how many
--   inbox suggestions wait for you; none is sent on a day with nothing in it. It is sent from the Gmail of the admin
--   connected for invoices (the SuperAdmin first), to each active person's Cortex email, once a day (private.digest_sent).

begin;

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

create table if not exists private.cron_settings (
  id int primary key default 1 check (id = 1),
  function_url text not null default '',
  token uuid not null default gen_random_uuid(),
  ticked_at timestamptz
);
insert into private.cron_settings (id) values (1) on conflict (id) do nothing;
alter table private.cron_settings enable row level security;
revoke all on private.cron_settings from public, anon, authenticated;

create table if not exists private.digest_sent (
  user_id uuid not null references public.profiles (id) on delete cascade,
  day date not null,
  sent boolean not null default false,
  at timestamptz not null default now(),
  primary key (user_id, day)
);
alter table private.digest_sent enable row level security;
revoke all on private.digest_sent from public, anon, authenticated;

-- An admin's Cortex saves its Supabase address (https://<ref>.supabase.co) for the schedule to call. True when saved.
create or replace function public.cron_set_url(p_url text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  if p_url !~ '^https://[a-z0-9-]+\.supabase\.co$' then
    return false;
  end if;
  update private.cron_settings set function_url = p_url || '/functions/v1/google/cron' where id = 1 and function_url is distinct from p_url || '/functions/v1/google/cron';
  return true;
end;
$$;

-- The function's check (secret key): the call came from this schedule.
create or replace function public.cron_check(p_token uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from private.cron_settings where id = 1 and token = p_token);
$$;

-- Every 10 minutes (pg_cron): call the function, once its address is known.
create or replace function private.cron_tick() returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v private.cron_settings;
begin
  select * into v from private.cron_settings where id = 1;
  if coalesce(v.function_url, '') = '' then
    return;
  end if;
  perform net.http_post(url := v.function_url, body := jsonb_build_object('token', v.token),
    headers := '{"Content-Type": "application/json"}'::jsonb, timeout_milliseconds := 55000);
  update private.cron_settings set ticked_at = now() where id = 1;
end;
$$;

do $$
begin
  perform cron.unschedule('cortex-tick') where exists (select 1 from cron.job where jobname = 'cortex-tick');
  perform cron.schedule('cortex-tick', '*/10 * * * *', 'select private.cron_tick()');
end $$;

-- Who reads their inbox (the function, secret key).
create or replace function public.inbox_people() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('uid', p.id, 'name', p.name, 'email', p.email) order by g.inbox_checked_at nulls first), '[]'::jsonb)
  from private.google_accounts g join public.profiles p on p.id = g.user_id
  where g.inbox and private.has_gmail_read(g.scopes) and p.active;
$$;

-- What the inbox matches senders against (the function, secret key): the team, companies, contacts, open deals.
create or replace function public.cron_context() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'team', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name)) from public.profiles where active), '[]'::jsonb),
    'companies', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'domain', domain)) from public.clients), '[]'::jsonb),
    'contacts', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'email', email, 'companyId', coalesce(client_id::text, '')))
      from public.client_contacts where email <> ''), '[]'::jsonb),
    'deals', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'companyId', coalesce(company_id::text, '')))
      from public.deals where client_id is null and stage not in ('Closed won', 'Closed lost')), '[]'::jsonb));
$$;

-- Whose digest is due (the function, secret key): active people with an email, on a weekday at or after 07:30 their
-- time, not done today; with their overdue and today's open tasks (they own; a due or date value) and waiting
-- suggestions.
create or replace function public.digest_due(p_now timestamptz default now()) returns jsonb
language sql stable security definer set search_path = public as $$
  with people as (
    select p.id, p.name, p.email, (p_now at time zone coalesce(nullif(p.timezone, ''), 'Australia/Sydney')) as local
    from public.profiles p where p.active and p.email <> ''
  ), due as (
    select * from people
    where extract(isodow from local) between 1 and 5 and local::time >= time '07:30'
      and not exists (select 1 from private.digest_sent s where s.user_id = people.id and s.day = people.local::date)
  ), tasks as (
    select d.id as uid, i.name, nullif(coalesce(i.values->>'due', i.values->>'date'), '')::date as day
    from due d join public.items i on not i.done and i.values->'people'->>0 = d.id::text
    where coalesce(i.values->>'due', i.values->>'date', '') ~ '^\d{4}-\d{2}-\d{2}'
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'uid', d.id, 'name', d.name, 'email', d.email, 'day', d.local::date,
    'overdue', coalesce((select jsonb_agg(t.name order by t.day) from tasks t where t.uid = d.id and t.day < d.local::date), '[]'::jsonb),
    'today', coalesce((select jsonb_agg(t.name) from tasks t where t.uid = d.id and t.day = d.local::date), '[]'::jsonb),
    'inbox', (select count(*) from public.inbox_suggestions s where s.user_id = d.id and s.status = 'new'))), '[]'::jsonb)
  from due d;
$$;

-- A digest done for the day (sent, or nothing to send).
create or replace function public.digest_mark(p_user uuid, p_day date, p_sent boolean) returns void
language sql security definer set search_path = public as $$
  insert into private.digest_sent (user_id, day, sent) values (p_user, p_day, p_sent) on conflict (user_id, day) do nothing;
$$;

-- Who sends the digests (the function, secret key): the active admin connected for Gmail sending, the SuperAdmin first.
create or replace function public.digest_sender() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('uid', p.id, 'name', p.name, 'email', p.email)
  from private.google_accounts g join public.profiles p on p.id = g.user_id
  where p.active and p.role in ('superadmin', 'admin') and regexp_split_to_array(g.scopes, '\s+') @> array['https://www.googleapis.com/auth/gmail.send']
  order by (p.role = 'superadmin') desc, g.connected_at limit 1;
$$;

revoke all on function public.cron_set_url(text) from public, anon;
grant execute on function public.cron_set_url(text) to authenticated;
revoke all on function public.cron_check(uuid) from public, anon, authenticated;
revoke all on function private.cron_tick() from public, anon, authenticated;
revoke all on function public.inbox_people() from public, anon, authenticated;
revoke all on function public.cron_context() from public, anon, authenticated;
revoke all on function public.digest_due(timestamptz) from public, anon, authenticated;
revoke all on function public.digest_mark(uuid, date, boolean) from public, anon, authenticated;
revoke all on function public.digest_sender() from public, anon, authenticated;

commit;

select 'Cortex 0022 applied' as done;
