import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Check, ChevronDown, GripVertical, MessageCircle, MoreHorizontal, Pencil, Plus, Repeat, Trash2 } from 'lucide-react';
import { useStore } from '@/data/store';
import { DEPARTMENTS, MODULE_LABELS, departmentOf, findBoard, keyMovePlace, usedColumns } from '@/lib/boards';
import { alsoOf, isWaiting, taggable } from '@/lib/work';
import { itemWord } from '@/data/boards';
import useTaskDrag from './useTaskDrag';
import TagsEditor from './TagsEditor';
import { cleanRepeat, repeatLabel } from '@/lib/repeat';
import { ClientPicker, ConfirmModal, DealPicker, InlineRename, LabelPicker, OwnerPicker, PeoplePicker, Popover } from '@/components/ui';
import { shortDate } from '@/lib/format';
import { cn } from '@/lib/cn';

const ICON = 'grid h-8 w-8 shrink-0 place-items-center rounded-full dimmer hover:bg-white/10 hover:text-white';
// Row actions: on touch widths always shown; from md up on row hover or keyboard focus.
const ROW_ACTION = 'md:opacity-0 md:group-hover/row:opacity-100 md:group-focus-within/row:opacity-100 focus-visible:opacity-100';
const MENU_ITEM = 'flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left hover:bg-white/10 disabled:opacity-40 disabled:hover:bg-transparent';
const taskName = (it) => it.name.trim() || 'Untitled task';
const LINE_ABOVE = 'shadow-[inset_0_2px_0_0_#5fd4ff]';
const LINE_BELOW = 'shadow-[inset_0_-2px_0_0_#5fd4ff]';
const tasksGo = (n) => (n ? `Its ${n} ${n === 1 ? 'task is' : 'tasks are'} deleted too.` : null);

function StatusBar({ items }) {
  const counts = {};
  items.forEach((i) => { counts[i.values.status] = (counts[i.values.status] || 0) + 1; });
  const colors = { 'Not started': '#9aa3b5', 'In progress': '#fdab3d', Stuck: '#e2445c', Done: '#00c875' };
  if (!items.length) return null;
  return (
    <div className="mx-5 mt-2 flex h-1.5 overflow-hidden rounded-full" aria-hidden="true">
      {Object.entries(counts).map(([s, n]) => <div key={s} style={{ flex: n, background: colors[s] || '#666' }} />)}
    </div>
  );
}

// A text column (Work in Progress' Details): typed in place, saved when you leave it or press Enter (Escape undoes).
// One row of a textarea, not an input: an input drops the line breaks typed in the drawer and runs the lines together.
function TextCell({ value, label, readOnly, onSave }) {
  const [v, setV] = useState(value);
  useEffect(() => { setV(value); }, [value]);
  if (readOnly) return <span className="block whitespace-pre-line px-1.5 py-1.5 dim">{value || '—'}</span>;
  const save = () => { if (v.trim() !== value) onSave(v.trim()); };
  return (
    <textarea value={v} aria-label={label} placeholder="—" rows={1} wrap="off" onChange={(e) => setV(e.target.value)} onBlur={save}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); }
        if (e.key === 'Escape') { e.preventDefault(); setV(value); }
      }}
      className="block w-full resize-none overflow-hidden rounded-lg bg-transparent px-1.5 py-1.5 outline-none hover:bg-white/5 focus:bg-white/10" />
  );
}

function AddRow({ onAdd, colSpan, word = 'task' }) {
  const [v, setV] = useState('');
  return (
    <tr className="border-t rowline">
      <td className="p-3 text-center dimmer"><Plus className="h-4 w-4 inline" /></td>
      <td colSpan={colSpan} className="p-1.5">
        <form onSubmit={(e) => { e.preventDefault(); if (v.trim()) { onAdd(v.trim()); setV(''); } }}>
          <input value={v} onChange={(e) => setV(e.target.value)} placeholder={`Add ${word}`} aria-label={`Add ${word}`}
            className="w-full rounded-lg bg-transparent px-1.5 py-1.5 outline-none focus:bg-white/10" />
        </form>
      </td>
    </tr>
  );
}

