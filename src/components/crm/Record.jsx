// The HubSpot-style CRM's shared pieces (docs/PHASE2.md §31): a record page's three columns (the record and its
// properties on the left, activity in the middle, associations on the right), properties edited in place, association
// cards, and the pills and owner cells the index tables use.
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronDown, ChevronRight, Plus, X } from 'lucide-react';
import { useStore, useUsers } from '@/data/store';
import { Avatar, PersonPicker } from '@/components/ui';
import { LEAD_STATUSES, LIFECYCLES, lifecycleOf } from '@/lib/companies';
import { cn } from '@/lib/cn';

export const initialsOf = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || '').join('') || '?';

/** A round (person) or rounded-square (company) badge with initials. */
export function Monogram({ name, size = 36, square = false, color = '#6366f1' }) {
  return (
    <span aria-hidden="true" className={cn('grid shrink-0 place-items-center font-bold text-white ring-1 ring-white/30', square ? 'rounded-xl' : 'rounded-full')}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.38), background: `linear-gradient(150deg, ${color}, ${color}99)` }}>
      {initialsOf(name)}
    </span>
  );
}

export function LifecyclePill({ company, value }) {
  const l = LIFECYCLES[value || lifecycleOf(company)];
  return <span className="pill !inline-flex !w-auto !h-6 !px-2.5 !text-[12px] whitespace-nowrap" style={{ backgroundColor: l.color }}>{l.label}</span>;
}

export function LeadStatusPill({ value }) {
  if (!value) return <span className="dimmer">—</span>;
  return <span className="pill !inline-flex !w-auto !h-6 !px-2.5 !text-[12px] whitespace-nowrap" style={{ backgroundColor: LEAD_STATUSES[value] || '#9aa3b5' }}>{value}</span>;
}

export function OwnerCell({ userId }) {
  const users = useUsers();
  if (!userId || !users[userId]) return <span className="dimmer">No owner</span>;
  return <span className="inline-flex items-center gap-2 whitespace-nowrap"><Avatar userId={userId} size={22} ring={false} />{users[userId].name}</span>;
}

// ── A record page ────────────────────────────────────────────────────────────────────────────────────────────────

/** Back link, then the three columns: `left` (record card and properties), `children` (the middle), `right`. On narrow
 *  screens they stack. */
export function RecordLayout({ back, backLabel, left, right, children }) {
  const heading = useRef(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  return (
    <div>
      <a href={back} ref={heading} className="inline-flex items-center gap-1.5 rounded-full px-1 text-[13px] font-semibold dim hover:text-white outline-none focus-visible:ring-2 focus-visible:ring-white/60">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />{backLabel}
      </a>
      <div className="mt-4 grid gap-5 lg:grid-cols-[300px_minmax(0,1fr)] xl:grid-cols-[300px_minmax(0,1fr)_300px]">
        <aside className="min-w-0 flex flex-col gap-4">{left}</aside>
        <div className="min-w-0">{children}</div>
        <aside className="min-w-0 flex flex-col gap-4 lg:col-span-2 xl:col-span-1">{right}</aside>
      </div>
    </div>
  );
}

/** The record's card at the top left: badge, name, a line under it, and quick actions. */
export function RecordCard({ badge, title, subtitle, actions }) {
  return (
    <section className="rounded-[24px] glass glass-rim p-5">
      <div className="flex items-start gap-3">
        {badge}
        <div className="min-w-0 flex-1">
          <h1 className="break-words text-[21px] font-extrabold leading-tight">{title}</h1>
          {subtitle && <div className="mt-1 break-words text-[13px] dim">{subtitle}</div>}
        </div>
      </div>
      {actions && <div className="mt-4 flex flex-wrap gap-1.5">{actions}</div>}
    </section>
  );
}

/** A round quick action under the record's name (Note, Email, Call, Task …). */
export function QuickAction({ icon: Icon, label, onClick, href }) {
  const inner = (
    <>
      <span className="grid h-9 w-9 place-items-center rounded-full chip"><Icon className="h-4 w-4" aria-hidden="true" /></span>
      <span className="text-[11.5px] dim">{label}</span>
    </>
  );
  const cls = 'flex w-[58px] flex-col items-center gap-1 rounded-xl py-1 hover:bg-white/5';
  return href
    ? <a href={href} className={cls} target={href.startsWith('http') ? '_blank' : undefined} rel="noreferrer">{inner}</a>
    : <button type="button" onClick={onClick} className={cls}>{inner}</button>;
}

/** A collapsible panel (HubSpot's "About this contact", association cards). */
export function Panel({ title, count, action, children, defaultOpen = true }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="rounded-[24px] glass glass-rim p-4">
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex min-w-0 items-center gap-1.5 font-bold">
          {open ? <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" /> : <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />}
          <span className="truncate">{title}</span>{count !== undefined && <span className="dimmer font-semibold">({count})</span>}
        </button>
        {action}
      </div>
      {open && <div className="mt-3">{children}</div>}
    </section>
  );
}

export function PanelAction({ label, onClick }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full chip px-3 text-[12.5px] font-semibold">
      <Plus className="h-3.5 w-3.5" aria-hidden="true" />{label}
    </button>
  );
}

// ── Properties edited in place ───────────────────────────────────────────────────────────────────────────────────

/**
 * A property's label and value. Click (or Enter) to edit; Enter or leaving the field saves, Escape cancels.
 * kind: 'text' (default) | 'email' | 'tel' | 'url' | 'number' | 'date' | 'select' (`options`: [{ value, label }]) |
 * 'person'. `display` renders the read value; `readOnly` shows it without editing.
 */
