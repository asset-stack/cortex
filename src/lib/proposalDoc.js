// A proposal as a document (0027, docs/PHASE2.md §61), laid out like AssetStack's designed proposals: a cover (date line,
// headline, who it's for, a short paragraph, up to four figures) and sections, each with an eyebrow, a heading, a lead
// and body text, a band of figures, cards (a list, a grid, boxes or rollout stages), a table, a callout and, on one
// section, the pricing (the proposal's line items, totals and terms). The PDF (src/lib/proposalPdf.js) draws it; the
// editor (src/components/crm/Proposals.jsx) edits it; templates (proposal_templates) keep it to start new proposals.
// Pure (relative imports), so the Node tests check it too.

export const DOC_LIMITS = {
  sections: 20, stats: 6, cards: 12, rows: 30, cols: 4,
  short: 80, heading: 160, lead: 600, body: 4000, card: 600, cell: 400, note: 400,
};
export const LAYOUTS = [
  { key: 'list', label: 'List' },
  { key: 'grid', label: 'Grid' },
  { key: 'boxes', label: 'Boxes' },
  { key: 'stages', label: 'Stages' },
];
export const SECTION_TONES = [
  { key: '', label: 'White' },
  { key: 'blue', label: 'Blue' },
];

const str = (v, max) => String(v ?? '').replace(/\r\n?/g, '\n').slice(0, max);
const line = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const text = (v, max) => str(v, max).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
const arr = (v, max) => (Array.isArray(v) ? v : []).slice(0, max);

const cleanStats = (list) => arr(list, DOC_LIMITS.stats).map((x) => ({ value: line(x?.value, DOC_LIMITS.short), label: line(x?.label, DOC_LIMITS.heading) }))
  .filter((x) => x.value || x.label);
const cleanCards = (list) => arr(list, DOC_LIMITS.cards).map((x) => ({
  label: line(x?.label, DOC_LIMITS.short), title: line(x?.title, DOC_LIMITS.heading), text: text(x?.text, DOC_LIMITS.card),
  tag: line(x?.tag, DOC_LIMITS.short), highlight: Boolean(x?.highlight),
})).filter((x) => x.label || x.title || x.text);
const cleanTable = (t) => {
  const head = arr(t?.head, DOC_LIMITS.cols).map((c) => line(c, DOC_LIMITS.short));
  const width = Math.max(head.length, ...arr(t?.rows, DOC_LIMITS.rows).map((r) => arr(r, DOC_LIMITS.cols).length), 0);
  // A cell keeps its line breaks (a first line in bold, the rest beneath it in grey).
  const cell = (v) => String(v ?? '').slice(0, DOC_LIMITS.cell).split(/\r?\n/).map((x) => line(x, DOC_LIMITS.cell)).filter(Boolean).join('\n');
  const rows = arr(t?.rows, DOC_LIMITS.rows).map((r) => Array.from({ length: width }, (_, i) => cell(arr(r, DOC_LIMITS.cols)[i])))
    .filter((r) => r.some(Boolean));
  return rows.length || head.some(Boolean) ? { head: Array.from({ length: width }, (_, i) => head[i] || ''), rows } : null;
};

/** A cover, cleaned. */
export const cleanCover = (c = {}) => ({
  eyebrow: line(c.eyebrow, DOC_LIMITS.short), headline: line(c.headline, DOC_LIMITS.heading), subtitle: text(c.subtitle, DOC_LIMITS.lead),
  stats: cleanStats(c.stats), partner: line(c.partner, DOC_LIMITS.short), contact: line(c.contact, DOC_LIMITS.heading),
});

/** A section, cleaned; `makeId` names one that has no id. */
export function cleanSection(s = {}, makeId = () => '') {
  return {
    id: line(s.id, 64) || makeId(),
    eyebrow: line(s.eyebrow, DOC_LIMITS.short), heading: line(s.heading, DOC_LIMITS.heading), lead: text(s.lead, DOC_LIMITS.lead),
    body: text(s.body, DOC_LIMITS.body), tone: s.tone === 'blue' ? 'blue' : '',
    stats: cleanStats(s.stats), statsNote: text(s.statsNote, DOC_LIMITS.note), statsLast: Boolean(s.statsLast),
    cardsTitle: line(s.cardsTitle, DOC_LIMITS.short), layout: LAYOUTS.some((l) => l.key === s.layout) ? s.layout : 'list', cards: cleanCards(s.cards),
    tableTitle: line(s.tableTitle, DOC_LIMITS.short), table: cleanTable(s.table),
    note: text(s.note, DOC_LIMITS.note), footnote: text(s.footnote, DOC_LIMITS.note), pricing: Boolean(s.pricing),
  };
}

/** Sections, cleaned: at most 20, and the pricing on one at most (the first that asks). */
export function cleanSections(list, makeId = () => '') {
  let priced = false;
  return arr(list, DOC_LIMITS.sections).map((s) => {
    const c = cleanSection(s, makeId);
    if (c.pricing && priced) c.pricing = false;
    if (c.pricing) priced = true;
    return c;
  });
}

