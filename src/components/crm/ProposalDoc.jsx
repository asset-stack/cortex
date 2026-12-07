// The proposal's document (0027, docs/PHASE2.md §61): its cover and sections, edited in the proposal's drawer and
// drawn by the PDF (src/lib/proposalPdf.js). Rules and limits in src/lib/proposalDoc.js. Controlled: `onChange` gets
// the whole cover or section list; the drawer saves it with the rest of the proposal.
import { useState } from 'react';
import { ChevronDown, ChevronUp, Plus, Trash2, X } from 'lucide-react';
import { DOC_LIMITS, LAYOUTS, SECTION_TONES, emptySection } from '@/lib/proposalDoc';
import { cn } from '@/lib/cn';

const FIELD = 'field';
const SMALL = 'inline-flex h-8 items-center gap-1.5 rounded-full chip px-3 text-[12.5px] font-semibold disabled:opacity-40';
const ICON = 'grid h-8 w-8 shrink-0 place-items-center rounded-full hover:bg-white/10 disabled:opacity-30';
let seq = 0;
const newId = () => `s-${Date.now().toString(36)}-${(seq += 1)}`;

function Field({ label, children, hint }) {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="text-[12px] dimmer">{label}</span>
      {children}
      {hint && <span className="text-[11.5px] dimmer">{hint}</span>}
    </label>
  );
}

/** Rows of small fields (figures, cards): add, edit, remove, at most `max`. */
function Rows({ rows, max, make, render, readOnly, addLabel }) {
  return (
    <div className="flex flex-col gap-2">
      {rows.map((r, i) => (
        <div key={i} className="flex items-start gap-2 rounded-2xl bg-white/[0.05] p-2">
          <div className="min-w-0 flex-1">{render(r, i)}</div>
          {!readOnly && <button type="button" aria-label={`Remove ${i + 1}`} onClick={() => make(rows.filter((_, j) => j !== i))} className={ICON}><X className="h-4 w-4" aria-hidden="true" /></button>}
        </div>
      ))}
      {!readOnly && rows.length < max && (
        <button type="button" onClick={() => make([...rows, {}])} className={cn(SMALL, 'self-start')}><Plus className="h-3.5 w-3.5" aria-hidden="true" />{addLabel}</button>
      )}
    </div>
  );
}

