// Pure mapping between the app state and Supabase rows (docs/BACKEND.md §1–3, docs/PHASE2.md §2 and §4).
// No Supabase or Vite imports: scripts/test-sync.mjs runs this file directly in Node.
import { TEAM_TIMEZONE } from '../../lib/format.js';

const BOARD_KEYS = ['projects', 'marketing', 'outreach', 'clients', 'pipeline']; // the boards.module check (0006; 0007, 0008 add the rest)

const DEFAULT_ORG = {
  businessName: '', abn: '', address: '', email: '', phone: '', bankAccountName: '', bsb: '', accountNumber: '',
  paymentTermsDays: 30, invoicePrefix: 'INV-', contractTemplate: '', contractFolder: '',
};

// Column converters. Rows built from state (flatten) and rows read from Postgres (normalizeRow) go through
// the same ones, so equal data always serialises the same way and diff() only sees real changes.
const CONVERT = {
  id: (v) => String(v),
  text: (v) => (v == null ? '' : String(v)),
  fk: (v) => (v ? String(v) : null), // nullable uuid reference: '' ⇄ null
  date: (v) => (v ? String(v).slice(0, 10) : null), // 'YYYY-MM-DD': '' ⇄ null
  ts: (v) => {
    if (!v) return null;
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  },
  int: (v) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : 0; },
  intOrNull: (v) => { const n = v === null || v === undefined || v === '' ? NaN : parseInt(v, 10); return Number.isFinite(n) ? n : null; },
  num: (v) => {
    const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/[^\d.-]/g, ''));
    return Number.isFinite(n) ? n : 0;
  },
  bool: (v) => Boolean(v),
  json: (v) => JSON.parse(JSON.stringify(v ?? {})),
  uuids: (v) => (Array.isArray(v) ? v.filter(Boolean).map(String) : []),
  texts: (v) => (Array.isArray(v) ? v.filter(Boolean).map((x) => String(x).trim().toLowerCase()).filter(Boolean) : []),
  // int[] (routine weekdays), kept sorted and unique. Accepts a Postgres array literal ('{1,2}') too.
  ints: (v) => {
    const list = Array.isArray(v) ? v : typeof v === 'string' ? v.replace(/[{}\s]/g, '').split(',') : [];
    return [...new Set(list.filter((x) => x !== '' && x != null).map(Number).filter(Number.isInteger))].sort((a, b) => a - b);
  },
  // time: 'HH:MM' ⇄ '', Postgres returns 'HH:MM:SS'.
  time: (v) => {
    const m = /^(\d{1,2}):(\d{2})/.exec(String(v ?? ''));
    return m && +m[1] < 24 && +m[2] < 60 ? `${m[1].padStart(2, '0')}:${m[2]}` : null;
  },
};