/** Group name (collapse toggle) and, for editors, its options: rename, move up/down, delete. */
function GroupHead({ group, count, first, last, collapsed, renaming, readOnly, toggleRef, onToggle, onStartRename, onRename, onRenamed, onMove, onDelete }) {
  const [anchor, setAnchor] = useState(null);
  const [open, setOpen] = useState(false);
  if (renaming) {
    return (
      <div className="flex max-w-full items-center gap-2" style={{ color: group.color }}>
        <ChevronDown className={cn('h-5 w-5 shrink-0', collapsed && '-rotate-90')} aria-hidden="true" />
        <InlineRename value={group.name} label="Group name" onSave={onRename} onDone={onRenamed}
          className="!w-72 max-w-full !py-1 !px-2.5 text-[17px] font-extrabold" />
      </div>
    );
  }
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <button ref={toggleRef} type="button" className="flex min-w-0 items-center gap-2 text-[17px] font-extrabold" style={{ color: group.color }}
        onClick={onToggle} aria-expanded={!collapsed}>
        <ChevronDown className={cn('h-5 w-5 shrink-0 transition-transform', collapsed && '-rotate-90')} />
        <span className="truncate">{group.name}</span><span className="text-[12px] font-semibold dimmer">{count}</span>
      </button>
      {!readOnly && (
        <>
          <button ref={setAnchor} type="button" onClick={() => setOpen((o) => !o)} aria-label={`Options for ${group.name}`} title="Group options"
            aria-haspopup="true" aria-expanded={open} className={ICON}>
            <MoreHorizontal className="h-4 w-4" />
          </button>
          <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} width={180} align="left">
            <div className="flex flex-col">
              <button type="button" className={MENU_ITEM} onClick={() => { setOpen(false); onStartRename(); }}>
                <Pencil className="h-4 w-4 dim" aria-hidden="true" />Rename
              </button>
              <button type="button" className={MENU_ITEM} disabled={first} onClick={() => { setOpen(false); onMove(-1); }}>
                <ArrowUp className="h-4 w-4 dim" aria-hidden="true" />Move up
              </button>
              <button type="button" className={MENU_ITEM} disabled={last} onClick={() => { setOpen(false); onMove(1); }}>
                <ArrowDown className="h-4 w-4 dim" aria-hidden="true" />Move down
              </button>
              {/* Focus the options button first, so the confirm dialog hands focus back to it on Cancel. */}
              <button type="button" className={MENU_ITEM} onClick={() => { anchor?.focus(); setOpen(false); onDelete(); }}>
                <Trash2 className="h-4 w-4 dim" aria-hidden="true" />Delete group
              </button>
            </div>
          </Popover>
        </>
      )}
    </div>
  );
}

/**
 * The board's groups as tables. Editors drag a task by its handle (desktop) up or down its group or into another group
 * of this board: onto a row (its upper half: before it; lower half: after it), the column headings (the group's top),
 * or the rest of the group, or a collapsed group's heading (the group's end). `groups` may be filtered by search or the filters: a drop
 * is placed against the board's full order (actions.placeItem: before a given task).
 * `view`: someone's tasks shown elsewhere (src/components/work/PersonTasks.jsx): the same rows and cells, but nothing that
 * belongs to the board itself (group options, Add task, Add group, rename / delete, dragging); `rowAction(item)` fills
 * the last cell instead (Do today).
 */
const ASK_FOR = 4000; // how long the second click is waited for

/**
 * A task's done box. Ticking takes two clicks: the first turns it into an amber "click again" check, the second marks
 * the task Done (on the Team and Dashboard tables it then leaves the list). It settles back after a few seconds, on
 * Escape or when focus moves away. Unticking (Done → Not started) takes one.
 */
