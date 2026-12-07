// Deal follow-ups (docs/PHASE2.md §60): open deals someone owns (admins: also unowned ones) with no activity for
// QUIET_DAYS days, for the bell and the morning brief. Activity: the latest note, meeting or link on the deal or its
// company (lastActivity), the company's last contact, the deal's last stage change (0023) or its start. A follow-up
// can be snoozed for a week; snoozes are the person's, kept on the device (the store's readPref / writePref).
import { isAdmin } from './access.js';
import { companyIdOf, findCompany, isOpen, lastActivity } from './companies.js';

export const QUIET_DAYS = 14;
export const SNOOZE_DAYS = 7;
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
const ymd = (v) => (/^\d{4}-\d{2}-\d{2}/.test(String(v || '')) ? String(v).slice(0, 10) : '');

/** The day after which a snooze from `today` ends. */
export const snoozeUntil = (today, days = SNOOZE_DAYS) => new Date(Date.parse(`${today}T00:00:00Z`) + days * 864e5).toISOString().slice(0, 10);

/** Snoozes still running on `today`: { dealId: 'YYYY-MM-DD' } (ended ones dropped). */
export const liveSnoozes = (snoozes, today) => Object.fromEntries(Object.entries(snoozes && typeof snoozes === 'object' ? snoozes : {})
  .filter(([, until]) => ymd(until) && ymd(until) > today));

/** `me`'s quiet deals on `today`, quietest first: [{ deal, days, since ('' when never) }]; snoozed ones left out. */
export function followUps(state, me, today, { snoozes = {}, quietDays = QUIET_DAYS } = {}) {
  if (!me || !ymd(today)) return [];
  const last = lastActivity(state);
  const admin = isAdmin(state, me);
  const live = liveSnoozes(snoozes, today);
  return (state?.deals || []).filter((d) => isOpen(d) && (d.contact === me || (admin && !d.contact)) && !live[d.id]).map((d) => {
    const since = [last.deal.get(d.id), last.company.get(companyIdOf(d)), findCompany(state, companyIdOf(d))?.lastContact, ymd(d.stageAt), ymd(d.createdAt)]
      .map(ymd).filter(Boolean).sort().at(-1) || '';
    return { deal: d, since, days: since ? daysBetween(since, today) : null };
  }).filter((x) => x.days !== null && x.days >= quietDays).sort((a, b) => b.days - a.days || String(a.deal.name).localeCompare(String(b.deal.name)));
}

// Proposals waiting on an answer (§64): sent, neither accepted nor declined, for PROPOSAL_WAIT_DAYS+ days. They're the
// person's who owns the deal (admins: also deals with no owner); a proposal with no deal is its maker's. A deal that's
// closed has its answer. Snoozed like deals, under `p:<id>` in the same snoozes.
export const PROPOSAL_WAIT_DAYS = 5;
export const proposalSnoozeKey = (id) => `p:${id}`;
const OPEN_NEWS_DAYS = 14; // an open older than this isn't news

/** Whether `me` looks after proposal `p` (its deal's owner; admins: unowned deals; no deal: who made it). */
export function looksAfter(state, p, me) {
  if (!p || !me) return false;
  const deal = p.dealId ? (state?.deals || []).find((d) => d.id === p.dealId) : null;
  if (!deal) return p.createdBy === me;
  return deal.contact === me || (!deal.contact && isAdmin(state, me));
}

const dealOf = (state, p) => (p.dealId ? (state?.deals || []).find((d) => d.id === p.dealId) : null);
/** What a proposal is for, in a line: its deal's name, else its company's, else its title. */
export const proposalFor = (state, p) => dealOf(state, p)?.name || findCompany(state, p.clientId)?.name || p.title || 'a proposal';

/** `me`'s proposals waiting on an answer on `today`, longest first: [{ proposal, deal, days }]; snoozed ones left out. */
export function proposalFollowUps(state, me, today, { snoozes = {}, waitDays = PROPOSAL_WAIT_DAYS } = {}) {
  if (!me || !ymd(today)) return [];
  const live = liveSnoozes(snoozes, today);
  return (state?.proposals || []).filter((p) => p.status === 'sent' && ymd(p.sentAt) && !live[proposalSnoozeKey(p.id)] && looksAfter(state, p, me))
    .map((p) => ({ proposal: p, deal: dealOf(state, p), days: daysBetween(ymd(p.sentAt), today) }))
    .filter((x) => (!x.deal || isOpen(x.deal)) && x.days >= waitDays)
    .sort((a, b) => b.days - a.days || String(a.proposal.number).localeCompare(String(b.proposal.number)));
}

/** Opens of `me`'s proposals in the last two weeks (0028), newest first: [{ proposal, ts }]. */
export function proposalOpens(state, me, now = Date.now()) {
  const since = new Date(now - OPEN_NEWS_DAYS * 864e5).toISOString();
  return (state?.proposals || []).filter((p) => p.lastOpenedAt && String(p.lastOpenedAt) >= since && looksAfter(state, p, me))
    .map((p) => ({ proposal: p, ts: String(p.lastOpenedAt) })).sort((a, b) => b.ts.localeCompare(a.ts));
}