export function Property({ label, value, onSave, kind = 'text', options = [], display, readOnly, placeholder = '—' }) {
  const users = useUsers();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? '');
  const shown = display ?? (kind === 'select' ? options.find((o) => o.value === value)?.label : value);
  const start = () => { if (!readOnly) { setDraft(value ?? ''); setEditing(true); } };
  const commit = (v = draft) => { setEditing(false); if (String(v ?? '') !== String(value ?? '')) onSave(v); };
  if (kind === 'person') {
    return (
      <div className="py-1.5">
        <div className="text-[12px] dimmer">{label}</div>
        <div className="mt-1 flex items-center gap-2">
          <PersonPicker value={value || ''} onChange={(v) => onSave(v)} size={26} readOnly={readOnly} />
          <span className={value ? '' : 'dimmer'}>{users[value]?.name || 'No owner'}</span>
        </div>
      </div>
    );
  }
  return (
    <div className="py-1.5">
      <div className="text-[12px] dimmer">{label}</div>
      {editing ? (
        kind === 'select' ? (
          <select className="field mt-1 !py-1.5" aria-label={label} value={draft} autoFocus onBlur={() => setEditing(false)}
            onChange={(e) => commit(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setEditing(false); } }}>
            {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        ) : (
          <input className="field mt-1 !py-1.5" aria-label={label} type={kind === 'number' ? 'text' : kind} inputMode={kind === 'number' ? 'decimal' : undefined}
            value={draft} autoFocus onChange={(e) => setDraft(e.target.value)} onBlur={() => commit()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); commit(); }
              if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setEditing(false); }
            }} />
        )
      ) : (
        <button type="button" onClick={start} disabled={readOnly} aria-label={readOnly ? undefined : `Edit ${label}`}
          className={cn('mt-0.5 block w-full min-h-[28px] rounded-lg px-1.5 -mx-1.5 py-0.5 text-left break-words', !readOnly && 'hover:bg-white/10')}>
          {shown ? <span>{shown}</span> : <span className="dimmer">{placeholder}</span>}
        </button>
      )}
    </div>
  );
}

// ── Associations ─────────────────────────────────────────────────────────────────────────────────────────────────

/** One associated record in a card: badge, name (a link), a line under it, and Remove when allowed. */
export function AssocRow({ href, badge, title, sub, onRemove, removeLabel }) {
  return (
    <li className="flex items-center gap-2.5 rounded-2xl chip p-2.5">
      {badge}
      <a href={href} className="min-w-0 flex-1">
        <span className="block truncate font-semibold hover:underline">{title}</span>
        {sub && <span className="block truncate text-[12px] dimmer">{sub}</span>}
      </a>
      {onRemove && (
        <button type="button" onClick={onRemove} aria-label={removeLabel} title="Remove association"
          className="grid h-7 w-7 shrink-0 place-items-center rounded-full dimmer hover:bg-white/10 hover:text-white"><X className="h-3.5 w-3.5" /></button>
      )}
    </li>
  );
}

/** Pick an existing record to associate (a searchable select), or cancel. `options`: [{ id, label, sub }]. */
export function AssocPicker({ options, onPick, onCancel, placeholder = 'Search', createLabel, onCreate }) {
  const [q, setQ] = useState('');
  const shown = options.filter((o) => `${o.label} ${o.sub || ''}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8);
  return (
    <div className="mb-3 rounded-2xl chip p-2" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onCancel(); } }}>
      <input className="field !py-1.5" placeholder={placeholder} aria-label={placeholder} value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      <ul className="mt-1.5 max-h-56 overflow-y-auto scroll-thin">
        {shown.map((o) => (
          <li key={o.id}>
            <button type="button" onClick={() => onPick(o.id)} className="w-full rounded-xl px-2 py-1.5 text-left hover:bg-white/10">
              <span className="block truncate font-semibold">{o.label}</span>
              {o.sub && <span className="block truncate text-[12px] dimmer">{o.sub}</span>}
            </button>
          </li>
        ))}
        {!shown.length && <li className="px-2 py-1.5 dimmer">No matches</li>}
      </ul>
      <div className="mt-1.5 flex justify-between gap-2">
        {onCreate ? <button type="button" onClick={() => onCreate(q.trim())} className="rounded-full px-3 h-8 text-[12.5px] font-semibold hover:bg-white/10">{createLabel}</button> : <span />}
        <button type="button" onClick={onCancel} className="rounded-full px-3 h-8 text-[12.5px] font-semibold hover:bg-white/10">Cancel</button>
      </div>
    </div>
  );
}

/** The store, for a record page: `{ state, actions }` and whether the record went away (deleted meanwhile). */
export function useRecord(find) {
  const { state, actions } = useStore();
  return { state, actions, record: find(state) };
}

/** A table cell you can change in place (§38): `children` (the pill or owner it shows) with a native select over it, so
 *  a click or the keyboard opens the list. `readOnly` shows it as it is. `options`: [{ value, label }]. */
export function InlineSelect({ label, value, options, onSave, readOnly, children }) {
  if (readOnly) return children;
  return (
    <span className="relative inline-flex max-w-full items-center rounded-full focus-within:ring-2 focus-within:ring-white/60 hover:bg-white/10">
      {children}
      <select aria-label={label} title={`Change ${label.toLowerCase()}`} value={value ?? ''} onChange={(e) => { if (e.target.value !== (value ?? '')) onSave(e.target.value); }}
        className="absolute inset-0 h-full w-full cursor-pointer appearance-none opacity-0">
        {!options.some((o) => o.value === (value ?? '')) && <option value={value ?? ''} disabled>—</option>}
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </span>
  );
}
