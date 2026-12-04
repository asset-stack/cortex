// The ⌘K bar (docs/PHASE2.md §32): search everything the viewer can see (pages, boards, tasks, companies, contacts,
// deals) and add a task in plain words (src/lib/quickAdd.js). Opens with ⌘K / Ctrl+K, "/" or "c"; "g" then a letter goes
// to a page; "?" lists the keys. Empty, it lists the records you opened last (§39; kept on this device since §47).
// Everything it does goes through the store's own actions and rules.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight, Briefcase, Building, CheckSquare, Contact, CornerDownLeft, FileText, LayoutGrid, Plus, Search,
} from 'lucide-react';
import { readPref, useStore, writePref } from '@/data/store';
import { useAccess } from '@/lib/access';
import { boardHref, boardTitle, personalBoard } from '@/lib/boards';
import { dueKey } from '@/lib/work';
import { parseQuickAdd } from '@/lib/quickAdd';
import { allContacts, canViewCompany, findCompany } from '@/lib/companies';
import { dealStage } from '@/data/boards';
import { localYmd, shortDate } from '@/lib/format';
import { cn } from '@/lib/cn';

// "g" then a letter (and the ⌘K bar's Go to list).
const PAGES = [
  { key: 'd', label: 'Dashboard', href: '#/dashboard' },
  { key: 'k', label: 'Calendar', href: '#/calendar' },
  { key: 't', label: 'Team', href: '#/team' },
  { key: 'c', label: 'Contacts', href: '#/contacts', crm: true },
  { key: 'o', label: 'Companies', href: '#/companies', crm: true },
  { key: 'p', label: 'Pipeline', href: '#/pipeline', module: 'pipeline' },
  { key: 'l', label: 'Clients', href: '#/clients', module: 'clients' },
  { key: 'e', label: 'Outreach', href: '#/outreach', module: 'outreach' },
  { key: 's', label: 'Settings', href: '#/settings', admin: true },
];
const typing = (el) => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
const LIMIT = 6;

// Records opened last on this device, newest first: [{ kind, id }] (records since deleted or hidden are skipped).
const RECORD = /^#\/(contacts|companies|pipeline)\/([^/?]+)/;
let RECENT = (() => {
  const kept = readPref('recent', []);
  return Array.isArray(kept) ? kept.filter((x) => x && typeof x.kind === 'string' && typeof x.id === 'string').slice(0, 8) : [];
})();
const noteRecent = () => {
  const m = RECORD.exec(window.location.hash);
  if (!m) return;
  const id = decodeURIComponent(m[2]);
  RECENT = [{ kind: m[1], id }, ...RECENT.filter((x) => !(x.kind === m[1] && x.id === id))].slice(0, 8);
  writePref('recent', RECENT);
};

/** Opens the ⌘K bar from anywhere (the sidebar's Search button). */
export const openCommandBar = () => window.dispatchEvent(new CustomEvent('cortex:command'));

