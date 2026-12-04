// A HubSpot-style index (docs/PHASE2.md §31): view tabs, search, filters, a table with sortable columns you can show
// and hide, row selection with bulk actions, and pages of 50. Used by Contacts, Companies and the Pipeline's table.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Bookmark, ChevronLeft, ChevronRight, Columns3, Download, PanelRight, SlidersHorizontal, Trash2 } from 'lucide-react';
import Peek from '@/components/crm/Peek';
import { Popover, SearchField } from '@/components/ui';
import { search, sortRows } from '@/lib/companies';
import { readPref, useStore, writePref } from '@/data/store';
import { LISTS, VIEW_NAME_MAX, VIEWS_PER_LIST, cleanConfig, sameConfig, viewsOf } from '@/lib/listViews';
import { toCsv } from '@/lib/csv';
import { localYmd } from '@/lib/format';
import { cn } from '@/lib/cn';

const PAGE = 50;

// Each list's view tab, search, filters, sort and columns (`memory` names the list), so going into a record and back,
// or reloading, finds it as it was (§47: kept on this device through the store's readPref / writePref). Columns are a
// Set on screen and an array when kept.
const MEMORY = new Map();
const recall = (memory) => {
  if (!memory) return {};
  if (!MEMORY.has(memory)) {
    const kept = readPref(`list:${memory}`, {});
    MEMORY.set(memory, kept && typeof kept === 'object' ? kept : {});
  }
  return MEMORY.get(memory);
};
function useRemembered(memory, key, initial) {
  const [value, setValue] = useState(() => {
    const saved = recall(memory);
    if (saved && key in saved) return key === 'columns' ? new Set(saved[key]) : saved[key];
    return typeof initial === 'function' ? initial() : initial;
  });
  const set = (v) => setValue((old) => {
    const next = typeof v === 'function' ? v(old) : v;
    if (memory) {
      const kept = { ...recall(memory), [key]: next instanceof Set ? [...next] : next };
      MEMORY.set(memory, kept);
      writePref(`list:${memory}`, kept);
    }
    return next;
  });
  return [value, set];
}

/** Save the shown list as a named view, or rename one (§47). */
function SaveView({ anchor, open, onClose, onSave, initial = '' }) {
  const [name, setName] = useState(initial);
  useEffect(() => { if (open) setName(initial); }, [open, initial]);
  return (
    <Popover anchor={anchor} open={open} onClose={onClose} width={260} align="right">
      <form className="p-3" onSubmit={(e) => { e.preventDefault(); if (name.trim()) onSave(name); }}>
        <input className="field" autoFocus value={name} maxLength={VIEW_NAME_MAX} onChange={(e) => setName(e.target.value)} placeholder="View name" aria-label="View name" />
        <button type="submit" disabled={!name.trim()} className="mt-2 h-9 w-full rounded-full btn-primary text-[13px] font-semibold disabled:opacity-50">Save</button>
      </form>
    </Popover>
  );
}

