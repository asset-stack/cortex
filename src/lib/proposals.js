// Proposals (0024, docs/PHASE2.md §48): a deal's proposal, its numbers and its rules. Pipeline access, as deals
// (0024's policies: view reads, edit writes ⇄ the store's editing('pipeline')).
import { formatAbn, fullDate, money2 } from './format.js';
import { cleanCover, cleanSections, coverEyebrow, docFrom } from './proposalDoc.js';
import { industryByKey, industryOf } from './industries.js';

export const PROPOSAL_STATUS = {
  draft: { label: 'Draft', tone: 'chip' },
  sent: { label: 'Sent', tone: 'bg-sky-400/20 text-sky-100' },
  accepted: { label: 'Accepted', tone: 'bg-emerald-400/20 text-emerald-100' },
  declined: { label: 'Declined', tone: 'bg-rose-400/20 text-rose-100' },
};
export const PROPOSAL_LIMITS = { title: 200, intro: 4000, terms: 4000, items: 40, desc: 500, number: 30 };
export const GST_RATE = 0.1;
export const VALID_DAYS = 30;
export const DEFAULT_TERMS = 'Prices are in Australian dollars. This proposal is valid for 30 days from its date. Annual subscriptions are '
  + 'invoiced in advance; services are invoiced on completion of each stage. Payment terms are 14 days.';

const str = (v) => String(v ?? '');
const num = (v) => {
  const n = typeof v === 'number' ? v : parseFloat(str(v).replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? n : 0;
};
const round2 = (n) => Math.round(n * 100) / 100;

/** A line: { id, desc, qty, unit } with desc trimmed to length and qty / unit as numbers (qty 1 when not set). */
export function cleanItem(x = {}, makeId = () => '') {
  return {
    id: str(x.id) || makeId(),
    desc: str(x.desc).slice(0, PROPOSAL_LIMITS.desc),
    qty: x.qty === '' || x.qty == null ? 1 : num(x.qty),
    unit: num(x.unit),
  };
}

/** { lines: [{ ...item, amount }], subtotal, gst, total } (ex GST lines; GST at 10% when `gst`), to the cent. */
export function proposalTotals(p = {}) {
  const lines = (p.items || []).map((x) => ({ ...x, amount: round2(num(x.qty) * num(x.unit)) }));
  const subtotal = round2(lines.reduce((s, l) => s + l.amount, 0));
  const gst = p.gst === false ? 0 : round2(subtotal * GST_RATE);
  return { lines, subtotal, gst, total: round2(subtotal + gst) };
}

/** The next number in `today`'s year: P-YYYY-NNN, one past the highest of that year (P-2026-001 first). */
export function nextNumber(proposals = [], today = new Date().toISOString().slice(0, 10)) {
  const year = today.slice(0, 4);
  const re = new RegExp(`^P-${year}-(\\d+)$`);
  const top = proposals.reduce((m, p) => Math.max(m, Number(re.exec(str(p.number))?.[1] || 0)), 0);
  return `P-${year}-${String(top + 1).padStart(3, '0')}`;
}

const addDays = (ymd, n) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** A new draft for `deal` (its company, a first line at its value), numbered, dated today, valid VALID_DAYS. */
/** `[client]` in a template's text, filled with the client's name (everywhere in the document, recursively). */
export function fillClient(v, name) {
  if (!name) return v;
  if (typeof v === 'string') return v.replace(/\[client\]/gi, name);
  if (Array.isArray(v)) return v.map((x) => fillClient(x, name));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fillClient(x, name)]));
  return v;
}

/** A new draft for a deal: from `template` (a proposal template) when given, else AssetStack's standard document for
 *  `industry` (a key; else the company's or deal's Industry, industryOf()) with one line at the deal's amount. `[client]`
 *  in either becomes the client's name. */
