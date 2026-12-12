// Outreach analysis (docs/PHASE2.md §70): what works in the cold emails Cortex tracks from Gmail (§16, §69). Pure helpers
// over the cold threads (threadFromRow's shape, read through outreach.threads()): reply, auto-reply and bounce rates by
// week sent, mailbox, sector, weekday, hour, emails per prospect, subject length and tier, and plain findings from them.
// Headers only, as stored: no message text. Relative imports only, so scripts/test-sync.mjs can load this file in Node.

import { gmailOutcome } from './outreach.js';

const str = (v) => String(v ?? '').trim();

/** A group needs this many prospects before a finding is drawn from it. */
export const MIN_SAMPLE = 15;
/** A prospect who got one email and no answer for this many days is due a follow-up. */
export const FOLLOW_UP_DAYS = 7;

export const SECTORS = { education: 'Education', government: 'Government', organisation: 'Non-profit and utility (.org)', company: 'Company', unknown: 'Unknown' };

/** The kind of organisation behind an address, from its domain: education, government, organisation, company or unknown. */
export function sectorOf(email) {
  const domain = str(email).toLowerCase().split('@')[1] || '';
  if (!domain) return 'unknown';
  const parts = domain.split('.');
  const has = (label) => parts.includes(label);
  if (has('edu') || has('ac') || has('k12') || /(schools?|isd|usd)$/.test(parts.at(-2) || '')) return 'education';
  if (has('gov') || has('govt') || has('mil') || /\.(state|ci|co|city|county)\.[a-z]{2}\.us$/.test(domain) || domain.endsWith('.us')) return 'government';
  if (parts.at(-1) === 'org' || has('org')) return 'organisation';
  return 'company';
}

/** Words in a subject (Re: / Fwd: dropped) → '1–3 words', '4–5 words', '6+ words', or '' for none. */
export function subjectLength(subject) {
  const words = str(subject).replace(/^((re|fwd?|aw|wg)\s*:\s*)+/i, '').split(/\s+/).filter(Boolean).length;
  if (!words) return '';
  return words <= 3 ? '1–3 words' : words <= 5 ? '4–5 words' : '6+ words';
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const HOURS = [['0', '00–06', 0, 6], ['6', '06–09', 6, 9], ['9', '09–12', 9, 12], ['12', '12–15', 12, 15], ['15', '15–18', 15, 18], ['18', '18–24', 18, 24]];

/** When a thread's first email went, in `timeZone` (the viewer's when not given): { weekday 'Mon'…'Sun', hour 0–23 }. */
export function sentAt(iso, timeZone) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', hour: 'numeric', hourCycle: 'h23' }).formatToParts(d);
  const get = (t) => parts.find((p) => p.type === t)?.value || '';
  return { weekday: get('weekday'), hour: Number(get('hour')) % 24 };
}

const hourBand = (h) => HOURS.find(([, , a, b]) => h >= a && h < b) || HOURS[0];

