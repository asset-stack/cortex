// Proposals (0024, docs/PHASE2.md §48): a deal's proposal, its numbers and its rules. Pipeline access, as deals
// (0024's policies: view reads, edit writes ⇄ the store's editing('pipeline')).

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
export function newProposal({ deal = {}, company = null, proposals = [], me = '', today, makeId = () => '' }) {
  const name = company?.name || deal.name || '';
  return {
    dealId: deal.id || '', clientId: company?.id || deal.companyId || '', number: nextNumber(proposals, today),
    title: name ? `AssetStack for ${name}`.slice(0, PROPOSAL_LIMITS.title) : 'AssetStack proposal', status: 'draft',
    issuedOn: today, validUntil: addDays(today, VALID_DAYS), intro: '', terms: DEFAULT_TERMS,
    items: [cleanItem({ desc: 'AssetStack platform: annual subscription', qty: 1, unit: num(deal.value) }, makeId)],
    gst: true, createdBy: me, sentAt: '', decidedAt: '',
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
