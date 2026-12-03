-- Cortex 0019 (docs/PHASE2.md §31): the HubSpot-style CRM's existing data, and Closed won's contract to-do.
-- Run in the Supabase SQL editor AFTER the release with Contacts and Companies is live (the app before it lists every
-- company in Clients, so the prospects this file adds would show there). 0018 must have run. Safe to re-run, also
-- statement by statement: it only touches deals that have no company yet.
--
-- 1. A deal made a client (Make client, before 0018) gets that client as its company and the stage Closed won.
-- 2. Every other deal with no company gets one: the company (any lifecycle) of the same name, ignoring case and spaces,
--    else a new prospect (a lead while in Opportunities, else an opportunity) with the deal's name, industry, owner and
--    Lead. Deals of the same organisation share it.
-- 3. A deal that came from an outreach contact gets that person as its contact, added to its company (by email, else
--    name) when not there yet, owned by the contact's owner, lead status Open deal.
-- 4. Closed won on a prospect makes it a customer (Onboarding) instead of adding a client: client_contract_todo, which
--    0004 runs on a new Onboarding client, now also runs when a prospect becomes a customer in Onboarding. Mirrored in the
--    store's convertDeal (clientCreatedLocal, demo mode).

begin;

-- 1. Deals made a client ----------------------------------------------------------------------------------------------

update public.deals set company_id = client_id, stage = 'Closed won'
where client_id is not null and company_id is null;

-- 2. A company for every other deal --------------------------------------------------------------------------------

insert into public.clients (name, sector, contact_id, team, source, lifecycle, status, group_name, priority, last_contact)
select distinct on (lower(regexp_replace(btrim(d.name), '\s+', ' ', 'g')))
  regexp_replace(btrim(d.name), '\s+', ' ', 'g'), d.sector, d.owner_id, case when d.owner_id is null then '{}'::uuid[] else array[d.owner_id] end, d.source,
  case when d.stage = 'Opportunities' or d.stage = '' then 'lead' else 'opportunity' end, '', '', '', null
from public.deals d
where d.company_id is null and d.client_id is null and btrim(d.name) <> ''
  and not exists (select 1 from public.clients c
                  where lower(regexp_replace(btrim(c.name), '\s+', ' ', 'g')) = lower(regexp_replace(btrim(d.name), '\s+', ' ', 'g')))
-- The furthest deal of the organisation decides: an opportunity once any of its deals is past Opportunities.
order by lower(regexp_replace(btrim(d.name), '\s+', ' ', 'g')), (d.stage in ('Opportunities', '')), d.position, d.id;

update public.deals d set company_id = (
  select c.id from public.clients c
  where lower(regexp_replace(btrim(c.name), '\s+', ' ', 'g')) = lower(regexp_replace(btrim(d.name), '\s+', ' ', 'g'))
  order by (c.lifecycle in ('lead', 'opportunity')) desc, c.position, c.id limit 1)
where d.company_id is null and d.client_id is null and btrim(d.name) <> '';

-- 3. The outreach contact a deal came from ---------------------------------------------------------------------------

insert into public.client_contacts (client_id, name, email, owner_id, lead_status, position)
select distinct on (d.company_id, coalesce(nullif(lower(btrim(o.email)), ''), lower(btrim(o.name))))
  d.company_id, btrim(o.name), lower(btrim(o.email)), o.owner_id, 'Open deal',
  coalesce((select max(x.position) + 1 from public.client_contacts x where x.client_id = d.company_id), 0)
from public.deals d
join public.contacts o on o.id = d.contact_id
where d.company_id is not null and (btrim(o.name) <> '' or btrim(o.email) <> '')
  and not exists (select 1 from public.client_contacts x
                  where x.client_id = d.company_id
                    and ((btrim(o.email) <> '' and lower(x.email) = lower(btrim(o.email)))
                         or (btrim(o.email) = '' and lower(btrim(x.name)) = lower(btrim(o.name)))))
order by d.company_id, coalesce(nullif(lower(btrim(o.email)), ''), lower(btrim(o.name))), d.id;

update public.deals d set contact_ids = d.contact_ids || array[x.id]
from public.contacts o, public.client_contacts x
where o.id = d.contact_id and x.client_id = d.company_id
  and ((btrim(o.email) <> '' and lower(x.email) = lower(btrim(o.email))) or (btrim(o.email) = '' and lower(btrim(x.name)) = lower(btrim(o.name))))
  and not (x.id = any(d.contact_ids));

-- 4. Closed won on a prospect: the contract to-do ------------------------------------------------------------------------

drop trigger if exists client_contract_todo_won on public.clients;
create trigger client_contract_todo_won
  after update of lifecycle on public.clients
  for each row when (old.lifecycle in ('lead', 'opportunity') and new.lifecycle = 'customer')
  execute function public.client_contract_todo();

commit;

select 'Cortex 0019 applied' as done;