export default function CommandBar() {
  const { state, actions } = useStore();
  const access = useAccess();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const [done, setDone] = useState('');
  const input = useRef(null);
  const back = useRef(null);
  const pages = PAGES.filter((p) => (p.admin ? access.isAdmin : p.crm ? access.canView('pipeline') || access.canView('clients') : !p.module || access.canView(p.module)));

  // Keys: ⌘K / Ctrl+K anywhere; "/", "c", "?" and "g"+letter when not typing.
  useEffect(() => {
    let g = 0;
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen((o) => !o); return; }
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target) || document.querySelector('[aria-modal="true"]')) return;
      if (g && Date.now() - g < 1200) {
        g = 0;
        const page = pages.find((p) => p.key === e.key.toLowerCase());
        if (page) { e.preventDefault(); window.location.hash = page.href.slice(1); }
        return;
      }
      if (e.key === 'g') { g = Date.now(); return; }
      if (e.key === '/' || e.key === 'c' || e.key === '?') { e.preventDefault(); setQ(e.key === '?' ? '?' : ''); setOpen(true); }
    };
    const onOpen = () => { setQ(''); setOpen(true); };
    noteRecent();
    window.addEventListener('hashchange', noteRecent);
    window.addEventListener('keydown', onKey);
    window.addEventListener('cortex:command', onOpen);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('cortex:command', onOpen); window.removeEventListener('hashchange', noteRecent); };
  }, [pages]);

  useEffect(() => {
    if (!open) return undefined;
    back.current = document.activeElement;
    setAt(0);
    setDone('');
    const t = setTimeout(() => input.current?.focus(), 0);
    return () => { clearTimeout(t); back.current?.focus?.(); };
  }, [open]);

  // Where a typed task goes: the #board named, else the typist's own page, else the first Projects board they edit.
  const targets = useMemo(() => (state.boards || []).filter((b) => access.canEditBoard(b)), [state.boards, access]);
  const today = localYmd();
  const draft = useMemo(() => parseQuickAdd(q, {
    users: state.users.filter((u) => u.active !== false), boards: targets.map((b) => ({ id: b.id, name: boardTitle(state, b) })), me: state.me, today,
  }), [q, state, targets, today]);
  const home = targets.find((b) => b.id === draft.board) || personalBoard(state, state.me) || targets.find((b) => b.module === 'projects') || targets[0];

  const results = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (q.trim() === '?') return [];
    if (!words.length) return recents(); // eslint-disable-line no-use-before-define
    const hit = (...texts) => { const t = texts.join(' ').toLowerCase(); return words.every((w) => t.includes(w)); };
    const out = [];
    pages.filter((p) => hit(p.label)).forEach((p) => out.push({ kind: 'Go to', icon: ArrowRight, label: p.label, href: p.href }));
    (state.boards || []).filter((b) => access.canViewBoard(b) && hit(boardTitle(state, b))).slice(0, LIMIT)
      .forEach((b) => out.push({ kind: 'Boards', icon: LayoutGrid, label: boardTitle(state, b), href: boardHref(b) }));
    const tasks = [];
    (state.boards || []).filter((b) => access.canViewBoard(b)).forEach((b) => b.groups.forEach((g) => g.items.forEach((it) => {
      if (tasks.length < 40 && hit(it.name)) tasks.push({ it, b });
    })));
    tasks.sort((x, y) => Number(x.it.done) - Number(y.it.done)).slice(0, LIMIT).forEach(({ it, b }) => out.push({
      kind: 'Tasks', icon: CheckSquare, label: it.name || 'Untitled task', sub: `${boardTitle(state, b)}${it.done ? ' · Done' : ''}`, href: boardHref(b, it.id),
    }));
    (state.clients || []).filter((c) => canViewCompany(state, c) && hit(c.name, c.domain)).slice(0, LIMIT)
      .forEach((c) => out.push({ kind: 'Companies', icon: Building, label: c.name, sub: c.domain, href: `#/companies/${encodeURIComponent(c.id)}` }));
    allContacts(state).filter((x) => hit(x.name, x.email)).slice(0, LIMIT)
      .forEach((x) => out.push({ kind: 'Contacts', icon: Contact, label: x.name || x.email, sub: [x.email, findCompany(state, x.companyId)?.name].filter(Boolean).join(' · '), href: `#/contacts/${encodeURIComponent(x.id)}` }));
    if (access.canView('pipeline')) {
      (state.deals || []).filter((d) => hit(d.name)).slice(0, LIMIT)
        .forEach((d) => out.push({ kind: 'Deals', icon: Briefcase, label: d.name, sub: dealStage(d), href: `#/pipeline/${encodeURIComponent(d.id)}` }));
    }
    if (access.canView('clients')) {
      (state.clients || []).flatMap((c) => (c.invoices || []).map((inv) => ({ c, inv }))).filter(({ c, inv }) => hit(inv.number || '', c.name)).slice(0, 3)
        .forEach(({ c, inv }) => out.push({ kind: 'Invoices', icon: FileText, label: `${inv.number || 'Invoice'} · ${c.name}`, sub: inv.status, href: `#/companies/${encodeURIComponent(c.id)}` }));
    }
    return out;
  }, [q, state, access, pages, open]); // eslint-disable-line react-hooks/exhaustive-deps

  // The records opened last that still exist and the viewer still sees.
  function recents() {
    if (!open) return [];
    const contacts = allContacts(state);
    return RECENT.map(({ kind, id }) => {
      if (kind === 'companies') {
        const c = findCompany(state, id);
        return c && canViewCompany(state, c) && { kind: 'Recent', icon: Building, label: c.name, sub: 'Company', href: `#/companies/${encodeURIComponent(id)}` };
      }
      if (kind === 'contacts') {
        const x = contacts.find((v) => v.id === id);
        return x && { kind: 'Recent', icon: Contact, label: x.name || x.email, sub: ['Contact', findCompany(state, x.companyId)?.name].filter(Boolean).join(' · '), href: `#/contacts/${encodeURIComponent(id)}` };
      }
      const d = access.canView('pipeline') && (state.deals || []).find((v) => v.id === id);
      return d && { kind: 'Recent', icon: Briefcase, label: d.name, sub: `Deal · ${dealStage(d)}`, href: `#/pipeline/${encodeURIComponent(id)}` };
    }).filter(Boolean).slice(0, 5);
  }

  // A new task comes first when nothing matches or the text reads as a task (a date, priority, @owner or #board);
  // otherwise it comes after the matches, so Enter opens the first match.
  const canCreate = Boolean(home && draft.name);
  const taskLike = Boolean(draft.due || draft.priority || draft.owner || draft.board);
  const create = canCreate ? [{ kind: 'create' }] : [];
  const items = taskLike || !results.length ? [...create, ...results] : [...results, ...create];
  const pick = (r) => {
    if (!r) return;
    if (r.kind === 'create') {
      const values = { people: [draft.owner || state.me], ...(draft.priority ? { priority: draft.priority } : {}), ...(draft.due ? { [dueKey(home)]: draft.due } : {}) };
      const id = actions.addItem(home.id, home.groups[0]?.id, draft.name, values);
      if (id) { setDone(`Added to ${boardTitle(state, home)}`); setQ(''); setAt(0); }
      return;
    }
    window.location.hash = r.href.slice(1);
    setOpen(false);
  };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false); }
    if (e.key === 'ArrowDown') { e.preventDefault(); setAt((n) => Math.min(n + 1, items.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setAt((n) => Math.max(n - 1, 0)); }
    if (e.key === 'Enter') { e.preventDefault(); pick(items[at]); }
  };
  if (!open) return null;
  const owner = state.users.find((u) => u.id === (draft.owner || state.me));
  let lastKind = '';
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Search and quick add" className="fixed inset-0 z-[80] flex items-start justify-center p-4 pt-[12vh]">
      <div className="absolute inset-0 bg-black/50" aria-hidden="true" onClick={() => setOpen(false)} />
      <div className="surface-pop relative w-full max-w-[640px] overflow-hidden rounded-[20px]">
        <div className="flex items-center gap-3 border-b border-white/10 px-4">
          <Search className="h-4 w-4 shrink-0 dim" aria-hidden="true" />
          <input ref={input} value={q} onChange={(e) => { setQ(e.target.value); setAt(0); setDone(''); }} onKeyDown={onKey}
            placeholder="Search, or type a task: Call Stu tomorrow !high @Josh #board" aria-label="Search or add a task"
            role="combobox" aria-expanded={items.length > 0} aria-controls="cmd-list" aria-activedescendant={items.length ? `cmd-${at}` : undefined}
            className="h-14 flex-1 bg-transparent text-[15px] !outline-none placeholder:text-white/40" />
          <kbd className="kbd">esc</kbd>
        </div>
        <ul id="cmd-list" role="listbox" className="max-h-[56vh] overflow-y-auto scroll-thin p-2">
          {done && <li className="px-3 py-2 text-[13px] text-emerald-300" role="status">{done}. Type another, or Esc to close.</li>}
          {items.map((r, i) => {
            const heading = r.kind === 'create' ? (i > 0 ? 'Add' : '') : r.kind !== lastKind ? r.kind : '';
            lastKind = r.kind === 'create' ? lastKind : r.kind;
            return (
              <li key={i} role="presentation">
                {heading && <div className="px-3 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wider dimmer">{heading}</div>}
                <button type="button" id={`cmd-${i}`} role="option" aria-selected={i === at} onMouseMove={() => setAt(i)} onClick={() => pick(r)}
                  className={cn('flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left', i === at && 'bg-white/10')}>
                  {r.kind === 'create' ? (
                    <>
                      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[var(--accent)]"><Plus className="h-4 w-4" aria-hidden="true" /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold">New task: {draft.name}</span>
                        <span className="mt-0.5 flex flex-wrap gap-1.5 text-[12px] dim">
                          <span className="chip-xs">{boardTitle(state, home)}</span>
                          <span className="chip-xs">{owner?.name || 'Me'}</span>
                          {draft.due && <span className="chip-xs">Due {shortDate(draft.due)}</span>}
                          {draft.priority && <span className="chip-xs">{draft.priority}</span>}
                        </span>
                      </span>
                    </>
                  ) : (
                    <>
                      <r.icon className="h-4 w-4 shrink-0 dim" aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{r.label}</span>
                        {r.sub && <span className="block truncate text-[12px] dimmer">{r.sub}</span>}
                      </span>
                    </>
                  )}
                  {i === at && <CornerDownLeft className="h-3.5 w-3.5 shrink-0 dimmer" aria-hidden="true" />}
                </button>
              </li>
            );
          })}
          {!q.trim() && items.length > 0 && !done && (
            <li className="px-3 pb-1 pt-2 text-[12px] dimmer">Type to search, or ? for keys.</li>
          )}
          {!items.length && !done && (
            <li className="grid gap-1.5 px-3 py-3 text-[13px] dim">
              <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider dimmer">Keys</div>
              {[['⌘K or /', 'Open this bar'], ['c', 'New task'], ...pages.map((p) => [`g ${p.key}`, p.label]), ['↑ ↓ Enter', 'Choose'], ['j k', 'Move in a list'], ['Enter', 'Open the row'], ['Space', 'Preview the row'], ['x', 'Select the row']].map(([k, l]) => (
                <div key={k} className="flex items-center justify-between gap-3"><span>{l}</span><kbd className="kbd">{k}</kbd></div>
              ))}
              <div className="mt-2 text-[12px] dimmer">A task: words, then a date (tomorrow, fri, 15 Dec, in 3 days), !urgent / !high / !medium / !low, @name and #board.</div>
            </li>
          )}
        </ul>
      </div>
    </div>,
    document.body,
  );
}