/** Download `rows` as a CSV file named `<noun>-<today>.csv`, one column per shown column (its `text`, else `get`). */
function exportCsv(rows, columns, noun) {
  const head = columns.map((c) => c.label);
  const body = rows.map((r) => columns.map((c) => (c.text ? c.text(r) : c.get ? c.get(r) : '')));
  const href = URL.createObjectURL(new Blob([`\uFEFF${toCsv([head, ...body])}`], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href, download: `${noun.replace(/\s+/g, '-')}-${localYmd()}.csv` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

/**
 * columns: [{ id, label, get (row → sort value), render (row → cell), hidden (off until chosen), fixed (always on),
 *   width }]; the first column is the record's name and opens it.
 * views: [{ id, label, filter (row → bool) }], the tabs above the table.
 * filters: [{ id, label, options: [{ value, label }], test (row, value) → bool }], selects next to the search.
 * bulk: (selectedRows, clear) → buttons shown while rows are selected.
 * peek: 'contact' | 'company' | 'deal', a Preview button on each row that opens the record in a side panel (§37).
 */
export default function IndexTable({ rows, columns, views = [], filters = [], textOf, searchLabel = 'Search', noun = 'records', bulk, empty, memory, peek }) {
  const [view, setView] = useRemembered(memory, 'view', views[0]?.id || '');
  const [q, setQ] = useRemembered(memory, 'q', '');
  const [chosen, setChosen] = useRemembered(memory, 'filters', {}); // filter id → value
  const [sort, setSort] = useRemembered(memory, 'sort', { id: '', dir: 'asc' });
  const [shown, setShown] = useRemembered(memory, 'columns', () => new Set(columns.filter((c) => !c.hidden).map((c) => c.id)));
  const [showFilters, setShowFilters] = useRemembered(memory, 'showFilters', false);
  const [savedId, setSavedId] = useRemembered(memory, 'saved', ''); // the saved view last applied (§47)
  const { state, actions, missing } = useStore();
  const canSave = LISTS.includes(memory) && !missing.includes('list_views');
  const saved = canSave ? viewsOf(state, memory) : [];
  const active = saved.find((v) => v.id === savedId);
  const defaults = () => new Set(columns.filter((c) => !c.hidden).map((c) => c.id));
  const current = { view, q, filters: chosen, sort, columns: [...shown] };
  const changed = active && !sameConfig(active.config, current);
  const [saveAnchor, setSaveAnchor] = useState(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const [selected, setSelected] = useState(() => new Set());
  const [page, setPage] = useState(0);
  const [colAnchor, setColAnchor] = useState(null);
  const [colsOpen, setColsOpen] = useState(false);
  const [peekId, setPeekId] = useState('');
  const [cursor, setCursor] = useState(-1); // the row j / k are on (§40), -1 = none
  const tbody = useRef(null);

  const list = useMemo(() => {
    const v = views.find((x) => x.id === view);
    let out = v?.filter ? rows.filter(v.filter) : rows;
    filters.forEach((f) => { if (chosen[f.id]) out = out.filter((r) => f.test(r, chosen[f.id])); });
    out = search(out, q, textOf);
    const col = columns.find((c) => c.id === sort.id);
    return col ? sortRows(out, col.get, sort.dir) : out;
  }, [rows, views, view, filters, chosen, q, textOf, columns, sort]);

  const peekIds = useMemo(() => list.map((r) => r.id), [list]);
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  const at = Math.min(page, pages - 1);
  const pageRows = list.slice(at * PAGE, at * PAGE + PAGE);
  const visible = columns.filter((c) => c.fixed || shown.has(c.id));
  const picked = list.filter((r) => selected.has(r.id));
  const allOnPage = pageRows.length > 0 && pageRows.every((r) => selected.has(r.id));
  const reset = () => { setPage(0); setSelected(new Set()); };
  const toggleSort = (id) => setSort((s) => (s.id !== id ? { id, dir: 'asc' } : s.dir === 'asc' ? { id, dir: 'desc' } : { id: '', dir: 'asc' }));
  const activeFilters = Object.values(chosen).filter(Boolean).length;
  const apply = (v) => {
    const c = cleanConfig(v.config);
    const known = new Set(columns.map((x) => x.id));
    const cols = c.columns.filter((id) => known.has(id));
    setView(views.some((x) => x.id === c.view) ? c.view : views[0]?.id || '');
    setQ(c.q);
    setChosen(Object.fromEntries(Object.entries(c.filters).filter(([id]) => filters.some((f) => f.id === id))));
    setSort(columns.some((x) => x.id === c.sort.id) ? c.sort : { id: '', dir: 'asc' });
    setShown(cols.length ? new Set(cols) : defaults());
    setSavedId(v.id);
    if (Object.keys(c.filters).length) setShowFilters(true);
    reset();
  };
  const saveNew = (name) => {
    const id = actions.addView(memory, name, current);
    if (id) setSavedId(id);
    setSaveOpen(false);
  };
  const removeActive = () => {
    if (!active || !window.confirm(`Delete the view "${active.name}"?`)) return;
    actions.removeView(active.id);
    setSavedId('');
  };

  // Keys (§40), when nothing is being typed and no dialog is open: j / k move the highlighted row, Enter opens it,
  // Space or p previews it (with `peek`), x selects it (with `bulk`).
  useEffect(() => {
    const onKey = (e) => {
      const t = e.target;
      if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector('[aria-modal="true"]')) return;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(t.tagName) && !(e.key === 'j' || e.key === 'k'))) return;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(t?.tagName)) return;
      const n = pageRows.length;
      if (!n || !tbody.current?.offsetParent) return; // the table isn't shown (phone layout)
      const row = pageRows[cursor];
      if (e.key === 'j' || e.key === 'k') {
        e.preventDefault();
        const next = cursor < 0 ? 0 : Math.max(0, Math.min(n - 1, cursor + (e.key === 'j' ? 1 : -1)));
        setCursor(next);
        tbody.current.querySelectorAll('tr')[next]?.scrollIntoView({ block: 'nearest' });
      } else if (row && e.key === 'Enter') {
        e.preventDefault();
        tbody.current.querySelectorAll('tr')[cursor]?.querySelector('td a[href]')?.click();
      } else if (row && peek && (e.key === ' ' || e.key === 'p')) {
        e.preventDefault();
        setPeekId(row.id);
      } else if (row && bulk && e.key === 'x') {
        e.preventDefault();
        setSelected((sel) => { const next = new Set(sel); if (next.has(row.id)) next.delete(row.id); else next.add(row.id); return next; });
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [pageRows, cursor, peek, bulk]);
  useEffect(() => { setCursor(-1); }, [view, q, chosen, sort, page]);

  return (
    <div>
      {(views.length > 1 || saved.length > 0) && (
        <div role="tablist" aria-label="Views" className="flex flex-wrap gap-1 border-b border-white/15">
          {views.map((v) => {
            const on = !active && v.id === view;
            return (
              <button key={v.id} type="button" role="tab" aria-selected={on} onClick={() => { setView(v.id); setSavedId(''); reset(); }}
                className={cn('-mb-px rounded-t-xl border-b-2 px-3.5 py-2 text-[13.5px] font-semibold', on ? 'border-white text-white' : 'border-transparent dim hover:text-white')}>
                {v.label}<span className="ml-1.5 dimmer tnum">{(v.filter ? rows.filter(v.filter) : rows).length}</span>
              </button>
            );
          })}
          {saved.map((v) => (
            <button key={v.id} type="button" role="tab" aria-selected={v.id === savedId} onClick={() => apply(v)}
              className={cn('-mb-px inline-flex items-center gap-1.5 rounded-t-xl border-b-2 px-3.5 py-2 text-[13.5px] font-semibold', v.id === savedId ? 'border-white text-white' : 'border-transparent dim hover:text-white')}>
              <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />{v.name}
            </button>
          ))}
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <SearchField value={q} onChange={(v) => { setQ(v); reset(); }} placeholder={searchLabel} />
        {filters.length > 0 && (
          <button type="button" onClick={() => setShowFilters((x) => !x)} aria-expanded={showFilters}
            className={cn('inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold', activeFilters ? 'chip-on' : 'chip')}>
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />Filters{activeFilters ? ` (${activeFilters})` : ''}
          </button>
        )}
        <button type="button" ref={setColAnchor} onClick={() => setColsOpen((o) => !o)} aria-expanded={colsOpen}
          className="inline-flex h-10 items-center gap-1.5 rounded-full chip px-4 text-[13px] font-semibold">
          <Columns3 className="h-4 w-4" aria-hidden="true" />Edit columns
        </button>
        <button type="button" onClick={() => exportCsv(list, visible, noun)} disabled={!list.length}
          className="inline-flex h-10 items-center gap-1.5 rounded-full chip px-4 text-[13px] font-semibold disabled:opacity-50">
          <Download className="h-4 w-4" aria-hidden="true" />Export
        </button>
        {canSave && (
          <>
            {changed && (
              <button type="button" onClick={() => actions.updateView(active.id, { config: current })}
                className="inline-flex h-10 items-center rounded-full chip-on px-4 text-[13px] font-semibold">Update view</button>
            )}
            {(!active || changed) && saved.length < VIEWS_PER_LIST && (
              <button type="button" ref={setSaveAnchor} onClick={() => setSaveOpen((o) => !o)} aria-expanded={saveOpen}
                className="inline-flex h-10 items-center gap-1.5 rounded-full chip px-4 text-[13px] font-semibold">
                <Bookmark className="h-4 w-4" aria-hidden="true" />{active ? 'Save as new' : 'Save view'}
              </button>
            )}
            {active && (
              <button type="button" onClick={removeActive} aria-label={`Delete view ${active.name}`}
                className="inline-flex h-10 w-10 items-center justify-center rounded-full chip">
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
            <SaveView anchor={saveAnchor} open={saveOpen} onClose={() => setSaveOpen(false)} onSave={saveNew} />
          </>
        )}
        <Popover anchor={colAnchor} open={colsOpen} onClose={() => setColsOpen(false)} width={230} align="right">
          <div className="p-2">
            <div className="px-2 pb-1 text-[12px] dimmer">Columns</div>
            {columns.filter((c) => !c.fixed).map((c) => (
              <label key={c.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-white/10">
                <input type="checkbox" checked={shown.has(c.id)} onChange={() => setShown((s) => { const n = new Set(s); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); return n; })} />
                {c.label}
              </label>
            ))}
          </div>
        </Popover>
      </div>
      {showFilters && filters.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {filters.map((f) => (
            <select key={f.id} className={cn('field !w-auto !rounded-full !py-1.5 text-[13px]', chosen[f.id] && '!border-white/60')} aria-label={f.label}
              value={chosen[f.id] || ''} onChange={(e) => { setChosen((c) => ({ ...c, [f.id]: e.target.value })); reset(); }}>
              <option value="">{f.label}: any</option>
              {f.options.map((o) => <option key={o.value} value={o.value}>{f.label}: {o.label}</option>)}
            </select>
          ))}
          {activeFilters > 0 && <button type="button" onClick={() => { setChosen({}); reset(); }} className="rounded-full px-3 h-8 text-[13px] font-semibold hover:bg-white/10">Clear all</button>}
        </div>
      )}

      {picked.length > 0 && bulk && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl chip px-3 py-2 text-[13px]">
          <span className="font-semibold">{picked.length} selected</span>
          {bulk(picked, () => setSelected(new Set()))}
          <button type="button" onClick={() => setSelected(new Set())} className="ml-auto rounded-full px-3 h-8 font-semibold hover:bg-white/10">Deselect</button>
        </div>
      )}

      {/* Phones (§40): each row a card, its name and then the next shown columns. */}
      <ul className="mt-3 space-y-2 md:hidden" aria-label={noun}>
        {pageRows.map((r) => (
          <li key={r.id} className={cn('rounded-[18px] glass p-3', selected.has(r.id) && 'ring-1 ring-white/40')}>
            <div className="flex items-start gap-2">
              {bulk && (
                <input type="checkbox" className="mt-2.5" aria-label="Select row" checked={selected.has(r.id)}
                  onChange={() => setSelected((sel) => { const n = new Set(sel); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n; })} />
              )}
              <div className="min-w-0 flex-1 font-semibold [&_a]:min-w-0">{visible[0]?.render(r)}</div>
              {peek && (
                <button type="button" onClick={() => setPeekId(r.id)} aria-label="Preview" title="Preview"
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-full chip"><PanelRight className="h-3.5 w-3.5" aria-hidden="true" /></button>
              )}
            </div>
            {visible.length > 1 && (
              <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2 text-[13px]">
                {visible.slice(1, 5).map((c) => (
                  <div key={c.id} className="min-w-0">
                    <dt className="text-[11px] uppercase tracking-wide dimmer">{c.label}</dt>
                    <dd className="mt-0.5 min-w-0 truncate">{c.render(r)}</dd>
                  </div>
                ))}
              </dl>
            )}
          </li>
        ))}
        {!pageRows.length && <li className="rounded-[18px] glass p-6 text-center dimmer">{rows.length ? `No ${noun} match.` : empty || `No ${noun} yet.`}</li>}
      </ul>
      <div className="mt-3 hidden overflow-x-auto scroll-thin rounded-[22px] glass md:block">
        <table className="w-full text-[13.5px]" style={{ minWidth: Math.max(640, visible.length * 150) }}>
          <thead>
            <tr className="text-left text-[12px] dimmer">
              {bulk && (
                <th className="w-10 p-3">
                  <input type="checkbox" aria-label="Select all on this page" checked={allOnPage}
                    onChange={() => setSelected((s) => { const n = new Set(s); pageRows.forEach((r) => (allOnPage ? n.delete(r.id) : n.add(r.id))); return n; })} />
                </th>
              )}
              {visible.map((c) => (
                <th key={c.id} className="p-3 font-semibold whitespace-nowrap" style={c.width ? { width: c.width } : undefined}
                  aria-sort={sort.id === c.id ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                  {c.get ? (
                    <button type="button" onClick={() => toggleSort(c.id)} className="inline-flex items-center gap-1 uppercase tracking-wide hover:text-white">
                      {c.label}{sort.id === c.id && (sort.dir === 'asc' ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" />)}
                    </button>
                  ) : <span className="uppercase tracking-wide">{c.label}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody ref={tbody}>
            {pageRows.map((r) => (
              <tr key={r.id} className={cn('group border-t rowline hover:bg-white/5', (selected.has(r.id) || peekId === r.id) && 'bg-white/10', pageRows[cursor]?.id === r.id && 'shadow-[inset_3px_0_0_var(--accent)] bg-white/[.07]')}>
                {bulk && (
                  <td className="p-3">
                    <input type="checkbox" aria-label="Select row" checked={selected.has(r.id)}
                      onChange={() => setSelected((s) => { const n = new Set(s); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n; })} />
                  </td>
                )}
                {visible.map((c, i) => (
                  <td key={c.id} className={cn('p-3 align-middle', i === 0 && 'font-semibold')}>
                    {i === 0 && peek ? (
                      <div className="flex items-center justify-between gap-2">
                        {c.render(r)}
                        <button type="button" onClick={() => setPeekId(r.id)} aria-label={`Preview ${c.text ? c.text(r) : c.get?.(r) || ''}`.trim()} title="Preview"
                          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full chip px-2.5 text-[12px] font-semibold md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100">
                          <PanelRight className="h-3.5 w-3.5" aria-hidden="true" /><span className="max-md:sr-only">Preview</span>
                        </button>
                      </div>
                    ) : c.render(r)}
                  </td>
                ))}
              </tr>
            ))}
            {!pageRows.length && (
              <tr><td colSpan={visible.length + (bulk ? 1 : 0)} className="p-8 text-center dimmer">{rows.length ? `No ${noun} match.` : empty || `No ${noun} yet.`}</td></tr>
            )}
          </tbody>
        </table>
      </div>
      {peek && <Peek kind={peek} id={peekId} ids={peekIds} onMove={(id) => { setPeekId(id); setPage(Math.floor(peekIds.indexOf(id) / PAGE)); }} onClose={() => setPeekId('')} />}
      <div className="mt-3 flex items-center justify-between gap-2 text-[13px] dim">
        <span className="tnum">{list.length} {noun}</span>
        {pages > 1 && (
          <span className="flex items-center gap-1">
            <button type="button" disabled={at === 0} onClick={() => setPage(at - 1)} aria-label="Previous page" className="grid h-8 w-8 place-items-center rounded-full hover:bg-white/10 disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button>
            <span className="tnum">{at + 1} / {pages}</span>
            <button type="button" disabled={at >= pages - 1} onClick={() => setPage(at + 1)} aria-label="Next page" className="grid h-8 w-8 place-items-center rounded-full hover:bg-white/10 disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button>
          </span>
        )}
      </div>
    </div>
  );
}
