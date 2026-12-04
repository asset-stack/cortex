// CSV import mapping (docs/BACKEND.md §4): which columns feed which fields, and one CSV row → one record in
// state shape for actions.importRecords(), which adds ids and skips names that already exist. Pure functions.
import { BOARD_SCHEMAS, CLIENT_STATUSES, CONTACT_STATUSES, DEAL_STAGES, LEADS, PRIORITY, STATUS } from '@/data/boards';
import { localYmd } from '@/lib/format';

// Field types drive parsing and the preview: text | user (one staff member) | users | date (YYYY-MM-DD) |
// ts (ISO timestamp) | money | note (becomes the record's first note / update). `column`: tasks only, kept
// when the chosen board has a column with that key. `person`: clients only, the property of the client's first
// contact (a billing one) the field fills. `bare`: a header the field takes only when no other column matched it,
// even from a field that also wants it. Aliases are header spellings, most likely first.
const field = (key, label, type, aliases, extra) => ({ key, label, type, aliases, ...extra });
const NAME = { required: true };
const CREATED = ['created', 'created date', 'created at', 'date created', 'date added', 'create date'];
const NOTES = ['notes', 'note', 'comments', 'description', 'details'];

export const FIELDS = {
  clients: [
    field('name', 'Name', 'text', ['name', 'client name', 'client', 'organisation', 'organization', 'company', 'account', 'organisation name', 'company name'], NAME),
    field('status', 'Status', 'text', ['status', 'client status', 'stage']),
    field('priority', 'Priority', 'text', ['priority']),
    field('next', 'Next step', 'text', ['next step', 'next steps', 'next action', 'next']),
    field('sector', 'Sector', 'text', ['sector', 'industry', 'segment', 'vertical']),
    // A "Contact" column is the client's contact person, unless another column is ("Key contact", "Primary
    // contact", "Contact name"…): then it is the owner, as in the old export.
    field('contact', 'Owner', 'user', ['owner', 'account manager', 'assigned to', 'assignee', 'contact']),
    field('team', 'Team', 'users', ['team', 'team members', 'members']),
    field('keyContact', 'Key contact', 'text', ['key contact', 'primary contact', 'main contact', 'client contact', 'contact name', 'contact person', 'billing contact'], { person: 'name', bare: 'contact' }),
    field('email', 'Email', 'text', ['email', 'email address', 'contact email', 'key contact email', 'billing email'], { person: 'email' }),
    field('phone', 'Phone', 'text', ['phone', 'phone number', 'telephone', 'tel', 'mobile number', 'mobile phone', 'contact phone', 'contact number', 'key contact phone'], { person: 'phone' }),
    field('platformUrl', 'Platform', 'text', ['platform', 'platform url', 'platform link', 'platform address', 'site']),
    field('lastContact', 'Last contact', 'date', ['last contact', 'last contacted', 'last contact date', 'last touch', 'last activity']),
    field('demo', 'Demo', 'text', ['demo', 'demo status']),
    field('demoUrl', 'Demo link', 'text', ['demo url', 'demo link']),
    field('abn', 'ABN', 'text', ['abn', 'australian business number']),
    field('billingAddress', 'Billing address', 'text', ['billing address', 'address', 'postal address']),
    field('source', 'Lead', 'text', ['lead', 'lead source', 'source', 'partner', 'channel']),
    field('notes', 'Notes', 'note', NOTES),
    field('created', 'Created', 'ts', CREATED),
  ],
  contacts: [
    field('name', 'Name', 'text', ['name', 'full name', 'contact name', 'contact', 'person', 'key contact'], NAME),
    field('org', 'Organisation', 'text', ['organisation', 'organization', 'org', 'company', 'client name', 'client', 'account']),
    field('email', 'Email', 'text', ['email', 'email address', 'contact email']),
    field('stage', 'Stage', 'text', ['stage', 'lifecycle stage', 'pipeline stage']),
    field('status', 'Status', 'text', ['status', 'email status', 'outreach status']),
    field('last', 'Last contact', 'ts', ['last contact', 'last contacted', 'last activity', 'last touch', 'last email']),
    field('created', 'Created', 'ts', CREATED),
  ],
  // CRM contacts (0018, §31): people at companies, as in a HubSpot or Apollo export. A company not in Cortex yet comes in
  // as a lead.
  people: [
    field('name', 'Name', 'text', ['name', 'full name', 'contact name', 'contact', 'person'], NAME),
    field('email', 'Email', 'text', ['email', 'email address', 'work email', 'contact email']),
    field('phone', 'Phone', 'text', ['phone', 'phone number', 'mobile', 'mobile phone', 'mobile phone number', 'direct phone', 'work phone', 'telephone']),
    field('role', 'Job title', 'text', ['job title', 'title', 'role', 'position']),
    field('company', 'Company', 'text', ['company name', 'company', 'organisation', 'organization', 'account', 'account name', 'associated company']),
    field('owner', 'Owner', 'user', ['contact owner', 'owner', 'assigned to', 'account manager']),
    field('leadStatus', 'Lead status', 'text', ['lead status', 'status']),
    field('created', 'Created', 'ts', CREATED),
  ],
  deals: [
    field('name', 'Name', 'text', ['name', 'deal name', 'deal', 'organisation', 'organization', 'company', 'client name', 'client', 'account', 'opportunity', 'company name'], NAME),
    field('sector', 'Sector', 'text', ['sector', 'industry', 'segment', 'vertical']),
    field('value', 'Value', 'money', ['value', 'amount', 'deal value', 'annual value', 'contract value', 'acv', 'arr']),
    field('priority', 'Priority', 'text', ['priority']),
    field('stage', 'Stage', 'text', ['stage', 'status', 'deal stage', 'pipeline stage', 'lead status']), // 'Lead Status' (CRM exports) is the stage, not the Lead
    field('contact', 'Owner', 'user', ['owner', 'contact', 'deal owner', 'assigned to', 'assignee', 'account manager']),
    field('next', 'Next step', 'text', ['next step', 'next steps', 'next action', 'next']),
    field('source', 'Lead', 'text', ['lead', 'lead source', 'source', 'partner', 'channel']),
    // 0018 (§42): the deal's company by name (one not in Cortex yet comes in as an opportunity) and its close date.
    field('company', 'Company', 'text', ['associated company', 'company name', 'account name', 'company', 'account', 'organisation', 'organization']),
    field('closeDate', 'Close date', 'date', ['close date', 'expected close date', 'closing date', 'expected close', 'close']),
  ],
  tasks: [
    field('name', 'Name', 'text', ['name', 'task', 'title', 'task name', 'item'], NAME),
    field('people', 'People', 'users', ['people', 'owner', 'owners', 'assignee', 'assignees', 'assigned to', 'person', 'responsible', 'team', 'members', 'contact']),
    field('status', 'Status', 'text', ['status', 'state', 'progress']),
    field('priority', 'Priority', 'text', ['priority', 'importance'], { column: true }),
    field('type', 'Type', 'text', ['type', 'category'], { column: true }),
    field('channel', 'Channel', 'text', ['channel', 'platform'], { column: true }),
    field('approval', 'Approval', 'text', ['approval', 'approved', 'approval status'], { column: true }),
    field('due', 'Due', 'date', ['due', 'due date', 'deadline', 'due on', 'date'], { column: true }),
    field('details', 'Details', 'text', ['details', 'detail', 'summary'], { column: true }),
    field('notes', 'Notes', 'note', [...NOTES, 'update', 'updates']),
    field('created', 'Created', 'ts', CREATED),
  ],
};

