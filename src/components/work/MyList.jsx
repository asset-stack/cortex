import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, GripVertical, ListChecks, Plus, X } from 'lucide-react';
import { useStore } from '@/data/store';
import { LIST_MAX, listOf } from '@/lib/myList';
import { cn } from '@/lib/cn';

// Dragging a line (desktop): its id under this type only, so a board's task drag never lands here, nor this one there.
const LINE_DRAG = 'application/x-cortex-line';

const arrow = 'grid h-7 w-7 shrink-0 place-items-center rounded-full dimmer hover:bg-white/10 hover:text-white disabled:pointer-events-none disabled:opacity-25';

/** One line: tick it, click its text to change it (Enter or leaving saves, Escape cancels, saving it empty deletes it),
 *  move it up or down (the arrows; dragging its grip on a computer), or delete it. */
function Line({ item, first, last, onGone, onMove, drag }) {
  const { actions } = useStore();
  const [draft, setDraft] = useState(null); // the text being edited, or null
  const input = useRef(null);
  const text = item.text.trim() || 'Untitled';
  useEffect(() => { if (draft !== null) input.current?.focus(); }, [draft !== null]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = () => {
    if (draft === null) return;
    const next = draft.trim();
    setDraft(null);
    if (!next) { actions.removeListItem(item.id); onGone(item.id); return; }
    if (next !== item.text) actions.updateListItem(item.id, { text: next });
  };
  const marker = drag.over?.id === item.id ? (drag.over.place === 'before' ? 'shadow-[inset_0_2px_0_#5fd4ff]' : 'shadow-[inset_0_-2px_0_#5fd4ff]') : '';
  return (
    <li data-line={item.id} {...drag.target(item.id)}
      className={cn('group flex items-start gap-3 border-t rowline px-5 py-2.5', marker, drag.id === item.id && 'opacity-40')}>
      {/* The grip only drags (a computer); the arrows do the same from the keyboard and on a phone. */}
      <span {...drag.handle(item.id)} aria-hidden="true" title="Drag to move"
        className="-ml-3 mt-[3px] hidden h-5 w-4 shrink-0 cursor-grab place-items-center dimmer hover:text-white active:cursor-grabbing sm:grid">
        <GripVertical className="h-4 w-4" />
      </span>
      <input type="checkbox" checked={Boolean(item.done)} onChange={() => actions.updateListItem(item.id, { done: !item.done })}
        aria-label={`Mark ${text} done`} className="mt-[5px] h-4 w-4 shrink-0 accent-[#5fd4ff]" />
      {draft !== null ? (
        <input ref={input} value={draft} maxLength={LIST_MAX} aria-label="Change line" className="field !py-1 min-w-0 flex-1"
          onChange={(e) => setDraft(e.target.value)} onBlur={save}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); save(); }
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setDraft(null); }
          }} />
      ) : (
        <button type="button" onClick={() => setDraft(item.text)} aria-label={`Edit ${text}`}
          className={cn('min-w-0 flex-1 break-words text-left font-semibold hover:underline', item.done && 'line-through opacity-60')}>{text}</button>
      )}
      <span className="flex shrink-0">
        <button type="button" data-dir="up" disabled={first} onClick={() => onMove(item.id, 'up')} aria-label={`Move ${text} up`} title="Move up" className={arrow}>
          <ChevronUp className="h-4 w-4" aria-hidden="true" />
        </button>
        <button type="button" data-dir="down" disabled={last} onClick={() => onMove(item.id, 'down')} aria-label={`Move ${text} down`} title="Move down" className={arrow}>
          <ChevronDown className="h-4 w-4" aria-hidden="true" />
        </button>
      </span>
      <button type="button" onClick={() => { actions.removeListItem(item.id); onGone(item.id); }} aria-label={`Delete ${text}`} title="Delete"
        className="grid h-7 w-7 shrink-0 place-items-center rounded-full dimmer hover:bg-white/10 hover:text-white">
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </li>
  );
}

/**
 * My list (0017, docs/PHASE2.md §27): the signed-in person's own lines at the top of their Dashboard, not linked to any
 * task, day or deal. Add one (Enter, then type the next), tick, edit in place, move up or down (arrows, or drag on a
 * computer), delete. Private: only on your own Dashboard, and hidden until 0017 has run (useStore().missing).
 */
