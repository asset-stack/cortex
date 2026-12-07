-- Cortex 0027 (docs/PHASE2.md §61, §62): proposals as designed documents, and proposal templates.
-- Run in the Supabase SQL editor whenever you like: the app is live before it works with it (the new columns are
-- `columnsSince` in src/data/backend/schema.js, left out of writes until they exist; proposal_templates is a
-- `since: '0027_proposal_docs.sql'` table, and Save as template / From template wait for it). Safe to re-run, also
-- statement by statement.
--
-- 1. proposals.cover (an object: date line, headline, subtitle, figures, partner, contact) and proposals.sections (an
--    array of at most 20: eyebrow, heading, text, figures, cards, a table, a callout, the pricing), laid out like
--    AssetStack's designed proposals by the PDF (src/lib/proposalPdf.js). Rules in src/lib/proposalDoc.js.
-- 2. proposal_templates: a proposal's document, line items and terms kept to start new ones from. Like proposals, they
--    follow Pipeline: view reads, edit writes. Synced.

begin;

-- 1. The document on proposals ------------------------------------------------------------------------------------

alter table public.proposals add column if not exists cover jsonb not null default '{}'::jsonb;
alter table public.proposals add column if not exists sections jsonb not null default '[]'::jsonb;
alter table public.proposals drop constraint if exists proposals_cover_check;
alter table public.proposals add constraint proposals_cover_check check (jsonb_typeof(cover) = 'object' and pg_column_size(cover) <= 8000);
alter table public.proposals drop constraint if exists proposals_sections_check;
alter table public.proposals add constraint proposals_sections_check
  check (jsonb_typeof(sections) = 'array' and jsonb_array_length(sections) <= 20 and pg_column_size(sections) <= 96000);

-- 2. proposal_templates --------------------------------------------------------------------------------------------

create table if not exists public.proposal_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null default '' check (char_length(name) <= 80),
  title text not null default '' check (char_length(title) <= 200),
  intro text not null default '' check (char_length(intro) <= 4000),
  terms text not null default '' check (char_length(terms) <= 4000),
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array' and pg_column_size(items) <= 32000),
  gst boolean not null default true,
  cover jsonb not null default '{}'::jsonb check (jsonb_typeof(cover) = 'object' and pg_column_size(cover) <= 8000),
  sections jsonb not null default '[]'::jsonb check (jsonb_typeof(sections) = 'array' and jsonb_array_length(sections) <= 20 and pg_column_size(sections) <= 96000),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.proposal_templates enable row level security;
revoke all on public.proposal_templates from anon;

create or replace function public.protect_proposal_template() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;
drop trigger if exists protect_proposal_template on public.proposal_templates;
create trigger protect_proposal_template before update on public.proposal_templates
  for each row execute function public.protect_proposal_template();

do $$
declare
  p record;
begin
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'proposal_templates' loop
    execute format('drop policy %I on public.proposal_templates', p.policyname);
  end loop;
end $$;
create policy ptemplates_select on public.proposal_templates for select to authenticated using (public.can_view('pipeline'));
create policy ptemplates_insert on public.proposal_templates for insert to authenticated with check (public.can_edit('pipeline'));
create policy ptemplates_update on public.proposal_templates for update to authenticated
  using (public.can_edit('pipeline')) with check (public.can_edit('pipeline'));
create policy ptemplates_delete on public.proposal_templates for delete to authenticated using (public.can_edit('pipeline'));

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'proposal_templates') then
    alter publication supabase_realtime add table public.proposal_templates;
  end if;
exception when undefined_object then null;
end $$;

commit;

select 'Cortex 0027 applied' as done;
