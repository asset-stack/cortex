-- Cortex 0025 (docs/PHASE2.md §51): task templates, a named set of tasks added in one go (demo prep, onboarding, a
-- design update). Run in the Supabase SQL editor whenever you like: the app is live before it works with it
-- (task_templates is a `since: '0025_task_templates.sql'` table: until it exists Settings → Templates waits and
-- From template is hidden). Safe to re-run, also statement by statement.
--
-- - Why (docs/PHASE2.md §17 and §18, "Later, not built": templates).
-- - Everyone reads the templates; only admins add, change and delete them. A template never makes anything by itself:
--   From template adds each task through the store's addItem, as the person using it, so every task passes that
--   board's own policies like any task they add.
-- - items: [{ name, priority ('' | Urgent | High | Medium | Low), days (due this many days after the start; null none) }].

begin;

create table if not exists public.task_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null default '' check (char_length(name) <= 80),
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 40 and pg_column_size(items) <= 16000),
  position int not null default 0,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.task_templates enable row level security;
revoke all on public.task_templates from anon;

do $$
declare
  p record;
begin
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'task_templates' loop
    execute format('drop policy %I on public.task_templates', p.policyname);
  end loop;
end $$;
create policy templates_select on public.task_templates for select to authenticated using (public.is_staff());
create policy templates_insert on public.task_templates for insert to authenticated with check (public.is_admin());
create policy templates_update on public.task_templates for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy templates_delete on public.task_templates for delete to authenticated using (public.is_admin());

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'task_templates') then
    alter publication supabase_realtime add table public.task_templates;
  end if;
exception when undefined_object then null;
end $$;

commit;

select 'Cortex 0025 applied' as done;