const t = 'text';
// Synced columns per table. updated_at / updated_by (and channels.created_by, profiles.created_at) are left
// to Postgres defaults and triggers, so they are never sent and are dropped from rows read back.
const COLUMNS = {
  profiles: { id: 'id', email: t, name: t, initials: t, color: t, role: t, active: 'bool', timezone: t },
  module_access: { user_id: 'id', module: t, level: t },
  org_settings: {
    id: 'int', business_name: t, abn: t, address: t, email: t, phone: t, bank_account_name: t, bsb: t,
    account_number: t, invoice_prefix: t, payment_terms_days: 'int', contract_template: t, contract_folder: t,
  },
  // calendar (0009): the board shows a calendar of this month above its tasks (team boards; Posting schedule to start).
  boards: { id: 'id', module: t, name: t, owner_id: 'fk', position: 'int', calendar: 'bool' },
  board_groups: { id: 'id', board_key: t, board_id: 'id', name: t, color: t, position: 'int' },
  items: { id: 'id', board_key: t, board_id: 'id', group_id: 'id', position: 'int', name: t, values: 'json', done: 'bool' },
  item_updates: { id: 'id', item_id: 'id', user_id: 'fk', text: t, created_at: 'ts' },
  subtasks: { id: 'id', item_id: 'id', position: 'int', text: t, done: 'bool' },
  // key_contact / email are no longer synced: 0004 moved them into client_contacts.
  clients: {
    id: 'id', name: t, group_name: t, status: t, priority: t, next_step: t, sector: t, contact_id: 'fk', team: 'uuids',
    last_contact: 'date', demo: t, demo_url: t, platform_url: t, avatar: t, abn: t, billing_address: t, position: 'int',
    source: t, // the Lead (0013): '' | 'lyco' | 'assetstack'
    // A company's lifecycle (0018): 'lead' | 'opportunity' (prospects) | 'customer' | 'former'; its website, phone and city.
    lifecycle: t, domain: t, phone: t, city: t,
  },
  deals: {
    id: 'id', name: t, sector: t, priority: t, stage: t, next_step: t, value: 'num', owner_id: 'fk', client_id: 'fk', contact_id: 'fk',
    position: 'int', source: t, // the Lead (0013), as on clients
    // The deal's company (any lifecycle), its contacts, close date and why it was lost (0018).
    company_id: 'fk', contact_ids: 'uuids', close_date: 'date', lost_reason: t,
    // When it was added, entered its stage and closed, and the stage it was lost from (0023): only the database's
    // deal_stage_times trigger sets them (serverColumns: read, never written). Empty before 0023.
    created_at: 'ts', stage_at: 'ts', closed_at: 'ts', lost_from: t,
  },
  client_notes: { id: 'id', client_id: 'id', user_id: 'fk', text: t, created_at: 'ts' },
  client_tasks: { id: 'id', client_id: 'id', position: 'int', text: t, done: 'bool' },
  // billed_periods is the database's own (generate_due_invoices), so a full-row upsert never sends it.
  billing_plans: {
    id: 'id', client_id: 'id', description: t, amount: 'num', frequency: t, next_date: 'date', anchor_day: 'int', active: 'bool',
    position: 'int',
  },
  invoices: {
    id: 'id', client_id: 'id', number: t, issued: 'date', due: 'date', status: t, plan_id: 'fk', sent_at: 'ts', paid_on: 'date',
    sent_to: t, position: 'int',
  },
  invoice_lines: { id: 'id', invoice_id: 'id', position: 'int', description: t, qty: t, rate: t },
  client_access: { id: 'id', client_id: 'id', position: 'int', name: t, email: t, role: t },
  client_usage: { id: 'id', client_id: 'id', month: 'date', assets: 'int', sites: 'int', seats: 'int', credits: 'num', notes: t },
  // Contacts (0018: client_id may be empty, a contact at no company yet; its owner, lead status and when it was added).
  client_contacts: {
    id: 'id', client_id: 'fk', position: 'int', name: t, role: t, email: t, phone: t, billing: 'bool', owner_id: 'fk', lead_status: t,
    created_at: 'ts',
  },
  client_contracts: {
    id: 'id', client_id: 'id', position: 'int', status: t, title: t, doc_id: t, doc_url: t, start_date: 'date', end_date: 'date',
    annual_fee: 'num', payment_terms: t, user_limit: t, platform: t, customisations: t, mobile_app: t, governing_law: t,
    created_by: 'fk', sent_by: 'fk', sent_at: 'ts', signed_at: 'date',
  },
  bank_statements: { id: 'id', week_start: 'date', file_path: t, note: t, uploaded_by: 'fk', created_at: 'ts' },
  payments: { id: 'id', invoice_id: 'fk', client_id: 'id', amount: 'num', received_on: 'date', reference: t, statement_id: 'fk' },
  expenses: {
    id: 'id', date: 'date', vendor: t, category: t, amount: 'num', gst: 'num', client_id: 'fk', receipt_path: t, notes: t,
    created_by: 'fk', position: 'int',
  },
  subscriptions: {
    id: 'id', name: t, vendor: t, category: t, amount: 'num', cycle: t, renews_on: 'date', active: 'bool', notes: t, position: 'int',
  },
  contacts: { id: 'id', name: t, org: t, email: t, stage: t, status: t, last_at: 'ts', owner_id: 'fk', position: 'int' },
  emails: { id: 'id', kind: t, contact_id: 'fk', contact: t, subject: t, snippet: t, ts: 'ts' },
  sequences: { id: 'id', name: t, steps: 'int', enrolled: 'int', reply_rate: 'num', position: 'int' },
  approvals: { id: 'id', contact_id: 'fk', contact: t, subject: t, body: t, by_id: 'fk', ts: 'ts' },
  channels: { id: 'id', name: t },
  channel_members: { channel_id: 'id', user_id: 'id' },
  messages: { id: 'id', channel_id: 'id', user_id: 'fk', text: t, ts: 'ts' },
  read_state: { user_id: 'id', channel_id: 'id', last_read_at: 'ts' },
  routines: {
    id: 'id', title: t, category: t, minutes: 'int', assignee_id: 'id', weekdays: 'ints', start_time: 'time', active: 'bool',
    position: 'int',
  },
  todos: {
    id: 'id', assignee_id: 'id', created_by: 'fk', title: t, notes: t, day: 'date', start_time: 'time', minutes: 'int', category: t,
    source: t, routine_id: 'fk', ref: t, done: 'bool', done_at: 'ts', position: 'int',
  },
  time_entries: {
    id: 'id', user_id: 'id', day: 'date', start_time: 'time', minutes: 'int', category: t, note: t, source: t, position: 'int',
  },
  work_tools: { id: 'id', user_id: 'id', position: 'int', name: t, url: t, username: t, how: t, notes: t, created_by: 'fk' },
  // Calendar (0009): events the team adds on the Calendar. starts_at / ends_at are null for an all-day event. Google
  // meetings (calendar_meetings) are not here: the app reads them on demand (store.calendar) and never writes them.
  calendar_events: {
    id: 'id', kind: t, title: t, day: 'date', end_day: 'date', starts_at: 'ts', ends_at: 'ts', people: 'uuids', created_by: 'fk',
  },
  // The CRM profile (0012): a deal's or client's notes, meetings and links (Make client carries a deal's to its client).
  crm_entries: {
    id: 'id', deal_id: 'fk', client_id: 'fk', kind: t, title: t, body: t, url: t, label: t, happened_on: 'date', attendees: t,
    user_id: 'fk', created_at: 'ts',
  },
  // My list (0017): each person's own lines at the top of their Dashboard; only its owner reads or writes them.
  my_list: { id: 'id', user_id: 'fk', text: t, done: 'bool', position: 'int', created_at: 'ts' },
  // 0024 (§47, §48): your own saved list views; a deal's proposals.
  list_views: { id: 'id', user_id: 'fk', list: t, name: t, config: 'json', position: 'int', created_at: 'ts' },
  proposals: {
    id: 'id', deal_id: 'fk', client_id: 'fk', number: t, title: t, status: t, issued_on: 'date', valid_until: 'date', intro: t, terms: t,
    items: 'json', gst: 'bool', created_by: 'fk', sent_at: 'ts', decided_at: 'ts', created_at: 'ts', cover: 'json', sections: 'json',
    opened_at: 'ts', last_opened_at: 'ts', open_count: 'int',
  },
  // First emails (0029, §66): the voice (one row, the SuperAdmin writes), drafts, never-email and same-organisation lists.
  outreach_voice: {
    id: 'int', sender_name: t, mailbox_id: 'fk', home_tld: t, client_line: t, client_line_other: t, show_line: t, opt_out: t, asks: 'texts',
    closes: 'texts', signoff: t, capabilities: 'json', banned: 'texts', hook_months: 'int',
  },
  outreach_drafts: {
    id: 'id', company_id: 'fk', company_name: t, domain: t, contact_ids: 'uuids', recipients: 'json', mailbox_id: 'fk', subject: t, body: t,
    hook: 'json', capability: t, market: t, status: t, gmail_draft_id: t, saved_at: 'ts', sent_at: 'ts', created_by: 'fk', created_at: 'ts',
  },
  outreach_suppress: { id: 'id', value: t, reason: t, until: 'date', created_by: 'fk', created_at: 'ts' },
  // The daily run (0030, §67): the SuperAdmin's settings; the run's own numbers are the google function's.
  outreach_engine: {
    id: 'int', active: 'bool', daily_target: 'int', weekdays_only: 'bool', locations: 'texts', keywords: 'texts', titles: 'texts', sizes: 'texts',
    per_org: 'int', day: 'date', day_count: 'int', day_credits: 'int', last_run: 'ts', last_error: t,
  },
  outreach_aliases: { id: 'id', alias: t, canonical: t, created_by: 'fk', created_at: 'ts' },
  // Proposal templates (0027, §62): Pipeline view reads, edit writes.
  proposal_templates: {
    id: 'id', name: t, title: t, intro: t, terms: t, items: 'json', gst: 'bool', cover: 'json', sections: 'json', created_by: 'fk', created_at: 'ts',
  },
  // Automation rules (0021, §35): everyone reads, admins write.
  automation_rules: {
    id: 'id', name: t, trigger: t, match: t, source_board: t, board_id: t, task: t, owner: t, due_in: 'intOrNull', priority: t, active: 'bool',
    position: 'int', created_by: 'fk', created_at: 'ts',
  },
  // Task templates (0025, §51): everyone reads, admins write. items: [{ name, priority, days }].
  task_templates: { id: 'id', name: t, items: 'json', position: 'int', created_by: 'fk', created_at: 'ts' },
  // A personal task order (0026, §55): one row per person, private.
  task_orders: { id: 'id', user_id: 'fk', items: 'json', created_at: 'ts' },
  // The AI inbox (0020, §33): suggestions from the person's own mail. Added by the google function; the app changes
  // status and item_id (Accept, Dismiss) and deletes.
  inbox_suggestions: {
    id: 'id', user_id: 'fk', message_id: t, thread_id: t, from_name: t, from_email: t, summary: t, task: t, due: 'date', priority: t,
    owner_id: 'fk', company_id: 'fk', contact_id: 'fk', deal_id: 'fk', status: t, item_id: t, received_at: 'ts', created_at: 'ts',
  },
  // Outreach (0007). outreach_emails is not here: the app reads it on demand (store.outreach) and never writes it.
  outreach_mailboxes: { id: 'id', name: t, addresses: 'texts', owner_id: 'fk', active: 'bool', position: 'int' },
  outreach_notes: { id: 'id', mailbox_id: 'fk', pinned: 'bool', body: t, author_id: 'fk', created_at: 'ts' },
  // Only the sheet's link: the sync's time, error and counts are written by the google function (store.outreach.status).
  outreach_settings: { id: 'int', sheet_url: t },
};

const byId = (r) => String(r.id);

// Columns a migration adds to existing tables (columnsSince in TABLES). Until it has run, the sync engine leaves them out
// of every write (`<table>#columns` in missing) and the store refuses what needs them, so the release still saves the rest.
export const CRM_0018 = {
  file: '0018_crm_objects.sql',
  columns: {
    clients: ['lifecycle', 'domain', 'phone', 'city'],
    deals: ['company_id', 'contact_ids', 'close_date', 'lost_reason'],
    client_contacts: ['owner_id', 'lead_status', 'created_at'],
  },
};
// Proposals as documents (0027, §61): their cover and sections.
export const DOC_0027 = { file: '0027_proposal_docs.sql', columns: { proposals: ['cover', 'sections'] } };
export const columnsKey = (table) => `${table}#columns`;
/** A table's serverColumns not there yet (their migration, `serverSince`, hasn't run): `<table>#server` in missing. */
export const serverKey = (table) => `${table}#server`;
/** A row without the columns its table doesn't have yet. */
export const withoutColumns = (row, columns) => Object.fromEntries(Object.entries(row).filter(([c]) => !columns.includes(c)));

