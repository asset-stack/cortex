// First emails (0029, docs/PHASE2.md §66): putting one together from Kimi's parts and the voice's fixed lines, the
// playbook's checks on it, and why an organisation can't get one (the demo's copy of the database's outreach_check()).
// Pure: no store, no network.

export const DRAFT_STATUSES = ['draft', 'saved', 'sent', 'dropped'];
export const DRAFT_STATUS_LABELS = { draft: 'To save', saved: 'In Gmail', sent: 'Sent', dropped: 'Dropped' };
export const WORDS = { min: 70, max: 100 }; // the body's words, greeting and sign-off left out
export const SUBJECT_WORDS = { min: 2, max: 6 };
export const GMAIL_DRAFT_CAP = 100; // unsent drafts waiting in Gmail, at most (the playbook's pile-up cap)
export const SEND_GAP_MINUTES = 2; // sends by hand at least this far apart

// Phrases no first email uses (the playbook's rule 8), with the voice's own on top.
export const BANNED = ['streamline', 'leverage', 'unlock', 'just reaching out', 'just following up', 'quick question', 'i noticed', 'real-time', 'real time'];

export const BLOCK_LABELS = {
  suppressed: 'On the do-not-email list',
  customer: 'A customer',
  warm: 'Has replied before',
  contacted: 'Already emailed',
  drafted: 'Already has a first email',
};

const str = (v) => (v == null ? '' : String(v));
const FREE_MAIL = /^(gmail|googlemail|outlook|hotmail|live|yahoo|icloud|me|proton|protonmail|bigpond|optusnet)\./;

