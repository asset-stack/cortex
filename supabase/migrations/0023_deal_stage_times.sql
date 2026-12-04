-- Cortex 0023 (docs/PHASE2.md §43): when a deal was created, entered its stage and closed, and the stage it was lost from.
-- Run in the Supabase SQL editor whenever you like: the app live before it works without it (these columns are the
-- deals table's serverColumns in src/data/backend/schema.js: the app never writes them, and until they exist they read
-- as empty and Pipeline leaves out days in stage, stuck deals and the monthly reports). Safe to re-run, also statement
-- by statement.
--
-- - Why (owner, 2026-12-04): "continue with everything": reports by month, days in stage and where lost deals dropped out
--   need the time a deal changed stage, which nothing kept.
-- - Only this trigger sets them, on every insert and update, whoever writes (the app, Make client, SQL loads): a write
--   can't set or change them by hand.
--     created_at  when the deal was added (existing deals: their last change, the best guess there is)
--     stage_at    when it entered the stage it's in
--     closed_at   when it reached Closed won or Closed lost (or was made a client); cleared if it's reopened
--     lost_from   the stage it was in when it was lost ('' otherwise)

begin;

alter table public.deals add column if not exists created_at timestamptz;
alter table public.deals add column if not exists stage_at timestamptz;
alter table public.deals add column if not exists closed_at timestamptz;
alter table public.deals add column if not exists lost_from text not null default '';

-- Existing deals: their last change is the best guess for all three. One statement, with touch() off, so updated_at
-- (that last change) stays as it is.
alter table public.deals disable trigger touch;
update public.deals set
  created_at = coalesce(created_at, updated_at, now()),
  stage_at = coalesce(stage_at, updated_at, now()),
  closed_at = coalesce(closed_at, case when stage in ('Closed won', 'Closed lost') or client_id is not null then coalesce(updated_at, now()) end)
  where created_at is null or stage_at is null;
alter table public.deals enable trigger touch;
alter table public.deals alter column created_at set default now();
alter table public.deals alter column created_at set not null;
alter table public.deals alter column stage_at set default now();
alter table public.deals alter column stage_at set not null;

create index if not exists deals_closed_at_idx on public.deals (closed_at);

create or replace function public.deal_stage_times() returns trigger
language plpgsql set search_path = public as $$
declare
  closed_now boolean := new.stage in ('Closed won', 'Closed lost') or new.client_id is not null;
  closed_before boolean;
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.stage_at := now();
    new.closed_at := case when closed_now then now() end;
    new.lost_from := '';
    return new;
  end if;
  new.created_at := old.created_at;
  closed_before := old.stage in ('Closed won', 'Closed lost') or old.client_id is not null;
  if new.stage is distinct from old.stage then
    new.stage_at := now();
    new.lost_from := case when new.stage = 'Closed lost' and not closed_before then old.stage
                          when new.stage = 'Closed lost' then old.lost_from else '' end;
  else
    new.stage_at := old.stage_at;
    new.lost_from := old.lost_from;
  end if;
  new.closed_at := case when not closed_now then null
                        when closed_before then coalesce(old.closed_at, now())
                        else now() end;
  return new;
end $$;

drop trigger if exists deal_stage_times on public.deals;
create trigger deal_stage_times before insert or update on public.deals
  for each row execute function public.deal_stage_times();

commit;

select 'Cortex 0023 applied' as done;