// Parents before children (FK-safe insert order; deletes run in reverse).
// update: the rows always exist (sign-up trigger, seeded org row), so the sync engine updates them in place. A
//   change RLS refuses (a member editing org settings) then changes nothing instead of failing the batch forever.
// parent: the table this one nests under in state, used by diff() to tell deletes from rows state never had.
// inState: rows of a top-level table that state can show; others (a board that no longer exists) are never deleted.
// setNull: links (column → table) the database clears when the row they point at is deleted (on delete set null).
// serverColumns: columns only the database sets (a trigger): read into state like any other and never sent, so a release
//   can read them before their migration has run (they're just empty) and a write can't change them. serverSince: the
//   migration that adds them; until it has run, probe() puts `<table>#server` in missing (admins see the file to run).
// since: the migration that adds the table. Until it has run, the app goes on without it (the sync engine's probe():
//   no rows, no realtime, no writes; admins see which file to run) instead of failing to load. Core tables have none.
export const TABLES = [
  { name: 'profiles', key: byId, update: true },
  { name: 'org_settings', key: byId, update: true },
  { name: 'module_access', key: (r) => `${r.user_id}:${r.module}`, onConflict: 'user_id,module' },
  { name: 'boards', key: byId, inState: (r) => BOARD_KEYS.includes(r.module) },
  { name: 'board_groups', key: byId, parent: ['boards', 'board_id'] },
  { name: 'items', key: byId, parent: ['board_groups', 'group_id'] },
  { name: 'item_updates', key: byId, parent: ['items', 'item_id'] },
  { name: 'subtasks', key: byId, parent: ['items', 'item_id'] },
  { name: 'clients', key: byId, columnsSince: CRM_0018 },
  { name: 'contacts', key: byId, setNull: { owner_id: 'profiles' } }, // before deals (deals.contact_id)
  {
    name: 'deals', key: byId, setNull: { client_id: 'clients', contact_id: 'contacts', company_id: 'clients' }, columnsSince: CRM_0018,
    serverColumns: ['created_at', 'stage_at', 'closed_at', 'lost_from'], serverSince: '0023_deal_stage_times.sql',
  },
  { name: 'client_notes', key: byId, parent: ['clients', 'client_id'] },
  // After deals and clients. A client deleted takes its entries (on delete cascade; the store drops them too); a deal
  // deleted takes the ones that never reached a client and leaves the others off it (0012's trigger, then set null).
  { name: 'crm_entries', key: byId, setNull: { deal_id: 'deals', user_id: 'profiles' }, since: '0012_crm_profile.sql' },
  { name: 'my_list', key: byId, since: '0017_my_list.sql' }, // after profiles; the database has only your own rows
  { name: 'list_views', key: byId, since: '0024_crm_more.sql' }, // the same: your own views only (§47)
  // After deals and clients (§48).
  {
    name: 'proposals', key: byId, since: '0024_crm_more.sql', setNull: { deal_id: 'deals', client_id: 'clients' }, columnsSince: DOC_0027,
    // When an emailed proposal was opened (0028, §64): set only by the database's proposal_opened().
    serverColumns: ['opened_at', 'last_opened_at', 'open_count'], serverSince: '0028_proposal_tracking.sql',
  },
  { name: 'proposal_templates', key: byId, since: '0027_proposal_docs.sql' },
  // After profiles, clients, client_contacts and deals; the database has only your own rows.
  { name: 'inbox_suggestions', key: byId, since: '0020_inbox.sql' },
  { name: 'automation_rules', key: byId, since: '0021_rules.sql' },
  { name: 'task_templates', key: byId, since: '0025_task_templates.sql' },
  { name: 'task_orders', key: byId, since: '0026_task_order_moves.sql' },
  { name: 'client_tasks', key: byId, parent: ['clients', 'client_id'] },
  { name: 'billing_plans', key: byId, parent: ['clients', 'client_id'] }, // before invoices (invoices.plan_id)
  { name: 'invoices', key: byId, parent: ['clients', 'client_id'], setNull: { plan_id: 'billing_plans' } },
  { name: 'invoice_lines', key: byId, parent: ['invoices', 'invoice_id'] },
  { name: 'client_access', key: byId, parent: ['clients', 'client_id'] },
  { name: 'client_usage', key: byId, parent: ['clients', 'client_id'] },
  // A contact with no company (client_id null, state.looseContacts) has no parent to wait for (optional).
  { name: 'client_contacts', key: byId, parent: ['clients', 'client_id'], optional: true, setNull: { owner_id: 'profiles' }, columnsSince: CRM_0018 },
  {
    name: 'client_contracts', key: byId, parent: ['clients', 'client_id'],
    setNull: { created_by: 'profiles', sent_by: 'profiles' },
  },
  { name: 'bank_statements', key: byId },
  // After invoices and bank_statements.
  { name: 'payments', key: byId, setNull: { invoice_id: 'invoices', statement_id: 'bank_statements' } },
  { name: 'expenses', key: byId, setNull: { client_id: 'clients' } },
  { name: 'subscriptions', key: byId },
  { name: 'emails', key: byId, setNull: { contact_id: 'contacts' } },
  { name: 'sequences', key: byId },
  { name: 'approvals', key: byId, setNull: { contact_id: 'contacts' } },
  { name: 'channels', key: byId },
  // Key-only rows with no update policy: an existing membership is left alone (on conflict do nothing).
  {
    name: 'channel_members', key: (r) => `${r.channel_id}:${r.user_id}`, onConflict: 'channel_id,user_id',
    ignoreDuplicates: true, parent: ['channels', 'channel_id'],
  },
  { name: 'messages', key: byId },
  { name: 'read_state', key: (r) => `${r.user_id}:${r.channel_id}`, onConflict: 'user_id,channel_id', parent: ['channels', 'channel_id'] },
  { name: 'routines', key: byId },
  { name: 'todos', key: byId, setNull: { routine_id: 'routines' } }, // after routines (todos.routine_id)
  { name: 'time_entries', key: byId },
  { name: 'work_tools', key: byId, setNull: { created_by: 'profiles' } },
  { name: 'calendar_events', key: byId, setNull: { created_by: 'profiles' } },
  { name: 'outreach_settings', key: byId, update: true },
  { name: 'outreach_mailboxes', key: byId, setNull: { owner_id: 'profiles' } },
  // First emails (0029, §66). In Gmail (gmail_draft_id, saved_at) is the google function's (outreach_draft_saved).
  { name: 'outreach_voice', key: byId, update: true, since: '0029_outreach_drafts.sql', setNull: { mailbox_id: 'outreach_mailboxes' } },
  {
    name: 'outreach_drafts', key: byId, since: '0029_outreach_drafts.sql', setNull: { company_id: 'clients', mailbox_id: 'outreach_mailboxes' },
    serverColumns: ['gmail_draft_id', 'saved_at'], serverSince: '0029_outreach_drafts.sql',
  },
  { name: 'outreach_suppress', key: byId, since: '0029_outreach_drafts.sql' },
  {
    name: 'outreach_engine', key: byId, update: true, since: '0030_outreach_engine.sql',
    serverColumns: ['day', 'day_count', 'day_credits', 'last_run', 'last_error'], serverSince: '0030_outreach_engine.sql',
  },
  { name: 'outreach_aliases', key: byId, since: '0029_outreach_drafts.sql' },
  // After mailboxes; a mailbox's notes go with it (on delete cascade), all-mailbox notes have none.
  { name: 'outreach_notes', key: byId, setNull: { author_id: 'profiles' } },
];

const TABLE = Object.fromEntries(TABLES.map((x) => [x.name, x]));

// A Postgres row (select, realtime) or a raw state-derived row → the canonical row diff() compares.
export function normalizeRow(table, row) {
  const out = {};
  for (const [col, type] of Object.entries(COLUMNS[table])) out[col] = CONVERT[type](row?.[col]);
  return out;
}

// Sorted-key JSON, so jsonb key order (Postgres reorders keys) never counts as a change.
export const stable = (v) => JSON.stringify(v, (_, x) => (
  x && typeof x === 'object' && !Array.isArray(x)
    ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]]))
    : x
));

// A contact (client_contacts) as a row and back. client_id: its company's id, or null for one at no company yet.
const personRow = (x, clientId, i) => ({
  id: x.id, client_id: clientId, position: i, name: x.name, role: x.role, email: x.email, phone: x.phone, billing: x.billing,
  owner_id: x.owner, lead_status: x.leadStatus, created_at: x.createdAt,
});
const personOf = (x) => ({
  id: x.id, name: x.name, role: x.role, email: x.email, phone: x.phone, billing: x.billing, owner: x.owner_id ?? '',
  leadStatus: x.lead_status ?? '', createdAt: x.created_at ?? '',
});