/** A website or address → its domain, lower case, no scheme, path or www.: "https://www.Example.com.au/x" → "example.com.au". */
export function domainOf(v) {
  const s = str(v).trim().toLowerCase();
  const host = s.includes('@') ? s.split('@').pop() : s.replace(/^[a-z]+:\/\//, '').split(/[/?#]/)[0];
  return host.replace(/^www\./, '').replace(/\.$/, '');
}
export const isFreeMail = (domain) => FREE_MAIL.test(domainOf(domain));

/** "Brett Smith" → "Brett". */
export const firstName = (name) => str(name).trim().split(/\s+/)[0] || '';

/** "Hey Brett and Mitch," / "Hey Brett,". */
export function greeting(recipients) {
  const names = (recipients || []).map((r) => firstName(r.name)).filter(Boolean);
  return `Hey ${names.length ? names.join(' and ') : 'there'},`;
}

/** Whether a company's domain is in the home market (the voice's home_tld, e.g. "au": example.com.au). */
export function isHome(domain, voice) {
  const tld = str(voice?.homeTld).trim().toLowerCase().replace(/^\.+/, '');
  return Boolean(tld) && domainOf(domain).endsWith(`.${tld}`);
}

/** The n-th of a rotation (asks, closes), '' when empty. */
const pick = (list, n) => {
  const xs = (list || []).map(str).map((x) => x.trim()).filter(Boolean);
  return xs.length ? xs[((n % xs.length) + xs.length) % xs.length] : '';
};

/**
 * A first email in the agreed order, from Kimi's parts ({ opener, question, capability }) and the voice's fixed lines,
 * word for word: greeting; the hook and the question; the client line and the "show you" line; the capability; the
 * opt-out line (outside the home market); the ask; a soft close (home market only); the sign-off. → the body's text.
 */
export function assembleBody({ recipients, company, parts, voice, home = false, n = 0 }) {
  const v = voice || {};
  const show = str(v.showLine).replace(/\[company\]/gi, str(company).trim());
  const paras = [
    greeting(recipients),
    [str(parts?.opener).trim(), str(parts?.question).trim()].filter(Boolean).join(' '),
    [str(home ? v.clientLine : v.clientLineOther || v.clientLine).trim(), show.trim()].filter(Boolean).join(' '),
    str(parts?.capability).trim(),
    home ? '' : str(v.optOut).trim(),
    pick(v.asks, n),
    home ? pick(v.closes, n) : '',
    str(v.signoff).trim(),
  ];
  return paras.filter(Boolean).join('\n\n');
}

/** The body's words, the greeting and the sign-off left out. */
export function bodyWords(body, voice) {
  let t = str(body).trim();
  t = t.replace(/^hey[^\n]*\n/i, '');
  const sign = str(voice?.signoff).trim();
  if (sign && t.endsWith(sign)) t = t.slice(0, -sign.length);
  return t.split(/\s+/).filter((w) => /[a-z0-9]/i.test(w)).length;
}

/**
 * The playbook's checks on a first email → { problems: [text], warnings: [text] }. A problem stops it going to Gmail:
 * dashes (em, en, a spaced hyphen), square brackets, PLACEHOLDER, links, exclamation marks, an empty subject or body, a
 * subject outside 2 to 6 words or with brackets, a banned phrase, the fixed client line or (outside the home market) the
 * opt-out line not there word for word, no recipient or more than two. A warning: words outside 70 to 100, an opening
 * line another draft in the batch already uses.
 */
export function lintDraft({ subject, body, recipients, home = false }, voice, { others = [] } = {}) {
  const problems = [];
  const warnings = [];
  const s = str(subject).trim();
  const b = str(body).trim();
  const all = `${s}\n${b}`;
  if (!s) problems.push('No subject');
  if (!b) problems.push('No body');
  if (/[—–‒―]/.test(all) || /\s-\s/.test(all) || /\s--\s/.test(all)) problems.push('Has a dash: write it without one');
  if (/[[\]]/.test(all)) problems.push('Has square brackets');
  if (/placeholder|\{\{|\}\}/i.test(all)) problems.push('Has a placeholder');
  if (/https?:\/\/|www\./i.test(b)) problems.push('Has a link');
  if (/!/.test(all)) problems.push('Has an exclamation mark');
  if (/[()]/.test(s)) problems.push('Brackets in the subject');
  const sw = s.split(/\s+/).filter(Boolean).length;
  if (s && (sw < SUBJECT_WORDS.min || sw > SUBJECT_WORDS.max)) problems.push(`Subject is ${sw} word${sw === 1 ? '' : 's'}: keep it 2 to 6`);
  const lower = all.toLowerCase();
  [...BANNED, ...(voice?.banned || []).map((x) => str(x).trim().toLowerCase()).filter(Boolean)].forEach((p) => {
    if (lower.includes(p)) problems.push(`Uses “${p}”`);
  });
  const client = str(home ? voice?.clientLine : voice?.clientLineOther || voice?.clientLine).trim();
  if (client && !b.includes(client)) problems.push('The client line isn’t word for word');
  const opt = str(voice?.optOut).trim();
  if (!home && opt && !b.includes(opt)) problems.push('The opt-out line is missing');
  const n = (recipients || []).length;
  if (!n) problems.push('No recipients');
  if (n > 2) problems.push('More than two recipients');
  const words = bodyWords(b, voice);
  if (b && (words < WORDS.min || words > WORDS.max)) warnings.push(`${words} words: aim for 70 to 100`);
  const opening = openingOf(b);
  if (opening && others.some((o) => openingOf(o) === opening)) warnings.push('Another draft opens the same way');
  return { problems: [...new Set(problems)], warnings };
}

/** A body's first sentence after the greeting, lower case (for "no two drafts open the same way"). */
export function openingOf(body) {
  const after = str(body).trim().replace(/^hey[^\n]*\n+/i, '');
  return (after.split(/(?<=[.?])\s/)[0] || '').trim().toLowerCase();
}

/** The draft as a mailto-free summary line: "Brett Smith, Mitch Jones". */
export const recipientNames = (d) => (d?.recipients || []).map((r) => r.name || r.email).join(', ');

/** Kimi's answer shape → the parts a body is built from (anything else dropped). */
export function cleanParts(p) {
  return {
    subject: str(p?.subject).replace(/\s+/g, ' ').trim().slice(0, 120),
    opener: str(p?.opener).replace(/\s+/g, ' ').trim().slice(0, 500),
    question: str(p?.question).replace(/\s+/g, ' ').trim().slice(0, 400),
    capability: str(p?.capability).replace(/\s+/g, ' ').trim().slice(0, 400),
  };
}

/** The voice's capabilities for a company's sector: those tagged with it first, then untagged ones. [{ text, industries }] */
export function capabilitiesFor(voice, sector) {
  const s = str(sector).toLowerCase();
  const all = (voice?.capabilities || []).filter((c) => str(c?.text).trim());
  const tagged = all.filter((c) => (c.industries || []).some((i) => s && s.includes(str(i).toLowerCase())));
  const plain = all.filter((c) => !(c.industries || []).length);
  return [...tagged, ...plain].map((c) => str(c.text).trim()).slice(0, 12);
}

/** "water, ports | Engineers grade assets…" lines ⇄ [{ industries, text }] (Settings' one-per-line editor). */
export function parseCapabilities(text) {
  return str(text).split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 40).map((l) => {
    const i = l.indexOf('|');
    if (i < 0) return { industries: [], text: l.slice(0, 400) };
    return { industries: l.slice(0, i).split(',').map((x) => x.trim().toLowerCase()).filter(Boolean).slice(0, 10), text: l.slice(i + 1).trim().slice(0, 400) };
  }).filter((c) => c.text);
}
export const capabilitiesText = (caps) => (caps || []).map((c) => ((c.industries || []).length ? `${c.industries.join(', ')} | ${c.text}` : c.text)).join('\n');