const StatsRows = ({ stats, onChange, readOnly, max = DOC_LIMITS.stats }) => (
  <Rows rows={stats} max={max} make={onChange} readOnly={readOnly} addLabel="Add figure"
    render={(s, i) => (
      <div className="grid grid-cols-[110px_1fr] gap-2">
        <input className={FIELD} aria-label={`Figure ${i + 1}`} placeholder="1,200" value={s.value || ''} maxLength={DOC_LIMITS.short} readOnly={readOnly}
          onChange={(e) => onChange(stats.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
        <input className={FIELD} aria-label={`Figure ${i + 1} label`} placeholder="homes on one platform" value={s.label || ''} maxLength={DOC_LIMITS.heading} readOnly={readOnly}
          onChange={(e) => onChange(stats.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
      </div>
    )} />
);

/** The cover: date line (from the proposal's date when blank), headline, paragraph, figures, partner and contact. */
export function CoverEditor({ cover = {}, onChange, readOnly, autoEyebrow }) {
  const set = (k) => (e) => onChange({ ...cover, [k]: e.target.value });
  return (
    <div className="flex flex-col gap-3">
      <Field label="Headline"><input className={FIELD} value={cover.headline || ''} maxLength={DOC_LIMITS.heading} onChange={set('headline')} readOnly={readOnly} placeholder="One live record for every home" /></Field>
      <Field label="Paragraph"><textarea className={cn(FIELD, 'min-h-[84px]')} value={cover.subtitle || ''} maxLength={DOC_LIMITS.lead} onChange={set('subtitle')} readOnly={readOnly} /></Field>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Date line"><input className={FIELD} value={cover.eyebrow || ''} maxLength={DOC_LIMITS.short} onChange={set('eyebrow')} readOnly={readOnly} placeholder={autoEyebrow} /></Field>
        <Field label="Partner (footer)"><input className={FIELD} value={cover.partner || ''} maxLength={DOC_LIMITS.short} onChange={set('partner')} readOnly={readOnly} placeholder="Lycopodium" /></Field>
      </div>
      <Field label="Contact (last page)"><input className={FIELD} value={cover.contact || ''} maxLength={DOC_LIMITS.heading} onChange={set('contact')} readOnly={readOnly} placeholder="Name · email · assetstackai.com" /></Field>
      <div>
        <div className="mb-1 text-[12px] dimmer">Figures</div>
        <StatsRows stats={cover.stats || []} max={4} readOnly={readOnly} onChange={(stats) => onChange({ ...cover, stats })} />
      </div>
    </div>
  );
}

// A table as text: a line per row, cells split by " | ", " // " a second line in a cell.
const tableText = (t) => (t ? [t.head, ...t.rows].map((r) => r.map((c) => String(c || '').replace(/\n/g, ' // ')).join(' | ')).join('\n') : '');
const parseTable = (v) => {
  const lines = String(v || '').split('\n').filter((l) => l.trim());
  if (!lines.length) return null;
  const cells = lines.map((l) => l.split('|').map((c) => c.trim().replace(/\s*\/\/\s*/g, '\n')));
  return { head: cells[0], rows: cells.slice(1) };
};

function SectionFields({ s, onChange, readOnly }) {
  const set = (k) => (e) => onChange({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const [table, setTable] = useState(() => tableText(s.table));
  return (
    <div className="flex flex-col gap-3 pt-2">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_120px]">
        <Field label="Eyebrow"><input className={FIELD} value={s.eyebrow || ''} maxLength={DOC_LIMITS.short} onChange={set('eyebrow')} readOnly={readOnly} /></Field>
        <Field label="Page">
          <select className={FIELD} value={s.tone || ''} onChange={set('tone')} disabled={readOnly}>
            {SECTION_TONES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
          </select>
        </Field>
      </div>
      <Field label="Heading"><input className={FIELD} value={s.heading || ''} maxLength={DOC_LIMITS.heading} onChange={set('heading')} readOnly={readOnly} /></Field>
      <Field label="Lead"><textarea className={cn(FIELD, 'min-h-[64px]')} value={s.lead || ''} maxLength={DOC_LIMITS.lead} onChange={set('lead')} readOnly={readOnly} /></Field>
      <Field label="Text"><textarea className={cn(FIELD, 'min-h-[96px]')} value={s.body || ''} maxLength={DOC_LIMITS.body} onChange={set('body')} readOnly={readOnly} /></Field>
      <div>
        <div className="mb-1 text-[12px] dimmer">Figures</div>
        <StatsRows stats={s.stats || []} readOnly={readOnly} onChange={(stats) => onChange({ ...s, stats })} />
        {(s.stats || []).length > 0 && (
          <div className="mt-2 flex flex-col gap-2">
            <input className={FIELD} aria-label="Under the figures" placeholder="Under the figures" value={s.statsNote || ''} maxLength={DOC_LIMITS.note} onChange={set('statsNote')} readOnly={readOnly} />
            <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={Boolean(s.statsLast)} onChange={set('statsLast')} disabled={readOnly} />Figures at the end of the page</label>
          </div>
        )}
      </div>
      <div>
        <div className="mb-1 flex flex-wrap items-center gap-2 text-[12px] dimmer">
          <span>Cards</span>
          <select className="field !h-8 !w-auto !py-0 text-[12.5px]" aria-label="Card layout" value={s.layout || 'list'} onChange={set('layout')} disabled={readOnly}>
            {LAYOUTS.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}
          </select>
          <input className="field !h-8 min-w-0 flex-1 text-[12.5px]" aria-label="Cards title" placeholder="Title above the cards" value={s.cardsTitle || ''} maxLength={DOC_LIMITS.short} onChange={set('cardsTitle')} readOnly={readOnly} />
        </div>
        <Rows rows={s.cards || []} max={DOC_LIMITS.cards} readOnly={readOnly} addLabel="Add card" make={(cards) => onChange({ ...s, cards })}
          render={(c, i) => {
            const setC = (k) => (e) => onChange({ ...s, cards: s.cards.map((x, j) => (j === i ? { ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value } : x)) });
            return (
              <div className="flex flex-col gap-2">
                <div className="grid grid-cols-[100px_1fr] gap-2">
                  <input className={FIELD} aria-label={`Card ${i + 1} label`} placeholder="Label" value={c.label || ''} maxLength={DOC_LIMITS.short} onChange={setC('label')} readOnly={readOnly} />
                  <input className={FIELD} aria-label={`Card ${i + 1} title`} placeholder="Title" value={c.title || ''} maxLength={DOC_LIMITS.heading} onChange={setC('title')} readOnly={readOnly} />
                </div>
                <textarea className={cn(FIELD, 'min-h-[56px]')} aria-label={`Card ${i + 1} text`} placeholder={s.layout === 'stages' ? 'One point per line' : 'Text'} value={c.text || ''} maxLength={DOC_LIMITS.card} onChange={setC('text')} readOnly={readOnly} />
                {(s.layout === 'stages' || s.layout === 'boxes') && (
                  <div className="flex flex-wrap items-center gap-3">
                    {s.layout === 'stages' && <input className="field !h-8 w-40 text-[12.5px]" aria-label={`Card ${i + 1} tag`} placeholder="Tag (Free)" value={c.tag || ''} maxLength={DOC_LIMITS.short} onChange={setC('tag')} readOnly={readOnly} />}
                    <label className="flex items-center gap-2 text-[12.5px]"><input type="checkbox" checked={Boolean(c.highlight)} onChange={setC('highlight')} disabled={readOnly} />Highlight</label>
                  </div>
                )}
              </div>
            );
          }} />
      </div>
      <Field label="Table title"><input className={FIELD} value={s.tableTitle || ''} maxLength={DOC_LIMITS.short} onChange={set('tableTitle')} readOnly={readOnly} /></Field>
      <Field label="Table" hint="First line: the headings. One line per row, cells split by | ; // starts a second line in a cell; ✓ draws a tick.">
        <textarea className={cn(FIELD, 'min-h-[84px] font-mono text-[12.5px]')} value={table} readOnly={readOnly}
          onChange={(e) => { setTable(e.target.value); onChange({ ...s, table: parseTable(e.target.value) }); }} placeholder={'Your question | Our answer\nPricing // Can you price items separately? | There is one price.'} />
      </Field>
      <Field label="Callout"><textarea className={cn(FIELD, 'min-h-[48px]')} value={s.note || ''} maxLength={DOC_LIMITS.note} onChange={set('note')} readOnly={readOnly} /></Field>
      <Field label="Small print"><input className={FIELD} value={s.footnote || ''} maxLength={DOC_LIMITS.note} onChange={set('footnote')} readOnly={readOnly} /></Field>
      <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={Boolean(s.pricing)} onChange={set('pricing')} disabled={readOnly} />The pricing (line items, totals, terms) goes here</label>
    </div>
  );
}

/** The sections, in order: each opens to its fields; move up or down, remove, add. */
export function SectionsEditor({ sections = [], onChange, readOnly }) {
  const [open, setOpen] = useState('');
  const move = (i, dir) => {
    const next = [...sections];
    [next[i], next[i + dir]] = [next[i + dir], next[i]];
    onChange(next);
  };
  const change = (i, s) => onChange(sections.map((x, j) => {
    if (j === i) return s;
    return s.pricing && x.pricing ? { ...x, pricing: false } : x; // the pricing goes on one section
  }));
  return (
    <div className="flex flex-col gap-2">
      {sections.map((s, i) => {
        const on = open === s.id;
        return (
          <div key={s.id} className="rounded-2xl bg-white/[0.05] p-2">
            <div className="flex items-start gap-1">
              <button type="button" onClick={() => setOpen(on ? '' : s.id)} aria-expanded={on} className="min-w-0 flex-1 rounded-xl px-2 py-1.5 text-left hover:bg-white/5">
                <span className="block truncate text-[11.5px] font-bold uppercase tracking-wider dimmer">{s.eyebrow || `Section ${i + 1}`}{s.pricing ? ' · pricing' : ''}</span>
                <span className="block line-clamp-2 break-words font-semibold leading-snug">{s.heading || 'No heading'}</span>
              </button>
              {!readOnly && (
                <span className="flex shrink-0 items-center pt-1">
                  <button type="button" aria-label={`Move ${s.heading || 'section'} up`} disabled={i === 0} onClick={() => move(i, -1)} className={ICON}><ChevronUp className="h-4 w-4" aria-hidden="true" /></button>
                  <button type="button" aria-label={`Move ${s.heading || 'section'} down`} disabled={i === sections.length - 1} onClick={() => move(i, 1)} className={ICON}><ChevronDown className="h-4 w-4" aria-hidden="true" /></button>
                  <button type="button" aria-label={`Remove ${s.heading || 'section'}`} onClick={() => onChange(sections.filter((x) => x !== s))} className={ICON}><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
                </span>
              )}
            </div>
            {on && <div className="px-1 pb-1"><SectionFields s={s} readOnly={readOnly} onChange={(next) => change(i, next)} /></div>}
          </div>
        );
      })}
      {!readOnly && sections.length < DOC_LIMITS.sections && (
        <button type="button" onClick={() => { const s = emptySection(newId); onChange([...sections, s]); setOpen(s.id); }} className={cn(SMALL, 'self-start')}>
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />Add section
        </button>
      )}
    </div>
  );
}
