// Emails on a record's timeline (0024, docs/PHASE2.md §46): the outreach threads (0010: headers only, never text) with a
// deal's, company's or contact's contacts. One rule set: crm_emails() in 0024 (whoever sees the contact) ⇄
// emailsForContacts() here, used by demo mode. Read on demand, never kept in state.
import { allContacts, companyIdOf, companyLevel, findCompany } from './companies.js';
import { localYmd } from './format.js';

const str = (v) => String(v ?? '');

/** The contacts whose emails a record shows: a contact itself; a company's; a deal's own, then its company's. */
export function contactsOfRecord(state, { dealId = '', companyId = '', contactId = '' } = {}) {
  const all = allContacts(state);
  if (contactId) return all.filter((c) => c.id === contactId);
  if (companyId) return all.filter((c) => c.companyId === companyId);
  const deal = (state?.deals || []).find((d) => d.id === dealId);
  if (!deal) return [];
  const own = new Set(deal.contactIds || []);
  const company = companyIdOf(deal);
  return all.filter((c) => own.has(c.id) || (company && c.companyId === company));
}

/** A thread row (crm_emails() or the demo's threads) for the screen. */
export function emailRow(t, contactId) {
  return {
    id: `${str(t.mailbox_id ?? t.mailbox)}:${str(t.thread_id ?? t.threadId)}`, contactId: str(contactId ?? t.contact_id),
    threadId: str(t.thread_id ?? t.threadId), sender: str(t.sender), to: str(t.prospect_email ?? t.prospectEmail), subject: str(t.subject),
    firstAt: str(t.first_at ?? t.firstAt), lastSentAt: str(t.last_sent_at ?? t.lastSentAt), sentCount: Number(t.sent_count ?? t.sentCount) || 1,
    replyAt: str(t.reply_at ?? t.replyAt), replyKind: str(t.reply_kind ?? t.replyKind), autoAt: str(t.auto_at ?? t.autoAt),
    bounceAt: str(t.bounce_at ?? t.bounceAt),
  };
}

/** When a thread last moved: their reply, else our last email. */
export const lastAt = (e) => [e.replyAt, e.bounceAt, e.lastSentAt, e.firstAt].filter(Boolean).sort().at(-1) || '';

/** 'Replied' | 'Bounced' | 'Auto-reply' | 'No reply yet'. */
export function emailStatus(e) {
  if (e.replyAt) return 'Replied';
  if (e.bounceAt) return 'Bounced';
  if (e.autoAt) return 'Auto-reply';
  return 'No reply yet';
}

/**
 * Demo mode's crm_emails(): `threads` with the given contacts the viewer can see (a company they can view, or a loose
 * contact with Pipeline view), matched by address, newest first, at most 200.
 */
export function emailsForContacts(state, threads = [], contactIds = []) {
  const ids = new Set(contactIds);
  const byEmail = new Map();
  allContacts(state).filter((c) => ids.has(c.id) && str(c.email).trim()).forEach((c) => {
    const company = c.companyId ? findCompany(state, c.companyId) : null;
    const visible = c.companyId ? Boolean(company) && companyLevel(state, company) !== 'none' : companyLevel(state, null) !== 'none';
    if (visible) byEmail.set(str(c.email).trim().toLowerCase(), c.id);
  });
  return threads.filter((t) => byEmail.has(str(t.prospectEmail ?? t.prospect_email).toLowerCase()))
    .map((t) => emailRow(t, byEmail.get(str(t.prospectEmail ?? t.prospect_email).toLowerCase())))
    .sort((a, b) => lastAt(b).localeCompare(lastAt(a)) || a.threadId.localeCompare(b.threadId))
    .slice(0, 200);
}

/**
 * A record's timeline with its emails in it (§46): notes and meetings (timelineOf, already newest first) and emails, each
 * on its day (an email on the day of its latest event, here), newest first; on the same day, the latest first.
 * `kind` filters: '' all, 'note', 'meeting' or 'email'. Returns [{ type: 'entry', e } | { type: 'email', e }].
 */
export function timelineWithEmails(entries, emails, { kind = '', dayOf } = {}) {
  const stamp = (x) => (x.type === 'email' ? lastAt(x.e) : x.e.createdAt) || '';
  const day = (x) => (x.type === 'email' ? (stamp(x) ? localYmd(new Date(stamp(x))) : '') : dayOf(x.e));
  const all = [
    ...(kind === '' || kind === 'note' || kind === 'meeting' ? entries.filter((e) => !kind || e.kind === kind).map((e) => ({ type: 'entry', e })) : []),
    ...(kind === '' || kind === 'email' ? (emails || []).map((e) => ({ type: 'email', e })) : []),
  ];
  return all.sort((a, b) => (day(a) < day(b) ? 1 : day(a) > day(b) ? -1 : String(stamp(b)).localeCompare(String(stamp(a)))));
}