export default function MyList() {
  const { state, actions, missing = [] } = useStore();
  const [text, setText] = useState('');
  const [dragId, setDragId] = useState(null); // the line being dragged
  const [over, setOver] = useState(null); // { id, place: 'before' | 'after' }: where it would land
  const list = useRef(null);
  const add = useRef(null);
  const lines = listOf(state, state.me);
  if (missing.includes('my_list')) return null;
  const ids = lines.map((x) => x.id);
  // A deleted line's focus goes to the next one (else the one before, else the add box), never to the page.
  const onGone = (id) => {
    const k = ids.indexOf(id);
    const nextId = ids[k + 1] || ids[k - 1];
    requestAnimationFrame(() => {
      const next = nextId && list.current?.querySelector(`[data-line="${CSS.escape(nextId)}"] button`);
      (next || add.current)?.focus();
    });
  };
  // Up: before the line above it. Down: before the line two below (the end, from the one before last). Focus stays on
  // the arrow pressed, or its pair once the line reaches an end (a disabled button can't keep it).
  const onMove = (id, dir) => {
    const k = ids.indexOf(id);
    const beforeId = dir === 'up' ? ids[k - 1] : (ids[k + 2] ?? null);
    if ((dir === 'up' && k <= 0) || (dir === 'down' && k >= ids.length - 1)) return;
    actions.moveListItem(id, beforeId);
    requestAnimationFrame(() => {
      const line = list.current?.querySelector(`[data-line="${CSS.escape(id)}"]`);
      const same = line?.querySelector(`button[data-dir="${dir}"]`);
      (same && !same.disabled ? same : line?.querySelector(`button[data-dir="${dir === 'up' ? 'down' : 'up'}"]`))?.focus();
    });
  };
  const ours = (e) => Boolean(dragId) && Array.from(e.dataTransfer?.types || []).includes(LINE_DRAG);
  const clear = () => { setDragId(null); setOver(null); };
  const drag = {
    id: dragId,
    over,
    handle: (id) => ({
      draggable: true,
      onDragStart: (e) => {
        e.dataTransfer.setData(LINE_DRAG, id);
        e.dataTransfer.effectAllowed = 'move';
        const line = e.currentTarget.closest('li');
        if (line) e.dataTransfer.setDragImage(line, 16, 16);
        setDragId(id);
      },
      onDragEnd: clear,
    }),
    target: (id) => ({
      onDragOver: (e) => {
        if (!ours(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const r = e.currentTarget.getBoundingClientRect();
        const place = e.clientY < r.top + r.height / 2 ? 'before' : 'after';
        setOver((o) => (o?.id === id && o.place === place ? o : { id, place }));
      },
      onDrop: (e) => {
        if (!ours(e)) return;
        e.preventDefault();
        const moving = dragId;
        const place = over?.id === id ? over.place : 'before';
        clear();
        const beforeId = place === 'before' ? id : (ids[ids.indexOf(id) + 1] ?? null);
        if (moving && moving !== beforeId) actions.moveListItem(moving, beforeId);
      },
    }),
  };
  const submit = (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    if (actions.addListItem(text) !== false) setText('');
  };
  return (
    <section aria-label="My list" className="glass glass-rim rounded-[24px]">
      <h2 className="flex items-center gap-2 px-5 pb-3 pt-4 font-extrabold text-[16px]">
        <ListChecks className="h-4 w-4" aria-hidden="true" />My list
        <span className="text-[12px] font-semibold dimmer tnum">{lines.filter((x) => !x.done).length}</span>
      </h2>
      {lines.length > 0 && (
        <ul ref={list} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(null); }}>
          {lines.map((x, n) => (
            <Line key={x.id} item={x} first={n === 0} last={n === lines.length - 1} onGone={onGone} onMove={onMove} drag={drag} />
          ))}
        </ul>
      )}
      <form onSubmit={submit} className="flex items-center gap-2 border-t rowline px-5 py-3">
        <input ref={add} value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a line" aria-label="Add a line"
          maxLength={LIST_MAX} className="field min-w-0 flex-1" />
        <button type="submit" aria-label="Add line" title="Add" className="grid h-10 w-10 shrink-0 place-items-center rounded-full chip"><Plus className="h-4 w-4" /></button>
      </form>
    </section>
  );
}