export function newProposal({ deal = {}, company = null, proposals = [], me = '', today, makeId = () => '', template = null, industry = '' }) {
  const name = company?.name || deal.name || '';
  const t = template ? fillClient(template, name) : null;
  const profile = industry ? industryByKey(industry) : industryOf(company?.sector || deal.sector);
  const items = t?.items?.length ? t.items.slice(0, PROPOSAL_LIMITS.items).map((x) => cleanItem({ ...x, id: '' }, makeId))
    : [cleanItem({ desc: `AssetStack platform: annual subscription${profile.key === 'general' ? '' : ` (${profile.application})`}`, qty: 1, unit: num(deal.value) }, makeId)];
  const doc = fillClient(docFrom(t, makeId, profile), name);
  return {
    dealId: deal.id || '', clientId: company?.id || deal.companyId || '', number: nextNumber(proposals, today),
    title: (t?.title || (name ? `AssetStack for ${name}` : 'AssetStack proposal')).slice(0, PROPOSAL_LIMITS.title), status: 'draft',
    issuedOn: today, validUntil: addDays(today, VALID_DAYS), intro: str(t?.intro).slice(0, PROPOSAL_LIMITS.intro), terms: t?.terms ? str(t.terms).slice(0, PROPOSAL_LIMITS.terms) : DEFAULT_TERMS,
    items, gst: t ? t.gst !== false : true, createdBy: me, sentAt: '', decidedAt: '', cover: doc.cover, sections: doc.sections,
  };
}

export const TEMPLATE_NAME_MAX = 80;
/** A proposal template from a proposal (Save as template): its title, intro, terms, items, GST and document. */
export function templateFromProposal(p = {}, name = '', makeId = () => '') {
  return {
    name: str(name).replace(/\s+/g, ' ').trim().slice(0, TEMPLATE_NAME_MAX), title: str(p.title).slice(0, PROPOSAL_LIMITS.title),
    intro: str(p.intro).slice(0, PROPOSAL_LIMITS.intro), terms: str(p.terms).slice(0, PROPOSAL_LIMITS.terms),
    items: (Array.isArray(p.items) ? p.items : []).slice(0, PROPOSAL_LIMITS.items).map((x) => cleanItem(x, makeId)), gst: p.gst !== false,
    cover: cleanCover(p.cover), sections: cleanSections(p.sections, makeId),
  };
}

/** A new draft from an existing proposal (Duplicate): the same title, intro, items, GST and terms, a new number, dated
 *  today and valid for 30 days, on the same deal. */
export function duplicateProposal(p = {}, { proposals = [], me = '', today, makeId = () => '' } = {}) {
  return {
    dealId: p.dealId || '', clientId: p.clientId || '', number: nextNumber(proposals, today), title: str(p.title).slice(0, PROPOSAL_LIMITS.title),
    status: 'draft', issuedOn: today, validUntil: addDays(today, VALID_DAYS), intro: str(p.intro), terms: str(p.terms),
    items: (Array.isArray(p.items) ? p.items : []).slice(0, PROPOSAL_LIMITS.items).map((x) => cleanItem({ ...x, id: '' }, makeId)),
    gst: p.gst !== false, createdBy: me, sentAt: '', decidedAt: '',
    cover: cleanCover(p.cover), sections: cleanSections((p.sections || []).map((x) => ({ ...x, id: '' })), makeId),
  };
}

/** What an edit may change, cleaned: title, number, dates, intro, terms, items, gst (status goes through setStatus). */
export function cleanProposalPatch(patch = {}, makeId) {
  const out = {};
  if ('title' in patch) out.title = str(patch.title).trim().slice(0, PROPOSAL_LIMITS.title);
  if ('number' in patch) out.number = str(patch.number).trim().slice(0, PROPOSAL_LIMITS.number);
  if ('intro' in patch) out.intro = str(patch.intro).slice(0, PROPOSAL_LIMITS.intro);
  if ('terms' in patch) out.terms = str(patch.terms).slice(0, PROPOSAL_LIMITS.terms);
  ['issuedOn', 'validUntil'].forEach((k) => { if (k in patch) out[k] = /^\d{4}-\d{2}-\d{2}$/.test(str(patch[k])) ? str(patch[k]) : ''; });
  if ('items' in patch) out.items = (patch.items || []).slice(0, PROPOSAL_LIMITS.items).map((x) => cleanItem(x, makeId));
  if ('gst' in patch) out.gst = patch.gst !== false;
  if ('cover' in patch) out.cover = cleanCover(patch.cover);
  if ('sections' in patch) out.sections = cleanSections(patch.sections, makeId);
  return out;
}

