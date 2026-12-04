// The HubSpot-style CRM (docs/PHASE2.md §31, 0018): Companies (the clients table, with a lifecycle), Contacts (client
// contacts, or at no company yet) and Deals linked to a company and its contacts. Who may read and write them mirrors
// 0018's policies. Pure, with relative imports, so scripts/test-sync.mjs runs it in Node.
import { canEdit, canView } from './access.js';
import { ALL_STAGES, DEAL_STAGES, LOST, STAGE_PROBABILITY, WON, dealStage, leadOf } from '../data/boards.js';

// A company's lifecycle stage, in order (HubSpot's, cut to what AssetStack uses). Prospects are leads and opportunities.
export const LIFECYCLES = {
  lead: { label: 'Lead', color: '#579bfc' },
  opportunity: { label: 'Opportunity', color: '#a25ddc' },
  customer: { label: 'Customer', color: '#1fbf86' },
  former: { label: 'Former customer', color: '#9aa3b5' },
};
export const PROSPECT = ['lead', 'opportunity'];
export const lifecycleOf = (c) => (Object.hasOwn(LIFECYCLES, c?.lifecycle) ? c.lifecycle : 'customer');
export const isProspect = (c) => PROSPECT.includes(lifecycleOf(c));
export const isCustomer = (c) => !isProspect(c); // customers and former customers: Clients' list, invoices, contracts

// A contact's lead status (HubSpot's), '' = not set.
export const LEAD_STATUSES = {
  New: '#9aa3b5', 'Attempted to contact': '#f5a623', Connected: '#579bfc', 'Open deal': '#a25ddc', Unqualified: '#e2445c',
  'Bad timing': '#c4c4c4',
};

/** 'none' | 'view' | 'edit' on a company (0018 clients policies): Clients access for every company; Pipeline access too
 *  for a prospect. `company` null: a contact with no company, where either module will do. */
export function companyLevel(state, company, userId = state?.me) {
  const prospect = !company || isProspect(company);
  if (canEdit(state, 'clients', userId) || (prospect && canEdit(state, 'pipeline', userId))) return 'edit';
  if (canView(state, 'clients', userId) || (prospect && canView(state, 'pipeline', userId))) return 'view';
  return 'none';
}
export const canViewCompany = (state, company, userId) => companyLevel(state, company, userId) !== 'none';
export const canEditCompany = (state, company, userId) => companyLevel(state, company, userId) === 'edit';
/** Adding a company with this lifecycle (the insert check): Clients edit, or Pipeline edit for a prospect. */
export const canAddCompany = (state, lifecycle = 'opportunity', userId) => canEdit(state, 'clients', userId)
  || (PROSPECT.includes(lifecycle) && canEdit(state, 'pipeline', userId));
/** Who sees the CRM at all (Contacts and Companies in the menu). */
export const seesCrm = (state, userId) => canView(state, 'clients', userId) || canView(state, 'pipeline', userId);

/** Every contact the viewer has, each with `companyId` ('' at no company), companies' first in company order. */
export function allContacts(state) {
  const out = [];
  (state.clients || []).forEach((c) => (c.contacts || []).forEach((x) => out.push({ ...x, companyId: c.id })));
  (state.looseContacts || []).forEach((x) => out.push({ ...x, companyId: '' }));
  return out;
}
/** A contact by id, with `companyId`, or null. */
export const findContact = (state, id) => allContacts(state).find((x) => x.id === id) || null;
export const findCompany = (state, id) => (id ? (state.clients || []).find((c) => c.id === id) || null : null);

/** A deal's company: its own (0018), else the client it was made (Make client before 0018). */
export const companyIdOf = (deal) => deal?.companyId || deal?.clientId || '';
export const dealsOfCompany = (state, companyId) => (state.deals || []).filter((d) => companyIdOf(d) === companyId);
export const dealsOfContact = (state, contactId) => (state.deals || []).filter((d) => (d.contactIds || []).includes(contactId)
  || (d.contactId && d.contactId === contactId));
/** The organisation a deal is for: its company's name, else the deal's own (before it had a company). */
export const dealOrg = (state, deal) => findCompany(state, companyIdOf(deal))?.name || deal?.name || '';

export const isOpen = (deal) => ![WON, LOST].includes(dealStage(deal));
/** Amount × the stage's probability (HubSpot's weighted amount). */
export const weighted = (deal) => (Number(deal?.value) || 0) * (STAGE_PROBABILITY[dealStage(deal)] ?? 0);
export const STAGES = ALL_STAGES;

// ── Index tables: search, filters and sorting (Contacts, Companies, Deals) ──

