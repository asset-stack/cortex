// The HubSpot-style CRM (docs/PHASE2.md §31, 0018): Companies (the clients table, with a lifecycle), Contacts (client
// contacts, or at no company yet) and Deals linked to a company and its contacts. Who may read and write them mirrors
// 0018's policies. Pure, with relative imports, so scripts/test-sync.mjs runs it in Node.
import { canEdit, canView } from './access.js';
import { ALL_STAGES, LOST, STAGE_PROBABILITY, WON, dealStage } from '../data/boards.js';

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