/**
 * Moving a proposal to `status` at `now`: its own fields, and what it does to its deal (an open deal only):
 * sent → the deal goes to Proposal sent if it was earlier, and its value becomes the proposal's ex-GST total;
 * accepted and declined only record when. Back to draft clears both times. → { proposal: patch, deal: patch | null }.
 */
export function statusChange(p, status, { now, deal = null, stages = [] } = {}) {
  if (!PROPOSAL_STATUS[status] || p.status === status) return null;
  const proposal = { status };
  if (status === 'draft') Object.assign(proposal, { sentAt: '', decidedAt: '' });
  if (status === 'sent') Object.assign(proposal, { sentAt: p.sentAt || now, decidedAt: '' });
  if (status === 'accepted' || status === 'declined') Object.assign(proposal, { decidedAt: now, sentAt: p.sentAt || now });
  let dealPatch = null;
  if (status === 'sent' && deal && !deal.clientId && stages.includes(deal.stage || stages[0])) {
    dealPatch = {};
    const last = stages[stages.length - 1];
    if (stages.indexOf(deal.stage) < stages.indexOf(last)) dealPatch.stage = last;
    const { subtotal } = proposalTotals(p);
    if (subtotal > 0 && subtotal !== num(deal.value)) dealPatch.value = subtotal;
    if (!Object.keys(dealPatch).length) dealPatch = null;
  }
  return { proposal, deal: dealPatch };
}

/** A deal's proposals, newest first. */
export const proposalsOf = (state, dealId) => (state?.proposals || []).filter((p) => p.dealId === dealId)
  .sort((a, b) => str(b.createdAt).localeCompare(str(a.createdAt)) || str(b.number).localeCompare(str(a.number)));

/** A company's proposals: on it, or on any of its deals; newest first. */
export const proposalsOfCompany = (state, companyId, dealIds = []) => {
  const deals = new Set(dealIds);
  return (state?.proposals || []).filter((p) => (companyId && p.clientId === companyId) || deals.has(p.dealId))
    .sort((a, b) => str(b.createdAt).localeCompare(str(a.createdAt)) || str(b.number).localeCompare(str(a.number)));
};

const trim = (v) => str(v).trim();

/**
 * What a proposal shows, for both the printed copy (PrintedProposal in src/components/crm/Proposals.jsx) and the PDF
 * that is emailed (src/lib/proposalPdf.js), so the two never disagree. `contacts` are the deal's contacts.
 */
export function proposalModel({ p = {}, deal = {}, company = null, contacts = [], org = {} } = {}) {
  const t = proposalTotals(p);
  const gst = p.gst !== false;
  const name = trim(company?.name) || trim(deal.name);
  const people = contacts.map((c) => trim(c.name)).filter(Boolean);
  const number = trim(p.number);
  return {
    title: p.status === 'draft' ? 'Draft proposal' : 'Proposal',
    supplier: {
      name: trim(org.businessName) || 'AssetStack',
      abn: trim(org.abn) ? `ABN ${formatAbn(org.abn)}` : '',
      address: trim(org.address),
      contact: [trim(org.email), trim(org.phone)].filter(Boolean).join(' · '),
    },
    preparedFor: { name, attn: people.length ? `Attn: ${people.join(', ')}` : '' },
    meta: [['Proposal', number], ['Date', p.issuedOn ? fullDate(p.issuedOn) : ''], ['Valid until', p.validUntil ? fullDate(p.validUntil) : '']]
      .filter(([, v]) => v),
    heading: trim(p.title),
    intro: trim(p.intro),
    lines: t.lines.map((l) => ({ desc: trim(l.desc), qty: String(l.qty === '' || l.qty == null ? 1 : l.qty), unit: money2(num(l.unit)), amount: money2(l.amount) })),
    totals: [['Subtotal (ex GST)', money2(t.subtotal)], ...(gst ? [['GST', money2(t.gst)]] : []), [gst ? 'Total (inc GST)' : 'Total', money2(t.total)]],
    total: money2(t.total),
    terms: trim(p.terms),
    doc: docModel(p, { name, org, people }),
    filename: `${`Proposal ${number} ${name}`.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\w.\- ]+/g, ' ')
      .replace(/\s+/g, ' ').trim().slice(0, 120) || 'Proposal'}.pdf`,
  };
}