export function flatten(state) {
  const rows = Object.fromEntries(TABLES.map((x) => [x.name, new Map()]));
  const put = (table, raw) => {
    const row = normalizeRow(table, raw);
    rows[table].set(TABLE[table].key(row), row);
  };

  (state.users || []).forEach((u) => put('profiles', {
    id: u.id, email: u.email, name: u.name, initials: u.initials, color: u.color, role: u.role || 'staff', active: u.active !== false,
    timezone: u.timezone || TEAM_TIMEZONE, // the database refuses '' (it checks real IANA names)
  }));
  (state.moduleAccess || []).forEach((a) => put('module_access', { user_id: a.userId, module: a.module, level: a.level }));

  const org = state.org || {};
  put('org_settings', {
    id: 1, business_name: org.businessName, abn: org.abn, address: org.address, email: org.email, phone: org.phone,
    bank_account_name: org.bankAccountName, bsb: org.bsb, account_number: org.accountNumber,
    invoice_prefix: org.invoicePrefix ?? DEFAULT_ORG.invoicePrefix, payment_terms_days: org.paymentTermsDays ?? DEFAULT_ORG.paymentTermsDays,
    contract_template: org.contractTemplate, contract_folder: org.contractFolder,
  });

  // Team boards are numbered within their module (everyone who sees the module sees them all, so staff and admins
  // agree on positions); a personal board is always 0 (they are listed by their owner's name).
  const teamAt = new Map();
  (Array.isArray(state.boards) ? state.boards : []).filter((b) => BOARD_KEYS.includes(b.module)).forEach((b) => {
    let position = 0;
    if (!b.owner) {
      position = teamAt.get(b.module) || 0;
      teamAt.set(b.module, position + 1);
    }
    put('boards', {
      id: b.id, module: b.module, name: b.owner ? '' : b.name, owner_id: b.owner || null, position, calendar: !b.owner && Boolean(b.calendar),
    });
    (b.groups || []).forEach((g, gi) => {
      put('board_groups', { id: g.id, board_key: b.module, board_id: b.id, name: g.name, color: g.color, position: gi });
      (g.items || []).forEach((it, ii) => {
        put('items', {
          id: it.id, board_key: b.module, board_id: b.id, group_id: g.id, position: ii, name: it.name, values: it.values, done: it.done,
        });
        (it.updates || []).forEach((u) => put('item_updates', { id: u.id, item_id: it.id, user_id: u.user, text: u.text, created_at: u.ts }));
        (it.subtasks || []).forEach((s, si) => put('subtasks', { id: s.id, item_id: it.id, position: si, text: s.text, done: s.done }));
      });
    });
  });

  // Clients, contacts and a client's invoices are added at the top, so their positions count from the end:
  // adding one then leaves every other row as it was, instead of rewriting them all over other people's edits.
  const fromEnd = (list, i) => list.length - 1 - i;
  // To-dos and timesheet entries are numbered within one person's day, so the person and their admins (who see
  // everyone's) agree on positions, and a change on one day never renumbers another.
  const counters = new Map();
  const nextIn = (...group) => {
    const k = group.join('|');
    const i = counters.get(k) || 0;
    counters.set(k, i + 1);
    return i;
  };
  (state.clients || []).forEach((c, ci) => {
    put('clients', {
      id: c.id, name: c.name, group_name: c.group, status: c.status, priority: c.priority, next_step: c.next, sector: c.sector,
      contact_id: c.contact, team: c.team, last_contact: c.lastContact, demo: c.demo, demo_url: c.demoUrl, platform_url: c.platformUrl,
      avatar: c.avatar, abn: c.abn, billing_address: c.billingAddress, position: fromEnd(state.clients, ci), source: c.source,
      lifecycle: c.lifecycle || 'customer', domain: c.domain, phone: c.phone, city: c.city,
    });
    // A client's own people (client.contacts) — not the outreach contacts (state.contacts).
    (c.contacts || []).forEach((x, i) => put('client_contacts', personRow(x, c.id, i)));
    (c.contracts || []).forEach((k, i) => put('client_contracts', {
      id: k.id, client_id: c.id, position: fromEnd(c.contracts, i), status: k.status, title: k.title, doc_id: k.docId,
      doc_url: k.docUrl, start_date: k.startDate, end_date: k.endDate, annual_fee: k.annualFee, payment_terms: k.paymentTerms,
      user_limit: k.userLimit, platform: k.platform, customisations: k.customisations, mobile_app: k.mobileApp,
      governing_law: k.governingLaw, created_by: k.createdBy, sent_by: k.sentBy, sent_at: k.sentAt, signed_at: k.signedAt,
    }));
    (c.notes || []).forEach((n) => put('client_notes', { id: n.id, client_id: c.id, user_id: n.user, text: n.text, created_at: n.ts }));
    (c.tasks || []).forEach((x, i) => put('client_tasks', { id: x.id, client_id: c.id, position: i, text: x.text, done: x.done }));
    (c.invoices || []).forEach((inv, i) => {
      put('invoices', {
        id: inv.id, client_id: c.id, number: inv.number, issued: inv.issued, due: inv.due, status: inv.status, plan_id: inv.planId,
        sent_at: inv.sentAt, paid_on: inv.paidOn, sent_to: inv.sentTo, position: fromEnd(c.invoices, i),
      });
      (inv.lines || []).forEach((l, li) => put('invoice_lines', {
        id: l.id, invoice_id: inv.id, position: li, description: l.desc, qty: l.qty, rate: l.rate,
      }));
    });
    (c.access || []).forEach((a, i) => put('client_access', { id: a.id, client_id: c.id, position: i, name: a.name, email: a.email, role: a.role }));
    (c.plans || []).forEach((p, i) => put('billing_plans', {
      id: p.id, client_id: c.id, description: p.description, amount: p.amount, frequency: p.frequency, next_date: p.nextDate,
      anchor_day: p.anchorDay, active: p.active !== false, position: i,
    }));
    (c.usage || []).forEach((u) => put('client_usage', {
      id: u.id, client_id: c.id, month: u.month, assets: u.assets, sites: u.sites, seats: u.seats, credits: u.credits, notes: u.notes,
    }));
  });

  // Contacts at no company yet (0018).
  (state.looseContacts || []).forEach((x, i) => put('client_contacts', personRow(x, null, i)));

  (state.deals || []).forEach((d, i) => put('deals', {
    id: d.id, name: d.name, sector: d.sector, priority: d.priority, stage: d.stage, next_step: d.next, value: d.value,
    owner_id: d.contact, client_id: d.clientId, contact_id: d.contactId, position: i, source: d.source,
    company_id: d.companyId, contact_ids: d.contactIds, close_date: d.closeDate, lost_reason: d.lostReason,
    created_at: d.createdAt || null, stage_at: d.stageAt || null, closed_at: d.closedAt || null, lost_from: d.lostFrom || '',
  }));

  (state.contacts || []).forEach((c, i) => put('contacts', {
    id: c.id, name: c.name, org: c.org, email: c.email, stage: c.stage, status: c.status, last_at: c.last, owner_id: c.owner,
    position: fromEnd(state.contacts, i),
  }));
  (state.emails || []).forEach((e) => put('emails', {
    id: e.id, kind: e.kind, contact_id: e.contactId, contact: e.contact, subject: e.subject, snippet: e.snippet, ts: e.ts,
  }));
  (state.sequences || []).forEach((q, i) => put('sequences', {
    id: q.id, name: q.name, steps: q.steps, enrolled: q.enrolled, reply_rate: q.replyRate, position: i,
  }));
  (state.approvals || []).forEach((a) => put('approvals', {
    id: a.id, contact_id: a.contactId, contact: a.contact, subject: a.subject, body: a.body, by_id: a.by, ts: a.ts,
  }));

  (state.channels || []).forEach((ch) => {
    put('channels', { id: ch.id, name: ch.name });
    (ch.members || []).filter(Boolean).forEach((u) => put('channel_members', { channel_id: ch.id, user_id: u }));
  });
  (state.messages || []).forEach((m) => put('messages', { id: m.id, channel_id: m.channel, user_id: m.user, text: m.text, ts: m.ts }));

  // Only the current user's read positions are stored, and only for channels that exist.
  const channelIds = new Set((state.channels || []).map((ch) => ch.id));
  Object.entries(state.lastRead?.[state.me] || {}).forEach(([ch, ts]) => {
    if (channelIds.has(ch)) put('read_state', { user_id: state.me, channel_id: ch, last_read_at: ts });
  });

  (state.payments || []).forEach((p) => put('payments', {
    id: p.id, invoice_id: p.invoiceId, client_id: p.clientId, amount: p.amount, received_on: p.receivedOn, reference: p.reference,
    statement_id: p.statementId,
  }));
  (state.bankStatements || []).forEach((b) => put('bank_statements', {
    id: b.id, week_start: b.weekStart, file_path: b.filePath, note: b.note, uploaded_by: b.uploadedBy, created_at: b.createdAt,
  }));
  // Expenses are added at the top, like clients.
  (state.expenses || []).forEach((x, i) => put('expenses', {
    id: x.id, date: x.date, vendor: x.vendor, category: x.category, amount: x.amount, gst: x.gst, client_id: x.clientId,
    receipt_path: x.receiptPath, notes: x.notes, created_by: x.createdBy, position: fromEnd(state.expenses, i),
  }));
  (state.subscriptions || []).forEach((x, i) => put('subscriptions', {
    id: x.id, name: x.name, vendor: x.vendor, category: x.category, amount: x.amount, cycle: x.cycle, renews_on: x.renewsOn,
    active: x.active !== false, notes: x.notes, position: i,
  }));

  (state.routines || []).forEach((r, i) => put('routines', {
    id: r.id, title: r.title, category: r.category, minutes: r.minutes, assignee_id: r.assignee, weekdays: r.weekdays,
    start_time: r.start, active: r.active !== false, position: i,
  }));
  (state.todos || []).forEach((x) => put('todos', {
    id: x.id, assignee_id: x.assignee, created_by: x.createdBy, title: x.title, notes: x.notes, day: x.day, start_time: x.start,
    minutes: x.minutes, category: x.category, source: x.source, routine_id: x.routineId, ref: x.ref, done: x.done, done_at: x.doneAt,
    position: nextIn('todo', x.assignee, CONVERT.date(x.day)),
  }));
  (state.timeEntries || []).forEach((e) => put('time_entries', {
    id: e.id, user_id: e.user, day: e.day, start_time: e.start, minutes: e.minutes, category: e.category, note: e.note, source: e.source,
    position: nextIn('time', e.user, CONVERT.date(e.day)),
  }));
  // Each person's tools are numbered within their own list.
  (state.tools || []).forEach((x) => put('work_tools', {
    id: x.id, user_id: x.user, position: nextIn('tool', x.user), name: x.name, url: x.url, username: x.username, how: x.how,
    notes: x.notes, created_by: x.createdBy,
  }));

  // Outreach (0007): mailboxes in order, notes, and the sheet's link. The settings row is only sent when state holds it
  // (someone without Outreach can't read it, and must never write one).
  (state.mailboxes || []).forEach((m, i) => put('outreach_mailboxes', {
    id: m.id, name: m.name, addresses: m.addresses, owner_id: m.owner || null, active: m.active !== false, position: i,
  }));
  (state.outreachNotes || []).forEach((x) => put('outreach_notes', {
    id: x.id, mailbox_id: x.mailbox || null, pinned: x.pinned, body: x.body, author_id: x.author || null, created_at: x.createdAt,
  }));
  if (typeof state.outreachSheet === 'string') put('outreach_settings', { id: 1, sheet_url: state.outreachSheet });
  (state.crmEntries || []).forEach((x) => put('crm_entries', {
    id: x.id, deal_id: x.dealId || null, client_id: x.clientId || null, kind: x.kind, title: x.title, body: x.body, url: x.url,
    label: x.label, happened_on: x.happenedOn || null, attendees: x.attendees, user_id: x.user || null, created_at: x.createdAt,
  }));
  (state.myList || []).forEach((x) => put('my_list', {
    id: x.id, user_id: x.user || null, text: x.text, done: Boolean(x.done), position: x.position ?? 0, created_at: x.createdAt,
  }));
  (state.listViews || []).forEach((v) => put('list_views', {
    id: v.id, user_id: v.user || null, list: v.list, name: v.name, config: v.config || {}, position: v.position ?? 0, created_at: v.createdAt || null,
  }));
  (state.proposals || []).forEach((x) => put('proposals', {
    id: x.id, deal_id: x.dealId || null, client_id: x.clientId || null, number: x.number, title: x.title, status: x.status || 'draft',
    issued_on: x.issuedOn || null, valid_until: x.validUntil || null, intro: x.intro, terms: x.terms, items: x.items || [], gst: x.gst !== false,
    created_by: x.createdBy || null, sent_at: x.sentAt || null, decided_at: x.decidedAt || null, created_at: x.createdAt || null,
    cover: x.cover && typeof x.cover === 'object' && !Array.isArray(x.cover) ? x.cover : {}, sections: Array.isArray(x.sections) ? x.sections : [],
    opened_at: x.openedAt || null, last_opened_at: x.lastOpenedAt || null, open_count: x.openCount || 0,
  }));
  const voice = state.outreachVoice;
  if (voice && typeof voice === 'object') {
    put('outreach_voice', {
      id: 1, sender_name: voice.senderName || '', mailbox_id: voice.mailboxId || null, home_tld: voice.homeTld || '', client_line: voice.clientLine || '',
      client_line_other: voice.clientLineOther || '', show_line: voice.showLine || '', opt_out: voice.optOut || '', asks: voice.asks || [],
      closes: voice.closes || [], signoff: voice.signoff || '', capabilities: voice.capabilities || [], banned: voice.banned || [],
      hook_months: voice.hookMonths || 18,
    });
  }
  const engine = state.outreachEngine;
  if (engine && typeof engine === 'object') {
    put('outreach_engine', {
      id: 1, active: Boolean(engine.active), daily_target: Number(engine.dailyTarget) || 0, weekdays_only: engine.weekdaysOnly !== false,
      locations: engine.locations || [], keywords: engine.keywords || [], titles: engine.titles || [], sizes: engine.sizes || [], per_org: engine.perOrg || 2,
      day: engine.day || null, day_count: engine.dayCount || 0, day_credits: engine.dayCredits || 0, last_run: engine.lastRun || null, last_error: engine.lastError || '',
    });
  }
  (state.outreachDrafts || []).forEach((x) => put('outreach_drafts', {
    id: x.id, company_id: x.companyId || null, company_name: x.companyName || '', domain: x.domain || '', contact_ids: x.contactIds || [],
    recipients: x.recipients || [], mailbox_id: x.mailboxId || null, subject: x.subject || '', body: x.body || '',
    hook: x.hook && typeof x.hook === 'object' && !Array.isArray(x.hook) ? x.hook : {}, capability: x.capability || '', market: x.market || 'other',
    status: x.status || 'draft', gmail_draft_id: x.gmailDraftId || '', saved_at: x.savedAt || null, sent_at: x.sentAt || null,
    created_by: x.createdBy || null, created_at: x.createdAt || null,
  }));
  (state.outreachSuppress || []).forEach((x) => put('outreach_suppress', {
    id: x.id, value: x.value, reason: x.reason || '', until: x.until || null, created_by: x.createdBy || null, created_at: x.createdAt || null,
  }));
  (state.outreachAliases || []).forEach((x) => put('outreach_aliases', {
    id: x.id, alias: x.alias, canonical: x.canonical, created_by: x.createdBy || null, created_at: x.createdAt || null,
  }));
  (state.proposalTemplates || []).forEach((x) => put('proposal_templates', {
    id: x.id, name: x.name, title: x.title, intro: x.intro, terms: x.terms, items: x.items || [], gst: x.gst !== false,
    cover: x.cover && typeof x.cover === 'object' && !Array.isArray(x.cover) ? x.cover : {}, sections: Array.isArray(x.sections) ? x.sections : [],
    created_by: x.createdBy || null, created_at: x.createdAt || null,
  }));
  (state.rules || []).forEach((r, i) => put('automation_rules', {
    id: r.id, name: r.name, trigger: r.trigger, match: r.match, source_board: r.sourceBoard, board_id: r.boardId, task: r.task, owner: r.owner,
    due_in: r.dueIn, priority: r.priority, active: r.active !== false, position: i, created_by: r.createdBy || null, created_at: r.createdAt || null,
  }));
  (state.templates || []).forEach((x, i) => put('task_templates', {
    id: x.id, name: x.name, items: Array.isArray(x.items) ? x.items : [], position: i, created_by: x.createdBy || null, created_at: x.createdAt || null,
  }));
  (state.taskOrders || []).forEach((x) => put('task_orders', {
    id: x.id, user_id: x.user || null, items: Array.isArray(x.items) ? x.items : [], created_at: x.createdAt || null,
  }));
  (state.inbox || []).forEach((x) => put('inbox_suggestions', {
    id: x.id, user_id: x.user || null, message_id: x.messageId, thread_id: x.threadId, from_name: x.fromName, from_email: x.fromEmail,
    summary: x.summary, task: x.task, due: x.due, priority: x.priority, owner_id: x.owner, company_id: x.companyId, contact_id: x.contactId,
    deal_id: x.dealId, status: x.status, item_id: x.itemId, received_at: x.receivedAt, created_at: x.createdAt,
  }));
  (state.calendarEvents || []).forEach((x) => put('calendar_events', {
    id: x.id, kind: x.kind, title: x.title, day: x.day, end_day: x.endDay, starts_at: x.startsAt, ends_at: x.endsAt, people: x.people,
    created_by: x.createdBy,
  }));

  return rows;
}

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const byPos = (a, b) => a.position - b.position || cmp(a.id, b.id);
const byPosDesc = (a, b) => b.position - a.position || cmp(a.id, b.id); // positions counted from the end
const newest = (col) => (a, b) => cmp(b[col] || '', a[col] || '') || cmp(a.id, b.id);
const oldest = (col) => (a, b) => cmp(a[col] || '', b[col] || '') || cmp(a.id, b.id);
const byDay = (a, b) => cmp(a.day || '', b.day || '') || a.position - b.position || cmp(a.id, b.id);
const groupBy = (list, col) => {
  const m = new Map();
  list.forEach((r) => { if (!m.has(r[col])) m.set(r[col], []); m.get(r[col]).push(r); });
  return m;
};
const kids = (m, parentId, sort) => (m.get(parentId) || []).sort(sort);