function DoneBox({ name, done, readOnly, onChange }) {
  const [asking, setAsking] = useState(false);
  const box = useRef(null);
  const again = useRef(null);
  const back = useRef(false); // focus the box again once the question goes (it had the focus)
  const settle = (refocus) => { back.current = refocus; setAsking(false); };
  useEffect(() => {
    if (!asking) {
      if (back.current) { back.current = false; box.current?.focus({ preventScroll: true }); }
      return undefined;
    }
    again.current?.focus();
    const timer = window.setTimeout(() => settle(document.activeElement === again.current), ASK_FOR);
    return () => window.clearTimeout(timer);
  }, [asking]);
  if (asking) {
    return (
      <button ref={again} type="button" aria-label={`Click again to mark ${name} done`} title="Click again to mark done"
        onClick={() => { settle(true); onChange(true); }}
        onMouseDown={(e) => e.preventDefault()} // Safari and iOS clear focus on press: that would blur it before the click
        onBlur={() => setAsking(false)}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); settle(true); } }}
        className="relative inline-grid h-6 w-6 place-items-center rounded-full bg-amber-300 align-middle text-slate-900 ring-2 ring-amber-200/60">
        <Check className="h-4 w-4" strokeWidth={3} aria-hidden="true" />
      </button>
    );
  }
  return (
    <input ref={box} type="checkbox" checked={done} aria-label={`Mark ${name} done`} disabled={readOnly}
      onChange={() => { if (done) onChange(false); else setAsking(true); }}
      className="h-4 w-4 accent-[#5fd4ff] disabled:opacity-60" />
  );
}

