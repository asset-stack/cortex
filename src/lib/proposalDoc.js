// A proposal as a document (0027, docs/PHASE2.md §61), laid out like AssetStack's designed proposals: a cover (date line,
// headline, who it's for, a short paragraph, up to four figures) and sections, each with an eyebrow, a heading, a lead
// and body text, a band of figures, cards (a list, a grid, boxes or rollout stages), a table, a callout and, on one
// section, the pricing (the proposal's line items, totals and terms). The PDF (src/lib/proposalPdf.js) draws it; the
// editor (src/components/crm/Proposals.jsx) edits it; templates (proposal_templates) keep it to start new proposals.
// Pure (relative imports), so the Node tests check it too.
import { standardDoc } from './industries.js';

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

/** AssetStack's standard document, general wording (standardDoc() in src/lib/industries.js writes it per industry). */
export const STANDARD_DOC = standardDoc('general');

/** A document's cover and sections from a template, else the standard document for `industry` (a key or a profile;
 *  General when none), cleaned and with fresh section ids. */
export function docFrom(template, makeId = () => '', industry = 'general') {
  const t = template && (template.sections?.length || template.cover?.headline) ? template : standardDoc(industry);
  return { cover: cleanCover(t.cover), sections: cleanSections((t.sections || []).map((s) => ({ ...s, id: '' })), makeId) };
}