/** The fields for a kind; for tasks, only the columns the chosen board has (`board`: its module, a BOARD_MODULES entry). */
export function fieldsFor(kind, board) {
  const cols = BOARD_SCHEMAS[board]?.columns;
  const fields = (FIELDS[kind] || []).filter((f) => !f.column || !cols || cols.some((c) => c.key === f.key));
  // A board that calls a row a Client (Work in Progress) also reads a Client or Organisation column as the name.
  const item = BOARD_SCHEMAS[board]?.item;
  return kind === 'tasks' && item === 'Client'
    ? fields.map((f) => (f.key === 'name' ? { ...f, aliases: [...f.aliases, 'client', 'client name', 'organisation', 'organization', 'company'] } : f))
    : fields;
}

// ── Header matching ──────────────────────────────────────────────────────────

// "Key_Contact", "keyContact" and "key contact" all read as "key contact".
const words = (s) => String(s ?? '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// 100 for the same words, 95 for the same letters run together, 50–90 when the header contains every word of
// an alias (the closer the fit, the higher; not for the bare 'date', so "Updated date" never becomes Due).
// Earlier aliases win ties. Id columns never match.
function score(header, aliases) {
  const h = words(header);
  const ht = h.split(' ');
  if (!h || ht[ht.length - 1] === 'id') return 0;
  let best = 0;
  aliases.forEach((alias, i) => {
    const a = words(alias);
    const at = a.split(' ');
    let s = 0;
    if (h === a) s = 100;
    else if (h.replace(/ /g, '') === a.replace(/ /g, '')) s = 95;
    else if (a !== 'date' && at.every((t) => ht.includes(t))) s = 50 + (40 * at.length) / ht.length;
    if (s) best = Math.max(best, s - i * 0.01);
  });
  return best;
}

// Separate first and last name columns (HubSpot, Apollo and LinkedIn exports) → a "Full name" column in front,
// which the name field prefers to either half. A file that already has a name column is left as it is.
const FIRST_NAME = ['first name', 'firstname', 'given name'];
const LAST_NAME = ['last name', 'lastname', 'surname', 'family name'];
export function withFullName({ headers, rows }) {
  const hw = headers.map(words);
  const fi = hw.findIndex((h) => FIRST_NAME.includes(h));
  const li = hw.findIndex((h) => LAST_NAME.includes(h));
  if (fi < 0 || li < 0 || hw.some((h) => h === 'name' || h === 'full name')) return { headers, rows };
  return {
    headers: ['Full name', ...headers],
    rows: rows.map((r) => [`${r[fi] ?? ''} ${r[li] ?? ''}`.trim(), ...r]),
  };
}

/** Headers → { [fieldKey]: column index, or -1 }. Best matches are taken first; each column is used once. */
export function autoMap(headers, kind, board) {
  const fields = fieldsFor(kind, board);
  const pairs = [];
  fields.forEach((f, fi) => (headers || []).forEach((h, hi) => {
    const s = score(h, f.aliases);
    if (s > 0) pairs.push({ key: f.key, fi, hi, s });
  }));
  pairs.sort((a, b) => b.s - a.s || a.fi - b.fi || a.hi - b.hi);
  const pick = (preset) => {
    const mapping = { ...Object.fromEntries(fields.map((f) => [f.key, -1])), ...preset };
    const used = new Set(Object.values(preset));
    pairs.forEach(({ key, hi }) => {
      if (mapping[key] !== -1 || used.has(hi)) return;
      mapping[key] = hi;
      used.add(hi);
    });
    return mapping;
  };
  let mapping = pick({});
  // The name is required: when another field took the only header it matches (a deals file whose one "Company" column
  // is the deal's name), the name gets it back (§42).
  if (mapping.name === -1) {
    const best = pairs.find((p) => p.key === 'name');
    if (best) mapping = pick({ name: best.hi });
  }
  // A field still unmatched takes its bare header (clients' "Contact"), and the rest are matched again around it.
  const bare = fields.find((f) => f.bare && mapping[f.key] === -1);
  const hi = bare ? (headers || []).findIndex((h) => words(h) === bare.bare) : -1;
  return hi >= 0 ? pick({ ...(mapping.name >= 0 && mapping.name !== hi ? { name: mapping.name } : {}), [bare.key]: hi }) : mapping;
}

// ── Value parsing ────────────────────────────────────────────────────────────

const norm = (s) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
const EMAIL = /[^\s<>()[\],;:"']+@[^\s<>()[\],;:"']+\.[a-z]{2,}/i;
const emailOf = (v) => (String(v ?? '').match(EMAIL)?.[0] || '').toLowerCase();

// One cell can name several people: "Dale, Stu", "Dale & Stu", or a JSON list from an export.
const people = (v) => String(v ?? '').replace(/[[\]"]/g, ' ').split(/[,;|/\n]|\s&\s|\sand\s/i).map(norm).filter(Boolean);

/** A staff member by email, full name, or first name / email name when only one person fits. → id or '' */
export function matchUser(value, users = []) {
  const v = norm(value);
  if (!v) return '';
  const email = emailOf(v);
  const byEmail = email && users.find((u) => norm(u.email) === email);
  if (byEmail) return byEmail.id;
  const name = email ? email.split('@')[0].replace(/[._-]+/g, ' ') : v.replace(/<[^>]*>/g, '').trim();
  const exact = users.find((u) => norm(u.name) === name);
  if (exact) return exact.id;
  const first = name.split(' ')[0];
  const loose = users.filter((u) => norm(u.name).split(' ')[0] === first || norm(u.email).split('@')[0] === name.replace(/ /g, '.'));
  return loose.length === 1 ? loose[0].id : '';
}

const matchUsers = (v, users) => [...new Set(people(v).map((p) => matchUser(p, users)).filter(Boolean))];

const pad = (n) => String(n).padStart(2, '0');
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
// 1–12 for a month name or its start ("Sep", "Sept"), else 0: "Mayor" and "Marketing" aren't months.
const monthOf = (w) => {
  const x = String(w).toLowerCase();
  return x.length >= 3 ? MONTHS.findIndex((name) => name.startsWith(x)) + 1 : 0;
};
// "19 May 2026", "Tue 19-May-26", "19th of May, 2026" | "May 19, 2026", "Tuesday May 19 2026" (a weekday or
// other word may come first).
const DAY_MONTH_YEAR = /^(?:[a-z]+\.?,?\s+)?(\d{1,2})(?:st|nd|rd|th)?(?:\s+of)?[\s-]+([a-z]+)\.?,?[\s-]+(\d{4}|\d{2})(?!\d)/i;
const MONTH_DAY_YEAR = /^(?:[a-z]+\.?,?\s+)?([a-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})(?!\d)/i;
function ymd(y, m, d) {
  if (y < 100) y += y < 70 ? 2000 : 1900;
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d ? `${y}-${pad(m)}-${pad(d)}` : '';
}

/** Any common date spelling → 'YYYY-MM-DD', or '' when it isn't a date. Slashed dates are day first (AU). */
export function toYmd(v) {
  const s = String(v ?? '').trim();
  if (!s) return '';
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(.*)$/);
  if (m) {
    // A timestamp with a zone is a moment: use the local day. Anything else is the date as written.
    if (/^[T\s]\d.*(Z|[+-]\d{2}:?\d{2})$/i.test(m[4])) {
      const d = new Date(s);
      if (!Number.isNaN(d.getTime())) return localYmd(d);
    }
    return ymd(+m[1], +m[2], +m[3]);
  }
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/);
  if (m) {
    let [d, mo] = [+m[1], +m[2]];
    if (mo > 12 && d <= 12) [d, mo] = [mo, d]; // only a month-first (US) date has a second part over 12
    return ymd(+m[3], mo, d);
  }
  if (/^\d{5}(\.\d+)?$/.test(s)) { // Excel serial day number
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(+s) * 864e5);
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  // A month name with a day and a year. Anything less ("TBC 2026", "Week 3", "13 Oct") isn't a date: Date()
  // would make up the missing parts.
  m = s.match(DAY_MONTH_YEAR);
  if (m && monthOf(m[2])) return ymd(+m[3], monthOf(m[2]), +m[1]);
  m = s.match(MONTH_DAY_YEAR);
  if (m && monthOf(m[1])) return ymd(+m[3], monthOf(m[1]), +m[2]);
  return '';
}

/** Date or date-time → ISO timestamp ('' when it isn't one). A plain date means local midnight. */
export function toIso(v) {
  const s = String(v ?? '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}[T\s]\d{1,2}:\d{2}/.test(s)) {
    const d = new Date(s.replace(' ', 'T'));
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  const day = toYmd(s);
  return day ? new Date(`${day}T00:00:00`).toISOString() : '';
}

// '$250,000' | 'A$250,000' | 'AU$ 5,000' | '250k' | '1.2m' | 'AUD 85 000' → number; anything else → 0.
export function parseMoney(v) {
  const t = String(v ?? '').toLowerCase().replace(/a?u?d?\$|aud|,|\s/g, '');
  const m = t.match(/^(\d+(?:\.\d+)?)([km])?$/);
  return m ? Math.round(Number(m[1]) * (m[2] === 'm' ? 1e6 : m[2] === 'k' ? 1e3 : 1)) : 0;
}

const exactly = (s, options) => options.find((k) => norm(k) === s);

// "Client onboarding" → Onboarding, "Proposal Sent" → Proposal sent; anything unrecognised is Active.
function clientStatus(v) {
  const s = norm(v);
  return exactly(s, Object.keys(CLIENT_STATUSES))
    || (/onboard/.test(s) && 'Onboarding')
    || (/proposal|quote/.test(s) && 'Proposal sent')
    || (/passive|inactive|not active|not current|dormant|paused|on hold|churn|lost|cold/.test(s) && 'Passive')
    || 'Active';
}

// "Not urgent", "Non-critical", "Unimportant": a negated priority is the middle one, not its opposite.
const NOT_PRIORITY = /^(not|non|no)\b|^un/;

// P1 for high / urgent / 1, P3 (deals only) for low / 3, otherwise P2.
function priority(v, allowP3) {
  if (NOT_PRIORITY.test(norm(v))) return 'P2';
  const s = norm(v).replace(/\s/g, '');
  if (/^p?1$|high|urgent|critical|hot/.test(s)) return 'P1';
  if (allowP3 && /^p?3$|low/.test(s)) return 'P3';
  return 'P2';
}

// By name, so a stage added or moved can't shift them. Make client is on the last column; there's no Won.
const [OPPORTUNITIES, CONTACTED, MEETINGS, DEMOS, PROPOSALS] = ['Opportunities', 'Contacted', 'First meetings', 'Demos', 'Proposal sent'];
const LAST = DEAL_STAGES[DEAL_STAGES.length - 1];
// Lost or negated ("Won't proceed", "Not signed", "Uncontacted") is back to Opportunities. Won, signed or client wording is the last
// stage, where Make client is; a client or onboarding mention only once proposal, demo and meeting wording is ruled out ("Client
// demo", "Onboarding call"). Proposal, quote, tender or contract wording is Proposal sent ("Quote sent" before Contacted's "sent");
// demo, pilot or trial is Demos. Contacted, emailed or reached out is Contacted.
function dealStage(v) {
  const s = norm(v);
  return exactly(s, DEAL_STAGES)
    || (/lost|\bnot\b|\bnever\b|\bno\b|won['’]t|\bun ?-?(contacted|sent|emailed|reached)/.test(s) && OPPORTUNITIES)
    || (/\bwon\b|closed|\bsigned\b/.test(s) && LAST)
    || (/proposal|quote|tender|contract|negotiat/.test(s) && PROPOSALS)
    || (/demo|pilot|trial/.test(s) && DEMOS)
    || (/meeting|call|discovery/.test(s) && MEETINGS)
    || (/contacted|emailed|reached|outreach|\bsent\b/.test(s) && CONTACTED)
    || (/client|onboard/.test(s) && LAST)
    || OPPORTUNITIES;
}

// A Lead as written ("LYCO", "Co-pitched", "Partner" → lyco; "AssetStack", "Direct" → assetstack), else none.
// HubSpot's lead statuses, as Cortex keeps them (src/lib/companies.js LEAD_STATUSES), from their usual spellings.
function leadStatusOf(v) {
  const w = words(v);
  if (!w) return '';
  if (/^(new|open)$/.test(w)) return 'New';
  if (/attempt/.test(w)) return 'Attempted to contact';
  if (/connect|in progress|working/.test(w)) return 'Connected';
  if (/deal/.test(w)) return 'Open deal';
  if (/unqualif|not interested|disqualif/.test(w)) return 'Unqualified';
  if (/timing|later|nurture/.test(w)) return 'Bad timing';
  return '';
}

function leadSource(v) {
  const s = norm(v);
  const exact = Object.keys(LEADS).find((k) => k === s.replace(/\s/g, '') || norm(LEADS[k].label) === s);
  if (exact) return exact;
  if (NOT_PRIORITY.test(s)) return ''; // "Not LYCO", "Non-partner": not a Lead we can name
  if (/lyco|co ?-?pitch|partner/.test(s)) return 'lyco';
  if (/asset ?stack|\bdirect\b/.test(s)) return 'assetstack'; // not "Indirect"
  return '';
}

// Outreach stages are free text; the usual ones are tidied, others kept as written.
function contactStage(v) {
  const s = norm(v);
  if (!s || /opportun|lead|prospect|\bnew\b/.test(s)) return 'Opportunity';
  if (/won|client|customer|signed/.test(s)) return 'Won';
  if (/demo|proposal|pilot|trial/.test(s)) return 'Demo';
  if (/meeting|call|discovery/.test(s)) return 'First meeting';
  return String(v).trim();
}

// A status name as written, else negated wording first: "Not contacted" / "Unsent" weren't sent; "Awaiting reply" /
// "Not opened" were; "Meeting not booked" / "Cancelled meeting" aren't a booking.
function contactStatus(v) {
  const s = norm(v);
  const exact = exactly(s, Object.keys(CONTACT_STATUSES));
  if (exact) return exact;
  if (/\b(no|not|un) ?(reply|replied|response|responded|answered)|bounce/.test(s)) return 'No reply';
  if (/\b(no|not|never|un) ?(yet )?(sent|contacted|emailed|delivered)/.test(s)) return 'New';
  if (/\b(no|not|never|un) ?(yet )?(opened|clicked)|\bawait|\bwaiting|\b(repl|respon)\w* (pending|due)/.test(s)) return 'Sent';
  if (/meeting|\bbooked\b/.test(s) && !/\b(no|not|never)\b|\bun ?booked|cancel/.test(s)) return 'Meeting booked';
  if (/repl|respond|response|answered/.test(s)) return 'Replied';
  if (/open|clicked/.test(s)) return 'Opened';
  if (/sent|contacted|emailed|delivered/.test(s)) return 'Sent';
  return 'New';
}

function taskStatus(v) {
  const s = norm(v);
  return exactly(s, Object.keys(STATUS))
    || (/not started|not done|incomplete|to ?do|backlog|\bnew\b|\bopen\b/.test(s) && 'Not started')
    || (/done|complete|finished|closed|shipped/.test(s) && 'Done')
    || (/stuck|block|hold|waiting/.test(s) && 'Stuck')
    || (/progress|doing|working|started|active|review/.test(s) && 'In progress')
    || 'Not started';
}

function taskPriority(v) {
  const s = norm(v).replace(/\s/g, '');
  if (!s) return '';
  return exactly(s, Object.keys(PRIORITY))
    || (NOT_PRIORITY.test(norm(v)) && 'Medium')
    || (/urgent|critical|asap|^p?0$/.test(s) && 'Urgent')
    || (/^p?1$|high/.test(s) && 'High')
    || (/^p?3$|low/.test(s) && 'Low')
    || 'Medium';
}

const LABEL_WORDS = { y: 'Yes', true: 'Yes', approved: 'Yes', n: 'No', false: 'No', rejected: 'No', declined: 'No', waiting: 'Pending' };
// A board label: the option with the same name (or a close one), else blank.
function label(v, options) {
  const s = norm(v);
  if (!s) return '';
  const keys = Object.keys(options);
  return exactly(s, keys)
    || (keys.includes(LABEL_WORDS[s]) && LABEL_WORDS[s])
    || (s.length > 2 && keys.find((k) => norm(k).startsWith(s) || s.startsWith(norm(k))))
    || '';
}

const AVATARS = ['#3b82f6', '#6366f1', '#f59e0b', '#ef4444', '#10b981', '#8b5cf6', '#ec4899', '#14b8a6'];
const avatarFor = (name) => AVATARS[[...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % AVATARS.length];

// ── Rows → records ───────────────────────────────────────────────────────────

/**
 * One CSV row (array of cells) → a state-shaped record without ids, or null when it has no name.
 * `me` (the importer) writes the imported note and owns clients and deals whose owner doesn't match anyone.
 * Tasks get everyone their people cell names in `values.people` (none when nobody matches). `board` is the
 * target board's module for tasks (a BOARD_MODULES entry).
 */
export function normalise(kind, row, mapping, { users = [], me = '', board, now = new Date() } = {}) {
  const get = (key) => {
    const i = mapping?.[key];
    return Number.isInteger(i) && i >= 0 ? String(row?.[i] ?? '').trim() : '';
  };
  const name = get('name').replace(/\s+/g, ' ');
  if (!name) return null;
  const created = toIso(get('created'));
  const note = () => {
    const text = get('notes');
    return text ? [{ user: me, text, ts: created || now.toISOString() }] : [];
  };
  const owner = (key) => people(get(key)).map((p) => matchUser(p, users)).find(Boolean) || '';

  switch (kind) {
    case 'clients': {
      const status = clientStatus(get('status'));
      const contact = owner('contact') || me;
      // The key contact, email and phone make the client's first contact, who gets the invoices.
      const person = { name: get('keyContact').replace(/\s+/g, ' '), role: '', email: emailOf(get('email')), phone: get('phone'), billing: true };
      return {
        name, group: status === 'Onboarding' ? 'Onboarding' : 'Active', status, priority: priority(get('priority'), false),
        next: get('next'), sector: get('sector'), contact, team: [...new Set([contact, ...matchUsers(get('team'), users)].filter(Boolean))],
        lastContact: toYmd(get('lastContact')), demo: get('demo'), demoUrl: get('demoUrl'), platformUrl: get('platformUrl'),
        contacts: person.name || person.email || person.phone ? [person] : [],
        avatar: avatarFor(name), abn: get('abn'), billingAddress: get('billingAddress'), source: leadSource(get('source')),
        notes: note(), tasks: [], invoices: [], access: [],
      };
    }
    case 'contacts':
      return {
        name, org: get('org'), email: emailOf(get('email')), stage: contactStage(get('stage')), status: contactStatus(get('status')),
        last: toIso(get('last')) || created || now.toISOString(),
      };
    case 'people':
      return {
        name, email: emailOf(get('email')), phone: get('phone'), role: get('role'), company: get('company').replace(/\s+/g, ' '),
        owner: owner('owner') || me, leadStatus: leadStatusOf(get('leadStatus')), createdAt: created || now.toISOString(),
      };
    case 'deals':
      return {
        name, sector: get('sector'), value: parseMoney(get('value')), priority: priority(get('priority'), true),
        stage: dealStage(get('stage')), contact: owner('contact') || me, next: get('next'), source: leadSource(get('source')),
        company: get('company').replace(/\s+/g, ' '), closeDate: toYmd(get('closeDate')),
      };
    case 'tasks': {
      const status = taskStatus(get('status'));
      const values = { people: matchUsers(get('people'), users), status };
      const cols = BOARD_SCHEMAS[board]?.columns || [{ key: 'priority', type: 'label', options: PRIORITY }, { key: 'due', type: 'date' }];
      cols.forEach((c) => {
        // No Client, Deal, Also on or Department to import (a task lands in its board's department).
        if (c.key === 'people' || c.key === 'status' || ['owner', 'people', 'also', 'status', 'client', 'deal', 'department'].includes(c.type)) return;
        if (c.key === 'priority') values.priority = taskPriority(get('priority'));
        else if (c.type === 'date') values[c.key] = toYmd(get(c.key));
        else if (c.type === 'label') values[c.key] = label(get(c.key), c.options);
        else values[c.key] = get(c.key);
      });
      return { name, values, done: status === 'Done', updates: note(), subtasks: [] };
    }
    default:
      return null;
  }
}