// Rows (Maps from flatten/loadAll, or arrays) → every state field except version / mode / me.
// Children whose parent row is missing are left out until it arrives.
// The daily run's row → state.outreachEngine (0030).
const engineOf = (x) => ({
  active: x.active === true, dailyTarget: Number(x.daily_target) || 0, weekdaysOnly: x.weekdays_only !== false, locations: [...(x.locations || [])],
  keywords: [...(x.keywords || [])], titles: [...(x.titles || [])], sizes: [...(x.sizes || [])], perOrg: Number(x.per_org) || 2, day: x.day ?? '',
  dayCount: Number(x.day_count) || 0, dayCredits: Number(x.day_credits) || 0, lastRun: x.last_run ?? '', lastError: x.last_error ?? '',
});

// The outreach voice row → state.outreachVoice (0029).
const voiceOf = (x) => ({
  senderName: x.sender_name ?? '', mailboxId: x.mailbox_id ?? '', homeTld: x.home_tld ?? '', clientLine: x.client_line ?? '',
  clientLineOther: x.client_line_other ?? '', showLine: x.show_line ?? '', optOut: x.opt_out ?? '', asks: [...(x.asks || [])],
  closes: [...(x.closes || [])], signoff: x.signoff ?? '', capabilities: Array.isArray(x.capabilities) ? x.capabilities : [],
  banned: [...(x.banned || [])], hookMonths: Number(x.hook_months) || 18,
});