const lower = (v) => String(v ?? '').toLowerCase();
/** Rows matching every word of `q` in `textOf(row)`. */
export function search(rows, q, textOf) {
  const words = lower(q).split(/\s+/).filter(Boolean);
  if (!words.length) return rows;
  return rows.filter((r) => { const t = lower(textOf(r)); return words.every((w) => t.includes(w)); });
}
/** Rows sorted by `get(row)` (numbers numerically, text case-insensitively, blanks last), `dir` 'asc' | 'desc'. */
export function sortRows(rows, get, dir = 'asc') {
  const sign = dir === 'desc' ? -1 : 1;
  return [...rows].sort((a, b) => {
    const x = get(a);
    const y = get(b);
    const blankX = x === '' || x == null;
    const blankY = y === '' || y == null;
    if (blankX || blankY) return blankX === blankY ? 0 : blankX ? 1 : -1;
    if (typeof x === 'number' && typeof y === 'number') return (x - y) * sign;
    return lower(x).localeCompare(lower(y)) * sign;
  });
}

/** A company's website as typed, as a bare domain: 'https://www.Example.com/about' → 'example.com'. */
export function cleanDomain(v) {
  return lower(v).trim().replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').replace(/[/?#].*$/, '').slice(0, 253);
}

/**
 * Links every deal with no company to one, in `state` (0019's backfill, done by the app since 2026-12-03): a deal made a
 * client gets that client and Closed won; another gets the company of the same name (case and spaces ignored), else a new
 * prospect (a lead in Opportunities, an opportunity after it; the furthest deal decides), one per organisation; a deal
 * that came from an outreach contact gets that person as its contact, added once to its company. Safe to run again:
 * only deals with no company change. `newId()` makes ids; `me` owns what has no owner. → how many deals it linked
 */
export function linkDealsToCompanies(state, { newId, me = state.me } = {}) {
  const norm = (v) => String(v ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  const open = (state.deals || []).filter((d) => !d.companyId && (d.clientId || norm(d.name)));
  if (!open.length) return 0;
  const early = (d) => !d.stage || d.stage === 'Opportunities';
  open.forEach((dl) => {
    if (dl.clientId) { dl.companyId = dl.clientId; dl.stage = WON; return; }
    let company = (state.clients || []).find((c) => norm(c.name) === norm(dl.name));
    if (!company) {
      const same = open.filter((x) => !x.clientId && norm(x.name) === norm(dl.name));
      const lead = same.find((x) => !early(x)) || dl;
      company = {
        id: newId(), name: String(dl.name).trim().replace(/\s+/g, ' '), group: '', status: '', priority: '', next: '', sector: lead.sector || '',
        contact: lead.contact || '', team: lead.contact ? [lead.contact] : [], lastContact: '', demo: '', demoUrl: '', platformUrl: '',
        avatar: '', abn: '', billingAddress: '', source: lead.source || '', lifecycle: same.every(early) ? 'lead' : 'opportunity',
        domain: '', phone: '', city: '', contacts: [], contracts: [], notes: [], tasks: [], invoices: [], access: [], plans: [], usage: [],
      };
      (state.clients ||= []).push(company);
    }
    dl.companyId = company.id;
    const from = (state.contacts || []).find((x) => x.id === dl.contactId);
    if (!from || !(norm(from.name) || norm(from.email))) return;
    company.contacts ||= [];
    let person = company.contacts.find((x) => (norm(from.email) ? norm(x.email) === norm(from.email) : norm(x.name) === norm(from.name)));
    if (!person) {
      person = {
        id: newId(), name: String(from.name ?? '').trim(), role: '', email: norm(from.email), phone: '', billing: false,
        owner: from.owner || dl.contact || me || '', leadStatus: 'Open deal', createdAt: new Date().toISOString(),
      };
      company.contacts.push(person);
    }
    dl.contactIds = [...new Set([...(dl.contactIds || []), person.id])];
  });
  return open.length;
}

/** The day of the latest note, meeting or link (crm_entries) on each company (its own or its deals') and each deal:
 *  { company: Map(id → 'YYYY-MM-DD'), deal: Map(id → 'YYYY-MM-DD') }. HubSpot's "Last activity date". */
export function lastActivity(state) {
  const company = new Map();
  const deal = new Map();
  const later = (m, k, day) => { if (k && day && (!m.has(k) || m.get(k) < day)) m.set(k, day); };
  const deals = new Map((state.deals || []).map((d) => [d.id, d]));
  (state.crmEntries || []).forEach((e) => {
    const day = String(e.happenedOn || e.createdAt || '').slice(0, 10);
    later(deal, e.dealId, day);
    later(company, e.clientId || companyIdOf(deals.get(e.dealId)), day);
  });
  return { company, deal };
}

// ── Forecast (docs/PHASE2.md §37): open deals by the month they should close ──

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/**
 * Open deals in buckets: past their close date, each of the next `months` months from today's (this one first), later,
 * and no close date. → [{ key, label, deals, count, total, weighted }] (empty buckets kept, so the months line up).
 */
export function forecast(deals, today, months = 6) {
  const [y, m] = String(today).split('-').map(Number);
  const keys = Array.from({ length: months }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 + i, 1));
    return { key: d.toISOString().slice(0, 7), label: `${MONTHS[d.getUTCMonth()]}${d.getUTCMonth() === 0 || i === 0 ? ` ${d.getUTCFullYear()}` : ''}` };
  });
  const last = keys.at(-1).key;
  const buckets = [{ key: 'late', label: 'Overdue' }, ...keys, { key: 'later', label: 'Later' }, { key: 'none', label: 'No close date' }]
    .map((b) => ({ ...b, deals: [] }));
  const at = (k) => buckets.find((b) => b.key === k);
  (deals || []).filter(isOpen).forEach((d) => {
    const day = /^\d{4}-\d{2}-\d{2}$/.test(d.closeDate || '') ? d.closeDate : '';
    const b = !day ? at('none') : day < today ? at('late') : day.slice(0, 7) > last ? at('later') : at(day.slice(0, 7));
    b.deals.push(d);
  });
  return buckets.map((b) => ({ ...b, count: b.deals.length, total: b.deals.reduce((t, d) => t + (Number(d.value) || 0), 0), weighted: b.deals.reduce((t, d) => t + weighted(d), 0) }));
}