/** Monday of the week a YYYY-MM-DD falls in. */
export function weekOf(ymd) {
  const d = new Date(`${ymd}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return '';
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

const median = (list) => {
  if (!list.length) return null;
  const s = [...list].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

function tally(rows) {
  const t = { started: 0, replied: 0, auto: 0, bounced: 0, waiting: 0 };
  rows.forEach((r) => { t.started++; t[r.outcome]++; });
  return { ...t, replyRate: t.started ? t.replied / t.started : 0, bounceRate: t.started ? t.bounced / t.started : 0 };
}

function groupBy(rows, keyOf, { labels = {}, order = null } = {}) {
  const m = new Map();
  rows.forEach((r) => {
    const k = keyOf(r);
    if (k === '' || k == null) return;
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(r);
  });
  const out = [...m].map(([key, list]) => ({ key, label: labels[key] || key, ...tally(list) }));
  if (order) return out.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  return out.sort((a, b) => b.started - a.started || (a.label < b.label ? -1 : 1));
}

/**
 * Analyse cold threads (threadFromRow's shape). `mailboxes`: [{ id, name }] for labels; `timeZone` for weekday and
 * hour; `today` (YYYY-MM-DD) for who is due a follow-up. → { totals, medianReplyHours, followUpShare, due,
 * groups: { week, mailbox, sector, weekday, hour, emails, subject, tier }, findings: [text] }.
 */
export function analyseOutreach(threads, { mailboxes = [], timeZone, today } = {}) {
  const names = Object.fromEntries((mailboxes || []).map((m) => [m.id, m.name]));
  const rows = (threads || []).filter((t) => t && t.firstDay).map((t) => {
    const at = sentAt(t.firstAt, timeZone);
    return { ...t, outcome: gmailOutcome(t), at, sector: sectorOf(t.prospectEmail) };
  });
  const totals = tally(rows);
  const replied = rows.filter((r) => r.outcome === 'replied');
  const hours = replied.map((r) => (Date.parse(r.replyAt) - Date.parse(r.firstAt)) / 3600000).filter((h) => Number.isFinite(h) && h >= 0);
  const medianReplyHours = median(hours);
  // Replies on threads where we had sent more than one email by the end: how much the follow-ups carry.
  const followUpShare = replied.length ? replied.filter((r) => r.sentCount > 1).length / replied.length : 0;
  const cutoff = today ? new Date(Date.parse(`${today}T00:00:00Z`) - FOLLOW_UP_DAYS * 86400000).toISOString().slice(0, 10) : '';
  const due = cutoff ? rows.filter((r) => r.outcome === 'waiting' && r.sentCount <= 1 && r.firstDay <= cutoff) : [];

  const emailsKey = (r) => (r.sentCount >= 4 ? '4+' : String(Math.max(1, r.sentCount || 1)));
  const groups = {
    week: groupBy(rows, (r) => weekOf(r.firstDay)).sort((a, b) => (a.key < b.key ? -1 : 1)),
    mailbox: groupBy(rows, (r) => r.mailbox || '', { labels: names }),
    sector: groupBy(rows, (r) => r.sector, { labels: SECTORS, order: Object.keys(SECTORS) }),
    weekday: groupBy(rows, (r) => r.at?.weekday || '', { order: WEEKDAYS }),
    hour: groupBy(rows, (r) => (r.at ? hourBand(r.at.hour)[0] : ''), { labels: Object.fromEntries(HOURS.map(([k, l]) => [k, l])), order: HOURS.map(([k]) => k) }),
    emails: groupBy(rows, emailsKey, { labels: { 1: '1 email', 2: '2 emails', 3: '3 emails', '4+': '4 or more' }, order: ['1', '2', '3', '4+'] }),
    subject: groupBy(rows, (r) => subjectLength(r.subject), { order: ['1–3 words', '4–5 words', '6+ words'] }),
    tier: groupBy(rows, (r) => str(r.tier)),
  };
  return { totals, medianReplyHours, followUpShare, due: due.length, groups, findings: findings({ totals, groups, followUpShare, due: due.length, medianReplyHours }) };
}

const pct = (r) => `${Number((r * 100).toFixed(1))}%`;
const TITLES = { mailbox: 'mailbox', sector: 'sector', weekday: 'day sent', hour: 'time sent', subject: 'subject length', tier: 'tier' };

/** Plain findings, strongest first: groups well above or below the average, bounces, follow-ups due, reply speed. */
export function findings({ totals, groups, followUpShare, due, medianReplyHours }) {
  const out = [];
  if (!totals.started) return out;
  if (totals.started < MIN_SAMPLE) {
    out.push(`Only ${totals.started} prospects emailed in this period: too few to compare yet.`);
    return out;
  }
  const avg = totals.replyRate;
  const lifts = [];
  Object.entries(TITLES).forEach(([g, title]) => {
    const list = (groups[g] || []).filter((x) => x.started >= MIN_SAMPLE);
    if (list.length < 2) return;
    list.forEach((x) => {
      if (avg > 0 && x.replied >= 3 && x.replyRate >= avg * 1.5) lifts.push({ score: x.replyRate / avg, text: `By ${title}, ${x.label} replies at ${pct(x.replyRate)}, ${Number((x.replyRate / avg).toFixed(1))}× the average of ${pct(avg)} (${x.started} prospects).` });
      else if (x.started >= MIN_SAMPLE * 2 && x.replyRate <= avg * 0.5) lifts.push({ score: avg / Math.max(x.replyRate, avg / 10), text: `By ${title}, ${x.label} replies at ${pct(x.replyRate)} against ${pct(avg)} on average (${x.started} prospects).` });
    });
  });
  lifts.sort((a, b) => b.score - a.score).slice(0, 5).forEach((l) => out.push(l.text));
  if (totals.bounceRate > 0.05) out.push(`${pct(totals.bounceRate)} of prospects bounced. Above 5%, check the addresses before sending.`);
  if (due) out.push(`${due} ${due === 1 ? 'prospect has' : 'prospects have'} had one email and no answer for ${FOLLOW_UP_DAYS} days or more: due a follow-up.`);
  if (totals.replied >= 5) out.push(`${pct(followUpShare)} of replies came in threads with a follow-up.`);
  if (medianReplyHours != null && totals.replied >= 5) {
    out.push(`Half of replies arrive within ${medianReplyHours < 48 ? `${Math.max(1, Math.round(medianReplyHours))} hours` : `${Math.round(medianReplyHours / 24)} days`} of the first email.`);
  }
  if (!out.length) out.push(`Reply rate is ${pct(avg)} across ${totals.started} prospects, with no group clearly above or below it.`);
  return out;
}
