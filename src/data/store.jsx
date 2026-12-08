// Single data seam for the app (docs/BACKEND.md §4, docs/PHASE2.md §5). Every screen uses useStore() →
// { state, actions, sync } with the same state shape in both modes. Demo mode keeps state in localStorage; live mode
// loads it from Supabase, turns each change into row writes and folds other people's changes back in over realtime.
// Every action checks access first (src/lib/access.js) and returns false, changing nothing, when the signed-in user
// can't do it; RLS is the real enforcement.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createSeed, demoMeetings, migrate } from './seed';
import { ALL_STAGES, BOARD_SCHEMAS, DEAL_STAGES, WON, cleanDealPatch, hasDates, isDealTasks, isLead, leadOf, withPeople } from './boards';
import { LIVE, supabase } from '@/data/backend/client';
import { cleanProposalPatch, duplicateProposal, newProposal, proposalContacts, statusChange, templateFromProposal } from '@/lib/proposals';
import { cleanTemplate, templateTasks } from '@/lib/templates';
import { nextRepeatTask } from '@/lib/repeat';
import { LISTS, VIEWS_PER_LIST, cleanConfig, cleanViewName, viewsOf } from '@/lib/listViews';
import { emailRow, emailsForContacts } from '@/lib/crmEmails';
import { TABLES, assemble, columnsKey, diff, flatten, normalizeRow, stable } from '@/data/backend/schema';
import { createSync } from '@/data/backend/sync';
import { GateScreen, Spinner } from '@/components/auth/AuthGate';
import { LEVELS, MODULES, ROLES, STAFF_DEFAULTS, canEdit, canEditBoard, canView, canViewBoard, isAdmin, isSuperadmin } from '@/lib/access';
import { assembleBody, blocksFor, capabilitiesFor, cleanParts, demoParts, domainOf, isHome, lintDraft, parseCapabilities } from '@/lib/outreachDraft';
import { BOARD_MODULES, FIRST_GROUP, FIRST_GROUP_COLOR, GROUP_COLORS, canMoveTask, findBoard, sortedItems, withItemPlaced } from '@/lib/boards';
import { cleanOrder } from '@/lib/taskOrder';
import {
  PLAN_MONTHS, addDays, addMonths, clientCreatedLocal, contactPipelineLocal, ensureTodosLocal, generateDueInvoicesLocal, isPlanDate,
  isYmd, makeTodo, mondayOf, nextInvoiceNumber, termsOf, toHhmm, uid,
} from '@/lib/automations';
import { TEAM_TIMEZONE, browserTimezone, daysBetween, invoiceTotals, localYmd, parseAmount, ymdIn } from '@/lib/format';
import { acceptedValues, alsoAfterMention, boardValues, dueKey, hasClient, hasDeal, itemOfTodo, itemRef, newTaskValues, nextValues, todoForItem, todoItemId } from '@/lib/work';
import { canAddEntry, canChangeEntry, carryDealEntriesLocal, cleanEntry, dropDealEntriesLocal } from '@/lib/crm';
import { cleanListText, listOf, placeLine } from '@/lib/myList';
import {
  LEAD_STATUSES, LIFECYCLES, PROSPECT, allContacts as allContactsOf, canAddCompany, canEditCompany, cleanDomain, findCompany, isProspect,
  companyIdOf, linkDealsToCompanies, stampDeals,
} from '@/lib/companies';
import { alreadyThere, cleanRule, rulesFor, taskFor } from '@/lib/rules';
import { categoryOf } from '@/lib/timesheet';
import { cleanTool } from '@/lib/tools';
import { cleanCalendarEvent } from '@/lib/calendar';
import {
  emailFromRow, filterEmails, filterThreads, gmailBreakdown, gmailDaily, outreachBreakdown, outreachDaily, parseAddresses, threadFromRow,
} from '@/lib/outreach';
import { createContractDoc, googleConnectUrl, sendGoogleEmail, sendInvoiceEmail, sendProposalEmail } from '@/integrations/google';

const KEY = 'assetstack-ops:v1';
// Who has had a day's routine to-dos made in this page load (`${me}|${day}`): My Work asks ensureTodos once per key.
// Demo reset and data adopted from another tab start it again.
export const ensuredTodos = new Set();

// A person's own screen preferences on this device (§47): where each list was left (view, search, filters, sort,
// columns) and the records opened last. Only the store touches localStorage; screens use these.
const PREF = 'cortex:pref:';
export function readPref(key, fallback = null) {
  try {
    const raw = localStorage.getItem(PREF + key);
    return raw ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
}
export function writePref(key, value) {
  try { localStorage.setItem(PREF + key, JSON.stringify(value)); } catch { /* private mode or full: in memory only */ }
}
const SAVED = { state: 'saved', message: '' };
// useStore().missing: tables the database doesn't have yet (live mode, a migration not run; never in demo mode).
const NONE_MISSING = [];
const ROW_KEY = Object.fromEntries(TABLES.map((t) => [t.name, t.key]));
const ROW_PK = Object.fromEntries(TABLES.map((t) => [t.name, (t.onConflict || 'id').split(',')]));
const PAGE = 1000; // PostgREST's default max rows per request
const BUCKET = 'finance'; // private storage bucket for bank screenshots and receipts (admins only)
const DEMO_FILE_WARN = 2 * 1024 * 1024;
const normName = (s) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
const nowIso = () => new Date().toISOString();
const fresh = (list) => (list || []).map((x) => ({ ...x, id: uid() }));
const userExists = (d, userId) => d.users.some((u) => u.id === userId);
// A task's values with Also on (§20) adding only teammates who can see the board (src/lib/work.js taggable offers no
// one else), the key gone when that leaves no one. Applied to the values as saved, after nextValues() (which may move
// the other people of a several-people task there). Those already on it (`had`) stay: someone deactivated or set to
// None for a while is back on their tasks when restored, and the lists already hide what they can't see.
function seeing(d, b, values, had = []) {
  if (!values || !('also' in values)) return values;
  const { also, ...rest } = values;
  const kept = (Array.isArray(also) ? also : []).filter((id) => had.includes(id) || (userExists(d, id) && canViewBoard(d, b, id)));
  return kept.length ? { ...rest, also: kept } : rest;
}

// Money and counts are numbers in state: '1,200' → 1200, anything unparseable → 0 (or the fallback).
const toNum = (v) => { const n = typeof v === 'number' ? v : parseAmount(v); return Number.isFinite(n) ? n : 0; };
const toInt = (v, fallback = 0) => { const n = parseInt(v, 10); return Number.isFinite(n) && n >= 0 ? n : fallback; };
const textOf = (v) => String(v ?? '');
const ymdOr = (v, fallback = '') => (isYmd(v) ? v : fallback);

// Only admins approve, send, void or mark invoices paid; until an invoice leaves these it isn't issued.
const ADMIN_STATUSES = ['Approved', 'Sent', 'Paid', 'Void'];
const UNISSUED = ['Draft', 'Awaiting approval'];
// Invoices are dated on the business day (Sydney), wherever the admin is.
const teamToday = () => ymdIn(TEAM_TIMEZONE);
const CONTRACT_STATUSES = ['Draft', 'Sent for signature', 'Signed', 'Cancelled'];
const lowerTrim = (v) => textOf(v).trim().toLowerCase();

// A client's person (client.contacts[]), cleaned. Not an outreach contact (state.contacts).
const cleanPerson = (x = {}, id = uid()) => ({
  id, name: textOf(x.name).trim(), role: textOf(x.role).trim(), email: lowerTrim(x.email), phone: textOf(x.phone).trim(),
  billing: Boolean(x.billing),
  // 0018: the contact's owner (a teammate's id or ''), lead status and when it was added.
  owner: textOf(x.owner), leadStatus: Object.hasOwn(LEAD_STATUSES, x.leadStatus) ? x.leadStatus : '', createdAt: x.createdAt || nowIso(),
});

// A contract's Key Details as typed (the Doc is filled from these). Dates must be real days, or empty.
const cleanContract = (k = {}) => ({
  title: textOf(k.title).trim(), startDate: ymdOr(k.startDate), endDate: ymdOr(k.endDate), annualFee: toNum(k.annualFee),
  paymentTerms: textOf(k.paymentTerms).trim(), userLimit: textOf(k.userLimit).trim(), platform: textOf(k.platform).trim(),
  customisations: textOf(k.customisations).trim(), mobileApp: textOf(k.mobileApp).trim(), governingLaw: textOf(k.governingLaw).trim(),
});

// Once nothing awaits approval, the admins' "Approve invoices" to-dos are done.
function tickApproveTodos(d) {
  if (d.clients.some((c) => c.invoices.some((i) => i.status === 'Awaiting approval'))) return;
  d.todos.forEach((t) => {
    if (t.source === 'automation' && t.ref.startsWith('approve:') && !t.done) Object.assign(t, { done: true, doneAt: nowIso() });
  });
}

function load() {
  let data = null;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.version === 1) data = migrate(parsed);
    }
  } catch { /* storage unavailable or unreadable: fall back to seed */ }
  return { ...(data || createSeed()), mode: 'demo' };
}

// `mode` is set by the provider, never saved.
const persist = ({ mode: _mode, ...data }) => JSON.stringify(data);

// Storage path for an upload: statements/<uuid>-<file> or receipts/<uuid>-<file>.
const storagePath = (folder, file) => `${folder}/${uid()}-${textOf(file?.name || 'file').replace(/[^\w.-]+/g, '-').slice(-80)}`;
const readDataUrl = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});

// A mailbox name the sheet can't have as a tab: empty, Summary / Notes (the sync's own tabs), or another mailbox's.
function mailboxNameTaken(d, name, id = '') {
  const n = String(name ?? '').trim().toLowerCase();
  return !n || n === 'summary' || n === 'notes' || (d.mailboxes || []).some((m) => m.id !== id && String(m.name).trim().toLowerCase() === n);
}

// Another channel, one this user can't see, has the name: the next -2, -3 … instead.
function nextChannelName(d, name) {
  const m = String(name).match(/^(.*)-(\d{1,2})$/);
  const [base, from] = m ? [m[1], +m[2] + 1] : [name, 2];
  const taken = new Set(d.channels.map((c) => c.name));
  let i = from;
  while (taken.has(`${base}-${i}`)) i++;
  return `${base}-${i}`;
}

// Chat read positions are per viewer and only move forward.
function markSeen(d, chId, ts) {
  const mine = d.lastRead[d.me] || {};
  d.lastRead[d.me] = { ...mine, [chId]: (mine[chId] || '') > ts ? mine[chId] : ts };
}

const StoreContext = createContext(null);

function findItem(state, boardId, itemId) {
  for (const g of findBoard(state, boardId)?.groups || []) {
    const it = g.items.find((i) => i.id === itemId);
    if (it) return { group: g, item: it };
  }
  return {};
}

const firstGroup = (module) => ({ id: uid(), name: FIRST_GROUP[module] || 'To do', color: FIRST_GROUP_COLOR, items: [] });
// One step up (-1) or down (1) in a list; false at either end.
function step(list, i, dir) {
  const j = i + (dir < 0 ? -1 : 1);
  if (i < 0 || j < 0 || j >= list.length) return false;
  [list[i], list[j]] = [list[j], list[i]];
  return true;
}

const findClient = (d, clientId) => d.clients.find((c) => c.id === clientId);
const findInvoice = (d, clientId, invId) => findClient(d, clientId)?.invoices.find((i) => i.id === invId);

// `people` is who the item starts with (the person adding it) unless the record names its own.
const newItem = (r, people = []) => {
  const values = withPeople({ status: 'Not started', people, ...r.values });
  return { ...r, id: uid(), name: r.name, values, done: values.status === 'Done', updates: fresh(r.updates), subtasks: fresh(r.subtasks) };
};

const newClient = (d, r) => ({
  group: 'Onboarding', status: 'Onboarding', priority: 'P2', next: '', sector: '', contact: d.me, team: [d.me],
  lastContact: '', demo: '', demoUrl: '', platformUrl: '', avatar: '#3b82f6', abn: '', billingAddress: '',
  ...r,
  source: leadOf(r), // the Lead (0013): '' | 'lyco' | 'assetstack'
  id: uid(), notes: fresh(r.notes), tasks: fresh(r.tasks), access: fresh(r.access), plans: fresh(r.plans), usage: fresh(r.usage),
  contacts: (r.contacts || []).map((x) => cleanPerson(x)), contracts: fresh(r.contracts),
  invoices: (r.invoices || []).map((inv) => ({ planId: '', sentAt: '', paidOn: '', sentTo: '', ...inv, id: uid(), lines: fresh(inv.lines) })),
});

const newContact = (d, r) => ({
  org: '', email: '', stage: 'Opportunity', status: 'New', last: nowIso(), owner: d.me, ...r, id: uid(),
});

const newDeal = (r) => {
  const { clientId: _clientId, ...rest } = r;
  return {
    sector: '', value: 0, priority: 'P2', stage: 'Opportunities', contact: '', next: '', contactId: '', companyId: '', contactIds: [],
    closeDate: '', lostReason: '', ...rest, source: leadOf(rest), id: uid(),
  };
};


// `prev` is the plan before the edit: a date that isn't a real day this century keeps the previous one ('' clears it).
// The billing day follows the date someone picks; generating invoices moves the date on and keeps it.
const cleanPlan = (p, id, prev = {}) => {
  const nextDate = p.nextDate === '' || isPlanDate(p.nextDate) ? p.nextDate : prev.nextDate || '';
  return {
    id, description: textOf(p.description), amount: toNum(p.amount), frequency: PLAN_MONTHS[p.frequency] ? p.frequency : 'monthly',
    nextDate, anchorDay: nextDate === prev.nextDate ? toInt(prev.anchorDay) : toInt(nextDate.slice(8, 10)), active: p.active !== false,
  };
};

// null when the assignee isn't a team member.
const cleanRoutine = (d, r, id) => (userExists(d, r.assignee) ? {
  id, title: textOf(r.title), category: r.category || 'Other', minutes: toInt(r.minutes, 30), assignee: r.assignee,
  weekdays: [...new Set((r.weekdays || []).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 7))].sort((a, b) => a - b),
  start: toHhmm(r.start), active: r.active !== false,
} : null);

// Amount includes GST; GST defaults to amount / 11.
const cleanExpense = (x, id) => {
  const amount = toNum(x.amount);
  return {
    id, date: ymdOr(x.date, localYmd()), vendor: textOf(x.vendor), category: x.category || 'Other', amount,
    gst: x.gst === undefined || x.gst === '' ? Math.round((amount * 100) / 11) / 100 : toNum(x.gst), clientId: x.clientId || '',
    receiptPath: textOf(x.receiptPath), notes: textOf(x.notes), createdBy: x.createdBy || '',
  };
};

const cleanSubscription = (x, id) => ({
  id, name: textOf(x.name), vendor: textOf(x.vendor), category: x.category || 'Software', amount: toNum(x.amount),
  cycle: x.cycle === 'annually' ? 'annually' : 'monthly', renewsOn: ymdOr(x.renewsOn), active: x.active !== false, notes: textOf(x.notes),
});

// Records whose name is new (case-insensitive, also within the batch) → built entries; the rest are counted as skipped.
function takeNew(existing, records, build, result) {
  const seen = new Set(existing.map((x) => normName(x.name)));
  const out = [];
  (records || []).forEach((r) => {
    const name = normName(r?.name);
    if (!name || seen.has(name)) { result.skipped++; return; }
    seen.add(name);
    out.push(build(r));
  });
  result.added = out.length;
  return out;
}

// Every action edits a draft through mutate(fn) and may return a value (a new id, an import count). Returning false
// means refused: mutate then saves nothing. `mode` supplies what differs per mode: reset / setMe / signOut (public),
// read (fn of the current state), rpc + pull (live), the finance file store (upload, fileUrl, removeFile), and missing
// (live: whether a table's migration hasn't run yet, so its actions refuse).
// Demo mode's copy of 0010's forgetting: a mailbox's Gmail connection, threads and messages go together.
function forgetGmail(d, mailboxId) {
  if (d.outreachGmail) delete d.outreachGmail[mailboxId];
  if (d.outreachThreads) d.outreachThreads = d.outreachThreads.filter((t) => t.mailbox !== mailboxId);
  if (d.outreachMessages) d.outreachMessages = d.outreachMessages.filter((x) => x.mailbox !== mailboxId);
}

