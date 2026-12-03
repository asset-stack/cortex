-- Cortex 0021 (docs/PHASE2.md §35): automation rules, "when this happens, create that task".
-- Run in the Supabase SQL editor whenever you like: the app live before it works with it (automation_rules is a
-- `since: '0021_rules.sql'` table: until it exists Settings → Automations waits and no rule runs). Safe to re-run, also
-- statement by statement.
--
-- - Why (owner, 2026-12-03): "when X then Y" rules, so routine follow-ups make themselves.
-- - Everyone reads the rules (they run inside everyone's own actions, src/lib/rules.js); only admins add, change and
--   delete them. A rule never acts by itself: the store runs it as part of the change that sets it off, as the person
--   making it, so the task it makes passes that board's own policies like any task they add.
-- - trigger: deal_created | deal_stage | task_status | company_lifecycle; match: the stage, status or lifecycle ('' any);
--   source_board: for task_status, only tasks on this board ('' any); board_id: where the task goes; owner: 'record' |
--   'actor' | a profile id; due_in: days (null none).

begin;

create table if not exists public.automation_rules (
  id uuid primary key default gen_random_uuid(),
  name text not null default '',
  trigger text not null default 'deal_stage' check (trigger in ('deal_created', 'deal_stage', 'task_status', 'company_lifecycle')),
  match text not null default '',
  source_board text not null default '',
  board_id text not null default '',
  task text not null default '',
  owner text not null default 'record',
  due_in int check (due_in between 0 and 365),
  priority text not null default '' check (priority in ('', 'Urgent', 'High', 'Medium', 'Low')),
  active boolean not null default true,
  position int not null default 0,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.automation_rules enable row level security;
revoke all on public.automation_rules from anon;

do $$
declare
  p record;
begin
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'automation_rules' loop
    execute format('drop policy %I on public.automation_rules', p.policyname);
  end loop;
end $$;
create policy rules_select on public.automation_rules for select to authenticated using (public.is_staff());
create policy rules_insert on public.automation_rules for insert to authenticated with check (public.is_admin());
create policy rules_update on public.automation_rules for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy rules_delete on public.automation_rules for delete to authenticated using (public.is_admin());

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'automation_rules') then
    alter publication supabase_realtime add table public.automation_rules;
  end if;
exception when undefined_object then null;
end $$;

commit;

select 'Cortex 0021 applied' as done;