/** The email a proposal goes out with (an admin's own Gmail): to the deal's contacts with an address. */
export function proposalEmail({ p = {}, model, contacts = [], sender = {} }) {
  const to = [...new Set(contacts.map((c) => trim(c.email).toLowerCase()).filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)))];
  const first = trim(contacts.find((c) => trim(c.email))?.name).split(/\s+/)[0];
  const business = model.supplier.name;
  const lines = [
    `Hi ${first || 'there'},`,
    '',
    `Please find attached our proposal${model.heading ? `, ${model.heading},` : ''} for ${model.total}${p.validUntil ? `, valid until ${fullDate(p.validUntil)}` : ''}.`,
    '',
    'Happy to walk through it or answer any questions.',
    '',
    'Thanks,',
    trim(sender.name) || business,
    ...(trim(sender.name) ? [business] : []),
  ];
  return { to, subject: `Proposal ${trim(p.number)} from ${business}`.replace(/\s+/g, ' '), text: lines.join('\n') };
}

/** A deal's contacts, for a proposal's Attn line and its email (the deal's own, else its company's). */
export function proposalContacts(state, deal = {}) {
  const all = [
    ...(state?.clients || []).flatMap((c) => (c.contacts || []).map((x) => ({ ...x, companyId: c.id }))),
    ...(state?.looseContacts || []).map((x) => ({ ...x, companyId: '' })),
  ]; // as allContacts() in companies.js, which this pure file can't import
  const own = all.filter((c) => (deal.contactIds || []).includes(c.id));
  if (own.length) return own;
  const company = deal.clientId || deal.companyId;
  return company ? all.filter((c) => c.companyId === company) : [];
}

/**
 * The designed document (§61): the cover, the footer line and the sections to draw. A proposal with no sections yet
 * (made before 0027) is its title and introduction with the pricing; the pricing goes on the section that asks for it,
 * else on its own section at the end.
 */
function docModel(p, { name, org, people }) {
  const cover = cleanCover(p.cover);
  let sections = cleanSections(p.sections);
  if (!sections.length) sections = cleanSections([{ eyebrow: 'Proposal', heading: trim(p.title) || 'Proposal', body: trim(p.intro), pricing: true }]);
  if (!sections.some((s) => s.pricing)) sections = [...sections, ...cleanSections([{ eyebrow: 'Pricing', heading: 'Pricing', pricing: true }])];
  const business = trim(org.businessName) || 'AssetStack';
  return {
    eyebrow: coverEyebrow(cover, p.issuedOn),
    headline: cover.headline || trim(p.title) || 'Proposal',
    preparedFor: name ? `Prepared for ${name}` : '',
    attn: people.length ? `Attn: ${people.join(', ')}` : '',
    subtitle: cover.subtitle || (p.sections?.length ? '' : trim(p.intro)),
    stats: cover.stats,
    footer: ['AssetStack', cover.partner, name].filter(Boolean).join(' · '),
    contact: cover.contact || [business, trim(org.email), 'assetstackai.com'].filter(Boolean).join(' · '),
    draft: p.status === 'draft',
    sections,
  };
}