/** A section with nothing in it yet. */
export const emptySection = (makeId) => cleanSection({ eyebrow: 'New section', heading: '' }, makeId);

const MONTHS = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
/** The cover's date line from the proposal's date when it has none: "PROPOSAL · NOVEMBER 2026". */
export const coverEyebrow = (cover, issuedOn) => {
  if (cover?.eyebrow) return cover.eyebrow;
  const m = /^(\d{4})-(\d{2})/.exec(String(issuedOn || ''));
  return m ? `PROPOSAL · ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : 'PROPOSAL';
};

/**
 * The starting document for a new proposal when no template is picked: AssetStack's usual structure, with [brackets]
 * where the client's details go. Kept generic here (this repo is public): a client's own wording lives in a template.
 */
export const STANDARD_DOC = {
  cover: {
    headline: 'One live record for every asset',
    subtitle: 'Consistent condition inspections, a live asset register and long-term capital plans for [portfolio], working alongside [current system].',
    stats: [{ value: '[number]', label: 'assets on one platform' }, { value: '[price]', label: 'per asset per year, all inclusive' }, { value: 'NSW', label: 'AWS hosting, data stays in Australia' }],
    partner: 'Lycopodium',
  },
  sections: [
    {
      eyebrow: 'Executive summary', heading: 'Every asset on one platform, feeding the systems you run',
      lead: 'AssetStack gives [client] a live, photo-backed record of every asset, and one view across the whole portfolio.',
      body: '[How inspections work today, and what changes.]\n\n[What the platform then does: maintenance and capital plans, reports, answers from StackAI.]',
      stats: [{ value: 'Included', label: 'onboarding, data migration and training' }, { value: 'Unlimited', label: 'users' }],
      cardsTitle: 'The offer at a glance', layout: 'boxes',
      cards: [{ label: 'Licence', title: '[price] per asset per year' }, { label: 'Onboarding, support and hosting', title: 'Included, no extra fee' }],
      footnote: 'All prices in AUD, excluding GST.',
    },
    {
      eyebrow: 'Understanding your needs', heading: 'What the platform needs to do', lead: 'This is what you have told us.', layout: 'list',
      cards: [{ title: 'Consistent inspections', text: 'One standard for every assessor and every cycle.' }, { title: 'Faster capture in the field', text: 'Camera and voice instead of typing.' }, { title: 'A clear migration path', text: 'Existing notes, files and photos moved across.' }],
      note: 'AssetStack becomes the inspection, AI and planning layer that feeds your existing systems.',
    },
    {
      eyebrow: 'Your questions answered', heading: 'What you asked, and our answers',
      table: { head: ['Your question', 'Our answer'], rows: [['[Question]', '[Answer]']] },
    },
    {
      eyebrow: 'Staged rollout', heading: 'Proven on your assets before you commit', lead: 'Start with a free sandbox, prove the value in a short pilot, then roll out.', layout: 'stages',
      cards: [{ label: 'Now', title: 'Sandbox', text: 'Real assets loaded into your own environment', tag: 'Free' }, { label: '[Quarter]', title: 'Pilot', text: 'A sample inspected on AssetStack\nPlans produced', tag: '[fee], credited' },
        { label: '[Quarter]', title: 'Rollout', text: 'Onboarding in your priority order\nExisting records migrated\nTeams trained', highlight: true }, { label: 'Ongoing', title: 'Live and supported', text: 'Dedicated account manager\n24/7 technical support' }],
    },
    {
      eyebrow: 'Delivery partner', heading: 'Backed by more than 30 years of engineering', tone: 'blue',
      lead: 'AssetStack is delivered with Lycopodium, an ASX-listed engineering firm founded in Perth in 1992.',
      stats: [{ value: '1992', label: 'founded in Perth, Western Australia' }, { value: '~1,100', label: 'people across its global business' }],
    },
    {
      eyebrow: 'Pricing and value', heading: 'One price, everything included', lead: 'A single annual subscription covers the full platform, unlimited users, onboarding, training, hosting and support.', pricing: true,
    },
    {
      eyebrow: 'What is included', heading: 'No user, storage or support fees',
      table: { head: ['Included', 'Year 1', 'Year 2 onward'], rows: [['Onboarding and training', '✓', '–'], ['Dedicated account manager', '✓', '✓'], ['24/7 technical support', '✓', '✓'], ['Unlimited users', '✓', '✓']] },
      cardsTitle: 'Next steps', layout: 'list', cards: [{ title: '1. Explore the sandbox' }, { title: '2. Agree the pilot and success measures' }, { title: '3. Approve the subscription' }],
    },
  ],
};

/** A document's cover and sections from a template (or STANDARD_DOC), cleaned and with fresh section ids. */
export function docFrom(template, makeId = () => '') {
  const t = template && (template.sections?.length || template.cover?.headline) ? template : STANDARD_DOC;
  return { cover: cleanCover(t.cover), sections: cleanSections((t.sections || []).map((s) => ({ ...s, id: '' })), makeId) };
}
