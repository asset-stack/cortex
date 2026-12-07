-- Cortex 0026 (docs/PHASE2.md §55, §56): a personal task order, and tasks moving between team boards of any module.
-- Run in the Supabase SQL editor whenever you like: the app is live before it works with it (task_orders is a
-- `since: '0026_task_order_moves.sql'` table, and the drawer offers other modules' boards only once this has run).
-- Safe to re-run, also statement by statement.
--
-- 1. task_orders: one row per person, the order they keep their own tasks in on their Dashboard (item ids, at most
--    2000), apart from the boards' order. Private, like my_list (0017): only its owner reads or writes it (admins too
--    only their own). Mirrored in the store's setMyOrder (src/lib/taskOrder.js). Synced.
-- 2. same_audience (0006) again: a task (items) may now move between team boards of any module (Projects → Marketing,
--    …), still never between a team board and someone's page, nor from one person's page to another's, so who can
--    see it only changes between team boards, where board_update's checks (edit where it is, write where it lands)
--    already apply. Groups still move only within a module. A moved task's board_key becomes its new board's module.
--    Mirrored in canMoveTask (src/lib/boards.js).

begin;

-- 1. task_orders -----------------------------------------------------------------------------------------------------

create table if not exists public.task_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() unique references public.profiles (id) on delete cascade,
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 2000),
  created_at timestamptz not null default now()
);
alter table public.task_orders enable row level security;
revoke all on public.task_orders from anon;

create or replace function public.protect_task_order() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    new.user_id := old.user_id;
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;
drop trigger if exists protect_task_order on public.task_orders;
create trigger protect_task_order before update on public.task_orders
  for each row execute function public.protect_task_order();

do $$
declare
  p record;
begin
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'task_orders' loop
    execute format('drop policy %I on public.task_orders', p.policyname);
  end loop;
end $$;
create policy own_select on public.task_orders for select to authenticated using (public.is_staff() and user_id = auth.uid());
create policy own_insert on public.task_orders for insert to authenticated with check (public.is_staff() and user_id = auth.uid());
create policy own_update on public.task_orders for update to authenticated
  using (public.is_staff() and user_id = auth.uid()) with check (public.is_staff() and user_id = auth.uid());
create policy own_delete on public.task_orders for delete to authenticated using (public.is_staff() and user_id = auth.uid());

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'task_orders') then
    alter publication supabase_realtime add table public.task_orders;
  end if;
exception when undefined_object then null;
end $$;

-- 2. same_audience: tasks between team boards of any module ----------------------------------------------------------

create or replace function public.same_audience() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_from record;
  v_to record;
begin
  -- Placing a row that has no board yet (the backfill, re-run after a run that stopped part-way) is not a move.
  if old.board_id is not null and new.board_id is distinct from old.board_id then
    select owner_id, module into v_from from public.boards where id = old.board_id;
    select owner_id, module into v_to from public.boards where id = new.board_id;
    if v_from.owner_id is distinct from v_to.owner_id
      or (tg_table_name <> 'items' and v_from.module is distinct from v_to.module)
      or (v_from.owner_id is not null and v_from.module is distinct from v_to.module) then
      raise exception 'Tasks move between team boards, or within one person''s page; groups within one module'
        using errcode = 'check_violation';
    end if;
    -- A task's board_key stays its board's module (0006), wherever it lands.
    if tg_table_name = 'items' then
      new.board_key := v_to.module;
    end if;
  end if;
  return new;
end;
$$;

commit;

select 'Cortex 0026 applied' as done;