// ── Duplicates (docs/PHASE2.md §37) ──

const SUFFIX = /\b(pty|ltd|limited|inc|llc|co|corp|corporation|company|group|the|australia|aust)\b/g;
/** A company name reduced for comparing: lower case, no punctuation, no Pty / Ltd / Inc / The …. */
export const nameKey = (name) => String(name ?? '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' ').replace(SUFFIX, ' ')
  .replace(/\s+/g, ' ').trim();

/** Companies that look like the same one (same reduced name, or the same website), in groups of two or more. Customers
 *  first in each group (the one to keep, by default), then by name. */
export function duplicateGroups(companies) {
  const list = (companies || []).filter((c) => nameKey(c.name) || c.domain);
  const parent = new Map(list.map((c) => [c.id, c.id]));
  const find = (id) => (parent.get(id) === id ? id : find(parent.get(id)));
  const join = (a, b) => parent.set(find(a), find(b));
  const by = new Map();
  list.forEach((c) => [nameKey(c.name) && `n:${nameKey(c.name)}`, c.domain && `d:${String(c.domain).toLowerCase()}`].filter(Boolean).forEach((k) => {
    if (by.has(k)) join(c.id, by.get(k)); else by.set(k, c.id);
  }));
  const groups = new Map();
  list.forEach((c) => { const r = find(c.id); groups.set(r, [...(groups.get(r) || []), c]); });
  return [...groups.values()].filter((g) => g.length > 1)
    .map((g) => g.sort((a, b) => Number(isProspect(a)) - Number(isProspect(b)) || String(a.name).localeCompare(String(b.name))));
}

// ── Reports (docs/PHASE2.md §41): the pipeline at a glance, from the deals as they are now ──

const sum = (list, f) => list.reduce((s, x) => s + (Number(f(x)) || 0), 0);
/**
 * `deals` → { open, won, lost, openValue, weighted, wonValue, winRate (won / closed, null when none closed), avgWon (null
 * when none won), funnel: [{ stage, count, reached }] (open stages; reached = deals at or past it, won included, and lost
 * ones up to the stage they were lost from (0023; left out when that isn't known)), owners / leads: [{ key, open, openValue, weighted, won, wonValue,
 * lost }] sorted by open value }. A deal's lead is its own (`leadOf`), '' when not set.
 */
export function pipelineReport(deals = []) {
  const stageOf = (d) => dealStage(d);
  const open = deals.filter((d) => ![WON, LOST].includes(stageOf(d)));
  const won = deals.filter((d) => stageOf(d) === WON);
  const lost = deals.filter((d) => stageOf(d) === LOST);
  const value = (d) => d.value;
  // How far a deal got: won is past every stage; a lost one got to the stage it was lost from (0023), if that's known.
  const at = (d) => (stageOf(d) === WON ? DEAL_STAGES.length : stageOf(d) === LOST ? DEAL_STAGES.indexOf(d.lostFrom || '') : DEAL_STAGES.indexOf(stageOf(d)));
  const group = (keyOf) => {
    const m = new Map();
    deals.forEach((d) => { const k = keyOf(d) || ''; if (!m.has(k)) m.set(k, []); m.get(k).push(d); });
    return [...m].map(([key, list]) => {
      const o = list.filter((d) => ![WON, LOST].includes(stageOf(d)));
      const w = list.filter((d) => stageOf(d) === WON);
      return { key, open: o.length, openValue: sum(o, value), weighted: sum(o, weighted), won: w.length, wonValue: sum(w, value), lost: list.filter((d) => stageOf(d) === LOST).length };
    }).sort((a, b) => b.openValue - a.openValue || b.wonValue - a.wonValue || String(a.key).localeCompare(String(b.key)));
  };
  return {
    open: open.length, won: won.length, lost: lost.length,
    openValue: sum(open, value), weighted: sum(open, weighted), wonValue: sum(won, value),
    winRate: won.length + lost.length ? won.length / (won.length + lost.length) : null,
    avgWon: won.length ? sum(won, value) / won.length : null,
    funnel: DEAL_STAGES.map((stage, i) => ({
      stage, count: open.filter((d) => stageOf(d) === stage).length, value: sum(open.filter((d) => stageOf(d) === stage), value),
      reached: deals.filter((d) => at(d) >= i).length,
    })),
    owners: group((d) => d.contact),
    leads: group((d) => leadOf(d)),
  };
}

// ── Stage times (0023, docs/PHASE2.md §43): when a deal was added, entered its stage and closed ──

const CLOSED = [WON, LOST];
const closedRaw = (d) => CLOSED.includes(d?.stage) || Boolean(d?.clientId);
/**
 * Demo mode's deal_stage_times trigger (0023), with the same rules: after a change, each deal in `next` gets createdAt /
 * stageAt / closedAt / lostFrom from what it was in `prev` (a new deal starts at `now`). Changes `next` in place.
 */
export function stampDeals(prev = [], next = [], now = new Date().toISOString()) {
  const before = new Map((prev || []).map((d) => [d.id, d]));
  (next || []).forEach((d) => {
    const old = before.get(d.id);
    if (!old) {
      Object.assign(d, { createdAt: now, stageAt: now, closedAt: closedRaw(d) ? now : '', lostFrom: '' });
      return;
    }
    const wasClosed = closedRaw(old);
    d.createdAt = old.createdAt || '';
    if (d.stage !== old.stage) {
      d.stageAt = now;
      d.lostFrom = d.stage === LOST ? (wasClosed ? old.lostFrom || '' : old.stage || '') : '';
    } else {
      d.stageAt = old.stageAt || '';
      d.lostFrom = old.lostFrom || '';
    }
    d.closedAt = !closedRaw(d) ? '' : wasClosed ? old.closedAt || now : now;
  });
  return next;
}

const DAY_MS = 86400000;
/** Whole days since an ISO time (0 today; null when there's none). */
export const daysSince = (iso, now = Date.now()) => (iso ? Math.max(0, Math.floor((now - new Date(iso).getTime()) / DAY_MS)) : null);
// An open deal this long in one stage is stuck (Pipeline's board, the deal's record).
export const STUCK_DAYS = 30;
export const isStuck = (deal, now = Date.now()) => isOpen(deal) && (daysSince(deal?.stageAt, now) ?? 0) >= STUCK_DAYS;

/**
 * Closed deals by the month they closed (0023's closedAt), the last `months` months to this one: [{ key 'YYYY-MM',
 * label, won, wonValue, lost, days (average days from added to won, null when none) }]. Deals closed before stage
 * times existed have no closedAt and aren't counted.
 */
export function closedByMonth(deals = [], today = new Date().toISOString().slice(0, 10), months = 6) {
  const [y, m] = today.split('-').map(Number);
  const out = [];
  for (let i = months - 1; i >= 0; i--) {
    const at = new Date(Date.UTC(y, m - 1 - i, 1));
    const key = at.toISOString().slice(0, 7);
    out.push({ key, label: MONTHS[at.getUTCMonth()], won: 0, wonValue: 0, lost: 0, cycle: [] });
  }
  const by = new Map(out.map((b) => [b.key, b]));
  deals.forEach((d) => {
    const b = d.closedAt && by.get(String(d.closedAt).slice(0, 7));
    if (!b) return;
    if (dealStage(d) === WON) {
      b.won++;
      b.wonValue += Number(d.value) || 0;
      if (d.createdAt) b.cycle.push((new Date(d.closedAt) - new Date(d.createdAt)) / DAY_MS);
    } else if (dealStage(d) === LOST) b.lost++;
  });
  return out.map(({ cycle, ...b }) => ({ ...b, days: cycle.length ? Math.round(cycle.reduce((s, x) => s + x, 0) / cycle.length) : null }));
}
