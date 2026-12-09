-- Cortex 0031 (docs/PHASE2.md §68): the daily first-email run is on by itself. Needs 0030. Run in the Supabase SQL editor;
-- safe to re-run. 200 drafts a day, two people per organisation, every day (not weekdays only), into the drafts mailbox's
-- Gmail (Settings → Outreach), never sent. The run starts each Sydney day and works every 5 minutes until 200 are drafted.
-- It still needs APOLLO_API_KEY and KIMI_API_KEY in the google function's secrets and the drafts mailbox connected with
-- Gmail compose; without them the run stops and says why in outreach_engine.last_error.

begin;

update public.outreach_engine
   set active = true, daily_target = 200, per_org = 2, weekdays_only = false, updated_at = now()
 where id = 1;

alter table public.outreach_engine alter column active set default true;
alter table public.outreach_engine alter column weekdays_only set default false;

commit;

-- The API's table list can miss tables made in the SQL editor (Cortex then hides them): refresh it.
notify pgrst, 'reload schema';

select 'Cortex 0031 applied' as done;
