// Settings → Export (docs/PHASE2.md §33): everything the signed-in admin can see, as one workbook. A sheet per synced table
// (flatten(): the rows as the database holds them), then the data read on demand (Outreach's sheet rows and Gmail threads,
// Google Calendar meetings), and a Contents sheet first. People are shown by name. Pure, with relative imports, so
// scripts/test-sync.mjs runs it in Node; writing the file (write-excel-file) is the screen's.
import { TABLES, flatten } from '../data/backend/schema.js';

// Friendlier sheet names for the tables whose own names say little; the rest are the table name in words.
const TITLES = {
  profiles: 'People', module_access: 'Module access', org_settings: 'Business details', board_groups: 'Board groups', items: 'Tasks',
  item_updates: 'Task updates', subtasks: 'Subtasks', contacts: 'Outreach contacts', crm_contacts: 'CRM contacts',
  crm_entries: 'Notes meetings links', deal_stage_history: 'Deal stage history', client_notes: 'Client notes (old)',
  client_tasks: 'Client checklist', billing_plans: 'Billing plans', invoice_lines: 'Invoice lines', client_access: 'Client access',
  client_usage: 'Client usage', client_contacts: 'Client contacts', client_contracts: 'Client contracts', bank_statements: 'Bank statements',
  todos: 'To-dos', time_entries: 'Timesheets', work_tools: 'Tools and logins', calendar_events: 'Calendar events',
  outreach_settings: 'Outreach settings', outreach_mailboxes: 'Outreach mailboxes', outreach_notes: 'Outreach notes',
  channel_members: 'Chat channel members', channels: 'Chat channels', messages: 'Chat messages', read_state: 'Chat read state',
  my_list: 'My list', lead_lists: 'Lead lists', suppressions: 'Suppress list',
};
const words = (name) => TITLES[name] || name.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

/** A sheet name Excel accepts: at most 31 characters, none of : \ / ? * [ ], unique in `taken` (a Set it adds to). */
export function sheetName(title, taken = new Set()) {
  const base = String(title || 'Sheet').replace(/[:\\/?*[\]]/g, ' ').trim().slice(0, 31) || 'Sheet';
  let name = base;
  for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${base.slice(0, 31 - String(i).length - 1)} ${i}`;
  taken.add(name.toLowerCase());
  return name;
}

/** One cell's value as the sheet shows it: a person's id as their name, a list as its items joined, an object as JSON,
 *  nothing as ''. Numbers and true/false stay as they are. */
export function cellValue(v, names = new Map()) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number' || typeof v === 'boolean') return v;
  if (Array.isArray(v)) return v.map((x) => (typeof x === 'object' && x !== null ? JSON.stringify(x) : names.get(String(x)) || String(x))).join(', ');
  if (typeof v === 'object') {
    // A task's values: people by name.
    const named = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, Array.isArray(x) ? x.map((y) => names.get(String(y)) || y) : names.get(String(x)) || x]));
    return JSON.stringify(named);
  }
  const s = String(v);
  return names.get(s) || s;
}

/** Rows (objects) → { columns, rows }: the columns every row has, first seen first, and each row's values in that order. */
export function tableOf(objects, names = new Map()) {
  const columns = [];
  const seen = new Set();
  (objects || []).forEach((o) => Object.keys(o || {}).forEach((k) => { if (!seen.has(k)) { seen.add(k); columns.push(k); } }));
  return { columns, rows: (objects || []).map((o) => columns.map((k) => cellValue(o?.[k], names))) };
}

/**
 * Every sheet of the export: Contents first, then a sheet per synced table (in TABLES order; tables the database doesn't
 * have yet, `missing`, are left out), then `extra` ({ title, rows: [object] } each: Outreach emails, Gmail threads, Google
 * meetings). → [{ name, columns, rows }]
 */
export function exportSheets(state, { missing = [], extra = [] } = {}) {
  const flat = flatten(state);
  const names = new Map((state?.users || []).map((u) => [String(u.id), u.name || u.email || String(u.id)]));
  const taken = new Set(['contents']);
  const sheets = [];
  TABLES.filter((t) => !missing.includes(t.name)).forEach((t) => {
    const rows = [...(flat[t.name]?.values() || [])];
    // People: their own sheet keeps the ids (the other sheets show names instead).
    const { columns, rows: values } = tableOf(rows, t.name === 'profiles' ? new Map() : names);
    sheets.push({ name: sheetName(words(t.name), taken), table: t.name, columns, rows: values });
  });
  extra.forEach((x) => {
    const { columns, rows } = tableOf(x.rows, names);
    sheets.push({ name: sheetName(x.title, taken), table: '', columns, rows });
  });
  const contents = { name: 'Contents', table: '', columns: ['Sheet', 'Rows', 'Table'], rows: sheets.map((x) => [x.name, x.rows.length, x.table]) };
  return [contents, ...sheets];
}