export default function TableView({ boardId, schema, groups, onOpen, onAdd, readOnly = false, view = false, rowAction, onKeyMove }) {
  const { state, actions } = useStore();
  const board = findBoard(state, boardId);
  const all = board?.groups || []; // `groups` may be filtered; counts and ends come from the board
  const [collapsed, setCollapsed] = useState({});
  const [renaming, setRenaming] = useState(null); // 'g:<group id>' | 't:<task id>'
  const [confirm, setConfirm] = useState(null); // { title, body, run }
  // After Enter/Escape in a rename, focus goes back to the group toggle / task name it replaced.
  const focusable = useRef({});
  const [refocus, setRefocus] = useState(null);
  useEffect(() => {
    if (!refocus) return;
    focusable.current[refocus]?.focus();
    setRefocus(null);
  }, [refocus]);
  const keep = (key) => (el) => { if (el) focusable.current[key] = el; else delete focusable.current[key]; };
  const renamed = (key) => (byKey) => { setRenaming(null); if (byKey) setRefocus(key); };

  // Dragging (src/components/board/useTaskDrag.js): onto a row, the column headings (the group's top) or the rest of the
  // group (its end), placed against the board's full order.
  const dnd = useTaskDrag({ boardId, groups: all, readOnly: readOnly || view });
  const structure = !readOnly && !view; // the board's own controls
  const actionsCell = view ? Boolean(rowAction) : !readOnly;
  const { drag, over } = dnd;
  // Alt+↑ / Alt+↓ on a task's name moves it (§54), when the table shows the board's own order (not sorted), and keeps
  // the focus on it.
  const inOrder = groups.every((g) => {
    const full = all.find((x) => x.id === g.id)?.items || [];
    const at = g.items.map((i) => full.indexOf(i));
    return at.every((n, k) => n >= 0 && (k === 0 || n > at[k - 1]));
  });
  // In `view` (someone's own Dashboard), `onKeyMove(item, dir, groupItems)` moves it in their personal order instead (§55).
  const canKeyMove = view ? Boolean(onKeyMove) : structure && inOrder;
  const keyMove = (e, it) => {
    if (!canKeyMove || !e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    if (view) {
      const shown = groups.find((g) => g.items.some((x) => x.id === it.id))?.items || [];
      onKeyMove(it, e.key === 'ArrowUp' ? -1 : 1, shown);
      setRefocus(`t:${it.id}`);
      return;
    }
    const to = keyMovePlace(all, it.id, e.key === 'ArrowUp' ? -1 : 1);
    if (!to) return;
    if (collapsed[to.groupId]) setCollapsed((c) => ({ ...c, [to.groupId]: false }));
    actions.placeItem(boardId, it.id, to.groupId, to.beforeId);
    setRefocus(`t:${it.id}`);
  };
  // The board's columns; a `sparse` one (a Deal link, Events' Location …) only once a task on the board uses it (usedColumns).
  const columns = usedColumns(schema, all.flatMap((g) => g.items), { deals: state.deals || [] });
  // Wide enough for every column at its width (as the headings set them), with the Task column at least ~200px.
  const colWidth = (c) => (c.type === 'text' ? 220 : c.type === 'client' || c.type === 'deal' || c.type === 'tags' ? 176 : 124);
  const minWidth = Math.max(820, 340 + columns.reduce((t, c) => t + colWidth(c), 0));

  const addGroup = () => {
    const id = actions.addGroup(boardId, 'New group');
    if (id) setRenaming(`g:${id}`); // type its name straight away
  };

  return (
    <>
      {groups.map((g, gi) => {
        const at = all.findIndex((x) => x.id === g.id);
        const total = at >= 0 ? all[at].items.length : g.items.length;
        const shown = g.items.map((i) => i.id); // the group's tasks on screen (search and filters may hide some)
        const gKey = `g:${g.id}`;
        // Over a part of the group that takes no drop (its open heading, the gaps, the status bar): no drop line.
        return (
          <section key={g.id} className={view ? (gi ? 'mt-5' : 'mt-3') : 'mt-8'} onDragLeave={dnd.leave} onDragOver={dnd.quiet}>
            {/* A collapsed group takes a drop on its heading (to its end); an open one on its table. */}
            <div {...(collapsed[g.id] ? dnd.end(g.id) : {})} className={cn('rounded-[14px]', collapsed[g.id] && dnd.endHere(g.id) && 'drag-over')}>
            <GroupHead group={g} count={g.items.length} first={at <= 0} last={at < 0 || at === all.length - 1}
              collapsed={collapsed[g.id]} renaming={renaming === gKey} readOnly={!structure} toggleRef={keep(gKey)}
              onToggle={() => setCollapsed((c) => ({ ...c, [g.id]: !c[g.id] }))}
              onStartRename={() => setRenaming(gKey)} onRename={(name) => actions.renameGroup(boardId, g.id, name)}
              onRenamed={renamed(gKey)}
              onMove={(dir) => actions.moveGroup(boardId, g.id, dir)}
              onDelete={() => setConfirm({ title: `Delete ${g.name}?`, body: tasksGo(total), run: () => actions.removeGroup(boardId, g.id) })} />
            </div>
            {!collapsed[g.id] && (
              <>
                <div {...dnd.end(g.id)} className={cn('mt-3 overflow-x-auto scroll-thin rounded-[24px] glass', dnd.endHere(g.id) && 'drag-over')}>
                  <table className="w-full border-collapse text-[13.5px]" style={{ minWidth }}>
                    <thead>
                      <tr {...dnd.top(g.id, shown)} className={cn('text-[12px] dimmer', over?.group === g.id && over.top && LINE_BELOW)}>
                        <th className={cn('w-12 p-3', structure && 'md:w-16')}><span className="sr-only">Done</span></th>
                        <th className="min-w-[200px] p-3 text-left font-medium">{itemWord(schema)}</th>
                        <th className="w-10"><span className="sr-only">Updates</span></th>
                        {columns.map((c) => (
                          <th key={c.key} className={cn('p-3 font-medium', c.type === 'text' ? 'min-w-[220px] text-left' : c.type === 'client' || c.type === 'deal' || c.type === 'tags' ? 'w-[176px]' : 'w-[124px]')}>{c.label}</th>
                        ))}
                        {actionsCell && <th className="w-[80px]"><span className="sr-only">Actions</span></th>}
                      </tr>
                    </thead>
                    <tbody>
                      {g.items.map((it) => {
                        const tKey = `t:${it.id}`;
                        const name = taskName(it);
                        return (
                          <tr key={it.id} {...dnd.row(g.id, shown, it.id)}
                            className={cn('group/row border-t rowline hover:bg-white/5', drag === it.id && 'opacity-50',
                              over?.row === it.id && (over.place === 'before' ? LINE_ABOVE : LINE_BELOW))}>
                            <td className="relative p-3 text-center">
                              {structure && renaming !== tKey && (
                                <span {...dnd.handle(it.id)} aria-hidden="true" title="Drag to move"
                                  className={cn('absolute left-1 top-1/2 hidden -translate-y-1/2 cursor-grab rounded-md p-0.5 dimmer hover:text-white active:cursor-grabbing md:block', ROW_ACTION)}>
                                  <GripVertical className="h-4 w-4" />
                                </span>
                              )}
                              <DoneBox name={it.name} done={it.done} readOnly={readOnly}
                                onChange={(done) => actions.updateItem(boardId, it.id, { done, values: { status: done ? 'Done' : 'Not started' } })} />
                            </td>
                            <td className={renaming === tKey ? 'px-1.5 py-1' : 'p-3'}>
                              {renaming === tKey ? (
                                <InlineRename value={it.name} label="Task name" className="!py-1.5 !px-2 font-semibold"
                                  onSave={(v) => actions.updateItem(boardId, it.id, { name: v })} onDone={renamed(tKey)} />
                              ) : (
                                <>
                                  <button ref={keep(tKey)} type="button" onClick={() => onOpen(it.id)} onKeyDown={(e) => keyMove(e, it)}
                                    aria-keyshortcuts={canKeyMove ? 'Alt+ArrowUp Alt+ArrowDown' : undefined} title={canKeyMove ? 'Alt+↑ / Alt+↓ to move' : undefined}
                                    className={cn('text-left font-semibold hover:underline', it.done && 'line-through opacity-60')}>{name}</button>
                                  {cleanRepeat(it.values.repeat) && (
                                    <Repeat className="ml-1.5 inline h-3.5 w-3.5 align-[-2px] dimmer" aria-label={repeatLabel(it.values.repeat)} role="img" />
                                  )}
                                  {it.subtasks.length > 0 && <span className="ml-2 text-[11.5px] dimmer tnum">{it.subtasks.filter((s) => s.done).length}/{it.subtasks.length}</span>}
                                </>
                              )}
                            </td>
                            <td className="text-center">
                              <button type="button" onClick={() => onOpen(it.id)} aria-label="Open updates" className="relative inline-grid place-items-center dimmer hover:text-white">
                                <MessageCircle className="h-[18px] w-[18px]" />
                                {it.updates.length > 0 && <span className="absolute -right-2 -top-1.5 rounded-full bg-[#2337EE] px-1 text-[10px] font-bold text-white">{it.updates.length}</span>}
                              </button>
                            </td>
                            {columns.map((c) => {
                              const val = it.values[c.key] ?? '';
                              if (c.type === 'owner') {
                                return (
                                  <td key={c.key} className="text-center">
                                    <OwnerPicker value={it.values.people || []} board={board} label={`${c.label} for ${it.name}`} readOnly={readOnly} waiting={isWaiting(it)}
                                      onChange={(v) => actions.updateItem(boardId, it.id, { values: { owner: v } })} />
                                  </td>
                                );
                              }
                              if (c.type === 'people') {
                                return (
                                  <td key={c.key} className="text-center">
                                    <PeoplePicker value={it.values[c.key] || []} label={`${c.label} for ${it.name}`} readOnly={readOnly}
                                      onChange={(v) => actions.updateItem(boardId, it.id, { values: { [c.key]: v } })} />
                                  </td>
                                );
                              }
                              if (c.type === 'also') {
                                return (
                                  <td key={c.key} className="text-center">
                                    <PeoplePicker value={alsoOf(it)} allow={taggable(state, board, it)} label={`${c.label} for ${it.name}`} empty="Nobody"
                                      readOnly={readOnly} onChange={(v) => actions.updateItem(boardId, it.id, { values: { [c.key]: v } })} />
                                  </td>
                                );
                              }
                              if (c.type === 'department') {
                                // The board's own unless set (muted); Clear goes back to it.
                                return (
                                  <td key={c.key} className="px-1.5">
                                    <LabelPicker label={`${c.label} for ${it.name}`} value={departmentOf(board, it)} options={DEPARTMENTS} labels={MODULE_LABELS}
                                      muted={!it.values[c.key]} allowEmpty={Boolean(it.values[c.key])} readOnly={readOnly}
                                      onChange={(v) => actions.updateItem(boardId, it.id, { values: { [c.key]: v } })} />
                                  </td>
                                );
                              }
                              if (c.type === 'tags') {
                                return (
                                  <td key={c.key} className="px-1.5">
                                    <TagsEditor value={it.values[c.key]} label={it.name} readOnly={readOnly} compact
                                      onChange={(v) => actions.updateItem(boardId, it.id, { values: { [c.key]: v } })} />
                                  </td>
                                );
                              }
                              if (c.type === 'client' || c.type === 'deal') {
                                const Picker = c.type === 'client' ? ClientPicker : DealPicker;
                                return (
                                  <td key={c.key} className="px-1.5">
                                    <Picker value={val} label={`${c.label} for ${it.name}`} readOnly={readOnly} className="w-full text-[13px]"
                                      onChange={(v) => actions.updateItem(boardId, it.id, { values: { [c.key]: v } })} />
                                  </td>
                                );
                              }
                              if (c.type === 'text') {
                                return (
                                  <td key={c.key} className="px-1.5">
                                    <TextCell value={String(val)} label={`${c.label} for ${it.name}`} readOnly={readOnly}
                                      onSave={(v) => actions.updateItem(boardId, it.id, { values: { [c.key]: v } })} />
                                  </td>
                                );
                              }
                              if (c.type === 'date' && readOnly) {
                                return <td key={c.key} className="text-center dim tnum">{shortDate(val)}</td>;
                              }
                              if (c.type === 'date') {
                                return (
                                  <td key={c.key} className="text-center">
                                    <label className="relative inline-block cursor-pointer rounded-[10px] px-1 dim tnum hover:text-white has-[:focus-visible]:text-white has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-white">
                                      {shortDate(val)}
                                      <input type="date" value={val} aria-label={`${c.label} date for ${it.name}`} onChange={(e) => actions.updateItem(boardId, it.id, { values: { [c.key]: e.target.value } })}
                                        className="absolute inset-0 opacity-0 cursor-pointer" />
                                    </label>
                                  </td>
                                );
                              }
                              return (
                                <td key={c.key} className="px-1.5">
                                  <LabelPicker label={`${c.label} for ${it.name}`} value={val} options={c.options} hints={c.hints} allowEmpty={c.type !== 'status'} readOnly={readOnly}
                                    onChange={(v) => actions.updateItem(boardId, it.id, { values: { [c.key]: v }, ...(c.key === 'status' ? { done: v === 'Done' } : {}) })} />
                                </td>
                              );
                            })}
                            {view && rowAction && <td className="pr-2">{rowAction(it)}</td>}
                            {structure && (
                              <td className="pr-2">
                                {renaming !== tKey && (
                                  <div className="flex justify-end">
                                    <button type="button" onClick={() => setRenaming(tKey)} aria-label={`Rename ${name}`} title="Rename task" className={cn(ICON, ROW_ACTION)}>
                                      <Pencil className="h-3.5 w-3.5" />
                                    </button>
                                    <button type="button" aria-label={`Delete ${name}`} title="Delete task" className={cn(ICON, ROW_ACTION)}
                                      onClick={(e) => { e.currentTarget.focus(); setConfirm({ title: `Delete ${name}?`, run: () => actions.deleteItem(boardId, it.id) }); }}>
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                )}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                      {structure && onAdd && <AddRow colSpan={columns.length + 3} word={itemWord(schema).toLowerCase()} onAdd={(name) => onAdd(g.id, name)} />}
                    </tbody>
                  </table>
                </div>
                <StatusBar items={g.items} />
              </>
            )}
            {structure && gi === groups.length - 1 && <AddGroup onAdd={addGroup} />}
          </section>
        );
      })}
      {/* A board with no groups at all; when filters hide every group there's nothing to add after. */}
      {structure && !all.length && !groups.length && <div className="mt-8"><AddGroup onAdd={addGroup} flush /></div>}

      <ConfirmModal open={!!confirm} onClose={() => setConfirm(null)} title={confirm?.title} onConfirm={() => confirm?.run()}>
        {confirm?.body}
      </ConfirmModal>
    </>
  );
}

function AddGroup({ onAdd, flush = false }) {
  return (
    <button type="button" onClick={onAdd} className={cn('inline-flex items-center gap-2 rounded-full chip px-4 h-10 font-semibold', !flush && 'mt-6')}>
      <Plus className="h-4 w-4" aria-hidden="true" />Add group
    </button>
  );
}
