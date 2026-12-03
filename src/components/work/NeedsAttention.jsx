import { useMemo, useState } from 'react';
import { ChevronDown, TriangleAlert } from 'lucide-react';
import { useStore } from '@/data/store';
import { boardHref } from '@/lib/boards';
import { ATTENTION, dueKey, needsAttention, whereOf } from '@/lib/work';
import { useAccess } from '@/lib/access';
import { PRIORITY } from '@/data/boards';
import { localYmd, shortDate } from '@/lib/format';
import { cn } from '@/lib/cn';

const SHOWN = 6;
const PRIORITY_ORDER = Object.keys(PRIORITY);
const TINT = {
  Overdue: 'bg-rose-500/25', Stuck: 'bg-rose-500/25', 'Not accepted': 'bg-amber-500/25', 'No owner': 'bg-amber-500/25', 'Several people': 'bg-amber-500/25',
  'No priority': 'bg-white/10',
};

/** Admins: open team-board tasks that are overdue, Stuck, not accepted after a day, have no owner or several people, or
 *  no priority (src/lib/work.js needsAttention). Each opens the task to fix it. */
export default function NeedsAttention() {
  const { state, actions } = useStore();
  const access = useAccess();
  const today = localYmd();
  const now = Math.floor(Date.now() / 6e4) * 6e4; // to the minute (the page re-renders every minute), for Not accepted
  // Ranked (§32): its worst reason first, then priority (Urgent first), then the longest overdue.
  const ranked = useMemo(() => needsAttention(state, { today, now }).map((r, n) => ({
    ...r, n, prio: PRIORITY_ORDER.indexOf(r.item.values?.priority), due: String(r.item.values?.[dueKey(r.board)] || '').slice(0, 10),
  })).sort((a, b) => ATTENTION.indexOf(a.reasons[0]) - ATTENTION.indexOf(b.reasons[0])
    || (a.prio < 0 ? 9 : a.prio) - (b.prio < 0 ? 9 : b.prio) || (a.due || '9').localeCompare(b.due || '9') || a.n - b.n), [state, today, now]);
  const [open, setOpen] = useState(true);
  const [all, setAll] = useState(false);
  const [reason, setReason] = useState('');
  const [moveTo, setMoveTo] = useState(today);
  const [moved, setMoved] = useState('');
  const counts = ranked.reduce((m, r) => { r.reasons.forEach((x) => { m[x] = (m[x] || 0) + 1; }); return m; }, {});
  const rows = reason ? ranked.filter((r) => r.reasons.includes(reason)) : ranked;
  const shown = all ? rows : rows.slice(0, SHOWN);
  // Overdue tasks on boards the viewer edits, for Move all.
  const overdue = ranked.filter((r) => r.reasons.includes('Overdue') && access.canEditBoard(r.board));
  const moveAll = () => {
    overdue.forEach((r) => actions.updateItem(r.board.id, r.item.id, { values: { [dueKey(r.board)]: moveTo } }));
    setMoved(`Moved ${overdue.length} to ${shortDate(moveTo)}`);
  };

  return (
    <section aria-label="Needs attention" className="glass rounded-[18px] p-5">
      <h2>
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
          className="flex w-full items-center gap-2 text-left font-bold text-[15px]">
          <TriangleAlert className="h-4 w-4" aria-hidden="true" />Needs attention<span className="text-[12px] font-semibold dimmer tnum">{ranked.length}</span>
          <ChevronDown className={cn('ml-auto h-4 w-4 dim transition-transform', !open && '-rotate-90')} aria-hidden="true" />
        </button>
      </h2>
      {open && (ranked.length === 0 ? <p className="mt-3 dimmer">{moved || 'All clear.'}</p> : (
        <>
          <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Show">
            {Object.entries(counts).sort((a, b) => ATTENTION.indexOf(a[0]) - ATTENTION.indexOf(b[0])).map(([r, n]) => (
              <button key={r} type="button" aria-pressed={reason === r} onClick={() => { setReason((x) => (x === r ? '' : r)); setAll(false); }}
                className={cn('rounded-full px-2.5 h-7 text-[12px] font-semibold', reason === r ? 'chip-on' : 'chip')}>{r} <span className="tnum opacity-70">{n}</span></button>
            ))}
          </div>
          {overdue.length > 1 && (!reason || reason === 'Overdue') && (
            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl chip px-3 py-2 text-[12.5px]">
              <span className="dim">Move {overdue.length} overdue to</span>
              <input type="date" className="field !w-auto !py-1 !px-2 text-[12.5px]" aria-label="New due date" value={moveTo} min={today} onChange={(e) => setMoveTo(e.target.value || today)} />
              <button type="button" onClick={moveAll} className="btn-primary rounded-full px-3 h-8 font-semibold">Move</button>
            </div>
          )}
          {moved && <p className="mt-2 text-[12.5px] text-emerald-300" role="status">{moved}</p>}
          <ol className="mt-3 flex flex-col gap-1">
            {shown.map(({ item, board, reasons, due }) => (
              <li key={item.id}>
                <a href={boardHref(board, item.id)} className="block rounded-xl px-2 py-2 hover:bg-white/5">
                  <div className="flex items-start justify-between gap-2">
                    <span className="break-words font-semibold">{item.name.trim() || 'Untitled task'}</span>
                    {item.values?.priority && <span className="shrink-0 text-[11.5px] font-semibold" style={{ color: PRIORITY[item.values.priority] }}>{item.values.priority}</span>}
                  </div>
                  <div className="mt-0.5 truncate text-[12.5px] dimmer">{whereOf(state, board, item).join(' › ')}{due && reasons.includes('Overdue') ? ` · due ${shortDate(due)}` : ''}</div>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {reasons.map((r) => <span key={r} className={cn('rounded-md px-1.5 py-px text-[11px] font-semibold', TINT[r])}>{r}</span>)}
                  </div>
                </a>
              </li>
            ))}
          </ol>
          {rows.length > SHOWN && (
            <button type="button" onClick={() => setAll((a) => !a)} className="mt-2 rounded-full chip px-3.5 h-9 text-[13px] font-semibold">
              {all ? 'Show fewer' : `Show all ${rows.length}`}
            </button>
          )}
        </>
      ))}
    </section>
  );
}