export function assemble(rowsByTable, { me } = {}) {
  const all = (table) => [...(rowsByTable[table]?.values() ?? [])];

  const updates = groupBy(all('item_updates'), 'item_id');
  const subtasks = groupBy(all('subtasks'), 'item_id');
  const items = groupBy(all('items'), 'group_id');
  const groups = groupBy(all('board_groups'), 'board_id');
  // Projects, Marketing, Outreach, Clients, then Pipeline (BOARD_KEYS); in each, personal boards (by their owner's name)
  // before the team boards in order.
  const names = new Map(all('profiles').map((u) => [u.id, u.name.toLowerCase()]));
  const boardOrder = (a, b) => BOARD_KEYS.indexOf(a.module) - BOARD_KEYS.indexOf(b.module)
    || (a.owner_id ? 0 : 1) - (b.owner_id ? 0 : 1)
    || (a.owner_id ? cmp(names.get(a.owner_id) || '', names.get(b.owner_id) || '') : a.position - b.position)
    || cmp(a.id, b.id);
  const boards = all('boards').filter((b) => BOARD_KEYS.includes(b.module)).sort(boardOrder).map((b) => ({
    id: b.id, module: b.module, name: b.name, owner: b.owner_id ?? '', calendar: b.calendar,
    groups: kids(groups, b.id, byPos).map((g) => ({
      id: g.id, name: g.name, color: g.color,
      items: kids(items, g.id, byPos).map((it) => ({
        id: it.id, name: it.name, values: { ...it.values }, done: it.done,
        updates: kids(updates, it.id, newest('created_at')).map((u) => ({ id: u.id, user: u.user_id ?? '', text: u.text, ts: u.created_at ?? '' })),
        subtasks: kids(subtasks, it.id, byPos).map((s) => ({ id: s.id, text: s.text, done: s.done })),
      })),
    })),
  }));

  const notes = groupBy(all('client_notes'), 'client_id');
  const tasks = groupBy(all('client_tasks'), 'client_id');
  const invoices = groupBy(all('invoices'), 'client_id');
  const lines = groupBy(all('invoice_lines'), 'invoice_id');
  const access = groupBy(all('client_access'), 'client_id');
  const plans = groupBy(all('billing_plans'), 'client_id');
  const usage = groupBy(all('client_usage'), 'client_id');
  const people = groupBy(all('client_contacts'), 'client_id');
  const contracts = groupBy(all('client_contracts'), 'client_id');
  const clients = all('clients').sort(byPosDesc).map((c) => ({
    id: c.id, name: c.name, group: c.group_name, status: c.status, priority: c.priority, next: c.next_step, sector: c.sector,
    contact: c.contact_id ?? '', team: [...c.team], lastContact: c.last_contact ?? '', demo: c.demo, demoUrl: c.demo_url,
    platformUrl: c.platform_url, avatar: c.avatar, abn: c.abn, billingAddress: c.billing_address, source: c.source,
    lifecycle: c.lifecycle || 'customer', domain: c.domain ?? '', phone: c.phone ?? '', city: c.city ?? '',
    contacts: kids(people, c.id, byPos).map(personOf),
    contracts: kids(contracts, c.id, byPosDesc).map((k) => ({
      id: k.id, status: k.status, title: k.title, docId: k.doc_id, docUrl: k.doc_url, startDate: k.start_date ?? '',
      endDate: k.end_date ?? '', annualFee: k.annual_fee, paymentTerms: k.payment_terms, userLimit: k.user_limit,
      platform: k.platform, customisations: k.customisations, mobileApp: k.mobile_app, governingLaw: k.governing_law,
      createdBy: k.created_by ?? '', sentBy: k.sent_by ?? '', sentAt: k.sent_at ?? '', signedAt: k.signed_at ?? '',
    })),
    notes: kids(notes, c.id, newest('created_at')).map((n) => ({ id: n.id, user: n.user_id ?? '', text: n.text, ts: n.created_at ?? '' })),
    tasks: kids(tasks, c.id, byPos).map((x) => ({ id: x.id, text: x.text, done: x.done })),
    invoices: kids(invoices, c.id, byPosDesc).map((inv) => ({
      id: inv.id, number: inv.number, issued: inv.issued ?? '', due: inv.due ?? '', status: inv.status,
      planId: inv.plan_id ?? '', sentAt: inv.sent_at ?? '', paidOn: inv.paid_on ?? '', sentTo: inv.sent_to,
      lines: kids(lines, inv.id, byPos).map((l) => ({ id: l.id, desc: l.description, qty: l.qty, rate: l.rate })),
    })),
    access: kids(access, c.id, byPos).map((a) => ({ id: a.id, name: a.name, email: a.email, role: a.role })),
    plans: kids(plans, c.id, byPos).map((p) => ({
      id: p.id, description: p.description, amount: p.amount, frequency: p.frequency, nextDate: p.next_date ?? '', anchorDay: p.anchor_day,
      active: p.active,
    })),
    // Newest month first.
    usage: kids(usage, c.id, newest('month')).map((u) => ({
      id: u.id, month: u.month ?? '', assets: u.assets, sites: u.sites, seats: u.seats, credits: u.credits, notes: u.notes,
    })),
  }));

  const o = all('org_settings')[0];
  const org = o ? {
    businessName: o.business_name, abn: o.abn, address: o.address, email: o.email, phone: o.phone,
    bankAccountName: o.bank_account_name, bsb: o.bsb, accountNumber: o.account_number,
    paymentTermsDays: o.payment_terms_days, invoicePrefix: o.invoice_prefix,
    contractTemplate: o.contract_template, contractFolder: o.contract_folder,
  } : { ...DEFAULT_ORG };

  const members = groupBy(all('channel_members'), 'channel_id');
  const lastRead = me ? { [me]: {} } : {};
  all('read_state').forEach((r) => { (lastRead[r.user_id] ||= {})[r.channel_id] = r.last_read_at ?? ''; });

  return {
    users: all('profiles')
      .sort((a, b) => cmp(a.name.toLowerCase(), b.name.toLowerCase()) || cmp(a.id, b.id))
      .map((u) => ({ id: u.id, name: u.name, initials: u.initials, color: u.color, email: u.email, role: u.role, active: u.active, timezone: u.timezone || TEAM_TIMEZONE })),
    moduleAccess: all('module_access')
      .sort((a, b) => cmp(a.user_id, b.user_id) || cmp(a.module, b.module))
      .map((a) => ({ userId: a.user_id, module: a.module, level: a.level })),
    org,
    boards,
    deals: all('deals').sort(byPos).map((d) => ({
      id: d.id, name: d.name, sector: d.sector, value: d.value, priority: d.priority, stage: d.stage,
      contact: d.owner_id ?? '', next: d.next_step, contactId: d.contact_id ?? '', source: d.source,
      ...(d.client_id ? { clientId: d.client_id } : {}),
      companyId: d.company_id ?? '', contactIds: [...(d.contact_ids || [])], closeDate: d.close_date ?? '', lostReason: d.lost_reason ?? '',
      createdAt: d.created_at ?? '', stageAt: d.stage_at ?? '', closedAt: d.closed_at ?? '', lostFrom: d.lost_from ?? '',
    })),
    clients,
    looseContacts: all('client_contacts').filter((x) => !x.client_id).sort(byPos).map(personOf),
    contacts: all('contacts').sort(byPosDesc).map((c) => ({
      id: c.id, name: c.name, org: c.org, email: c.email, stage: c.stage, status: c.status, last: c.last_at ?? '', owner: c.owner_id ?? '',
    })),
    emails: all('emails').sort(newest('ts')).map((e) => ({
      id: e.id, kind: e.kind, ...(e.contact_id ? { contactId: e.contact_id } : {}), contact: e.contact,
      subject: e.subject, snippet: e.snippet, ts: e.ts ?? '',
    })),
    sequences: all('sequences').sort(byPos).map((q) => ({
      id: q.id, name: q.name, steps: q.steps, enrolled: q.enrolled, replyRate: q.reply_rate,
    })),
    approvals: all('approvals').sort(newest('ts')).map((a) => ({
      id: a.id, ...(a.contact_id ? { contactId: a.contact_id } : {}), contact: a.contact, subject: a.subject, body: a.body,
      by: a.by_id ?? '', ts: a.ts ?? '',
    })),
    // #general first, then by name.
    channels: all('channels')
      .sort((a, b) => (b.name === 'general') - (a.name === 'general') || cmp(a.name, b.name) || cmp(a.id, b.id))
      .map((ch) => ({ id: ch.id, name: ch.name, members: (members.get(ch.id) || []).map((m) => m.user_id) })),
    messages: all('messages').sort(oldest('ts')).map((m) => ({
      id: m.id, channel: m.channel_id, user: m.user_id ?? '', text: m.text, ts: m.ts ?? '',
    })),
    lastRead,
    routines: all('routines').sort(byPos).map((r) => ({
      id: r.id, title: r.title, category: r.category, minutes: r.minutes, assignee: r.assignee_id, weekdays: [...r.weekdays],
      start: r.start_time ?? '', active: r.active,
    })),
    // By day, then position (numbered within each person's day).
    todos: all('todos').sort(byDay).map((x) => ({
      id: x.id, assignee: x.assignee_id, createdBy: x.created_by ?? '', title: x.title, notes: x.notes, day: x.day ?? '',
      start: x.start_time ?? '', minutes: x.minutes, category: x.category, source: x.source, routineId: x.routine_id ?? '', ref: x.ref,
      done: x.done, doneAt: x.done_at ?? '',
    })),
    timeEntries: all('time_entries').sort(byDay).map((e) => ({
      id: e.id, user: e.user_id, day: e.day ?? '', start: e.start_time ?? '', minutes: e.minutes, category: e.category, note: e.note,
      source: e.source,
    })),
    // By person, then their own order.
    tools: all('work_tools').sort((a, b) => cmp(a.user_id, b.user_id) || byPos(a, b)).map((x) => ({
      id: x.id, user: x.user_id, name: x.name, url: x.url, username: x.username, how: x.how, notes: x.notes, createdBy: x.created_by ?? '',
    })),
    mailboxes: all('outreach_mailboxes').sort(byPos).map((m) => ({
      id: m.id, name: m.name, addresses: [...m.addresses], owner: m.owner_id ?? '', active: m.active,
    })),
    // Newest first (the page puts pinned ones on top).
    outreachNotes: all('outreach_notes').sort(newest('created_at')).map((x) => ({
      id: x.id, mailbox: x.mailbox_id ?? '', pinned: x.pinned, body: x.body, author: x.author_id ?? '', createdAt: x.created_at ?? '',
    })),
    // Newest first.
    crmEntries: all('crm_entries').sort(newest('created_at')).map((x) => ({
      id: x.id, dealId: x.deal_id ?? '', clientId: x.client_id ?? '', kind: x.kind, title: x.title, body: x.body, url: x.url,
      label: x.label, happenedOn: x.happened_on ?? '', attendees: x.attendees, user: x.user_id ?? '', createdAt: x.created_at ?? '',
    })),
    // Automation rules (0021), in their order.
    rules: all('automation_rules').sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || cmp(a.created_at || '', b.created_at || '') || cmp(a.id, b.id))
      .map((r) => ({
        id: r.id, name: r.name, trigger: r.trigger, match: r.match, sourceBoard: r.source_board, boardId: r.board_id, task: r.task,
        owner: r.owner || 'record', dueIn: r.due_in ?? null, priority: r.priority, active: r.active !== false, createdBy: r.created_by ?? '',
        createdAt: r.created_at ?? '',
      })),
    // Task templates (0025), in their order.
    templates: all('task_templates').sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || cmp(a.created_at || '', b.created_at || '') || cmp(a.id, b.id))
      .map((x) => ({ id: x.id, name: x.name, items: Array.isArray(x.items) ? x.items : [], createdBy: x.created_by ?? '', createdAt: x.created_at ?? '' })),
    // Personal task orders (0026): one per person.
    taskOrders: all('task_orders').sort((a, b) => cmp(a.id, b.id))
      .map((x) => ({ id: x.id, user: x.user_id ?? '', items: Array.isArray(x.items) ? x.items : [], createdAt: x.created_at ?? '' })),
    // The AI inbox (0020): newest mail first.
    inbox: all('inbox_suggestions').sort(newest('received_at')).map((x) => ({
      id: x.id, user: x.user_id ?? '', messageId: x.message_id, threadId: x.thread_id, fromName: x.from_name, fromEmail: x.from_email,
      summary: x.summary, task: x.task, due: x.due ?? '', priority: x.priority, owner: x.owner_id ?? '', companyId: x.company_id ?? '',
      contactId: x.contact_id ?? '', dealId: x.deal_id ?? '', status: x.status || 'new', itemId: x.item_id, receivedAt: x.received_at ?? '',
      createdAt: x.created_at ?? '',
    })),
    // In its order (position, then when it was added).
    myList: all('my_list').sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || cmp(a.created_at || '', b.created_at || '') || cmp(a.id, b.id))
      .map((x) => ({ id: x.id, user: x.user_id ?? '', text: x.text ?? '', done: Boolean(x.done), position: x.position ?? 0, createdAt: x.created_at ?? '' })),
    listViews: all('list_views').sort((a, b) => cmp(a.list || '', b.list || '') || (a.position ?? 0) - (b.position ?? 0) || cmp(a.created_at || '', b.created_at || '') || cmp(a.id, b.id))
      .map((v) => ({ id: v.id, user: v.user_id ?? '', list: v.list, name: v.name ?? '', config: v.config || {}, position: v.position ?? 0, createdAt: v.created_at ?? '' })),
    // Newest first.
    proposals: all('proposals').sort((a, b) => cmp(b.created_at || '', a.created_at || '') || cmp(a.id, b.id)).map((x) => ({
      id: x.id, dealId: x.deal_id ?? '', clientId: x.client_id ?? '', number: x.number ?? '', title: x.title ?? '', status: x.status || 'draft',
      issuedOn: x.issued_on ?? '', validUntil: x.valid_until ?? '', intro: x.intro ?? '', terms: x.terms ?? '',
      items: Array.isArray(x.items) ? x.items : [], gst: x.gst !== false, createdBy: x.created_by ?? '', sentAt: x.sent_at ?? '',
      decidedAt: x.decided_at ?? '', createdAt: x.created_at ?? '',
      openedAt: x.opened_at ?? '', lastOpenedAt: x.last_opened_at ?? '', openCount: Number(x.open_count) || 0,
      cover: x.cover && typeof x.cover === 'object' && !Array.isArray(x.cover) ? x.cover : {}, sections: Array.isArray(x.sections) ? x.sections : [],
    })),
    ...(all('outreach_voice')[0] ? { outreachVoice: voiceOf(all('outreach_voice')[0]) } : {}),
    ...(all('outreach_engine')[0] ? { outreachEngine: engineOf(all('outreach_engine')[0]) } : {}),
    outreachDrafts: all('outreach_drafts').sort((a, b) => cmp(b.created_at || '', a.created_at || '') || cmp(a.id, b.id)).map((x) => ({
      id: x.id, companyId: x.company_id ?? '', companyName: x.company_name ?? '', domain: x.domain ?? '', contactIds: [...(x.contact_ids || [])],
      recipients: Array.isArray(x.recipients) ? x.recipients : [], mailboxId: x.mailbox_id ?? '', subject: x.subject ?? '', body: x.body ?? '',
      hook: x.hook && typeof x.hook === 'object' && !Array.isArray(x.hook) ? x.hook : {}, capability: x.capability ?? '', market: x.market || 'other',
      status: x.status || 'draft', gmailDraftId: x.gmail_draft_id ?? '', savedAt: x.saved_at ?? '', sentAt: x.sent_at ?? '',
      createdBy: x.created_by ?? '', createdAt: x.created_at ?? '',
    })),
    outreachSuppress: all('outreach_suppress').sort((a, b) => cmp(a.value, b.value)).map((x) => ({
      id: x.id, value: x.value, reason: x.reason ?? '', until: x.until ?? '', createdBy: x.created_by ?? '', createdAt: x.created_at ?? '',
    })),
    outreachAliases: all('outreach_aliases').sort((a, b) => cmp(a.alias, b.alias)).map((x) => ({
      id: x.id, alias: x.alias, canonical: x.canonical, createdBy: x.created_by ?? '', createdAt: x.created_at ?? '',
    })),
    proposalTemplates: all('proposal_templates').sort((a, b) => cmp(a.name || '', b.name || '') || cmp(a.id, b.id)).map((x) => ({
      id: x.id, name: x.name ?? '', title: x.title ?? '', intro: x.intro ?? '', terms: x.terms ?? '', items: Array.isArray(x.items) ? x.items : [],
      gst: x.gst !== false, cover: x.cover && typeof x.cover === 'object' && !Array.isArray(x.cover) ? x.cover : {},
      sections: Array.isArray(x.sections) ? x.sections : [], createdBy: x.created_by ?? '', createdAt: x.created_at ?? '',
    })),
    // By day, then start time (all-day first).
    calendarEvents: all('calendar_events').sort((a, b) => cmp(a.day || '', b.day || '') || cmp(a.starts_at || '', b.starts_at || '')
      || cmp(a.id, b.id)).map((x) => ({
      id: x.id, kind: x.kind, title: x.title, day: x.day ?? '', endDay: x.end_day ?? '', startsAt: x.starts_at ?? '', endsAt: x.ends_at ?? '',
      people: [...x.people], createdBy: x.created_by ?? '',
    })),
    // undefined when this user can't read Outreach (flatten then sends no settings row).
    ...(all('outreach_settings')[0] ? { outreachSheet: all('outreach_settings')[0].sheet_url } : {}),
    // Newest first.
    payments: all('payments').sort(newest('received_on')).map((p) => ({
      id: p.id, invoiceId: p.invoice_id ?? '', clientId: p.client_id, amount: p.amount, receivedOn: p.received_on ?? '',
      reference: p.reference, statementId: p.statement_id ?? '',
    })),
    bankStatements: all('bank_statements').sort(newest('week_start')).map((b) => ({
      id: b.id, weekStart: b.week_start ?? '', filePath: b.file_path, note: b.note, uploadedBy: b.uploaded_by ?? '', createdAt: b.created_at ?? '',
    })),
    expenses: all('expenses').sort(byPosDesc).map((x) => ({
      id: x.id, date: x.date ?? '', vendor: x.vendor, category: x.category, amount: x.amount, gst: x.gst, clientId: x.client_id ?? '',
      receiptPath: x.receipt_path, notes: x.notes, createdBy: x.created_by ?? '',
    })),
    subscriptions: all('subscriptions').sort(byPos).map((x) => ({
      id: x.id, name: x.name, vendor: x.vendor, category: x.category, amount: x.amount, cycle: x.cycle, renewsOn: x.renews_on ?? '',
      active: x.active, notes: x.notes,
    })),
  };
}