function createActions(mutate, mode) {
  // Live mode before a table's migration has run: its actions refuse (there is nowhere to save to).
  const absent = (table) => Boolean(mode.missing?.(table));
  // Live mode before 0018 has run: companies, contacts and deals save without its columns, so what needs them refuses
  // (prospects, contacts at no company, a deal's company, contacts, close date and lost reason).
  const crmReady = () => !absent(columnsKey('clients')) && !absent(columnsKey('deals')) && !absent(columnsKey('client_contacts'));
  // Automation rules (0021, §35): the tasks an event's rules make, added in the same change, as the person making it
  // (a board they can't edit is passed over; a task already open there for the same deal or company isn't made twice).
  // ctx: { owner, vars: { deal, company, task, stage }, deal, client }. → how many tasks were added
  const runRules = (d, event, ctx) => {
    if (absent('automation_rules')) return 0;
    let added = 0;
    rulesFor(d, event).forEach((rule) => {
      const b = findBoard(d, rule.boardId);
      if (!b || !canEditBoard(d, b)) return;
      const spec = taskFor(rule, { today: localYmd(), me: d.me, ...ctx }, d.users);
      if (!spec || alreadyThere(b, spec)) return;
      if (!b.groups.length) b.groups.push(firstGroup(b.module));
      const item = newItem({ name: spec.name, values: {} }, [d.me]);
      item.values = boardValues(b, seeing(d, b, newTaskValues({
        people: [spec.owner], ...(spec.priority ? { priority: spec.priority } : {}), ...(spec.due ? { [dueKey(b)]: spec.due } : {}),
        ...(spec.client ? { client: spec.client } : {}), ...(spec.deal ? { deal: spec.deal } : {}),
      }, { me: d.me, now: nowIso() })));
      item.updates.unshift({ id: uid(), user: d.me, text: `Added by the automation “${rule.name || rule.task}”.`, ts: nowIso() });
      b.groups[0].items.push(item);
      added++;
    });
    return added;
  };
  const companyCtx = (d, c) => ({ owner: c.contact || d.me, vars: { company: c.name }, client: c.id });
  const dealCtx = (d, x) => {
    const company = findCompany(d, x.companyId || x.clientId);
    return { owner: x.contact || company?.contact || d.me, vars: { deal: x.name, company: company?.name || x.name, stage: x.stage }, deal: x.id, client: company?.id || '' };
  };

  // CRM contacts from a CSV (Settings → Import): each at its company (by name; one not in Cortex yet comes in as a lead),
  // or none. A person already here (same email, or same name at the same company) or repeated in the file is skipped,
  // as is one whose company the importer can't edit. False when they can add none at all.
  const importPeople = (d, records, result) => {
    if (!canAddCompany(d, 'lead') && !canEdit(d, 'clients')) return false;
    const norm = (v) => String(v ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
    const seen = new Set(allContactsOf(d).flatMap((x) => [x.email && `e:${norm(x.email)}`, `n:${norm(x.name)}|${x.companyId}`]).filter(Boolean));
    (records || []).forEach((r) => {
      let company = r.company ? d.clients.find((c) => norm(c.name) === norm(r.company)) : null;
      const keysOf = (cid) => [r.email && `e:${norm(r.email)}`, `n:${norm(r.name)}|${cid}`].filter(Boolean);
      if (keysOf(company?.id || '').some((k) => seen.has(k))) { result.skipped++; return; }
      if (!company && r.company) {
        if (!crmReady() || !canAddCompany(d, 'lead')) { result.skipped++; return; }
        company = newClient(d, { name: r.company.trim().replace(/\s+/g, ' '), sector: '', lastContact: '', contact: r.owner || d.me, status: '', group: '', priority: '' });
        Object.assign(company, { lifecycle: 'lead', domain: '', phone: '', city: '' });
        d.clients.unshift(company);
      }
      if ((!company && !crmReady()) || !canEditCompany(d, company)) { result.skipped++; return; }
      const x = cleanPerson({ ...r, owner: userExists(d, r.owner) ? r.owner : d.me });
      if (company) company.contacts.push(x); else (d.looseContacts ||= []).push(x);
      keysOf(company?.id || '').forEach((k) => seen.add(k));
      result.added++;
    });
    return true;
  };
  // Deals from a CSV (§42): `company` (a name) becomes `companyId`: the company by name, else a new opportunity when the
  // importer may add one (a name that matches nothing is otherwise left for the deal-to-company linker). Before 0018 has
  // run, no company or close date.
  const linkImportedDeals = (d, records) => {
    const norm = (v) => String(v ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
    return (records || []).map((r) => {
      if (!r) return r;
      const { company: name = '', ...rest } = r;
      if (!crmReady()) { delete rest.closeDate; return rest; }
      if (!name.trim()) return rest;
      let company = d.clients.find((c) => norm(c.name) === norm(name));
      // No new company for a row that's already a deal here (it's skipped, or fills in its contact's $0 deal).
      const known = d.deals.some((x) => norm(x.name) === norm(rest.name));
      if (!company && !known && canAddCompany(d, 'opportunity')) {
        company = newClient(d, { name: name.trim().replace(/\s+/g, ' '), sector: rest.sector || '', lastContact: '', contact: rest.contact || d.me, status: '', group: '', priority: '' });
        Object.assign(company, { lifecycle: 'opportunity', domain: '', phone: '', city: '', source: rest.source || '' });
        d.clients.unshift(company);
      }
      return company ? { ...rest, companyId: company.id } : rest;
    });
  };
  // fn runs only when the signed-in user may do it; otherwise false and nothing changes.
  const editing = (module, fn) => mutate((d) => (canEdit(d, module) ? fn(d) : false));
  const admin = (fn) => mutate((d) => (isAdmin(d) ? fn(d) : false));
  // fn runs only when the signed-in user can edit that board (src/lib/access.js boardLevel).
  const onBoard = (boardId, fn) => mutate((d) => {
    const b = findBoard(d, boardId);
    return b && canEditBoard(d, b) ? fn(d, b) : false;
  });
  // Team boards (the sub-menus under the board modules: Projects, Marketing, Outreach, Clients) are the admins' to add,
  // rename, order and delete.
  const onTeamBoard = (boardId, fn) => admin((d) => {
    const b = findBoard(d, boardId);
    return b && !b.owner ? fn(d, b) : false;
  });
  // Your own to-dos, or anyone's for admins.
  const mayTodo = (d, t) => Boolean(t) && (t.assignee === d.me || isAdmin(d));
  // Calendar events (0009): any active teammate adds one; the one who added it, or an admin, edits and deletes it.
  const meActive = (d) => d.users.some((u) => u.id === d.me && u.active !== false);
  const mayEvent = (d, x) => Boolean(x) && meActive(d) && (x.createdBy === d.me || isAdmin(d));
  // The database keeps one to-do per routine, person and day, and one automation to-do per ref, person and day; the app
  // keeps one Do today to-do per task, person and day (src/lib/work.js).
  const clashes = (d, t, day, assignee) => d.todos.some((x) => x.id !== t.id && x.assignee === assignee && x.day === day
    && ((t.routineId && x.routineId === t.routineId) || (t.source === 'automation' && x.source === 'automation' && x.ref === t.ref)
      || (todoItemId(t) && todoItemId(x) === todoItemId(t))));

  const actions = {
    reset: mode.reset,
    setMe: mode.setMe,
    signOut: mode.signOut,

    // ── People, access, business details ──

    // Admins edit anyone's name, initials and colour; staff their own. Role, active and email are the SuperAdmin's,
    // and the last active SuperAdmin can't be demoted or deactivated.
    updateProfile: (userId, patch = {}) => mutate((d) => {
      const u = d.users.find((x) => x.id === userId);
      if (!u) return false;
      const guarded = ['role', 'active', 'email'].some((k) => k in patch && patch[k] !== u[k]);
      if (guarded ? !isSuperadmin(d) : !(isAdmin(d) || userId === d.me)) return false;
      if ('role' in patch && !ROLES.includes(patch.role)) return false;
      const demotes = ('role' in patch && patch.role !== 'superadmin') || patch.active === false;
      const supers = d.users.filter((x) => x.role === 'superadmin' && x.active !== false);
      if (demotes && supers.length === 1 && supers[0].id === userId) return false;
      Object.assign(u, patch, { id: u.id });
      return true;
    }),
    // SuperAdmin only. Setting a module back to the staff default removes the override.
    setModuleAccess: (userId, module, level) => mutate((d) => {
      if (!isSuperadmin(d) || !userExists(d, userId) || !MODULES.includes(module) || !LEVELS.includes(level)) return false;
      const i = d.moduleAccess.findIndex((x) => x.userId === userId && x.module === module);
      if (level === STAFF_DEFAULTS[module]) {
        if (i >= 0) d.moduleAccess.splice(i, 1);
      } else if (i >= 0) {
        d.moduleAccess[i].level = level;
      } else {
        d.moduleAccess.push({ userId, module, level });
      }
      return true;
    }),
    updateOrg: (patch) => admin((d) => {
      d.org = { ...d.org, ...patch };
      return true;
    }),

    // Bulk add from src/lib/importers.js (records already in state shape). Names that already exist, or repeat
    // in the file, are skipped. Tasks go into options.board, in group options.groupId or a new group named
    // options.groupName. → { added, skipped }, or false without edit access to where they go.
    importRecords: (kind, records, options = {}) => mutate((d) => {
      const result = { added: 0, skipped: 0 };
      const target = kind === 'tasks' ? findBoard(d, options.board) : null;
      const module = { clients: 'clients', contacts: 'outreach', deals: 'pipeline', people: 'crm', tasks: target?.module }[kind];
      if (!module) {
        result.skipped = records?.length || 0;
        return result;
      }
      if (kind === 'people') return importPeople(d, records, result) ? result : false;
      if (kind === 'tasks' ? !canEditBoard(d, target) : !canEdit(d, module)) return false;
      if (kind === 'clients') {
        const added = takeNew(d.clients, records, (r) => newClient(d, r), result);
        d.clients.unshift(...added);
        if (!mode.live) added.forEach((c) => clientCreatedLocal(d, c.id)); // live: the client_contract_todo trigger
      } else if (kind === 'contacts') {
        const added = takeNew(d.contacts, records, (r) => newContact(d, r), result);
        d.contacts.unshift(...added);
        if (!mode.live) added.forEach((c) => contactPipelineLocal(d, c.id, '')); // live: the contact_pipeline trigger
      } else if (kind === 'deals') {
        records = linkImportedDeals(d, records); // eslint-disable-line no-param-reassign
        // Imported contacts that replied already made their $0 deal (the contact automation): the deal's row in the file
        // fills it in instead of being skipped as a duplicate. It stays linked to its contact.
        const made = new Map(d.deals.filter((x) => x.contactId && !toNum(x.value)).map((x) => [normName(x.name), x]));
        let filled = 0;
        const rest = (records || []).filter((r) => {
          const x = made.get(normName(r?.name));
          if (!x) return true;
          made.delete(normName(r?.name)); // a repeat in the file is still a duplicate
          const { id: _id, name: _name, contactId: _contactId, clientId: _clientId, ...fields } = r;
          Object.entries(fields).forEach(([k, v]) => { if (v !== '' && v != null) x[k] = v; });
          filled++;
          return false;
        });
        const added = takeNew(d.deals, rest, newDeal, result);
        d.deals.push(...added);
        result.added += filled;
      } else {
        const board = target;
        const items = takeNew(board.groups.flatMap((g) => g.items), records, (r) => newItem(r), result);
        if (items.length) {
          let g = board.groups.find((x) => x.id === options.groupId);
          if (!g) {
            g = { id: uid(), name: String(options.groupName || '').trim() || 'Imported', color: '#d6e4ff', items: [] };
            board.groups.push(g);
          }
          g.items.push(...items);
        }
      }
      return result;
    }),

    // ── Boards (BOARD_MODULES): team boards are the admins'; groups and tasks need edit access to the board ──

    // A new team board at the end of its module, with one group. → id
    addBoard: (module, name) => admin((d) => {
      const title = textOf(name).trim();
      if (!BOARD_MODULES.includes(module) || !title) return false;
      const b = { id: uid(), module, name: title, owner: '', calendar: false, groups: [firstGroup(module)] };
      const last = d.boards.reduce((at, x, i) => (x.module === module ? i : at), -1);
      d.boards.splice(last + 1, 0, b);
      return b.id;
    }),
    renameBoard: (boardId, name) => onTeamBoard(boardId, (d, b) => {
      const title = textOf(name).trim();
      if (!title) return false;
      b.name = title;
      return true;
    }),
    // Show or hide a team board's calendar of this month above its tasks (0009; boards with a date column).
    setBoardCalendar: (boardId, on) => onTeamBoard(boardId, (d, b) => {
      if (!hasDates(BOARD_SCHEMAS[b.module]) || Boolean(b.calendar) === Boolean(on)) return false;
      b.calendar = Boolean(on);
      return true;
    }),
    // Among its module's team boards (the ones in its menu: not Deal tasks, §25).
    moveBoard: (boardId, dir) => onTeamBoard(boardId, (d, b) => {
      if (isDealTasks(b)) return false;
      const at = d.boards.map((x, i) => (x.module === b.module && !x.owner && !isDealTasks(x) ? i : -1)).filter((i) => i >= 0);
      const k = at.indexOf(d.boards.indexOf(b));
      const j = k + (dir < 0 ? -1 : 1);
      if (k < 0 || j < 0 || j >= at.length) return false;
      [d.boards[at[k]], d.boards[at[j]]] = [d.boards[at[j]], d.boards[at[k]]];
      return true;
    }),
    // With its groups, tasks, subtasks and updates.
    removeBoard: (boardId) => onTeamBoard(boardId, (d, b) => {
      d.boards = d.boards.filter((x) => x !== b);
      return true;
    }),

    // Into `groupId` (else the board's first group; a board with none gets one), with you as its owner unless `values`
    // (New task: owner, priority, due, client …) say otherwise; a task made for someone else waits on them to accept it
    // (src/lib/work.js newTaskValues). → id
    addItem: (boardId, groupId, name = 'New task', values = null) => onBoard(boardId, (d, b) => {
      if (!b.groups.length) b.groups.push(firstGroup(b.module));
      const g = b.groups.find((x) => x.id === groupId) || b.groups[0];
      const item = newItem({ name: textOf(name).trim() || 'New task', values: {} }, [d.me]);
      if (values) {
        item.values = boardValues(b, seeing(d, b, newTaskValues(values, { me: d.me, now: nowIso() })));
        item.done = item.values.status === 'Done';
      }
      g.items.push(item);
      return item.id; // so the caller can open it
    }),
    // The owner accepts a task someone handed them (Waiting on you on the Dashboard).
    acceptItem: (boardId, itemId) => onBoard(boardId, (d) => {
      const { item } = findItem(d, boardId, itemId);
      const values = item && acceptedValues(item.values, { me: d.me, now: nowIso() });
      if (!values) return false;
      item.values = values;
      return true;
    }),
    // Values as the board keeps them (src/lib/work.js boardValues: a Department only on team boards, '' for the board's
    // own; Also on only where it has one, and only teammates).
    updateItem: (boardId, itemId, patch = {}) => onBoard(boardId, (d, b) => {
      const { item } = findItem(d, boardId, itemId);
      if (!item) return false;
      const { values, id: _id, updates: _updates, subtasks: _subtasks, ...rest } = patch;
      if ('name' in rest && !textOf(rest.name).trim()) delete rest.name; // a task always has a name
      const wasDone = item.done;
      Object.assign(item, rest);
      if (values) {
        const had = Array.isArray(item.values?.also) ? item.values.also : [];
        const before = item.values?.status;
        item.values = boardValues(b, seeing(d, b, nextValues(item.values, values, { me: d.me, now: nowIso() }), had)); // handing it over records who and when
        if ('status' in values) item.done = item.values.status === 'Done'; // done always follows status
        if ('status' in values && item.values.status && item.values.status !== before) {
          const v = item.values;
          const company = findCompany(d, v.client) || findCompany(d, d.deals.find((x) => x.id === v.deal)?.companyId);
          runRules(d, { trigger: 'task_status', value: v.status, board: b.id }, {
            owner: Array.isArray(v.people) && v.people[0] ? v.people[0] : d.me, deal: v.deal || '', client: company?.id || '',
            vars: { task: item.name, deal: d.deals.find((x) => x.id === v.deal)?.name || '', company: company?.name || '', stage: v.status },
          });
        }
      }
      // A recurring task (§58) adds the next one when it's finished, once, after itself in its group.
      if (item.done && !wasDone) {
        const next = nextRepeatTask(item, { dueKey: dueKey(b), today: localYmd(), makeId: uid });
        if (next) {
          const g = b.groups.find((x) => x.items.includes(item));
          next.values = boardValues(b, next.values); // same owner, nothing to accept
          g.items.splice(g.items.indexOf(item) + 1, 0, next);
          item.values = { ...item.values, repeatedTo: next.id };
        }
      }
      return true;
    }),
    deleteItem: (boardId, itemId) => onBoard(boardId, (d, b) => {
      if (!findItem(d, boardId, itemId).item) return false;
      b.groups.forEach((g) => { g.items = g.items.filter((i) => i.id !== itemId); });
      return true;
    }),
    // To another group, on this board or another board you can edit: within one person's page, or between team boards
    // (of any module once 0026 has run, §56; before it within a module; same_audience), to the end of the group (the
    // target board's first group when no group is named).
    moveItem: (boardId, itemId, { board: toBoardId = boardId, group: toGroupId } = {}) => onBoard(boardId, (d, b) => {
      const { group, item } = findItem(d, boardId, itemId);
      const to = findBoard(d, toBoardId);
      if (!item || !canMoveTask(b, to, { crossModule: !absent('task_orders') }) || !canEditBoard(d, to)) return false;
      if (!to.groups.length) to.groups.push(firstGroup(to.module));
      const g = to.groups.find((x) => x.id === toGroupId) || to.groups[0];
      if (g === group) return false;
      group.items = group.items.filter((i) => i !== item);
      g.items.push(item);
      return true;
    }),
    // Within the board: to group `toGroupId`, just before task `beforeId` (null: the group's end). Dragging in the Table
    // view (src/components/board/TableView.jsx).
    placeItem: (boardId, itemId, toGroupId, beforeId = null) => onBoard(boardId, (d, b) => {
      const next = withItemPlaced(b.groups, itemId, toGroupId, beforeId);
      if (!next) return false;
      b.groups = next;
      return true;
    }),
    // Sort in the board's top bar: every group's tasks in a new saved order, 'due' (the soonest due first) or 'priority'
    // (Urgent first); people drag them about from there. Only on boards with that column.
    sortItems: (boardId, by) => onBoard(boardId, (d, b) => {
      const cols = BOARD_SCHEMAS[b.module]?.columns || [];
      const date = cols.find((c) => c.type === 'date');
      const priority = cols.find((c) => c.key === 'priority');
      if (!(by === 'due' ? date : by === 'priority' ? priority : null)) return false;
      const opts = { dateKey: date?.key, priorities: Object.keys(priority?.options || {}) };
      let changed = false;
      b.groups.forEach((g) => {
        const next = sortedItems(g.items, by, opts);
        if (next.some((it, n) => it !== g.items[n])) { g.items = next; changed = true; }
      });
      return changed;
    }),

    // Groups (Active, Backlog …) on a board. → id
    addGroup: (boardId, name) => onBoard(boardId, (d, b) => {
      const color = GROUP_COLORS[b.groups.length % GROUP_COLORS.length];
      const g = { id: uid(), name: textOf(name).trim() || 'New group', color, items: [] };
      b.groups.push(g);
      return g.id;
    }),
    renameGroup: (boardId, groupId, name) => onBoard(boardId, (d, b) => {
      const g = b.groups.find((x) => x.id === groupId);
      const title = textOf(name).trim();
      if (!g || !title) return false;
      g.name = title;
      return true;
    }),
    moveGroup: (boardId, groupId, dir) => onBoard(boardId, (d, b) => step(b.groups, b.groups.findIndex((x) => x.id === groupId), dir)),
    // With its tasks.
    removeGroup: (boardId, groupId) => onBoard(boardId, (d, b) => {
      if (!b.groups.some((x) => x.id === groupId)) return false;
      b.groups = b.groups.filter((x) => x.id !== groupId);
      return true;
    }),

    // Someone @named in an update sees it in My Work → Mentions (src/lib/work.js); the task's owner stays as it is.
    // An @Name in it puts them on the task's Also on (§57: never Owner), where you can edit the board.
    addUpdate: (boardId, itemId, text) => onBoard(boardId, (d, b) => {
      const { item } = findItem(d, boardId, itemId);
      if (!item || !textOf(text).trim()) return false;
      item.updates.unshift({ id: uid(), user: d.me, text: textOf(text).trim(), ts: nowIso() });
      const also = canEditBoard(d, b) ? alsoAfterMention(d, b, item, textOf(text), d.me) : null;
      if (also) item.values = boardValues(b, { ...item.values, also });
      return true;
    }),
    // Your own updates, or anyone's for admins (as the database allows).
    editUpdate: (boardId, itemId, updateId, text) => onBoard(boardId, (d) => {
      const u = findItem(d, boardId, itemId).item?.updates.find((x) => x.id === updateId);
      if (!u || !(u.user === d.me || isAdmin(d)) || !textOf(text).trim()) return false;
      u.text = textOf(text).trim();
      return true;
    }),
    removeUpdate: (boardId, itemId, updateId) => onBoard(boardId, (d) => {
      const { item } = findItem(d, boardId, itemId);
      const u = item?.updates.find((x) => x.id === updateId);
      if (!u || !(u.user === d.me || isAdmin(d))) return false;
      item.updates = item.updates.filter((x) => x !== u);
      return true;
    }),
    addSubtask: (boardId, itemId, text) => onBoard(boardId, (d) => {
      const { item } = findItem(d, boardId, itemId);
      if (!item || !textOf(text).trim()) return false;
      item.subtasks.push({ id: uid(), text: textOf(text).trim(), done: false });
      return true;
    }),
    toggleSubtask: (boardId, itemId, subId) => onBoard(boardId, (d) => {
      const s = findItem(d, boardId, itemId).item?.subtasks.find((x) => x.id === subId);
      if (!s) return false;
      s.done = !s.done;
      return true;
    }),
    renameSubtask: (boardId, itemId, subId, text) => onBoard(boardId, (d) => {
      const s = findItem(d, boardId, itemId).item?.subtasks.find((x) => x.id === subId);
      if (!s || !textOf(text).trim()) return false;
      s.text = textOf(text).trim();
      return true;
    }),
    removeSubtask: (boardId, itemId, subId) => onBoard(boardId, (d) => {
      const { item } = findItem(d, boardId, itemId);
      if (!item?.subtasks.some((x) => x.id === subId)) return false;
      item.subtasks = item.subtasks.filter((x) => x.id !== subId);
      return true;
    }),

    // ── My Work ──

    // Do today: a to-do on `assignee`'s `day` (yours and today by default) for a board task you can see, named after it
    // and filed under its department's category (src/lib/timesheet.js categoryOf), once per task, person and day
    // (src/lib/work.js). → the to-do's id
    addTodoForItem: (boardId, itemId, { day, assignee } = {}) => mutate((d) => {
      const b = findBoard(d, boardId);
      const { item } = findItem(d, boardId, itemId);
      const who = assignee || d.me;
      const on = ymdOr(day, localYmd());
      if (!b || !item || !canViewBoard(d, b) || !canViewBoard(d, b, who) || !userExists(d, who) || (who !== d.me && !isAdmin(d))) return false;
      if (todoForItem(d.todos, item.id, who, on)) return false;
      const t = makeTodo({
        assignee: who, createdBy: d.me, title: textOf(item.name).trim() || 'Untitled task', day: on, minutes: 30,
        category: categoryOf(b, item), ref: itemRef(item.id),
      });
      d.todos.push(t);
      return t.id;
    }),
    // Staff add to their own list; admins to anyone's. → id
    addTodo: (todo = {}) => mutate((d) => {
      const assignee = todo.assignee || d.me;
      if (!userExists(d, assignee) || (assignee !== d.me && !isAdmin(d))) return false;
      const t = makeTodo({
        assignee, createdBy: d.me, title: textOf(todo.title).trim() || 'New to-do', notes: textOf(todo.notes),
        day: ymdOr(todo.day, localYmd()), start: toHhmm(todo.start), minutes: toInt(todo.minutes, 30), category: todo.category || 'Other',
      });
      d.todos.push(t);
      return t.id;
    }),
    // Where a to-do came from and who made it never change; only admins move it to someone else.
    updateTodo: (id, patch = {}) => mutate((d) => {
      const t = d.todos.find((x) => x.id === id);
      if (!mayTodo(d, t)) return false;
      if ('assignee' in patch && patch.assignee !== t.assignee && !(isAdmin(d) && userExists(d, patch.assignee))) return false;
      if ('day' in patch && !isYmd(patch.day)) return false;
      if (clashes(d, t, patch.day ?? t.day, patch.assignee ?? t.assignee)) return false;
      const { id: _id, createdBy: _createdBy, source: _source, routineId: _routineId, ref: _ref, ...next } = patch;
      if ('title' in next) next.title = textOf(next.title);
      if ('start' in next) next.start = toHhmm(next.start);
      if ('minutes' in next) next.minutes = toInt(next.minutes, t.minutes);
      if ('done' in next) next.doneAt = next.done ? (next.doneAt || t.doneAt || nowIso()) : '';
      Object.assign(t, next);
      return true;
    }),
    // Ticking a Do-today to-do finishes its task too (§50), where you can edit its board; unticking never reopens it.
    toggleTodo: (id) => {
      const ok = mutate((d) => {
        const t = d.todos.find((x) => x.id === id);
        if (!mayTodo(d, t)) return false;
        t.done = !t.done;
        t.doneAt = t.done ? nowIso() : '';
        return true;
      });
      if (!ok) return ok;
      const task = mode.read((s) => {
        const t = s.todos.find((x) => x.id === id);
        const found = t?.done && itemOfTodo(s, t);
        return found && canEditBoard(s, found.board) && found.item.values?.status !== 'Done' ? found : null;
      });
      if (task) actions.updateItem(task.board.id, task.item.id, { values: { status: 'Done' } });
      return ok;
    },
    // The person who added it, or an admin (as the database allows).
    deleteTodo: (id) => mutate((d) => {
      const t = d.todos.find((x) => x.id === id);
      if (!t || !(isAdmin(d) || t.createdBy === d.me)) return false;
      d.todos = d.todos.filter((x) => x.id !== id);
      return true;
    }),
    // To the end of that day's list.
    moveTodo: (id, day) => mutate((d) => {
      const i = d.todos.findIndex((x) => x.id === id);
      if (i < 0 || !mayTodo(d, d.todos[i]) || !isYmd(day) || clashes(d, d.todos[i], day, d.todos[i].assignee)) return false;
      const [t] = d.todos.splice(i, 1);
      d.todos.push({ ...t, day });
      return true;
    }),
    // Daily routines (admins). → id
    addRoutine: (routine = {}) => admin((d) => {
      const r = cleanRoutine(d, {
        title: '', category: 'Other', minutes: 30, assignee: d.me, weekdays: [1, 2, 3, 4, 5], start: '', active: true, ...routine,
      }, uid());
      if (!r) return false;
      d.routines.push(r);
      return r.id;
    }),
    updateRoutine: (id, patch = {}) => admin((d) => {
      const r = d.routines.find((x) => x.id === id);
      const next = r && cleanRoutine(d, { ...r, ...patch }, r.id);
      if (!next) return false;
      Object.assign(r, next);
      return true;
    }),
    // Its to-dos stay, unlinked (routine_id is set null in the database).
    deleteRoutine: (id) => admin((d) => {
      if (!d.routines.some((x) => x.id === id)) return false;
      d.routines = d.routines.filter((x) => x.id !== id);
      d.todos.forEach((t) => { if (t.routineId === id) t.routineId = ''; });
      return true;
    }),
    // The signed-in user's routine to-dos for `day` (and an admin's Monday bank reminder). Safe to call repeatedly.
    // → Promise<number added | false>
    // Admins first raise any invoices that are due, so "Approve invoices" shows up on their first visit of the day.
    ensureTodos: async (day = localYmd()) => {
      if (!isYmd(day)) return false;
      if (!mode.live) {
        return mutate((d) => {
          if (isAdmin(d)) generateDueInvoicesLocal(d);
          return ensureTodosLocal(d, day);
        });
      }
      if (mode.read(isAdmin)) await actions.generateDueInvoices();
      const added = await mode.rpc('ensure_todos', { p_day: day });
      if (added > 0) await mode.pull('todos', { assignee_id: mode.read((s) => s.me), day });
      return added;
    },

    // ── Calendar (0009): the team's events, on everyone's Calendar ──

    // A meeting, event or reminder (cleanCalendarEvent). → id
    addCalendarEvent: (fields = {}) => mutate((d) => {
      const x = meActive(d) && cleanCalendarEvent(fields, d.users.map((u) => u.id));
      if (!x) return false;
      const ev = { ...x, id: uid(), createdBy: d.me };
      (d.calendarEvents ||= []).push(ev);
      return ev.id;
    }),
    updateCalendarEvent: (id, patch = {}) => mutate((d) => {
      const x = (d.calendarEvents || []).find((e) => e.id === id);
      const clean = mayEvent(d, x) && cleanCalendarEvent({ ...x, ...patch }, d.users.map((u) => u.id));
      if (!clean) return false;
      Object.assign(x, clean);
      return true;
    }),
    removeCalendarEvent: (id) => mutate((d) => {
      const x = (d.calendarEvents || []).find((e) => e.id === id);
      if (!mayEvent(d, x)) return false;
      d.calendarEvents = d.calendarEvents.filter((e) => e !== x);
      return true;
    }),

    // ── Tools (each person's logins and links in My Work): your own, or anyone's for admins ──

    // → id
    addTool: (userId, fields = {}) => mutate((d) => {
      if (!userExists(d, userId) || !(userId === d.me || isAdmin(d))) return false;
      const x = { ...cleanTool(fields), id: uid(), user: userId, createdBy: d.me };
      if (!x.name && !x.url) return false;
      d.tools.push(x);
      return x.id;
    }),
    updateTool: (id, patch = {}) => mutate((d) => {
      const x = d.tools.find((t) => t.id === id);
      if (!x || !(x.user === d.me || isAdmin(d))) return false;
      Object.assign(x, cleanTool({ ...x, ...patch }));
      return true;
    }),
    removeTool: (id) => mutate((d) => {
      const x = d.tools.find((t) => t.id === id);
      if (!x || !(x.user === d.me || isAdmin(d))) return false;
      d.tools = d.tools.filter((t) => t.id !== id);
      return true;
    }),
    // One place up (-1) or down (1) within that person's list.
    moveTool: (id, dir) => mutate((d) => {
      const x = d.tools.find((t) => t.id === id);
      if (!x || !(x.user === d.me || isAdmin(d))) return false;
      const mine = d.tools.filter((t) => t.user === x.user);
      const other = mine[mine.indexOf(x) + (dir < 0 ? -1 : 1)];
      if (!other) return false;
      const i = d.tools.indexOf(x);
      const j = d.tools.indexOf(other);
      [d.tools[i], d.tools[j]] = [d.tools[j], d.tools[i]];
      return true;
    }),

    // ── Outreach (0007): mailboxes and the sheet are the admins'; notes need Outreach edit (author or admin to change) ──

    // → id. A mailbox's name is also its tab in the sheet (the sync writes one per mailbox): unique, and not the sheet's
    // Summary or Notes.
    addMailbox: (fields = {}) => admin((d) => {
      const name = textOf(fields.name).trim();
      if (mailboxNameTaken(d, name)) return false;
      const m = { id: uid(), name, addresses: parseAddresses(fields.addresses), owner: userExists(d, fields.owner) ? fields.owner : '', active: true };
      (d.mailboxes ||= []).push(m);
      return m.id;
    }),
    updateMailbox: (id, patch = {}) => admin((d) => {
      const m = (d.mailboxes || []).find((x) => x.id === id);
      if (!m) return false;
      if ('name' in patch) { const name = textOf(patch.name).trim(); if (mailboxNameTaken(d, name, id)) return false; m.name = name; }
      if ('addresses' in patch) {
        m.addresses = parseAddresses(patch.addresses);
        // Demo: as 0010's trigger does, a Gmail connection whose address is no longer listed goes, and its numbers.
        const g = d.outreachGmail?.[id];
        if (g && !m.addresses.includes(g.email)) forgetGmail(d, id);
      }
      if ('owner' in patch) m.owner = userExists(d, patch.owner) ? patch.owner : '';
      if ('active' in patch) m.active = patch.active !== false;
      return true;
    }),
    // With its notes (as the database does: on delete cascade). Its emails stay, as Unassigned (on delete set null; the
    // demo's emails are in state, live mode's aren't).
    removeMailbox: (id) => admin((d) => {
      if (!(d.mailboxes || []).some((x) => x.id === id)) return false;
      d.mailboxes = d.mailboxes.filter((x) => x.id !== id);
      d.outreachNotes = (d.outreachNotes || []).filter((x) => x.mailbox !== id);
      (d.outreachEmails || []).forEach((e) => { if (e.mailbox === id) e.mailbox = ''; });
      forgetGmail(d, id); // demo: its Gmail connection and numbers (live: on delete cascade)
      return true;
    }),
    moveMailbox: (id, dir) => admin((d) => step(d.mailboxes || [], (d.mailboxes || []).findIndex((x) => x.id === id), dir)),
    setOutreachSheet: (url) => admin((d) => {
      if (typeof d.outreachSheet !== 'string') return false; // not loaded: no Outreach access
      d.outreachSheet = textOf(url).trim();
      return true;
    }),
    // → id. `mailbox` '' is a note for all mailboxes.
    addOutreachNote: ({ body, mailbox = '', pinned = false } = {}) => editing('outreach', (d) => {
      const text = textOf(body).trim();
      if (!text || (mailbox && !(d.mailboxes || []).some((m) => m.id === mailbox))) return false;
      const n = { id: uid(), mailbox, pinned: Boolean(pinned), body: text, author: d.me, createdAt: nowIso() };
      (d.outreachNotes ||= []).unshift(n);
      return n.id;
    }),
    updateOutreachNote: (id, patch = {}) => editing('outreach', (d) => {
      const n = (d.outreachNotes || []).find((x) => x.id === id);
      if (!n || !(n.author === d.me || isAdmin(d))) return false;
      if ('body' in patch) { const text = textOf(patch.body).trim(); if (!text) return false; n.body = text; }
      if ('pinned' in patch) n.pinned = Boolean(patch.pinned);
      if ('mailbox' in patch) {
        if (patch.mailbox && !(d.mailboxes || []).some((m) => m.id === patch.mailbox)) return false;
        n.mailbox = patch.mailbox || '';
      }
      return true;
    }),
    removeOutreachNote: (id) => editing('outreach', (d) => {
      const n = (d.outreachNotes || []).find((x) => x.id === id);
      if (!n || !(n.author === d.me || isAdmin(d))) return false;
      d.outreachNotes = d.outreachNotes.filter((x) => x !== n);
      return true;
    }),

    // ── Timesheet ──

    // Replaces the signed-in user's entries for `day` with `blocks` ({ start, minutes, category, note, source }).
    saveTimesheet: (day, blocks = []) => mutate((d) => {
      if (!isYmd(day) || !userExists(d, d.me)) return false;
      const entries = (blocks || []).filter((b) => toHhmm(b?.start)).map((b) => ({
        id: uid(), user: d.me, day, start: toHhmm(b.start), minutes: toInt(b.minutes, 60), category: b.category || 'Other',
        note: textOf(b.note), source: b.source === 'suggested' ? 'suggested' : 'manual',
      })).sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
      d.timeEntries = [...d.timeEntries.filter((e) => !(e.user === d.me && e.day === day)), ...entries];
      return true;
    }),

    // ── Pipeline ──

    addDeal: (deal = {}) => editing('pipeline', (d) => {
      const x = newDeal(deal);
      if (!crmReady()) Object.assign(x, { companyId: '', contactIds: [], closeDate: '', lostReason: '' }); // before 0018
      d.deals.push(x);
      runRules(d, { trigger: 'deal_created' }, dealCtx(d, x));
      if (x.stage) runRules(d, { trigger: 'deal_stage', value: x.stage }, dealCtx(d, x));
      return x.id;
    }),
    // Any stage but Closed won (winDeal: it makes a customer). A won deal stays won.
    moveDeal: (dealId, stage) => editing('pipeline', (d) => {
      const x = d.deals.find((v) => v.id === dealId);
      if (!x || x.clientId || !ALL_STAGES.includes(stage) || stage === WON) return false;
      if (x.stage === stage) return false;
      x.stage = stage;
      runRules(d, { trigger: 'deal_stage', value: stage }, dealCtx(d, x));
      return true;
    }),
    // Organisation, sector, value, priority, owner, next step, stage and Lead (cleanDealPatch). Refused when nothing valid
    // changes.
    updateDeal: (dealId, patch = {}) => editing('pipeline', (d) => {
      const x = d.deals.find((v) => v.id === dealId);
      const clean = x && cleanDealPatch(patch, d.users.map((u) => u.id));
      if (!x || x.clientId && 'stage' in clean) return false; // a won deal stays won
      // 0018: its company (one the viewer has, or none) and contacts (ones they have).
      if ('companyId' in patch && !x.clientId) clean.companyId = findCompany(d, patch.companyId) ? patch.companyId : '';
      if ('contactIds' in patch) {
        const known = new Set([...d.clients.flatMap((c) => (c.contacts || []).map((p) => p.id)), ...(d.looseContacts || []).map((p) => p.id)]);
        clean.contactIds = [...new Set((patch.contactIds || []).filter((id) => known.has(id)))];
      }
      if (!crmReady()) ['companyId', 'contactIds', 'closeDate', 'lostReason'].forEach((k) => { delete clean[k]; });
      if (!Object.keys(clean).length) return false;
      Object.assign(x, clean);
      return true;
    }),
    removeDeal: (dealId) => editing('pipeline', (d) => {
      if (!d.deals.some((v) => v.id === dealId)) return false;
      d.deals = d.deals.filter((v) => v.id !== dealId);
      if (!mode.live) dropDealEntriesLocal(d, dealId); // live: 0012's crm_drop_deal_entries trigger and on delete set null
      return true;
    }),
    // Needs edit access to the pipeline and to clients. → client id
    // Once: a deal already made a client (by a teammate meanwhile) is refused.
    // Closed won (0018): the deal's company becomes a customer (Onboarding) and the deal its client's; a deal with no
    // company yet makes one (the organisation's existing company or client by name, else a new one), as Make client did.
    convertDeal: (dealId) => mutate((d) => {
      const deal = d.deals.find((v) => v.id === dealId);
      if (!deal || deal.clientId || !canEdit(d, 'pipeline') || !canEdit(d, 'clients')) return false;
      deal.stage = WON;
      if (!deal.closeDate) deal.closeDate = localYmd();
      const company = findCompany(d, deal.companyId);
      if (company) {
        const wasProspect = isProspect(company);
        if (wasProspect) Object.assign(company, { lifecycle: 'customer', status: 'Onboarding', group: 'Onboarding' });
        if (!leadOf(company)) company.source = leadOf(deal);
        deal.clientId = company.id;
        if (wasProspect && !mode.live) clientCreatedLocal(d, company.id); // live: 0019's client_contract_todo_won trigger
        if (!mode.live) carryDealEntriesLocal(d, deal.id, company.id); // live: 0012's crm_carry_to_client trigger
        runRules(d, { trigger: 'deal_stage', value: WON }, dealCtx(d, deal));
        if (wasProspect) runRules(d, { trigger: 'company_lifecycle', value: 'customer' }, companyCtx(d, company));
        return company.id;
      }
      const existing = d.clients.find((c) => normName(c.name) === normName(deal.name));
      if (existing) {
        deal.clientId = existing.id;
        deal.companyId = existing.id;
        if (isProspect(existing)) Object.assign(existing, { lifecycle: 'customer', status: 'Onboarding', group: 'Onboarding' });
        if (!leadOf(existing)) existing.source = leadOf(deal); // the deal's Lead, unless the client has one
        if (!mode.live) carryDealEntriesLocal(d, deal.id, existing.id); // live: 0012's crm_carry_to_client trigger
        runRules(d, { trigger: 'deal_stage', value: WON }, dealCtx(d, deal));
        return existing.id;
      }
      // The deal owner keeps the client; fall back to whoever converts it.
      const owner = userExists(d, deal.contact) ? deal.contact : d.me;
      // The outreach contact the deal came from becomes the client's first, billing contact.
      const from = d.contacts.find((c) => c.id === deal.contactId);
      const client = newClient(d, {
        name: deal.name, priority: deal.priority === 'P3' ? 'P2' : deal.priority, next: 'Schedule onboarding kick-off', source: leadOf(deal),
        sector: deal.sector, contact: owner, team: Array.from(new Set([owner, d.me])), lastContact: localYmd(),
        contacts: from && (from.name || from.email) ? [{ name: from.name, email: from.email, billing: true }] : [],
      });
      d.clients.unshift(client);
      deal.clientId = client.id;
      deal.companyId = client.id;
      if (!mode.live) {
        clientCreatedLocal(d, client.id); // live: the client_contract_todo trigger
        carryDealEntriesLocal(d, deal.id, client.id); // live: 0012's crm_carry_to_client trigger
      }
      runRules(d, { trigger: 'deal_stage', value: WON }, dealCtx(d, deal));
      runRules(d, { trigger: 'company_lifecycle', value: 'customer' }, companyCtx(d, client));
      return client.id;
    }),

    // ── CRM profile (0012): a deal's or client's notes, meetings and links (src/lib/crm.js) ──

    // On a deal (Pipeline edit) or a client (Clients edit), as yourself, now. One on a deal already made a client is the
    // client's too. → id
    addEntry: (fields = {}) => !absent('crm_entries') && mutate((d) => {
      const deal = fields.dealId ? d.deals.find((x) => x.id === fields.dealId) : null;
      const dealId = deal?.id || '';
      const clientId = (fields.clientId && d.clients.some((x) => x.id === fields.clientId) ? fields.clientId : '') || deal?.clientId || '';
      const clean = cleanEntry(fields);
      if (!clean || !canAddEntry(d, { dealId, clientId })) return false;
      const e = { id: uid(), dealId, clientId, ...clean, user: d.me, createdAt: nowIso() };
      (d.crmEntries ||= []).unshift(e);
      return e.id;
    }),
    // Its author, or an admin; its kind, deal and client stay.
    updateEntry: (id, patch = {}) => !absent('crm_entries') && mutate((d) => {
      const e = (d.crmEntries || []).find((x) => x.id === id);
      if (!canChangeEntry(d, e)) return false;
      const clean = cleanEntry({ ...e, ...patch, kind: e.kind });
      if (!clean) return false;
      Object.assign(e, clean);
      return true;
    }),
    removeEntry: (id) => !absent('crm_entries') && mutate((d) => {
      const e = (d.crmEntries || []).find((x) => x.id === id);
      if (!canChangeEntry(d, e)) return false;
      d.crmEntries = d.crmEntries.filter((x) => x !== e);
      return true;
    }),

    // ── My list (0017): your own lines, private (src/lib/myList.js ⇄ 0017's policies) ──

    // At the end of your list. → id
    addListItem: (text) => !absent('my_list') && mutate((d) => {
      const clean = cleanListText(text);
      if (!clean || !d.me) return false;
      const mine = listOf(d, d.me);
      const x = { id: uid(), user: d.me, text: clean, done: false, position: mine.length ? Math.max(...mine.map((i) => i.position ?? 0)) + 1 : 0, createdAt: nowIso() };
      (d.myList ||= []).push(x);
      return x.id;
    }),
    // Its text (an empty one is refused: removeListItem takes a line away) or whether it's done. Only your own.
    updateListItem: (id, patch = {}) => !absent('my_list') && mutate((d) => {
      const x = (d.myList || []).find((i) => i.id === id && i.user === d.me);
      if (!x) return false;
      const next = {};
      if ('text' in patch) { const clean = cleanListText(patch.text); if (!clean) return false; if (clean !== x.text) next.text = clean; }
      if ('done' in patch && Boolean(patch.done) !== Boolean(x.done)) next.done = Boolean(patch.done);
      if (!Object.keys(next).length) return false;
      Object.assign(x, next);
      return true;
    }),
    removeListItem: (id) => !absent('my_list') && mutate((d) => {
      const x = (d.myList || []).find((i) => i.id === id && i.user === d.me);
      if (!x) return false;
      d.myList = d.myList.filter((i) => i !== x);
      return true;
    }),
    // Move one of your lines before another of yours (`beforeId`), or to the end (null): your lines are numbered 0, 1, 2…
    // in the new order (§27). → false when nothing changes.
    moveListItem: (id, beforeId = null) => !absent('my_list') && mutate((d) => {
      const mine = listOf(d, d.me);
      if (!mine.some((x) => x.id === id) || (beforeId != null && !mine.some((x) => x.id === beforeId))) return false;
      const order = placeLine(mine, id, beforeId);
      if (order.every((lineId, n) => lineId === mine[n].id)) return false; // already there
      let changed = false;
      order.forEach((lineId, n) => {
        const x = mine.find((i) => i.id === lineId);
        if (x.position !== n) { x.position = n; changed = true; }
      });
      return changed;
    }),

    // ── Clients: edit access to clients ──

    // ── Saved list views (0024, §47): only my own, like My list ──
    addView: (list, name, config) => !absent('list_views') && mutate((d) => {
      const clean = cleanViewName(name);
      if (!clean || !LISTS.includes(list) || !d.me) return false;
      const mine = viewsOf(d, list);
      if (mine.length >= VIEWS_PER_LIST) return false;
      const v = { id: uid(), user: d.me, list, name: clean, config: cleanConfig(config), position: mine.length ? Math.max(...mine.map((x) => x.position ?? 0)) + 1 : 0, createdAt: nowIso() };
      (d.listViews ||= []).push(v);
      return v.id;
    }),
    updateView: (id, patch = {}) => !absent('list_views') && mutate((d) => {
      const v = (d.listViews || []).find((x) => x.id === id && x.user === d.me);
      if (!v) return false;
      if ('name' in patch) { const clean = cleanViewName(patch.name); if (!clean) return false; v.name = clean; }
      if ('config' in patch) v.config = cleanConfig(patch.config);
      return true;
    }),
    removeView: (id) => !absent('list_views') && mutate((d) => {
      const before = (d.listViews || []).length;
      d.listViews = (d.listViews || []).filter((x) => !(x.id === id && x.user === d.me));
      return d.listViews.length < before;
    }),

    // ── First emails (0029, §66): Outreach edit; the voice is the SuperAdmin's ──
    saveVoice: (patch = {}) => !absent('outreach_voice') && mutate((d) => {
      if (!isSuperadmin(d) || !d.outreachVoice) return false;
      d.outreachVoice = cleanVoice({ ...d.outreachVoice, ...patch });
      return true;
    }),
    // The daily run's settings (0030, §67): the SuperAdmin's.
    saveEngine: (patch = {}) => !absent('outreach_engine') && mutate((d) => {
      if (!isSuperadmin(d) || !d.outreachEngine) return false;
      const e = { ...d.outreachEngine, ...patch };
      d.outreachEngine = {
        ...d.outreachEngine, active: Boolean(e.active), dailyTarget: Math.min(1000, Math.max(0, Math.round(Number(e.dailyTarget) || 0))), weekdaysOnly: e.weekdaysOnly !== false,
        locations: lines(e.locations, 30, 100), keywords: lines(e.keywords, 30, 100), titles: lines(e.titles, 20, 100), sizes: lines(e.sizes, 10, 20).filter((x) => /^\d+,\d*$/.test(x)),
        perOrg: Number(e.perOrg) === 1 ? 1 : 2,
      };
      return true;
    }),
    addSuppress: (value, reason = '', until = '') => !absent('outreach_suppress') && editing('outreach', (d) => {
      const v = suppressValue(value);
      if (!v || (d.outreachSuppress || []).some((x) => x.value === v)) return false;
      (d.outreachSuppress ||= []).push({ id: uid(), value: v, reason: String(reason || '').trim().slice(0, 200), until: /^\d{4}-\d{2}-\d{2}$/.test(until) ? until : '', createdBy: d.me, createdAt: nowIso() });
      return true;
    }),
    removeSuppress: (id) => !absent('outreach_suppress') && editing('outreach', (d) => {
      const before = (d.outreachSuppress || []).length;
      d.outreachSuppress = (d.outreachSuppress || []).filter((x) => x.id !== id);
      return d.outreachSuppress.length < before;
    }),
    addAlias: (alias, canonical) => !absent('outreach_aliases') && editing('outreach', (d) => {
      const a = domainOf(alias);
      const c = domainOf(canonical);
      if (!DOMAIN_RE.test(a) || !DOMAIN_RE.test(c) || a === c || (d.outreachAliases || []).some((x) => x.alias === a)) return false;
      (d.outreachAliases ||= []).push({ id: uid(), alias: a, canonical: c, createdBy: d.me, createdAt: nowIso() });
      return true;
    }),
    removeAlias: (id) => !absent('outreach_aliases') && editing('outreach', (d) => {
      const before = (d.outreachAliases || []).length;
      d.outreachAliases = (d.outreachAliases || []).filter((x) => x.id !== id);
      return d.outreachAliases.length < before;
    }),
    // Kimi researches the organisation and writes the parts (live: the google function's outreach-write; demo: a plain
    // sample), the voice's fixed lines go round them word for word, and it's kept as a draft here (status draft). One per
    // organisation: refused when the organisation is blocked here (the database checks again before Gmail). → { ok, id }.
    writeFirstEmail: async ({ companyId, contactIds = [], home = null } = {}) => {
      if (absent('outreach_drafts')) return { ok: false, error: 'Run 0029 first (Settings shows the file).' };
      const found = mode.read((s) => {
        const company = (s.clients || []).find((c) => c.id === companyId);
        if (!company || !canEdit(s, 'outreach')) return null;
        const contacts = (company.contacts || []).filter((c) => contactIds.includes(c.id) && /@/.test(c.email || ''));
        return { company, contacts, voice: s.outreachVoice || null, blocks: blocksFor(s, { domain: company.domain, emails: contacts.map((c) => c.email) }) };
      });
      if (!found) return { ok: false, error: 'You can’t write outreach emails.' };
      const { company, contacts, voice, blocks } = found;
      if (!contacts.length || contacts.length > 2) return { ok: false, error: 'Pick one or two contacts with an email address.' };
      if (!voice) return { ok: false, error: 'Set up the email wording in Settings → Outreach first.' };
      if (blocks.length) return { ok: false, error: 'This organisation can’t get a first email.', blocks };
      const domain = domainOf(company.domain) || domainOf(contacts[0].email);
      const atHome = home == null ? isHome(domain, voice) : Boolean(home);
      const capabilities = capabilitiesFor(voice, company.sector);
      let res;
      if (mode.live) {
        res = await mode.invoke('google/outreach-write', {
          company: { name: company.name, domain, sector: company.sector || '', city: company.city || '' },
          roles: contacts.map((c) => c.role || ''), capabilities, months: voice.hookMonths || 18, banned: voice.banned || [],
        });
        if (!res.ok) return res;
      } else {
        res = { ...demoParts(company.name, company.sector), capability: capabilities[0] || '' };
      }
      const parts = cleanParts(res);
      const recipients = contacts.map((c) => ({ name: c.name || '', email: String(c.email).trim().toLowerCase(), role: c.role || '' }));
      const id = uid();
      const ok = editing('outreach', (d) => {
        const n = (d.outreachDrafts || []).length;
        const body = assembleBody({ recipients, company: company.name, parts, voice: d.outreachVoice, home: atHome, n });
        if ((d.outreachDrafts || []).some((x) => x.domain === domain && x.status !== 'dropped')) return false;
        (d.outreachDrafts ||= []).unshift({
          id, companyId: company.id, companyName: company.name, domain, contactIds: contacts.map((c) => c.id), recipients,
          mailboxId: d.outreachVoice?.mailboxId || '', subject: parts.subject, body, hook: res.hook && typeof res.hook === 'object' ? res.hook : {},
          capability: parts.capability, market: atHome ? 'home' : 'other', status: 'draft', gmailDraftId: '', savedAt: '', sentAt: '',
          createdBy: d.me, createdAt: nowIso(),
        });
        return true;
      });
      return ok ? { ok: true, id } : { ok: false, error: 'Couldn’t keep the draft (another first email for this organisation?).' };
    },
    // While it's a draft here: its subject, body, recipients (one or two) or mailbox.
    updateFirstEmail: (id, patch = {}) => !absent('outreach_drafts') && editing('outreach', (d) => {
      const x = (d.outreachDrafts || []).find((r) => r.id === id);
      if (!x || x.status !== 'draft') return false;
      if ('subject' in patch) x.subject = String(patch.subject || '').replace(/\s+/g, ' ').slice(0, 200);
      if ('body' in patch) x.body = String(patch.body || '').slice(0, 4000);
      if ('mailboxId' in patch) x.mailboxId = patch.mailboxId || '';
      return true;
    }),
    // Into the mailbox's Gmail Drafts (live: the google function's outreach-draft; never sent). Refused while the
    // playbook's checks find a problem. Demo: marked as if saved.
    saveFirstEmailToGmail: async (id) => {
      const found = mode.read((s) => {
        const x = (s.outreachDrafts || []).find((r) => r.id === id);
        if (!x || !canEdit(s, 'outreach')) return null;
        return { x, voice: s.outreachVoice || {}, blocks: blocksFor(s, { domain: x.domain, emails: x.recipients.map((r) => r.email), draftId: x.id }) };
      });
      if (!found) return { ok: false, error: 'You can’t save outreach drafts.' };
      if (found.x.status !== 'draft') return { ok: false, error: 'It’s already in Gmail.' };
      if (found.blocks.length) return { ok: false, error: 'This organisation can’t get a first email.', blocks: found.blocks };
      const lint = lintDraft({ ...found.x, home: found.x.market === 'home' }, found.voice);
      if (lint.problems.length) return { ok: false, error: lint.problems[0] };
      if (mode.live) {
        await mode.flush(); // its latest words, before the function reads them
        return mode.invoke('google/outreach-draft', { draft: id });
      }
      mutate((d) => {
        const x = (d.outreachDrafts || []).find((r) => r.id === id);
        if (!x || x.status !== 'draft') return false;
        Object.assign(x, { status: 'saved', gmailDraftId: 'demo', savedAt: nowIso() });
        return true;
      });
      return { ok: true, demo: true };
    },
    // Sent (by hand, from Gmail) or Dropped (frees the organisation for another first email).
    setFirstEmailStatus: (id, status) => !absent('outreach_drafts') && editing('outreach', (d) => {
      const x = (d.outreachDrafts || []).find((r) => r.id === id);
      if (!x || !['sent', 'dropped'].includes(status) || x.status === status) return false;
      if (status === 'sent' && x.status === 'dropped') return false;
      x.status = status;
      if (status === 'sent') x.sentAt = nowIso();
      return true;
    }),
    removeFirstEmail: (id) => !absent('outreach_drafts') && editing('outreach', (d) => {
      const before = (d.outreachDrafts || []).length;
      d.outreachDrafts = (d.outreachDrafts || []).filter((x) => !(x.id === id && x.status === 'draft'));
      return d.outreachDrafts.length < before;
    }),

    // ── Proposals (0024, §48): Pipeline edit ──
    // A new draft for a deal; from a proposal template (0027, §62) when `templateId` names one, else the standard document
    // for `industry` (§63; the company's or deal's Industry when not given).
    addProposal: (dealId, templateId = '', industry = '') => !absent('proposals') && editing('pipeline', (d) => {
      const deal = d.deals.find((x) => x.id === dealId);
      if (!deal) return false;
      const template = (d.proposalTemplates || []).find((x) => x.id === templateId) || null;
      const p = { id: uid(), ...newProposal({ deal, company: findCompany(d, companyIdOf(deal)), proposals: d.proposals || [], me: d.me, today: localYmd(), makeId: uid, template, industry }), createdAt: nowIso() };
      (d.proposals ||= []).unshift(p);
      return p.id;
    }),
    // Proposal templates (0027, §62): Pipeline edit saves a proposal as one, or deletes one.
    saveProposalTemplate: (proposalId, name) => !absent('proposal_templates') && editing('pipeline', (d) => {
      const p = (d.proposals || []).find((x) => x.id === proposalId);
      const t = p && templateFromProposal(p, name, uid);
      if (!t?.name) return false;
      (d.proposalTemplates ||= []).push({ id: uid(), ...t, createdBy: d.me, createdAt: nowIso() });
      return true;
    }),
    removeProposalTemplate: (id) => !absent('proposal_templates') && editing('pipeline', (d) => {
      const before = (d.proposalTemplates || []).length;
      d.proposalTemplates = (d.proposalTemplates || []).filter((x) => x.id !== id);
      return d.proposalTemplates.length < before;
    }),
    duplicateProposal: (id) => !absent('proposals') && editing('pipeline', (d) => {
      const from = (d.proposals || []).find((x) => x.id === id);
      if (!from) return false;
      const p = { id: uid(), ...duplicateProposal(from, { proposals: d.proposals, me: d.me, today: localYmd(), makeId: uid }), createdAt: nowIso() };
      d.proposals.unshift(p);
      return p.id;
    }),
    updateProposal: (id, patch = {}) => !absent('proposals') && editing('pipeline', (d) => {
      const p = (d.proposals || []).find((x) => x.id === id);
      if (!p) return false;
      Object.assign(p, cleanProposalPatch(patch, uid));
      return true;
    }),
    // Draft / Sent / Accepted / Declined. Sent moves its open deal to Proposal sent and makes the deal's value the
    // proposal's ex-GST total (statusChange in src/lib/proposals.js).
    setProposalStatus: (id, status) => !absent('proposals') && editing('pipeline', (d) => {
      const p = (d.proposals || []).find((x) => x.id === id);
      const deal = p && d.deals.find((x) => x.id === p.dealId);
      const change = p && statusChange(p, status, { now: nowIso(), deal, stages: DEAL_STAGES });
      if (!change) return false;
      Object.assign(p, change.proposal);
      if (change.deal && deal) Object.assign(deal, change.deal);
      return true;
    }),
    // Admins: email a proposal with its PDF from your own Gmail (§49, the route invoices use). A draft becomes Sent (its
    // deal moves as Mark sent does) and the deal's timeline gets a note of who it went to.
    // → Promise<{ ok: true } | { ok: false, error }>
    emailProposal: async (id, { to = [], subject = '', text = '' } = {}) => {
      const found = mode.read((s) => {
        const p = (s.proposals || []).find((x) => x.id === id);
        if (!isAdmin(s) || !p) return null;
        const deal = s.deals.find((x) => x.id === p.dealId) || {};
        return { p, deal, company: findCompany(s, p.clientId || companyIdOf(deal)), contacts: proposalContacts(s, deal), org: s.org || {} };
      });
      if (!found) return { ok: false, error: 'Only an admin can email a proposal.' };
      // Its open-tracking token (0028); none before 0028 has run, or in demo mode: sent without it.
      const track = await mode.trackToken(id);
      const res = await sendProposalEmail(mode.invoke, { input: found, to, subject, text, track });
      if (!res.ok) return res;
      if (found.p.status === 'draft') actions.setProposalStatus(id, 'sent');
      if (found.p.dealId) actions.addEntry({ kind: 'note', dealId: found.p.dealId, body: `Emailed proposal ${found.p.number} to ${to.join(', ')}.` });
      return { ok: true };
    },
    removeProposal: (id) => !absent('proposals') && editing('pipeline', (d) => {
      const before = (d.proposals || []).length;
      d.proposals = (d.proposals || []).filter((x) => x.id !== id);
      return d.proposals.length < before;
    }),

    addClient: (name) => editing('clients', (d) => {
      const c = newClient(d, { name, lastContact: localYmd() });
      d.clients.unshift(c);
      if (!mode.live) clientCreatedLocal(d, c.id); // live: the client_contract_todo trigger
      return c.id;
    }),
    // A client's people: name, role, email, phone and whether invoices go to them (billing). → id
    addClientContact: (clientId, person = {}) => editing('clients', (d) => {
      const c = findClient(d, clientId);
      if (!c) return false;
      const x = cleanPerson(person);
      c.contacts.push(x);
      return x.id;
    }),
    updateClientContact: (clientId, personId, patch = {}) => editing('clients', (d) => {
      const x = findClient(d, clientId)?.contacts.find((p) => p.id === personId);
      if (!x) return false;
      Object.assign(x, cleanPerson({ ...x, ...patch }, x.id));
      return true;
    }),
    removeClientContact: (clientId, personId) => editing('clients', (d) => {
      const c = findClient(d, clientId);
      if (!c?.contacts.some((p) => p.id === personId)) return false;
      c.contacts = c.contacts.filter((p) => p.id !== personId);
      return true;
    }),
    // ── Companies and Contacts (0018, src/lib/companies.js): prospects follow Pipeline access too ──

    // Every deal with no company gets one (and its outreach contact), as 0019 would: the SuperAdmin's app does it once 0018
    // has run, and again for deals added since (Outreach's automation adds them with no company). → how many, or false
    linkCrm: () => mutate((d) => {
      if (!crmReady() || !isSuperadmin(d)) return false;
      return linkDealsToCompanies(d, { newId: uid }) || false;
    }),
    // A company: a prospect (lead / opportunity) with Pipeline or Clients edit, a customer with Clients edit. → id
    addCompany: (fields = {}) => mutate((d) => {
      const lifecycle = Object.hasOwn(LIFECYCLES, fields.lifecycle) ? fields.lifecycle : 'opportunity';
      const name = textOf(fields.name).trim();
      if (!name || !canAddCompany(d, lifecycle)) return false;
      const prospect = PROSPECT.includes(lifecycle);
      if (prospect && !crmReady()) return false;
      const c = newClient(d, {
        name, sector: textOf(fields.sector).trim(), lastContact: '', source: fields.source,
        contact: userExists(d, fields.owner) ? fields.owner : d.me,
        ...(prospect ? { status: '', group: '', priority: '' } : {}),
      });
      Object.assign(c, { lifecycle, domain: cleanDomain(fields.domain), phone: textOf(fields.phone).trim(), city: textOf(fields.city).trim() });
      d.clients.unshift(c);
      if (!prospect && !mode.live) clientCreatedLocal(d, c.id); // live: the client_contract_todo trigger
      return c.id;
    }),
    // Name, sector, website, phone, city, owner, Lead and lifecycle. Making a prospect a customer needs Clients edit.
    updateCompany: (companyId, patch = {}) => mutate((d) => {
      const c = findCompany(d, companyId);
      if (!c || !canEditCompany(d, c)) return false;
      const out = {};
      if ('name' in patch && textOf(patch.name).trim()) out.name = textOf(patch.name).trim();
      ['sector', 'phone', 'city'].forEach((k) => { if (k in patch) out[k] = textOf(patch[k]).trim(); });
      if ('domain' in patch) out.domain = cleanDomain(patch.domain);
      if ('owner' in patch) out.contact = userExists(d, patch.owner) ? patch.owner : '';
      if ('source' in patch && (patch.source === '' || isLead(patch.source))) out.source = patch.source;
      if ('lifecycle' in patch && Object.hasOwn(LIFECYCLES, patch.lifecycle) && patch.lifecycle !== c.lifecycle) {
        if (!PROSPECT.includes(patch.lifecycle) && !canEdit(d, 'clients')) return false;
        if (PROSPECT.includes(patch.lifecycle) && !isProspect(c) && !canEdit(d, 'clients')) return false;
        out.lifecycle = patch.lifecycle;
        if (isProspect(c) && !PROSPECT.includes(patch.lifecycle) && !c.status) Object.assign(out, { status: 'Onboarding', group: 'Onboarding' });
      }
      if (!crmReady()) ['lifecycle', 'domain', 'phone', 'city'].forEach((k) => { delete out[k]; });
      if (!Object.keys(out).length) return false;
      Object.assign(c, out);
      if (out.lifecycle) runRules(d, { trigger: 'company_lifecycle', value: out.lifecycle }, companyCtx(d, c));
      return true;
    }),
    // Only a prospect (a customer keeps its invoices and contracts). Its contacts stay, at no company; its deals keep
    // their own name.
    removeCompany: (companyId) => mutate((d) => {
      const c = findCompany(d, companyId);
      if (!c || !isProspect(c) || !canEditCompany(d, c)) return false;
      d.looseContacts = [...(d.looseContacts || []), ...(c.contacts || [])];
      d.deals.forEach((x) => { if (x.companyId === c.id) x.companyId = ''; });
      d.clients = d.clients.filter((x) => x.id !== c.id);
      if (!mode.live) d.crmEntries = (d.crmEntries || []).filter((e) => e.clientId !== c.id || e.dealId);
      return true;
    }),
    // Admins: fold a duplicate prospect into another company (§37). Its contacts (not already there by email), deals, notes
    // and tasks move to the one kept, which also takes any website, phone, city, industry or Lead it lacks; then the
    // duplicate goes. A customer is never folded away (its invoices and contracts stay where they are).
    mergeCompanies: (keepId, dropId) => admin((d) => {
      const keep = findCompany(d, keepId);
      const drop = findCompany(d, dropId);
      if (!keep || !drop || keep === drop || !isProspect(drop) || !crmReady()) return false;
      const emails = new Set((keep.contacts || []).map((x) => String(x.email || '').toLowerCase()).filter(Boolean));
      (drop.contacts || []).forEach((x) => { if (!x.email || !emails.has(String(x.email).toLowerCase())) keep.contacts.push(x); });
      drop.contacts = [];
      ['domain', 'phone', 'city', 'sector'].forEach((k) => { if (!keep[k] && drop[k]) keep[k] = drop[k]; });
      if (!leadOf(keep) && leadOf(drop)) keep.source = drop.source;
      d.deals.forEach((x) => { if (x.companyId === drop.id) x.companyId = keep.id; });
      (d.crmEntries || []).forEach((e) => { if (e.clientId === drop.id) e.clientId = keep.id; });
      (d.boards || []).forEach((b) => b.groups.forEach((g) => g.items.forEach((it) => { if (it.values?.client === drop.id) it.values = { ...it.values, client: keep.id }; })));
      d.clients = d.clients.filter((c) => c !== drop);
      return keep.id;
    }),
    // A contact at a company (`companyId`) or none. Its company's access (none: either module). → id
    addPerson: (fields = {}) => mutate((d) => {
      const company = findCompany(d, fields.companyId);
      if (fields.companyId && !company) return false;
      if (!company && !crmReady()) return false;
      if (!canEditCompany(d, company)) return false;
      const x = cleanPerson({ ...fields, owner: userExists(d, fields.owner) ? fields.owner : d.me });
      if (!x.name && !x.email) return false;
      if (company) company.contacts.push(x);
      else (d.looseContacts ||= []).push(x);
      return x.id;
    }),
    // Its fields, and `companyId` to move it (both companies' access).
    updatePerson: (personId, patch = {}) => mutate((d) => {
      const from = d.clients.find((c) => (c.contacts || []).some((p) => p.id === personId)) || null;
      const list = from ? from.contacts : (d.looseContacts || []);
      const x = list.find((p) => p.id === personId);
      if (!x || !canEditCompany(d, from)) return false;
      const { companyId, ...rest } = patch;
      if ('owner' in rest && !userExists(d, rest.owner)) rest.owner = '';
      const next = cleanPerson({ ...x, ...rest }, x.id);
      if (companyId !== undefined && companyId !== (from?.id || '')) {
        if (!companyId && !crmReady()) return false;
        const to = findCompany(d, companyId);
        if ((companyId && !to) || !canEditCompany(d, to)) return false;
        if (from) from.contacts = from.contacts.filter((p) => p.id !== personId);
        else d.looseContacts = d.looseContacts.filter((p) => p.id !== personId);
        if (to) to.contacts.push(next);
        else (d.looseContacts ||= []).push(next);
        return true;
      }
      Object.assign(x, next);
      return true;
    }),
    removePerson: (personId) => mutate((d) => {
      const from = d.clients.find((c) => (c.contacts || []).some((p) => p.id === personId)) || null;
      if (!from && !(d.looseContacts || []).some((p) => p.id === personId)) return false;
      if (!canEditCompany(d, from)) return false;
      if (from) from.contacts = from.contacts.filter((p) => p.id !== personId);
      else d.looseContacts = d.looseContacts.filter((p) => p.id !== personId);
      d.deals.forEach((x) => { if ((x.contactIds || []).includes(personId)) x.contactIds = x.contactIds.filter((id) => id !== personId); });
      return true;
    }),

    updateClient: (clientId, patch) => editing('clients', (d) => {
      const c = findClient(d, clientId);
      if (!c) return false;
      const { source, ...rest } = patch;
      Object.assign(c, rest, { id: c.id });
      if (source === '' || isLead(source)) c.source = source; // the Lead: a known one or none
      return true;
    }),
    addClientNote: (clientId, text) => editing('clients', (d) => {
      const c = findClient(d, clientId);
      if (!c) return false;
      c.notes.unshift({ id: uid(), user: d.me, text, ts: nowIso() });
      return true;
    }),
    addClientTask: (clientId, text) => editing('clients', (d) => {
      const c = findClient(d, clientId);
      if (!c) return false;
      c.tasks.push({ id: uid(), text, done: false });
      return true;
    }),
    toggleClientTask: (clientId, taskId) => editing('clients', (d) => {
      const t = findClient(d, clientId)?.tasks.find((x) => x.id === taskId);
      if (!t) return false;
      t.done = !t.done;
      return true;
    }),
    // Numbered after the highest number with the current prefix; prefix and payment terms come from the business details.
    addInvoice: (clientId) => editing('clients', (d) => {
      const c = findClient(d, clientId);
      if (!c) return false;
      const issued = teamToday();
      const inv = {
        id: uid(), number: nextInvoiceNumber(d), issued, due: addDays(issued, termsOf(d)), status: 'Draft', planId: '', sentAt: '',
        paidOn: '', sentTo: '', lines: [{ id: uid(), desc: 'Platform licence', qty: 1, rate: 0 }],
      };
      c.invoices.unshift(inv);
      return inv.id;
    }),
    // Approving, sending, voiding and paying are for admins (the database refuses them from staff too). Leaving Draft
    // or Awaiting approval is when an invoice is issued: it's dated today and keeps its payment terms.
    updateInvoice: (clientId, invId, patch = {}) => editing('clients', (d) => {
      const inv = findInvoice(d, clientId, invId);
      if (!inv) return false;
      const was = inv.status;
      const status = patch.status ?? was;
      const byAdmin = isAdmin(d);
      if (!byAdmin && ((status !== was && ADMIN_STATUSES.includes(status)) || ('paidOn' in patch && patch.paidOn !== inv.paidOn))) return false;
      if (UNISSUED.includes(was) && !UNISSUED.includes(status)) {
        const kept = daysBetween(inv.issued, inv.due);
        const today = teamToday();
        inv.issued = today;
        inv.due = addDays(today, Number.isInteger(kept) && kept >= 0 ? kept : termsOf(d));
      }
      Object.assign(inv, patch, { id: inv.id });
      if (status === 'Sent' && !inv.sentAt) inv.sentAt = nowIso();
      if (byAdmin && status === 'Paid' && !inv.paidOn) inv.paidOn = teamToday();
      if (byAdmin && was === 'Paid' && status !== 'Paid' && !('paidOn' in patch)) inv.paidOn = '';
      if (was === 'Awaiting approval') tickApproveTodos(d);
      return true;
    }),
    // Admins. Approved, issued today (Sydney) and due after the payment terms. With `email` ({ to, subject, text }) it
    // is then emailed from the approver's own Gmail and marked Sent; otherwise the PDF goes out by hand (Mark as sent).
    // → Promise<{ status: 'Approved' | 'Sent', error? } | false>
    approveInvoice: async (clientId, invId, email = null) => {
      const approved = admin((d) => {
        const invoice = findInvoice(d, clientId, invId);
        if (!invoice || !UNISSUED.includes(invoice.status)) return false;
        const today = teamToday();
        Object.assign(invoice, { status: 'Approved', issued: today, due: addDays(today, termsOf(d)) });
        tickApproveTodos(d);
        return true;
      });
      if (!approved) return false;
      if (!email) return { status: 'Approved' };
      const res = await actions.emailInvoice(clientId, invId, email);
      return res.ok ? { status: 'Sent' } : { status: 'Approved', error: res.error };
    },
    // Admins: email an Approved (or resend a Sent) invoice from your own Gmail, with its PDF. Recorded as Sent to
    // those addresses. → Promise<{ ok: true } | { ok: false, error }>
    emailInvoice: async (clientId, invId, { to = [], subject = '', text = '' } = {}) => {
      const found = mode.read((s) => {
        const client = s.clients.find((c) => c.id === clientId);
        const invoice = client?.invoices.find((i) => i.id === invId);
        return isAdmin(s) && invoice && ['Approved', 'Sent'].includes(invoice.status) ? { client, invoice, org: s.org } : null;
      });
      if (!found) return { ok: false, error: 'Only an approved invoice can be emailed.' };
      const res = await sendInvoiceEmail(mode.invoke, { ...found, to, subject, text });
      if (!res.ok) return res;
      admin((d) => {
        const inv = findInvoice(d, clientId, invId);
        if (!inv || !['Approved', 'Sent'].includes(inv.status)) return false;
        Object.assign(inv, { status: 'Sent', sentAt: nowIso(), sentTo: to.join(', ') });
        return true;
      });
      return { ok: true };
    },
    // Admins: the PDF went out by hand.
    markInvoiceSent: (clientId, invId) => admin((d) => {
      const inv = findInvoice(d, clientId, invId);
      if (!inv || inv.status === 'Paid' || inv.status === 'Void') return false;
      if (UNISSUED.includes(inv.status)) {
        const today = teamToday();
        Object.assign(inv, { issued: today, due: addDays(today, termsOf(d)) });
      }
      Object.assign(inv, { status: 'Sent', sentAt: nowIso() });
      tickApproveTodos(d);
      return true;
    }),
    addInvoiceLine: (clientId, invId) => editing('clients', (d) => {
      const inv = findInvoice(d, clientId, invId);
      if (!inv) return false;
      inv.lines.push({ id: uid(), desc: '', qty: 1, rate: 0 });
      return true;
    }),
    updateInvoiceLine: (clientId, invId, lineId, patch) => editing('clients', (d) => {
      const l = findInvoice(d, clientId, invId)?.lines.find((x) => x.id === lineId);
      if (!l) return false;
      Object.assign(l, patch, { id: l.id });
      return true;
    }),
    removeInvoiceLine: (clientId, invId, lineId) => editing('clients', (d) => {
      const inv = findInvoice(d, clientId, invId);
      if (!inv) return false;
      inv.lines = inv.lines.filter((l) => l.id !== lineId);
      return true;
    }),
    addAccess: (clientId, entry) => editing('clients', (d) => {
      const c = findClient(d, clientId);
      if (!c) return false;
      const a = { ...entry, id: uid() };
      c.access.push(a);
      return a.id;
    }),
    removeAccess: (clientId, accessId) => editing('clients', (d) => {
      const c = findClient(d, clientId);
      if (!c) return false;
      c.access = c.access.filter((a) => a.id !== accessId);
      return true;
    }),
    // Billing plans ({ description, amount, frequency: monthly | quarterly | annually, nextDate, active }). → id
    addPlan: (clientId, plan = {}) => editing('clients', (d) => {
      const c = findClient(d, clientId);
      if (!c) return false;
      const p = cleanPlan({ nextDate: addMonths(`${localYmd().slice(0, 7)}-01`, 1), ...plan }, uid());
      c.plans.push(p);
      return p.id;
    }),
    updatePlan: (clientId, planId, patch = {}) => editing('clients', (d) => {
      const p = findClient(d, clientId)?.plans.find((x) => x.id === planId);
      if (!p) return false;
      Object.assign(p, cleanPlan({ ...p, ...patch }, p.id, p));
      return true;
    }),
    // Its invoices stay, unlinked (plan_id is set null in the database).
    deletePlan: (clientId, planId) => editing('clients', (d) => {
      const c = findClient(d, clientId);
      if (!c?.plans.some((x) => x.id === planId)) return false;
      c.plans = c.plans.filter((x) => x.id !== planId);
      c.invoices.forEach((inv) => { if (inv.planId === planId) inv.planId = ''; });
      return true;
    }),
    // Admins. Invoices Awaiting approval for every plan that is due. → Promise<number made | false>
    generateDueInvoices: async () => {
      if (!mode.read(isAdmin)) return false;
      if (!mode.live) return mutate((d) => generateDueInvoicesLocal(d));
      const made = await mode.rpc('generate_due_invoices');
      if (made > 0) await Promise.all(['billing_plans', 'invoices', 'invoice_lines'].map((t) => mode.pull(t)));
      return made;
    },
    // A client's platform usage for a month ('YYYY-MM' or any day in it); creates the row if needed. → id
    upsertUsage: (clientId, month, patch = {}) => editing('clients', (d) => {
      const c = findClient(d, clientId);
      const m = /^\d{4}-\d{2}/.test(textOf(month)) ? `${textOf(month).slice(0, 7)}-01` : '';
      if (!c || !isYmd(m)) return false;
      let row = c.usage.find((u) => u.month === m);
      if (!row) {
        row = { id: uid(), month: m, assets: 0, sites: 0, seats: 0, credits: 0, notes: '' };
        c.usage = [...c.usage, row].sort((a, b) => (a.month < b.month ? 1 : a.month > b.month ? -1 : 0)); // newest first
      }
      ['assets', 'sites', 'seats'].forEach((k) => { if (k in patch) row[k] = toInt(patch[k], row[k]); });
      if ('credits' in patch) row.credits = Math.max(0, toNum(patch.credits));
      if ('notes' in patch) row.notes = textOf(patch.notes);
      return row.id;
    }),
    // A platform export, totalled per month (src/lib/usageImport.js): each month's figures replace what was there, so
    // importing the same file again changes nothing. → number of months, or false.
    importUsage: (clientId, months = []) => editing('clients', (d) => {
      const c = findClient(d, clientId);
      const rows = (months || []).filter((x) => /^\d{4}-\d{2}-01$/.test(textOf(x?.month)));
      if (!c || !rows.length) return false;
      rows.forEach((x) => {
        let row = c.usage.find((u) => u.month === x.month);
        if (!row) {
          row = { id: uid(), month: x.month, assets: 0, sites: 0, seats: 0, credits: 0, notes: '' };
          c.usage.push(row);
        }
        if (x.credits != null) row.credits = Math.max(0, toNum(x.credits));
        ['assets', 'sites', 'seats'].forEach((k) => { if (x[k] != null) row[k] = toInt(x[k], row[k]); });
      });
      c.usage.sort((a, b) => (a.month < b.month ? 1 : a.month > b.month ? -1 : 0)); // newest first
      return rows.length;
    }),

    // ── Contracts (admins make them from the Google Doc template; everyone with clients access sees them) ──

    // Copies the template into the contracts folder, filled from `details`, as the signed-in admin (their Google
    // account). With `docUrl` an existing Doc is linked instead. → Promise<{ ok: true, id, url } | { ok: false, error }>
    createContract: async (clientId, details = {}, { docUrl = '' } = {}) => {
      const ctx = mode.read((s) => {
        const client = s.clients.find((c) => c.id === clientId);
        return isAdmin(s) && client ? { client, org: s.org } : null;
      });
      if (!ctx) return { ok: false, error: 'Only admins can make contracts.' };
      const k = cleanContract(details);
      let doc = { id: '', url: textOf(docUrl).trim(), name: k.title };
      if (!doc.url) {
        const res = await createContractDoc(mode.invoke, { client: ctx.client, org: ctx.org, contract: k });
        if (!res.ok) return res;
        doc = res;
      }
      const id = admin((d) => {
        const c = findClient(d, clientId);
        if (!c) return false;
        const row = {
          id: uid(), status: 'Draft', ...k, title: k.title || doc.name || 'Software Subscription Agreement', docId: doc.id || '',
          docUrl: doc.url, createdBy: d.me, sentBy: '', sentAt: '', signedAt: '',
        };
        c.contracts.unshift(row);
        d.todos.forEach((t) => {
          if (t.source === 'automation' && t.ref === `contract:${clientId}` && !t.done) Object.assign(t, { done: true, doneAt: nowIso() });
        });
        return row.id;
      });
      return id ? { ok: true, id, url: doc.url } : { ok: false, error: 'The client is gone.' };
    },
    // Admins. Key Details while it's a Draft; status moves Draft → Sent for signature → Signed (or Cancelled).
    // `plan` (Signed only): also set up billing from it ({ amount, frequency, nextDate, description }). → true | false
    updateContract: (clientId, contractId, patch = {}, { plan = null } = {}) => admin((d) => {
      const c = findClient(d, clientId);
      const k = c?.contracts.find((x) => x.id === contractId);
      if (!k) return false;
      const status = patch.status ?? k.status;
      if (!CONTRACT_STATUSES.includes(status)) return false;
      if (k.status === 'Draft') Object.assign(k, cleanContract({ ...k, ...patch }));
      if ('docUrl' in patch) k.docUrl = textOf(patch.docUrl).trim();
      if (status !== k.status) {
        if (status === 'Sent for signature') Object.assign(k, { sentBy: d.me, sentAt: nowIso() });
        if (status === 'Signed') k.signedAt = ymdOr(patch.signedAt, teamToday());
        k.status = status;
      }
      if (plan && status === 'Signed') {
        c.plans.push(cleanPlan({
          description: plan.description || `${k.platform || 'AssetStack'} subscription`, amount: plan.amount ?? k.annualFee,
          frequency: plan.frequency || 'annually', nextDate: ymdOr(plan.nextDate, k.startDate || teamToday()), active: true,
        }, uid()));
      }
      return true;
    }),
    removeContract: (clientId, contractId) => admin((d) => {
      const c = findClient(d, clientId);
      if (!c?.contracts.some((x) => x.id === contractId)) return false;
      c.contracts = c.contracts.filter((x) => x.id !== contractId);
      return true;
    }),

    // ── A personal task order (0026, §55): your own, never anyone else's ──
    setMyOrder: (items) => !absent('task_orders') && mutate((d) => {
      const list = cleanOrder(items);
      d.taskOrders ||= [];
      const mine = d.taskOrders.find((o) => o.user === d.me);
      if (mine) { mine.items = list; return true; }
      d.taskOrders.push({ id: uid(), user: d.me, items: list, createdAt: nowIso() });
      return true;
    }),

    // ── Task templates (0025, §51): admins add, change and delete them; anyone who can edit a board uses them ──

    addTemplate: (fields = {}) => !absent('task_templates') && admin((d) => {
      const t = { id: uid(), ...cleanTemplate(fields), createdBy: d.me, createdAt: nowIso() };
      if (!t.name) return false;
      (d.templates ||= []).push(t);
      return t.id;
    }),
    updateTemplate: (id, patch = {}) => !absent('task_templates') && admin((d) => {
      const t = (d.templates || []).find((x) => x.id === id);
      const next = t && cleanTemplate({ ...t, ...patch });
      if (!next?.name) return false;
      Object.assign(t, next);
      return true;
    }),
    removeTemplate: (id) => !absent('task_templates') && admin((d) => {
      const before = (d.templates || []).length;
      d.templates = (d.templates || []).filter((x) => x.id !== id);
      return d.templates.length < before;
    }),
    // A template's tasks onto one board you can edit, for `owner` (who must be able to edit it too), due from `start`;
    // a deal's or client's on boards that keep one. Each through the board's own rules, as addItem. → how many, or false.
    applyTemplate: (templateId, { boardId, owner = '', start = '', dealId = '', clientId = '' } = {}) => onBoard(boardId, (d, b) => {
      const t = (d.templates || []).find((x) => x.id === templateId);
      const who = owner || d.me;
      if (!t || !canEditBoard(d, b, who)) return false;
      const tasks = templateTasks(t, { start: start || localYmd() });
      if (!tasks.length) return false;
      if (!b.groups.length) b.groups.push(firstGroup(b.module));
      const g = b.groups[0];
      tasks.forEach((x) => {
        const item = newItem({ name: x.name, values: {} }, [d.me]);
        const values = {
          owner: who, priority: x.priority || 'Medium', due: x.due, status: 'Not started',
          ...(hasDeal(b) && dealId ? { deal: dealId } : {}), ...(hasClient(b) && clientId ? { client: clientId } : {}),
        };
        item.values = boardValues(b, seeing(d, b, newTaskValues(values, { me: d.me, now: nowIso() })));
        item.done = false;
        g.items.push(item);
      });
      return tasks.length;
    }),

    // ── Automation rules (0021, §35): admins add, change, order and delete them ──

    addRule: (fields = {}) => admin((d) => {
      const r = { ...cleanRule(fields, uid()), createdBy: d.me, createdAt: nowIso() };
      if (!r.task || !r.boardId) return false;
      (d.rules ||= []).push(r);
      return r.id;
    }),
    updateRule: (id, patch = {}) => admin((d) => {
      const r = (d.rules || []).find((x) => x.id === id);
      if (!r) return false;
      const next = cleanRule({ ...r, ...patch }, r.id);
      if (!next.task || !next.boardId) return false;
      Object.assign(r, next);
      return true;
    }),
    removeRule: (id) => admin((d) => {
      const before = (d.rules || []).length;
      d.rules = (d.rules || []).filter((x) => x.id !== id);
      return d.rules.length < before;
    }),

    // ── The AI inbox (0020, §33): your own Gmail read by Claude into suggested tasks ──

    // Anyone: connect my Gmail (read only) for the inbox. Comes back to the Dashboard. → { ok, url } | { ok: false, error }
    connectInbox: () => googleConnectUrl(mode.invoke, window.location.origin, 'inbox'),
    // → Promise<{ connected, checked_at, demo? }>
    inboxStatus: () => mode.inboxStatus(),
    // Admins (live): tell the database's schedule (0022) where Cortex's server function is. → Promise<boolean>
    registerSchedule: () => mode.registerSchedule(),
    // Stop: my suggestions go, and a connection kept only for this is removed. → Promise<boolean>
    stopInbox: () => mode.inboxStop(),
    // Read my new mail now (the google function, with what I can see to match senders). → { ok, read, suggested } | { ok: false, error }
    checkInbox: () => {
      const d = mode.read((st) => st);
      const open = (d.deals || []).filter((x) => !x.clientId && !['Closed won', 'Closed lost'].includes(x.stage));
      return mode.invoke('google/inbox-triage', { context: {
        team: d.users.filter((u) => u.active !== false).map((u) => ({ id: u.id, name: u.name })),
        companies: (d.clients || []).slice(0, 800).map((c) => ({ id: c.id, name: c.name, domain: c.domain || '' })),
        contacts: [...(d.clients || []).flatMap((c) => (c.contacts || []).map((x) => ({ id: x.id, email: x.email, companyId: c.id }))),
          ...(d.looseContacts || []).map((x) => ({ id: x.id, email: x.email, companyId: '' }))].filter((x) => x.email).slice(0, 2000),
        deals: open.slice(0, 500).map((x) => ({ id: x.id, name: x.name, companyId: x.companyId || '' })),
      } });
    },
    // Draft reply (§44): the AI model (Kimi, §45) writes a reply to one of my suggestions' emails, steered by `note` (the google function
    // reads it with my read-only Gmail access). The reply comes back to the screen only: nothing is written to Gmail or kept
    // in Cortex. → { ok, to, subject, text, thread_id } | { ok: false, error, reconnect? }
    draftReply: async (id, note = '') => {
      const x = mode.read((st) => (st.inbox || []).find((v) => v.id === id && v.user === st.me));
      if (!x?.messageId) return { ok: false, error: 'That email can’t be found any more.' };
      const r = await mode.invoke('google/inbox-draft', { message_id: x.messageId, note: textOf(note).trim().slice(0, 500) });
      if (r.ok) return r;
      // The google function from before §44 has no such route: an admin redeploys it (DEPLOY.md).
      if (/^not found\.?$/i.test(r.error || '')) return { ok: false, error: 'Draft replies need the updated google function: an admin redeploys it (DEPLOY.md).' };
      return { ...r, reconnect: /reconnect your gmail/i.test(r.error || '') };
    },
    // Accept a suggestion as a task on `boardId` (one you edit), with your edits (task, due, priority, owner); its sender
    // and summary go in the task's first update, and its company / deal fill the board's Client / Deal columns when it has
    // them. → the new task's id, or false.
    acceptSuggestion: (id, { boardId, task, due, priority, owner } = {}) => onBoard(boardId, (d, b) => {
      const x = (d.inbox || []).find((v) => v.id === id && v.user === d.me && v.status === 'new');
      const name = textOf(task ?? x?.task).trim();
      if (!x || !name) return false;
      if (!b.groups.length) b.groups.push(firstGroup(b.module));
      const item = newItem({ name, values: {} }, [d.me]);
      const who = userExists(d, owner ?? x.owner) ? (owner ?? x.owner) : d.me;
      const pr = priority ?? x.priority;
      const day = due ?? x.due;
      item.values = boardValues(b, seeing(d, b, newTaskValues({
        people: [who], ...(pr ? { priority: pr } : {}), ...(day ? { [dueKey(b)]: day } : {}),
        ...(x.companyId ? { client: x.companyId } : {}), ...(x.dealId ? { deal: x.dealId } : {}),
      }, { me: d.me, now: nowIso() })));
      item.updates.unshift({ id: uid(), user: d.me, text: `From ${x.fromName || x.fromEmail}${x.fromEmail ? ` <${x.fromEmail}>` : ''}: ${x.summary}`.slice(0, 1000), ts: nowIso() });
      b.groups[0].items.push(item);
      Object.assign(x, { status: 'accepted', itemId: item.id });
      return item.id;
    }),
    dismissSuggestion: (id) => mutate((d) => {
      const x = (d.inbox || []).find((v) => v.id === id && v.user === d.me && v.status === 'new');
      if (!x) return false;
      x.status = 'dismissed';
      return true;
    }),
    // Put a dismissed or accepted suggestion back in the list.
    restoreSuggestion: (id) => mutate((d) => {
      const x = (d.inbox || []).find((v) => v.id === id && v.user === d.me && v.status !== 'new');
      if (!x) return false;
      Object.assign(x, { status: 'new', itemId: '' });
      return true;
    }),

    // ── Your Google account (admins): Gmail for invoices, Drive and Docs for contracts ──

    // → Promise<{ ok: true, url } | { ok: false, error }>: the browser goes to `url` (Google) and comes back to Settings.
    connectGoogle: () => googleConnectUrl(mode.invoke, window.location.origin),
    // Anyone: share my Google Calendar's meetings with the team (read only). Comes back to the Calendar.
    connectCalendar: () => googleConnectUrl(mode.invoke, window.location.origin, 'calendar'),
    // Read everyone's connected Google Calendar into the team Calendar now (anyone). → { ok, claimed, synced, failed }
    syncCalendar: ({ force = false } = {}) => mode.invoke('google/calendar-sync', { force: Boolean(force) }),
    // Stop sharing my Google Calendar (anyone): my meetings leave the Calendar; an admin's Gmail and Drive stay connected.
    // → Promise<boolean>
    stopCalendar: async () => {
      const ok = await mode.calendarStop();
      await mode.refreshGoogle();
      return ok;
    },
    // Outreach: read the agent's sheet into the database now (anyone who can see Outreach). → { ok, stats } | { ok: false, error }
    syncOutreach: async () => {
      const allowed = mode.read((st) => canView(st, 'outreach'));
      if (!allowed) return { ok: false, error: 'You don’t have access to Outreach.' };
      await mode.flush(); // a sheet link just saved goes first
      return mode.invoke('google/outreach-sync', {});
    },
    // Outreach from Gmail (0010): an admin connects a mailbox's Gmail (read only), signing in as that mailbox; it comes back
    // to Settings → Outreach. → Promise<{ ok: true, url } | { ok: false, error }>
    connectMailboxGmail: async (mailboxId) => {
      const allowed = mode.read((st) => isAdmin(st) && (st.mailboxes || []).some((m) => m.id === mailboxId));
      if (!allowed) return { ok: false, error: 'Only an admin can connect a mailbox.' };
      return googleConnectUrl(mode.invoke, window.location.origin, 'mailbox', { mailbox: mailboxId });
    },
    // Admins: the mailbox's Gmail connection goes, and its Gmail numbers with it. → Promise<boolean>
    disconnectMailboxGmail: async (mailboxId) => {
      if (mode.live) return mode.gmailDisconnect(mailboxId);
      return admin((d) => {
        if (!d.outreachGmail?.[mailboxId]) return false;
        forgetGmail(d, mailboxId);
        return true;
      }) !== false;
    },
    // Read every connected mailbox's Gmail into Outreach now (anyone who can see Outreach). `force`: don't wait for the
    // 10-minute gap. → { ok, claimed, synced, failed, more, pending }
    // `since`: a Sync now chain's start, from its first answer (the function then doesn't read again what this chain read).
    syncOutreachGmail: async ({ force = false, since = '' } = {}) => {
      const allowed = mode.read((st) => canView(st, 'outreach'));
      if (!allowed) return { ok: false, error: 'You don’t have access to Outreach.' };
      return mode.invoke('google/outreach-gmail-sync', since ? { force: Boolean(force), since } : { force: Boolean(force) });
    },
    // Outreach: read the sheet with my Google account from now on (admins; live mode). → { ok } | { ok: false, error }
    takeOutreachSheet: async () => {
      const allowed = mode.read((st) => isAdmin(st) && Boolean(st.outreachSheet));
      if (!allowed) return { ok: false, error: 'Only an admin can do this, once the sheet is linked.' };
      return mode.takeOutreachSheet();
    },
    disconnectGoogle: async () => {
      const ok = await mode.googleDisconnect();
      await mode.refreshGoogle();
      return ok;
    },
    refreshGoogle: () => mode.refreshGoogle(),
    // A short email to yourself, from yourself. → Promise<{ ok } | { ok: false, error }>
    sendTestEmail: async () => {
      const me = mode.read((s) => s.users.find((u) => u.id === s.me));
      if (!me?.email) return { ok: false, error: 'Your profile has no email.' };
      return sendGoogleEmail(mode.invoke, {
        to: [me.email], subject: 'Cortex test email', text: 'This is a test from Cortex. Invoice emails will come from this address.',
      });
    },

    // ── Money in, expenses, software costs: admins only ──

    // A payment against an invoice (or just a client). When an invoice's payments reach its total inc GST it is Paid,
    // on the day the last one arrived. → id
    recordPayment: (payment = {}) => admin((d) => {
      const client = payment.invoiceId
        ? d.clients.find((c) => c.invoices.some((i) => i.id === payment.invoiceId))
        : findClient(d, payment.clientId);
      const amount = toNum(payment.amount);
      if (!client || !amount) return false;
      const p = {
        id: uid(), invoiceId: payment.invoiceId || '', clientId: client.id, amount, receivedOn: ymdOr(payment.receivedOn, localYmd()),
        reference: textOf(payment.reference), statementId: payment.statementId || '',
      };
      d.payments.unshift(p);
      const inv = client.invoices.find((i) => i.id === p.invoiceId);
      if (inv && inv.status !== 'Paid' && inv.status !== 'Void') {
        const paid = d.payments.filter((x) => x.invoiceId === inv.id).reduce((t, x) => t + Math.round(toNum(x.amount) * 100), 0);
        if (paid >= Math.round(invoiceTotals(inv).total * 100)) Object.assign(inv, { status: 'Paid', paidOn: p.receivedOn });
      }
      return p.id;
    }),
    // The week's bank screenshot (image or PDF; optional). Also ticks off that week's upload reminders.
    // → Promise<id | false>
    addBankStatement: async ({ weekStart, file, note = '' } = {}) => {
      if (!mode.read(isAdmin)) return false;
      const filePath = file ? await mode.upload('statements', file) : '';
      if (file && !filePath) return false;
      const week = isYmd(weekStart) ? weekStart : mondayOf(localYmd());
      return admin((d) => {
        const b = { id: uid(), weekStart: week, filePath, note: textOf(note), uploadedBy: d.me, createdAt: nowIso() };
        d.bankStatements.unshift(b);
        d.todos.forEach((t) => {
          if (t.source === 'automation' && t.ref === `bank:${week}` && !t.done) Object.assign(t, { done: true, doneAt: nowIso() });
        });
        return b.id;
      });
    },
    // { date, vendor, category, amount (inc GST), gst, clientId, notes } plus an optional receipt file.
    // → Promise<id | false>
    addExpense: async (expense = {}, file) => {
      if (!mode.read(isAdmin)) return false;
      const receiptPath = file ? await mode.upload('receipts', file) : '';
      if (file && !receiptPath) return false;
      return admin((d) => {
        const x = cleanExpense({ ...expense, receiptPath: receiptPath || expense.receiptPath, createdBy: d.me }, uid());
        d.expenses.unshift(x);
        return x.id;
      });
    },
    updateExpense: (id, patch = {}) => admin((d) => {
      const x = d.expenses.find((e) => e.id === id);
      if (!x) return false;
      Object.assign(x, cleanExpense({ ...x, ...patch, createdBy: x.createdBy }, x.id));
      return true;
    }),
    deleteExpense: (id) => admin((d) => {
      const x = d.expenses.find((e) => e.id === id);
      if (!x) return false;
      d.expenses = d.expenses.filter((e) => e.id !== id);
      if (x.receiptPath) mode.removeFile(x.receiptPath);
      return true;
    }),
    addSubscription: (sub = {}) => admin((d) => {
      const x = cleanSubscription(sub, uid());
      d.subscriptions.push(x);
      return x.id;
    }),
    updateSubscription: (id, patch = {}) => admin((d) => {
      const x = d.subscriptions.find((s) => s.id === id);
      if (!x) return false;
      Object.assign(x, cleanSubscription({ ...x, ...patch }, x.id));
      return true;
    }),
    deleteSubscription: (id) => admin((d) => {
      if (!d.subscriptions.some((s) => s.id === id)) return false;
      d.subscriptions = d.subscriptions.filter((s) => s.id !== id);
      return true;
    }),
    // A short-lived link to a bank screenshot or receipt ('' when there is none). → Promise<string | false>
    fileUrl: async (path) => {
      if (!mode.read(isAdmin)) return false;
      return path ? mode.fileUrl(path) : '';
    },

    // ── Outreach contacts: edit access to outreach ──
    // A contact that is (or becomes) Replied or Meeting booked gets a deal and its owner a follow-up to-do: the
    // contact_pipeline trigger in live mode (never client-side there), the same rules here in demo mode.
    addContact: (contact = {}) => editing('outreach', (d) => {
      const c = newContact(d, contact);
      d.contacts.unshift(c);
      if (!mode.live) contactPipelineLocal(d, c.id, '');
      return c.id;
    }),
    updateContact: (id, patch = {}) => editing('outreach', (d) => {
      const c = d.contacts.find((x) => x.id === id);
      if (!c) return false;
      const was = c.status;
      Object.assign(c, patch, { id: c.id });
      if (!mode.live) contactPipelineLocal(d, c.id, was);
      return true;
    }),

    // ── Team chat (everyone) ──

    createChannel: (name, members) => mutate((d) => {
      const base = name.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'group';
      // Keep names distinguishable: a taken name gets -2, -3 …
      const taken = new Set(d.channels.map((c) => c.name));
      let clean = base;
      for (let i = 2; taken.has(clean); i++) clean = `${base}-${i}`;
      const chId = uid();
      d.channels.push({ id: chId, name: clean, members: Array.from(new Set([d.me, ...members])) });
      markSeen(d, chId, nowIso());
      return chId;
    }),
    addChannelMembers: (chId, members) => mutate((d) => {
      const ch = d.channels.find((c) => c.id === chId);
      if (!ch) return false;
      ch.members = Array.from(new Set([...ch.members, ...members]));
      return true;
    }),
    sendMessage: (chId, text) => mutate((d) => {
      const ts = nowIso();
      d.messages.push({ id: uid(), channel: chId, user: d.me, text, ts });
      markSeen(d, chId, ts);
      return true;
    }),
    // Read up to the newest message even if its timestamp is ahead of this clock, so unread reaches 0.
    markRead: (chId) => mutate((d) => {
      const now = nowIso();
      const newest = d.messages.reduce((t, m) => (m.channel === chId && m.ts > t ? m.ts : t), '');
      markSeen(d, chId, newest > now ? newest : now);
      return true;
    }),
  };
  return actions;
}

// ── Demo mode: localStorage, shared between tabs ───────────────────────────────

function DemoProvider({ children }) {
  const [state, setState] = useState(load);
  const stateRef = useRef(state);
  const lastRaw = useRef(null); // last JSON written here or adopted from another tab
  const files = useRef(new Map()); // uploads: storage path → data URL, in memory only (never saved)
  const commit = useCallback((next) => { stateRef.current = next; setState(next); }, []);

  useEffect(() => {
    const raw = persist(state);
    if (raw === lastRaw.current) return; // don't echo state that just arrived from another tab
    lastRaw.current = raw;
    try { localStorage.setItem(KEY, raw); } catch { /* ignore quota / private mode */ }
  }, [state]);

  // Keep tabs in sync: adopt what another tab saved instead of later overwriting it with stale state.
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key !== KEY || !e.newValue || e.newValue === lastRaw.current) return;
      try {
        const data = JSON.parse(e.newValue);
        if (data?.version !== 1) return;
        lastRaw.current = e.newValue;
        ensuredTodos.clear();
        commit({ ...migrate(data), mode: 'demo' });
      } catch { /* ignore malformed payload */ }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [commit]);

  // Runs synchronously against the latest state, so each action's logic runs exactly once. A refused action
  // (false) changes nothing.
  const mutate = useCallback((fn) => {
    const d = structuredClone(stateRef.current);
    const out = fn(d);
    // Live mode: the database's deal_stage_times trigger (0023). Here: the same rules (stampDeals).
    if (out !== false) stampDeals(stateRef.current.deals, d.deals);
    if (out !== false) commit(d);
    return out;
  }, [commit]);

  const actions = useMemo(() => createActions(mutate, {
    live: false,
    read: (fn) => fn(stateRef.current),
    // My Work made today's routine to-dos for the signed-in person once this page load; the fresh seed has none.
    reset: () => {
      files.current.clear();
      ensuredTodos.clear();
      const next = { ...createSeed(), mode: 'demo' };
      ensureTodosLocal(next, localYmd());
      commit(next);
    },
    setMe: (userId) => mutate((d) => { d.me = userId; }),
    signOut: async () => {},
    // Files stay in this tab's memory: the path is saved, the file is gone after a reload.
    upload: async (folder, file) => {
      if (file.size > DEMO_FILE_WARN) console.warn(`Demo mode keeps ${file.name} in memory only, and it is over 2 MB.`);
      const path = storagePath(folder, file);
      try {
        files.current.set(path, await readDataUrl(file));
        return path;
      } catch {
        return '';
      }
    },
    fileUrl: async (path) => files.current.get(path) || '',
    removeFile: (path) => { files.current.delete(path); },
    // Google (Gmail, Drive, Docs) needs the server function: live mode only.
    invoke: async () => ({ ok: false, error: 'Google works in live mode only.' }),
    trackToken: async () => '',
    flush: async () => {},
    takeOutreachSheet: async () => ({ ok: false, error: 'Syncing the sheet works in live mode only.' }),
    googleDisconnect: async () => false,
    calendarStop: async () => false,
    gmailDisconnect: async () => false,
    refreshGoogle: async () => {},
    inboxStatus: async () => ({ connected: true, demo: true, checked_at: null }),
    inboxStop: async () => false,
    registerSchedule: async () => false,
  }), [mutate, commit]);

  const outreach = useMemo(() => demoOutreach(state), [state]);
  const calendar = useMemo(() => demoCalendar(), []);
  const crm = useMemo(() => demoCrm(state), [state]);
  const value = useMemo(() => ({ state, actions, sync: SAVED, google: DEMO_GOOGLE, outreach, calendar, crm, missing: NONE_MISSING }), [state, actions, outreach, calendar, crm]);
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

// The signed-in admin's own Google account (Settings → Business): not synced state, read from google_me().
const DEMO_GOOGLE = { ready: true, demo: true, account: false, connected: false, email: '', calendar: false };

// Google Calendar meetings on the team Calendar (docs/PHASE2.md §15) are read on demand, not kept in state: the google
// function writes them (calendar-sync) and nobody else does. Both modes answer the same calls; every call resolves
// (never throws) to { ok, … } or { ok: false, error }.
//   meetings(from, to) → { rows }: calendar_meetings rows touching from…to, a day wider each side for time zones
//   status() → { people: [{ userId, connected, syncedAt, error, reconnect }], earliest, syncedAt }
//   sync({ force }) → { claimed, synced, failed } (live only; while one runs, a second call waits for it)
//   pending() → the sync running in this tab, or null: a screen opened during it reads again after it (the status
//     already looks fresh once its first person is saved, so it wouldn't ask for a sync itself)
const touching = (rows, from, to) => rows.filter((m) => m.start_date <= addDays(to, 1) && m.end_date >= addDays(from, -1));
function demoCalendar() {
  return {
    live: false,
    meetings: async (from, to) => ({ ok: true, rows: touching(demoMeetings(localYmd()), from, to) }),
    status: async () => {
      const rows = demoMeetings(localYmd());
      return { ok: true, people: [], earliest: rows.reduce((m, x) => (!m || x.start_date < m ? x.start_date : m), ''), syncedAt: '' };
    },
    sync: async () => ({ ok: false, error: 'Google works in live mode only.' }),
    pending: () => null,
  };
}

const MEETING_COLUMNS = 'id, user_id, google_id, title, busy, all_day, start_date, end_date, start_at, end_at';
function liveCalendar(syncCalendar) {
  const failed = (error) => ({ ok: false, error: error?.message || String(error || 'Request failed') });
  // The sync in flight: a screen opened during it (the Calendar after the Dashboard started one, or the other way round)
  // waits for that run, which syncs everyone, and reads after it, instead of starting one that claims nobody.
  let running = null;
  return {
    live: true,
    meetings: async (from, to) => {
      try {
        const rows = [];
        for (let at = 0; ; at += PAGE) {
          const { data, error } = await supabase.from('calendar_meetings').select(MEETING_COLUMNS)
            .lte('start_date', addDays(to, 1)).gte('end_date', addDays(from, -1)).order('start_date').order('id').range(at, at + PAGE - 1);
          if (error) return failed(error);
          rows.push(...(data || []).map((m) => ({ ...m, start_date: String(m.start_date).slice(0, 10), end_date: String(m.end_date).slice(0, 10) })));
          if ((data || []).length < PAGE) break;
        }
        return { ok: true, rows };
      } catch (e) { return failed(e); }
    },
    status: async () => {
      try {
        const { data, error } = await supabase.rpc('calendar_status');
        if (error) return failed(error);
        return {
          ok: true,
          people: (data?.people || []).map((p) => ({
            userId: p.user_id, connected: Boolean(p.connected), syncedAt: p.synced_at || '', error: p.error || '', reconnect: Boolean(p.reconnect),
          })),
          earliest: data?.earliest ? String(data.earliest).slice(0, 10) : '',
          syncedAt: data?.synced_at || '',
        };
      } catch (e) { return failed(e); }
    },
    sync: (opts) => (running ||= Promise.resolve(syncCalendar(opts)).finally(() => { running = null; })),
    pending: () => running,
  };
}

// First emails (0029): a never-email entry (an address or a domain, lower case), a domain, and the voice cleaned.
const DOMAIN_RE = /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/;
function suppressValue(v) {
  const s = String(v || '').trim().toLowerCase();
  if (/^[^@\s]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(s)) return s;
  const d = domainOf(s);
  return DOMAIN_RE.test(d) ? d : '';
}
const lines = (v, n = 20, max = 300) => (Array.isArray(v) ? v : String(v || '').split('\n')).map((x) => String(x).trim()).filter(Boolean).slice(0, n).map((x) => x.slice(0, max));
function cleanVoice(v) {
  const text = (x, max) => String(x || '').replace(/\s+/g, ' ').trim().slice(0, max);
  return {
    senderName: text(v.senderName, 80), mailboxId: v.mailboxId || '', homeTld: text(v.homeTld, 20).replace(/^\.+/, '').toLowerCase(),
    clientLine: text(v.clientLine, 600), clientLineOther: text(v.clientLineOther, 600), showLine: text(v.showLine, 300), optOut: text(v.optOut, 300),
    asks: lines(v.asks), closes: lines(v.closes), signoff: String(v.signoff || '').trim().slice(0, 300),
    capabilities: Array.isArray(v.capabilities) ? v.capabilities.filter((c) => c && String(c.text || '').trim()).slice(0, 40) : parseCapabilities(v.capabilities),
    banned: lines(v.banned, 40, 60).map((x) => x.toLowerCase()), hookMonths: Math.min(36, Math.max(1, Number(v.hookMonths) || 18)),
  };
}

// Outreach's emails (docs/PHASE2.md §12) are read on demand, not kept in state: they grow by the hundred a day. Both
// modes answer the same calls; every call resolves (never throws) to { ok, … } or { ok: false, error }.
//   daily(from, to) → { rows: [{ day, mailbox, sent, replies, bounces, meetings }] }   (src/lib/outreach.js; counts emails)
//   breakdown(from, to) → { rows: [{ mailbox, kind: 'status' | 'reply', value, n }] }
//   emails({ mailbox, from, to, search, only, limit, offset }) → { rows, more }        (one per contact; mailbox null = all,
//                                                                                    '' = Unassigned)
//   status() → { sheetUrl, sheetBy (the admin whose Google reads it), syncedAt, error, stats }
//   sync() → { stats } (live only: the google function)
function demoOutreach(state) {
  const rows = state?.outreachEmails || [];
  const threads = state?.outreachThreads || [];
  const messages = state?.outreachMessages || [];
  const gmail = state?.outreachGmail || {};
  return {
    live: false,
    // Gmail (0010): the demo's connected mailboxes, their threads and messages, by the same rules as the database.
    gmailStatus: async () => ({
      ok: true,
      mailboxes: (state?.mailboxes || []).map((m) => {
        const g = gmail[m.id];
        return {
          mailbox: m.id, active: m.active !== false, connected: Boolean(g), email: g?.email || '', connectedAt: g?.connectedAt || '',
          syncedAt: g?.syncedAt || '', ready: Boolean(g?.readyAt), pending: 0, error: '', reconnect: false,
        };
      }),
    }),
    gmailDaily: async (from, to) => ({ ok: true, rows: gmailDaily(threads, messages, from, to) }),
    gmailBreakdown: async (from, to) => ({ ok: true, rows: gmailBreakdown(threads, from, to) }),
    threads: async (opts = {}) => (opts.mailbox === '' ? { ok: true, rows: [], more: false } : { ok: true, ...filterThreads(threads, rows, opts) }),
    syncGmail: async () => ({ ok: false, error: 'Google works in live mode only.' }),
    // First emails (0029): why an organisation can't get one, by 0029's rules (blocksFor), and which mailboxes take drafts.
    check: async (domain, emails = [], draftId = '') => ({ ok: true, blocks: blocksFor(state, { domain, emails, draftId }, { threads }) }),
    draftMailboxes: async () => ({ ok: true, mailboxes: (state?.mailboxes || []).filter((m) => gmail[m.id]).map((m) => ({ mailbox: m.id, email: gmail[m.id].email, compose: true })) }),
    daily: async (from, to) => ({ ok: true, rows: outreachDaily(rows, from, to) }),
    breakdown: async (from, to) => ({ ok: true, rows: outreachBreakdown(rows, from, to) }),
    emails: async (opts = {}) => ({ ok: true, ...filterEmails(rows, opts) }),
    status: async () => ({ ok: true, sheetUrl: state?.outreachSheet || '', sheetBy: '', syncedAt: '', error: '', stats: {} }),
    sync: async () => ({ ok: false, error: 'Syncing the sheet works in live mode only.' }),
  };
}

const OUTREACH_DAY = { sent: 'sent_on', replies: 'reply_on', logged: 'date_logged' };
// Emails on a record's timeline (0024, §46), read on demand: emails(contactIds) → { ok, rows } | { ok: false, missing }.
// Live: crm_emails() (whoever sees the contact); without 0024 it answers missing and the record shows none. Demo: the
// demo's outreach threads by the same rule (emailsForContacts).
function demoCrm(state) {
  return { emails: async (ids = []) => ({ ok: true, rows: emailsForContacts(state, state?.outreachThreads || [], ids) }) };
}
function liveCrm() {
  return {
    emails: async (ids = []) => {
      if (!ids.length) return { ok: true, rows: [] };
      try {
        const { data, error } = await supabase.rpc('crm_emails', { p_contacts: ids });
        if (error) return /PGRST202|42883|crm_emails/.test(`${error.code} ${error.message}`) ? { ok: false, missing: true } : { ok: false, error: error.message };
        return { ok: true, rows: (data || []).map((t) => emailRow(t)) };
      } catch (e) { return { ok: false, error: e?.message || 'Request failed' }; }
    },
  };
}

function liveOutreach(syncOutreach, flush, syncGmail) {
  const failed = (error) => ({ ok: false, error: error?.message || String(error || 'Request failed') });
  const day = (v) => String(v ?? '').slice(0, 10);
  return {
    live: true,
    // First emails (0029): rpc outreach_check (Outreach view) → { ok, blocks }; { ok: false, missing } before 0029.
    check: async (domain, emails = [], draftId = '') => {
      try {
        const { data, error } = await supabase.rpc('outreach_check', { p_domain: domain || '', p_emails: emails, p_draft: draftId || null });
        if (error) return /PGRST202|42883|outreach_check/.test(`${error.code} ${error.message}`) ? { ok: false, missing: true } : failed(error);
        return { ok: true, blocks: Array.isArray(data) ? data.map((b) => ({ code: b.code, detail: b.detail || '' })) : [] };
      } catch (e) { return failed(e); }
    },
    draftMailboxes: async () => {
      try {
        const { data, error } = await supabase.rpc('outreach_draft_mailboxes');
        if (error) return /PGRST202|42883|outreach_draft_mailboxes/.test(`${error.code} ${error.message}`) ? { ok: false, missing: true } : failed(error);
        return { ok: true, mailboxes: (data || []).map((m) => ({ mailbox: m.mailbox, email: m.email || '', compose: m.compose === true })) };
      } catch (e) { return failed(e); }
    },
    // Gmail (0010): read on demand through 0010's functions (RLS: Outreach view).
    gmailStatus: async () => {
      try {
        const { data, error } = await supabase.rpc('outreach_gmail_status');
        if (error) return failed(error);
        return {
          ok: true,
          mailboxes: (data?.mailboxes || []).map((m) => ({
            mailbox: m.mailbox_id, active: m.active !== false, connected: Boolean(m.connected), email: m.email || '', connectedAt: m.connected_at || '',
            syncedAt: m.synced_at || '', ready: Boolean(m.ready), pending: Number(m.pending) || 0, error: m.error || '', reconnect: Boolean(m.reconnect),
          })),
        };
      } catch (e) { return failed(e); }
    },
    gmailDaily: async (from, to) => {
      try {
        const { data, error } = await supabase.rpc('outreach_gmail_daily', { p_from: from, p_to: to });
        if (error) return failed(error);
        return { ok: true, rows: (data || []).map((r) => ({
          day: day(r.day), mailbox: r.mailbox_id || '', sent: r.sent, started: r.started, replies: r.replies, autos: r.autos, bounces: r.bounces,
        })) };
      } catch (e) { return failed(e); }
    },
    gmailBreakdown: async (from, to) => {
      try {
        const { data, error } = await supabase.rpc('outreach_gmail_breakdown', { p_from: from, p_to: to });
        if (error) return failed(error);
        return { ok: true, rows: (data || []).map((r) => ({ mailbox: r.mailbox_id || '', kind: r.kind, value: r.value || '', n: r.n })) };
      } catch (e) { return failed(e); }
    },
    threads: async ({ mailbox = null, from, to, search = '', only = 'sent', limit = 50, offset = 0 } = {}) => {
      if (mailbox === '') return { ok: true, rows: [], more: false }; // Unassigned: Gmail threads always have a mailbox
      try {
        const { data, error } = await supabase.rpc('outreach_gmail_threads', {
          p_mailbox: mailbox, p_from: from, p_to: to, p_only: only, p_search: String(search ?? '').trim(), p_limit: limit + 1, p_offset: offset,
        });
        if (error) return failed(error);
        const list = (data || []).map(threadFromRow);
        return { ok: true, rows: list.slice(0, limit), more: list.length > limit };
      } catch (e) { return failed(e); }
    },
    syncGmail: (opts) => syncGmail(opts),
    daily: async (from, to) => {
      try {
        const { data, error } = await supabase.rpc('outreach_daily', { p_from: from, p_to: to });
        if (error) return failed(error);
        return { ok: true, rows: (data || []).map((r) => ({
          day: String(r.day).slice(0, 10), mailbox: r.mailbox_id || '', sent: r.sent, replies: r.replies, bounces: r.bounces, meetings: r.meetings,
        })) };
      } catch (e) { return failed(e); }
    },
    breakdown: async (from, to) => {
      try {
        const { data, error } = await supabase.rpc('outreach_breakdown', { p_from: from, p_to: to });
        if (error) return failed(error);
        return { ok: true, rows: (data || []).map((r) => ({ mailbox: r.mailbox_id || '', kind: r.kind, value: r.value || '', n: r.n })) };
      } catch (e) { return failed(e); }
    },
    emails: async ({ mailbox = null, from, to, search = '', only = 'sent', limit = 50, offset = 0 } = {}) => {
      try {
        const col = OUTREACH_DAY[only] || OUTREACH_DAY.sent;
        let q = supabase.from('outreach_emails').select('*').eq('in_sheet', true).gte(col, from).lte(col, to);
        if (only === 'replies') q = q.neq('reply_status', '');
        if (mailbox !== null) q = mailbox ? q.eq('mailbox_id', mailbox) : q.is('mailbox_id', null);
        const term = String(search ?? '').replace(/[,()*%\\]/g, ' ').trim(); // PostgREST or() syntax characters
        if (term) {
          q = q.or(['organisation', 'contact_name', 'contact_role', 'contact_email', 'subject', 'sender']
            .map((c) => `${c}.ilike.*${term}*`).join(','));
        }
        const { data, error } = await q.order(col, { ascending: false }).order('id').range(offset, offset + limit);
        if (error) return failed(error);
        const list = (data || []).map(emailFromRow);
        return { ok: true, rows: list.slice(0, limit), more: list.length > limit };
      } catch (e) { return failed(e); }
    },
    status: async () => {
      try {
        await flush(); // a sheet link just saved, first
        const { data, error } = await supabase.from('outreach_settings').select('sheet_url, sheet_by, synced_at, sync_error, sync_stats')
          .eq('id', 1).maybeSingle();
        if (error) return failed(error);
        return { ok: true, sheetUrl: data?.sheet_url || '', sheetBy: data?.sheet_by || '', syncedAt: data?.synced_at || '',
          error: data?.sync_error || '', stats: data?.sync_stats || {} };
      } catch (e) { return failed(e); }
    },
    sync: async () => syncOutreach(),
  };
}
// connected: Gmail and Drive are allowed (invoices, contracts, the Outreach sheet), so not for someone who shared only
// their calendar (0009's google_me() says which; before 0009 every connection was Gmail and Drive). account: any Google
// connection; calendar: my Google Calendar is shared with the team.
const googleFrom = (me) => ({
  ready: true, demo: false, account: Boolean(me?.google_email), connected: Boolean(me?.google_email) && me?.business !== false,
  email: me?.google_email || '', connectedAt: me?.connected_at || '', calendar: Boolean(me?.google_email) && Boolean(me?.calendar),
});

// ── Live mode: Supabase rows ⇄ state ───────────────────────────────────────────

// Rows state can't show yet (a child whose parent hasn't arrived) aren't in flatten(next); keep them until it does.
function keepOrphans(prev, next, ops) {
  const deleted = new Set(ops.filter((o) => o.op === 'delete').map((o) => `${o.table}|${o.key}`));
  Object.entries(prev).forEach(([table, rows]) => rows.forEach((row, key) => {
    if (next[table] && !next[table].has(key) && !deleted.has(`${table}|${key}`)) next[table].set(key, row);
  }));
}

// The module whose edit access a row's write needs (the RLS rules in 0002); '' for tables outside the modules.
const MODULE_OF = {
  deals: 'pipeline', contacts: 'outreach', emails: 'outreach', sequences: 'outreach', approvals: 'outreach',
  clients: 'clients', client_notes: 'clients', client_tasks: 'clients', invoices: 'clients', invoice_lines: 'clients',
  client_access: 'clients', billing_plans: 'clients', client_usage: 'clients', client_contacts: 'clients', client_contracts: 'clients',
  outreach_notes: 'outreach',
};
// Whether the signed-in user may write a row (the RLS rules in 0002, 0004 and 0006); null for tables outside the
// modules and boards. Boards' groups, tasks, subtasks and updates follow their board (0006).
function mayWrite(d, table, row, rows) {
  if (table === 'boards') return isAdmin(d);
  if (table === 'board_groups' || table === 'items') return canEditBoard(d, findBoard(d, String(row.board_id)));
  if (table === 'item_updates' || table === 'subtasks') {
    const it = rows.items?.get(String(row.item_id));
    return it ? canEditBoard(d, findBoard(d, String(it.board_id))) : null;
  }
  if (table === 'client_contracts' || table === 'outreach_mailboxes' || table === 'outreach_settings') return isAdmin(d);
  return MODULE_OF[table] ? canEdit(d, MODULE_OF[table]) : null;
}
// Only `position` differs: flatten() renumbering an order the database holds with a gap or two rows on one position.
const onlyPosition = (before, after) => Boolean(before) && 'position' in after
  && stable({ ...before, position: 0 }) === stable({ ...after, position: 0 });

// Plain closure rather than hooks, so every action and realtime change runs once against the latest rows.
function createLiveEngine({ me, onState, onPhase, onSync }) {
  let state = null;
  let rows = null; // { [table]: Map<key, row> }, mirrors what Supabase holds
  let early = []; // realtime changes that arrived before the first load finished
  let dirty = false;
  let timer = null;
  let sync = null;
  let unsubscribe = null;
  let closed = false;
  let edits = 0; // local changes since the last resync started
  let live = false; // the realtime channel is joined and streaming
  let missed = false; // changes may not have arrived (realtime was down, or joined after the load): reload
  let resyncing = false;
  const loads = new Set(); // per resync or pull in flight: the `${table}|${key}` changed here or over realtime meanwhile

  const build = () => ({ ...assemble(rows, { me }), version: 1, mode: 'live', me });
  const publish = (next) => { state = next; if (!closed) onState(next); };
  // Realtime changes go into rows at once and into state once per burst.
  const refresh = () => {
    clearTimeout(timer);
    timer = null;
    if (dirty && rows) { dirty = false; publish(build()); }
  };
  const later = () => { dirty = true; timer ||= setTimeout(refresh, 50); };
  const touch = (table, key) => { loads.forEach((seen) => seen.add(`${table}|${key}`)); };
  const put = (table, raw) => {
    const row = normalizeRow(table, raw);
    const key = ROW_KEY[table](row);
    touch(table, key);
    if (!sync.isPending(table, key)) rows[table].set(key, row); // a local edit still on its way wins
    return row;
  };

  // An echo of an older write of ours, arriving after a newer one went through, is dropped: applying it would
  // undo the newer edit.
  // The SuperAdmin changed this user's role, active flag or module access: RLS now lets them read different rows,
  // and realtime only streams changes, so they reload everything (once nothing of theirs is still saving).
  function apply({ table, eventType, row }) {
    if (!rows?.[table] || !row) return;
    let access = false;
    if (eventType === 'DELETE') {
      const key = ROW_KEY[table](row); // deletes carry only the primary key
      touch(table, key);
      if (sync.staleEcho(table, key, null) || sync.isPending(table, key) || !rows[table].delete(key)) return;
      access = table === 'module_access' && String(row.user_id) === me;
    } else {
      if (sync.staleEcho(table, ROW_KEY[table](row), row)) return;
      const before = rows[table].get(ROW_KEY[table](normalizeRow(table, row)));
      const r = put(table, row);
      // Added to a channel someone else made: its row wasn't visible to us until now, so fetch it.
      if (table === 'channel_members' && r.user_id === me && !rows.channels.has(r.channel_id)) fetchChannel(r.channel_id);
      access = (table === 'module_access' && r.user_id === me && before?.level !== r.level)
        || (table === 'profiles' && r.id === me && (before?.role !== r.role || before?.active !== r.active))
        // An admin sees staff members' Projects pages (sees_person): someone else becoming or stopping being staff
        // changes which pages they may read.
        || (table === 'profiles' && r.id !== me && before && before.role !== r.role && isAdmin(state) && !isSuperadmin(state));
    }
    later();
    if (access) { missed = true; maybeResync(); }
  }

  // Rows an RPC or trigger just wrote (filtered by column = value), without waiting for their realtime echo. Every
  // page is in before any is applied, in one go, so a change never diffs against half a table; a row that changed
  // here or over realtime since the pull began is newer than its snapshot and stays.
  async function pull(table, match = {}) {
    if (!rows?.[table]) return;
    const seen = new Set();
    const got = [];
    loads.add(seen);
    try {
      for (let from = 0; ; from += PAGE) {
        let q = supabase.from(table).select('*');
        Object.entries(match).forEach(([col, v]) => { q = q.eq(col, v); });
        const { data, error } = await q.order('id').range(from, from + PAGE - 1);
        if (closed || error || !data) break;
        got.push(...data);
        if (data.length < PAGE) break;
      }
    } catch { /* realtime or the next load brings them */ }
    loads.delete(seen);
    if (closed) return;
    got.forEach((raw) => {
      if (!seen.has(`${table}|${ROW_KEY[table](normalizeRow(table, raw))}`)) put(table, raw);
    });
    later();
  }

  async function fetchChannel(chId) {
    const parts = [['channels', 'id'], ['channel_members', 'channel_id'], ['messages', 'channel_id']];
    try {
      const res = await Promise.all(parts.map(([table, col]) => supabase.from(table).select('*').eq(col, chId)));
      if (closed) return;
      parts.forEach(([table], i) => (res[i].data || []).forEach((raw) => put(table, raw)));
      later();
    } catch { /* shows up on the next load */ }
  }

  // Rows the database kept refusing, which sync gave up on. A duplicate invoice number or group name takes the
  // next free one; anything else goes back to what the database holds (or away, if it never saved).
  function onRejected(list) {
    if (closed || !rows) return;
    restore(list.filter((op) => !(op.op === 'upsert' && op.error.code === '23505' && renumber(op))));
  }

  // → whether the row took a new number or name (and is queued again).
  function renumber({ table, key }) {
    if (table !== 'invoices' && table !== 'channels') return false;
    return mutate((d) => {
      const x = table === 'invoices'
        ? d.clients.flatMap((c) => c.invoices).find((i) => i.id === key)
        : d.channels.find((c) => c.id === key);
      if (!x) return false;
      if (table === 'invoices') x.number = nextInvoiceNumber(d);
      else x.name = nextChannelName(d, x.name);
      return true;
    }) === true;
  }

  async function restore(list) {
    if (!list.length) return;
    await Promise.all(list.map(async ({ table, key, row }) => {
      try {
        let q = supabase.from(table).select('*');
        ROW_PK[table].forEach((col) => { q = q.eq(col, row[col]); });
        const { data, error } = await q.maybeSingle();
        if (closed || error || sync.isPending(table, key)) return;
        if (data) rows[table].set(key, normalizeRow(table, data));
        else rows[table].delete(key);
      } catch { /* put right on the next load */ }
    }));
    if (!closed) later();
  }

  // Changes made while realtime was down never arrive, and the first join can land after the load's selects:
  // reload and merge. Only once nothing local is queued or in flight, so a write landing after a table's
  // snapshot can't be undone by it; anything that changes while the load runs is newer than the snapshot.
  // Rows missing from the reload are dropped only when nothing local changed the whole time.
  function maybeResync() {
    if (missed && live && rows && !resyncing && !closed && !sync.hasPending()) resync();
  }

  async function resync() {
    resyncing = true;
    missed = false;
    edits = 0;
    const touched = new Set();
    loads.add(touched);
    let ok = false;
    try {
      const loaded = await sync.loadAll();
      if (closed) return;
      const newer = (table, key) => sync.isPending(table, key) || touched.has(`${table}|${key}`);
      const prune = edits === 0 && !sync.hasPending();
      Object.entries(loaded).forEach(([table, fresh]) => {
        const local = rows[table];
        if (!local) return;
        fresh.forEach((row, key) => { if (!newer(table, key)) local.set(key, row); });
        if (prune) [...local.keys()].forEach((key) => { if (!fresh.has(key) && !newer(table, key)) local.delete(key); });
      });
      later();
      ok = true;
    } catch {
      missed = true; // try again on the next reconnect or save
    } finally {
      resyncing = false;
      loads.delete(touched);
    }
    if (ok) maybeResync(); // realtime dropped again while this one loaded
  }

  function onStatus(s) {
    if (closed) return;
    if (s.state === 'offline') missed = true;
    onSync({ state: s.state, message: s.message || '' });
    maybeResync();
  }

  function onRealtime(status) {
    if (closed) return;
    live = status === 'SUBSCRIBED';
    missed = true;
    maybeResync();
  }

  async function start() {
    onPhase({ status: 'loading' });
    sync = createSync({ supabase, onStatus, onRealtime, onRejected });
    const probed = await sync.probe(); // a table whose migration hasn't run stays out of the channel, the load and the writes
    if (closed) return;
    const onChange = (change) => {
      if (closed) return;
      if (rows) apply(change);
      else early.push(change);
    };
    unsubscribe = sync.subscribe(onChange);
    try {
      const loaded = await sync.loadAll();
      if (closed) return;
      // The load found a table the probe couldn't tell about (a 502, a network error): a channel that still lists it
      // fails for every table, so open one without it (its SUBSCRIBED reloads, as any join does).
      if (sync.missing().length > probed.length) {
        unsubscribe();
        unsubscribe = sync.subscribe(onChange);
      }
      rows = loaded;
      early.forEach(apply);
      early = [];
      dirty = false;
      clearTimeout(timer);
      timer = null;
      publish(build());
      onPhase({ status: 'ready', missing: sync.missing() });
      maybeResync(); // realtime joined while this loaded
    } catch (e) {
      if (!closed) onPhase({ status: 'error', message: e?.message || 'Loading failed' });
    }
  }

  function stop() {
    closed = true;
    clearTimeout(timer);
    unsubscribe?.();
    if (sync) { sync.flush(); sync.dispose(); } // best effort; signOut flushes first
  }

  // Same contract as demo mode, plus: diff against the rows Supabase holds and queue the difference.
  function mutate(fn) {
    if (!rows || closed) return undefined;
    refresh(); // fold in pending realtime changes first, or the diff would undo them
    const d = structuredClone(state);
    const out = fn(d);
    if (out === false) return false; // refused: nothing changes
    const next = flatten(d);
    // Renumbering rows this user can't write (a module or board they only view, team boards for staff) would be
    // refused and retried forever: keep the database's positions instead (the order on screen is the same).
    const ops = diff(rows, next).filter((o) => {
      const before = o.op === 'upsert' && rows[o.table].get(o.key);
      if (!before || !onlyPosition(before, o.row) || mayWrite(d, o.table, o.row, next) !== false) return true;
      next[o.table].set(o.key, before);
      return false;
    });
    keepOrphans(rows, next, ops);
    rows = next;
    edits++;
    ops.forEach((o) => touch(o.table, o.key));
    publish(d);
    sync.queue(ops);
    return out;
  }

  const flush = () => sync?.flush();
  const pending = () => Boolean(sync?.hasPending()); // edits not saved yet
  const read = (fn) => (state ? fn(state) : undefined);
  // The tables the database doesn't have yet (their migration hasn't run; schema.js `since`).
  const missingTables = () => sync?.missing() || [];

  return { start, stop, mutate, read, pull, flush, pending, missing: missingTables };
}

const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

function LiveProvider({ userId, children }) {
  const [state, setState] = useState(null);
  const [phase, setPhase] = useState({ status: 'loading' });
  const [sync, setSync] = useState(SAVED);
  const [attempt, setAttempt] = useState(0);
  const [google, setGoogle] = useState({ ready: false, demo: false, connected: false, email: '' });
  const engine = useRef(null);

  useEffect(() => {
    const e = createLiveEngine({ me: userId, onState: setState, onPhase: setPhase, onSync: setSync });
    engine.current = e;
    // Started a tick later so StrictMode's dev-only mount, unmount, mount opens one realtime channel, not two.
    const t = setTimeout(e.start, 0);
    return () => { clearTimeout(t); e.stop(); };
  }, [userId, attempt]);

  // Send queued edits when the tab is hidden, and warn before closing it with edits still unsaved.
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') engine.current?.flush(); };
    const warn = (e) => { if (engine.current?.pending()) { e.preventDefault(); e.returnValue = ''; } };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('beforeunload', warn);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('beforeunload', warn);
    };
  }, []);

  const mutate = useCallback((fn) => engine.current?.mutate(fn), []);

  // Keep my profile's time zone in step with this browser, so my follow-up to-dos land on my own "today"
  // (the database dates them with profiles.timezone) and teammates see my local time. Once per sign-in, so two
  // open devices set to different zones don't keep overwriting each other.
  const myZone = state?.users?.find((u) => u.id === userId)?.timezone;
  const zoneChecked = useRef(false);
  useEffect(() => {
    if (phase.status !== 'ready' || !myZone || zoneChecked.current) return;
    zoneChecked.current = true;
    const zone = browserTimezone();
    if (!zone || myZone === zone) return;
    engine.current?.mutate((d) => {
      const u = d.users.find((x) => x.id === userId);
      if (!u) return false;
      u.timezone = zone;
      return true;
    });
  }, [phase.status, myZone, userId]);

  // Your Google connection (admins only: google_me() works for staff too, but only admins use it).
  const refreshGoogle = useCallback(async () => {
    try {
      const { data, error } = await supabase.rpc('google_me');
      setGoogle(error ? { ready: true, demo: false, connected: false, email: '', error: error.message } : googleFrom(data));
    } catch (e) {
      setGoogle({ ready: true, demo: false, connected: false, email: '', error: e?.message || 'Unavailable' });
    }
  }, []);
  const ready = phase.status === 'ready';
  useEffect(() => { if (ready) refreshGoogle(); }, [ready, refreshGoogle]);

  // Edits waiting for the 400 ms debounce go now (at most 3 s), for reads and calls that need them saved.
  const flushSoon = useCallback(() => Promise.race([engine.current?.flush(), wait(3000)]).catch(() => {}), []);

  const actions = useMemo(() => {
    const fail = (message) => { setSync({ state: 'error', message }); };
    return createActions(mutate, {
      live: true,
      missing: (table) => Boolean(engine.current?.missing().includes(table)),
      read: (fn) => engine.current?.read(fn),
      reset: () => {}, // demo only
      setMe: () => {}, // demo only: live `me` is the signed-in user
      // → { unsaved: true } without signing out while edits still haven't saved, unless `force`.
      signOut: async ({ force = false } = {}) => {
        await Promise.race([engine.current?.flush(), wait(3000)]).catch(() => {});
        if (!force && engine.current?.pending()) return { unsaved: true };
        await supabase.auth.signOut({ scope: 'local' }); // this browser only; AuthGate then shows sign-in
        return { unsaved: false };
      },
      // Database functions (ensure_todos, generate_due_invoices) → the number they return, or false on error.
      rpc: async (name, args) => {
        try {
          const { data, error } = await supabase.rpc(name, args);
          if (error) throw error;
          return Number(data) || 0;
        } catch (e) {
          fail(e?.message || 'Something went wrong');
          return false;
        }
      },
      pull: (table, match) => engine.current?.pull(table, match),
      // Bank screenshots and receipts: the private finance bucket (admins only), short-lived signed links.
      upload: async (folder, file) => {
        const path = storagePath(folder, file);
        try {
          const { error } = await supabase.storage.from(BUCKET).upload(path, file);
          if (error) throw error;
          return path;
        } catch (e) {
          fail(e?.message || 'Upload failed');
          return '';
        }
      },
      fileUrl: async (path) => {
        try {
          const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 300);
          return error ? '' : data?.signedUrl || '';
        } catch {
          return '';
        }
      },
      removeFile: (path) => { supabase.storage.from(BUCKET).remove([path]).catch(() => {}); },
      // The google Edge Function (supabase/functions/google). → { ok: true, ...data } | { ok: false, error }
      invoke: async (name, body) => {
        try {
          const { data, error } = await supabase.functions.invoke(name, { body });
          if (!error) return { ok: true, ...(data || {}) };
          const detail = await error.context?.json?.().catch(() => null);
          return { ok: false, error: detail?.error || error.message || 'Google request failed' };
        } catch (e) {
          return { ok: false, error: e?.message || 'Google request failed' };
        }
      },
      // A proposal's open-tracking token (rpc proposal_track_token, 0028). → the token, or '' (not there yet, or refused).
      trackToken: async (proposalId) => {
        try {
          const { data, error } = await supabase.rpc('proposal_track_token', { p_proposal: proposalId });
          return !error && typeof data === 'string' ? data : '';
        } catch {
          return '';
        }
      },
      googleDisconnect: async () => {
        try {
          const { data, error } = await supabase.rpc('google_disconnect');
          return !error && Boolean(data);
        } catch {
          return false;
        }
      },
      // 0010: an admin removes a mailbox's Gmail connection; the database forgets its Gmail numbers.
      gmailDisconnect: async (mailboxId) => {
        try {
          const { data, error } = await supabase.rpc('outreach_gmail_disconnect', { p_mailbox: mailboxId });
          return !error && Boolean(data);
        } catch {
          return false;
        }
      },
      // 0009: the calendar flag off (or a calendar-only connection removed); the database forgets the meetings.
      calendarStop: async () => {
        try {
          const { data, error } = await supabase.rpc('calendar_stop');
          return !error && Boolean(data);
        } catch {
          return false;
        }
      },
      inboxStatus: async () => {
        try {
          const { data, error } = await supabase.rpc('inbox_status');
          return error ? { connected: false, error: error.message } : { connected: Boolean(data?.connected), checked_at: data?.checked_at || null };
        } catch (e) {
          return { connected: false, error: e?.message || '' };
        }
      },
      // 0022: an admin's Cortex saves its Supabase address for the 10-minute schedule (nothing before 0022 runs).
      registerSchedule: async () => {
        try {
          const { data, error } = await supabase.rpc('cron_set_url', { p_url: String(import.meta.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '') });
          return !error && Boolean(data);
        } catch {
          return false;
        }
      },
      inboxStop: async () => {
        try {
          const { data, error } = await supabase.rpc('inbox_stop');
          return !error && Boolean(data);
        } catch {
          return false;
        }
      },
      flush: flushSoon,
      // Saving the same link again makes this admin the sheet's reader (0007's protect_outreach_settings). The link is
      // the database's, saved only if nobody changed it meanwhile, so this never puts back an older one.
      takeOutreachSheet: async () => {
        await flushSoon();
        try {
          const read = await supabase.from('outreach_settings').select('sheet_url').eq('id', 1).maybeSingle();
          if (read.error) return { ok: false, error: read.error.message };
          const url = read.data?.sheet_url || '';
          if (!url) return { ok: false, error: 'Add the sheet first.' };
          const { data, error } = await supabase.from('outreach_settings').update({ sheet_url: url }).eq('id', 1).eq('sheet_url', url).select('id');
          if (error) return { ok: false, error: error.message };
          return data?.length ? { ok: true } : { ok: false, error: 'The sheet link just changed. Try again.' };
        } catch (e) {
          return { ok: false, error: e?.message || 'Request failed' };
        }
      },
      refreshGoogle,
    });
  }, [mutate, refreshGoogle, flushSoon]);

  const outreach = useMemo(() => liveOutreach(actions.syncOutreach, flushSoon, actions.syncOutreachGmail), [actions, flushSoon]);
  const calendar = useMemo(() => liveCalendar(actions.syncCalendar), [actions]);
  const missing = phase.missing?.length ? phase.missing : NONE_MISSING;
  const crm = useMemo(() => liveCrm(), []);
  const value = useMemo(() => ({ state, actions, sync, google, outreach, calendar, crm, missing }), [state, actions, sync, google, outreach, calendar, crm, missing]);

  if (phase.status === 'error') {
    return (
      <GateScreen>
        <p className="dim">Couldn&rsquo;t load your workspace.</p>
        <p className="mt-1 break-words text-[12.5px] dimmer">{phase.message}</p>
        <div className="mt-5 flex justify-center gap-2">
          <button type="button" onClick={() => actions.signOut()} className="rounded-full chip px-4 h-10 font-semibold">Sign out</button>
          <button type="button" onClick={() => setAttempt((n) => n + 1)} className="btn-primary rounded-full px-5 h-10 font-semibold">Retry</button>
        </div>
      </GateScreen>
    );
  }
  if (phase.status !== 'ready' || !state) return <GateScreen><Spinner label="Loading" /></GateScreen>;
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

/** Live mode needs `userId` (the signed-in Supabase user); demo mode ignores it. */
export function StoreProvider({ userId, children }) {
  return LIVE ? <LiveProvider userId={userId}>{children}</LiveProvider> : <DemoProvider>{children}</DemoProvider>;
}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside StoreProvider');
  return ctx;
}

export function useUsers() {
  const { state } = useStore();
  return useMemo(() => Object.fromEntries(state.users.map((u) => [u.id, u])), [state.users]);
}

// Admin or SuperAdmin. For module access use useAccess() from src/lib/access.js.
export function useIsAdmin() {
  const { state } = useStore();
  return isAdmin(state);
}