const today = (d) => d || new Date().toISOString().slice(0, 10);

/** A domain and its organisation's others through the aliases (either way). */
export function groupOf(domains, aliases = []) {
  const given = [...new Set((domains || []).map(domainOf).filter(Boolean))];
  const canon = given.map((d) => aliases.find((a) => a.alias === d)?.canonical || d);
  return [...new Set([...canon, ...aliases.filter((a) => canon.includes(a.canonical)).map((a) => a.alias), ...given])];
}

/**
 * Why an organisation can't get a first email → [{ code, detail }] ([] = it can): the demo's copy of 0029's
 * outreach_check(), the same rules. `threads`: outreach threads [{ prospectEmail, firstAt, replyAt }].
 */
export function blocksFor(state, { domain, emails = [], draftId = '' }, { threads = [], on } = {}) {
  const mails = emails.map((e) => str(e).trim().toLowerCase()).filter(Boolean);
  const group = groupOf([domain, ...mails.map((e) => e.split('@')[1])].filter((d) => d && !isFreeMail(d)), state?.outreachAliases || []);
  const out = [];
  const day = today(on);
  (state?.outreachSuppress || []).filter((s) => (!s.until || s.until >= day) && (mails.includes(s.value) || group.includes(s.value)))
    .forEach((s) => out.push({ code: 'suppressed', detail: `${s.value}${s.reason ? `: ${s.reason}` : ''}${s.until ? ` until ${s.until}` : ''}` }));
  if ((state?.clients || []).some((c) => ['customer', 'former'].includes(c.lifecycle || 'customer') && group.includes(domainOf(c.domain)))) {
    out.push({ code: 'customer', detail: '' });
  }
  const mine = threads.filter((t) => {
    const d = domainOf(t.prospectEmail);
    return group.some((g) => d === g || d.endsWith(`.${g}`));
  });
  const replied = mine.filter((t) => t.replyAt).map((t) => t.replyAt).sort().pop();
  const first = mine.map((t) => t.firstAt).filter(Boolean).sort()[0];
  if (replied) out.push({ code: 'warm', detail: str(replied).slice(0, 10) });
  else if (first) out.push({ code: 'contacted', detail: str(first).slice(0, 10) });
  const other = (state?.outreachDrafts || []).find((d) => d.status !== 'dropped' && group.includes(d.domain) && d.id !== draftId);
  if (other) out.push({ code: 'drafted', detail: other.status });
  return out;
}

const DRAFTED_AS = { draft: 'not saved yet', saved: 'in Gmail', sent: 'sent' };
/** A block as a line: "Already emailed 2026-10-03". */
export const blockText = (b) => (b.code === 'drafted'
  ? `${BLOCK_LABELS.drafted}${DRAFTED_AS[b.detail] ? ` (${DRAFTED_AS[b.detail]})` : ''}`
  : [BLOCK_LABELS[b.code] || b.code, b.detail].filter(Boolean).join(' '));

/** A demo draft's parts (no Kimi in demo mode): a plain, checkable sample. */
export function demoParts(company, sector) {
  const name = str(company).trim() || 'your organisation';
  return {
    subject: `${name.split(/\s+/)[0]} asset records`,
    opener: `${name} runs a large ${str(sector).toLowerCase() || 'asset'} portfolio across several sites.`,
    question: 'I was wondering how your team records the condition of those assets today.',
    capability: '',
    hook: { kind: 'standing', fact: `${name} runs a large asset portfolio.`, quote: '', url: '', date: '', verified: 'demo', searches: [] },
  };
}
