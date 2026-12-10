-- Cortex 0032 (docs/PHASE2.md §69): the daily first-email run is off. Needs 0030. Run in the Supabase SQL editor; safe to
-- re-run. Cortex no longer finds organisations or saves drafts: drafts come from outside Cortex, and Cortex tracks what is
-- sent from the connected mailboxes (0010, read by the schedule every 10 minutes from this release). The engine's table and
-- functions stay (nothing is dropped); its 5-minute job is removed and new installs start off.

begin;

update public.outreach_engine
   set active = false, updated_at = now()
 where id = 1;

alter table public.outreach_engine alter column active set default false;

commit;

do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then -- pg_cron (0022 enabled it)
    perform cron.unschedule('cortex-outreach') where exists (select 1 from cron.job where jobname = 'cortex-outreach');
  end if;
end $$;

select 'Cortex 0032 applied' as done;
