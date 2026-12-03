-- Cortex 0018 (docs/PHASE2.md §31): a HubSpot-style CRM. Companies, Contacts and Deals, linked to each other.
-- Run in the Supabase SQL editor BEFORE publishing the release that uses it (that release saves the new columns with every
-- company, contact and deal). The app live now works with it: it adds columns with defaults and widens who may read
-- and write prospects; existing rows stay as they are. Safe to re-run, also statement by statement.
--
-- - Why (owner, 2026-12-03): Pipeline, contacts and clients should work like HubSpot: one Companies object (prospects and
--   customers; Customer is a lifecycle stage, and a customer's invoices, contracts and usage are its record's tabs),
--   Contacts that belong to a company (or none yet), and Deals linked to a company and its contacts, with a close date
--   and Closed won / Closed lost.
-- - Companies are the existing clients table, so invoices, contracts, usage and billing keep their client_id.
--   clients.lifecycle: 'lead' | 'opportunity' (prospects) | 'customer' | 'former'. Every existing row is a customer.
-- - A prospect (lead or opportunity) follows Pipeline access as well as Clients': Pipeline view reads it, Pipeline edit
--   adds, changes and deletes it, but only Clients edit makes it a customer (as Make client needs today). Customers
--   keep Clients access only. Mirrored in src/lib/crm.js (companyLevel) and the store.
-- - Contacts are client_contacts: client_id may now be empty (a contact with no company yet). A contact follows its
--   company's access; one with no company, Pipeline's or Clients'. owner_id, lead_status and created_at are new.
-- - deals.company_id links a deal to its company (any lifecycle). deals.client_id keeps its meaning (the deal was won and
--   made that client), so the app live now and 0012's Make client triggers work as before. contact_ids: the deal's
--   contacts. close_date and lost_reason: as HubSpot's. The stages Closed won / Closed lost are app data (no check).
-- - crm_entries (0012) on a prospect follow the same widened rule, so Pipeline editors add notes on a prospect.

begin;

-- 1. Columns -------------------------------------------------------------------------------------------------------

alter table public.clients add column if not exists lifecycle text not null default 'customer';
alter table public.clients add column if not exists domain text not null default '';
alter table public.clients add column if not exists phone text not null default '';
alter table public.clients add column if not exists city text not null default '';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'clients_lifecycle_check') then
    alter table public.clients add constraint clients_lifecycle_check
      check (lifecycle in ('lead', 'opportunity', 'customer', 'former'));
  end if;
end $$;

alter table public.client_contacts alter column client_id drop not null;
alter table public.client_contacts add column if not exists owner_id uuid references public.profiles (id) on delete set null;
alter table public.client_contacts add column if not exists lead_status text not null default '';
alter table public.client_contacts add column if not exists created_at timestamptz not null default now();

alter table public.deals add column if not exists company_id uuid references public.clients (id) on delete set null;
alter table public.deals add column if not exists contact_ids uuid[] not null default '{}';
alter table public.deals add column if not exists close_date date;
alter table public.deals add column if not exists lost_reason text not null default '';

create index if not exists deals_company_idx on public.deals (company_id);
create index if not exists client_contacts_client_idx on public.client_contacts (client_id);

-- 2. Who may read and write a company ------------------------------------------------------------------------------

-- A prospect: a company (clients row) that is a lead or an opportunity. Reads past RLS (security definer) so a
-- policy on another table can ask about a company the viewer may not see.
create or replace function public.crm_prospect(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.clients c where c.id = cid and c.lifecycle in ('lead', 'opportunity'));
$$;

-- Read / write what belongs to a company (its contacts, its CRM entries): Clients access, or Pipeline access while it
-- is a prospect. No company (a contact not at one yet): either module will do.
create or replace function public.crm_view_company(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_staff() and (public.can_view('clients')
    or (public.can_view('pipeline') and (cid is null or public.crm_prospect(cid))));
$$;
create or replace function public.crm_edit_company(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_staff() and (public.can_edit('clients')
    or (public.can_edit('pipeline') and (cid is null or public.crm_prospect(cid))));
$$;

revoke all on function public.crm_prospect(uuid) from public, anon;
revoke all on function public.crm_view_company(uuid) from public, anon;
revoke all on function public.crm_edit_company(uuid) from public, anon;
grant execute on function public.crm_prospect(uuid) to authenticated;
grant execute on function public.crm_view_company(uuid) to authenticated;
grant execute on function public.crm_edit_company(uuid) to authenticated;

-- 3. Policies ------------------------------------------------------------------------------------------------------

do $$
declare
  p record;
  t text;
begin
  foreach t in array array['clients', 'client_contacts', 'crm_entries'] loop
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;
  end loop;
end $$;

-- Companies: Clients access for all of them; Pipeline access for prospects. Only Clients edit makes one a customer
-- (the row after the change must still be a prospect for Pipeline edit to pass).
create policy module_select on public.clients for select to authenticated
  using (public.can_view('clients') or (lifecycle in ('lead', 'opportunity') and public.can_view('pipeline')));
create policy module_insert on public.clients for insert to authenticated
  with check (public.can_edit('clients') or (lifecycle in ('lead', 'opportunity') and public.can_edit('pipeline')));
create policy module_update on public.clients for update to authenticated
  using (public.can_edit('clients') or (lifecycle in ('lead', 'opportunity') and public.can_edit('pipeline')))
  with check (public.can_edit('clients') or (lifecycle in ('lead', 'opportunity') and public.can_edit('pipeline')));
create policy module_delete on public.clients for delete to authenticated
  using (public.can_edit('clients') or (lifecycle in ('lead', 'opportunity') and public.can_edit('pipeline')));

-- Contacts: their company's access (none: either module).
create policy module_select on public.client_contacts for select to authenticated
  using (public.crm_view_company(client_id));
create policy module_insert on public.client_contacts for insert to authenticated
  with check (public.crm_edit_company(client_id));
create policy module_update on public.client_contacts for update to authenticated
  using (public.crm_edit_company(client_id)) with check (public.crm_edit_company(client_id));
create policy module_delete on public.client_contacts for delete to authenticated
  using (public.crm_edit_company(client_id));

-- CRM entries (0012's rules, with a prospect's entries following the widened rule).
create policy crm_select on public.crm_entries for select to authenticated
  using (public.is_staff() and (
    (client_id is not null and public.crm_view_company(client_id)) or (deal_id is not null and public.can_view('pipeline'))));
create policy crm_insert on public.crm_entries for insert to authenticated
  with check (public.is_staff() and case when client_id is not null then public.crm_edit_company(client_id) else public.can_edit('pipeline') end);
create policy crm_update on public.crm_entries for update to authenticated
  using (public.is_staff() and (user_id = auth.uid() or public.is_admin())
    and case when client_id is not null then public.crm_edit_company(client_id) else public.can_edit('pipeline') end)
  with check (public.is_staff() and case when client_id is not null then public.crm_edit_company(client_id) else public.can_edit('pipeline') end);
create policy crm_delete on public.crm_entries for delete to authenticated
  using (public.is_staff() and (user_id = auth.uid() or public.is_admin())
    and case when client_id is not null then public.crm_edit_company(client_id) else public.can_edit('pipeline') end);

commit;

select 'Cortex 0018 applied' as done;