// Keys of rows whose parent chain is present. A row outside it (an item whose group hasn't loaded yet, a read
// position for a channel this user can't see, a group on the old admin board before 0002 moves it) was never in
// state, so its absence from `next` is not a delete.
function reachable(rows) {
  const ok = {};
  const has = (table, key) => (ok[table] ? ok[table].has(key) : Boolean(rows[table]?.has(key)));
  TABLES.forEach(({ name, parent, inState, optional }) => {
    if ((!parent && !inState) || !rows[name]) return;
    ok[name] = new Set([...rows[name]]
      .filter(([, r]) => (!inState || inState(r))
        && (!parent || (optional && r[parent[1]] == null) || has(parent[0], String(r[parent[1]]))))
      .map(([k]) => k));
  });
  return has;
}

// Row maps before/after a change → ops for the sync engine, in TABLES order.
export function diff(prev, next) {
  const ops = [];
  const known = reachable(prev);
  TABLES.forEach(({ name }) => {
    const before = prev[name] || new Map();
    const after = next[name] || new Map();
    after.forEach((row, key) => {
      const old = before.get(key);
      if (!old || stable(old) !== stable(row)) ops.push({ table: name, op: 'upsert', key, row });
    });
    before.forEach((row, key) => {
      if (!after.has(key) && known(name, key)) ops.push({ table: name, op: 'delete', key, row });
    });
  });
  return ops;
}
