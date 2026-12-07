import { useMemo, useState } from 'react';
import { ArrowLeft, Plus } from 'lucide-react';
import { readPref, useStore, writePref } from '@/data/store';
import { PRIORITY } from '@/data/boards';
import { Avatar, PageHeader } from '@/components/ui';
import NewTaskModal from '@/components/board/NewTaskModal';
import PersonTasks from '@/components/work/PersonTasks';
import { boardHref } from '@/lib/boards';
import { localClock, localYmd } from '@/lib/format';
import { LOAD_WEEKS, prioritiesFor, topTasks, weeklyLoad, workload } from '@/lib/work';
import { cn } from '@/lib/cn';

const COUNTS = [
  { key: 'waiting', label: 'Waiting', tint: 'text-amber-200' },
  { key: 'urgent', label: 'Urgent', tint: 'text-rose-300' },
  { key: 'inProgress', label: 'In progress', tint: '' },
  { key: 'overdue', label: 'Overdue', tint: 'text-rose-300' },
  { key: 'open', label: 'Open', tint: '' },
];

// The tasks someone owns on the team boards (never their notes; not what they're only Also on: §25), as the viewer may
// see them.
const useRows = (personId) => {
  const { state } = useStore();
  const today = localYmd();
  return useMemo(() => prioritiesFor(state, personId, { today, teamOnly: true }), [state, personId, today]);
};

/** One person's card on the Team page: their numbers and top three tasks. */
function PersonCard({ user }) {
  const rows = useRows(user.id);
  const load = workload(rows);
  const href = `#/team/${encodeURIComponent(user.id)}`;
  // Top three by stage: what's stuck, what they're on, what's next (not the backlog with no priority).
  const top = topTasks(rows);
  return (
    <section aria-label={user.name} className="glass glass-rim flex flex-col rounded-[24px] p-5">
      <a href={href} className="flex items-center gap-3 rounded-2xl hover:underline">
        <Avatar userId={user.id} size={40} ring={false} />
        <span className="min-w-0">
          <span className="block truncate text-[17px] font-extrabold">{user.name}</span>
          {user.timezone && <span className="block truncate text-[12.5px] dimmer">{localClock(user.timezone)}</span>}
        </span>
      </a>
      <dl className="mt-4 grid grid-cols-5 gap-1 text-center">
        {COUNTS.map((c) => (
          <div key={c.key} className="flex flex-col-reverse rounded-xl bg-white/5 px-1 py-2">
            <dt className="mt-1 truncate text-[11px] dimmer">{c.label}</dt>
            <dd className={cn('text-[20px] font-black leading-none tnum', load[c.key] > 0 ? c.tint : 'dimmer')}>{load[c.key]}</dd>
          </div>
        ))}
      </dl>
      <ol className="mt-4 flex flex-col gap-1">
        {top.map(({ item, board, priority }) => (
          <li key={item.id}>
            <a href={boardHref(board, item.id)} className="flex items-center gap-2 rounded-xl px-1.5 py-1 hover:bg-white/10">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: PRIORITY[priority] || 'rgba(255,255,255,.2)' }} aria-hidden="true" />
              <span className="min-w-0 truncate">{item.name.trim() || 'Untitled task'}</span>
            </a>
          </li>
        ))}
        {top.length === 0 && <li className="dimmer">{rows.length ? 'Nothing prioritised yet.' : 'Nothing assigned.'}</li>}
      </ol>
      {rows.length > top.length && <a href={href} className="mt-2 self-start text-[13px] font-semibold underline underline-offset-2">See all</a>}
    </section>
  );
}

/** One person's page: every task they own, as their boards show them, and New task for them. */
function Person({ user }) {
  const { state } = useStore();
  const rows = useRows(user.id);
  const load = workload(rows);
  const [adding, setAdding] = useState(false);
  const self = user.id === state.me;
  return (
    <div>
      <a href="#/team" className="inline-flex items-center gap-1.5 text-[13px] dim hover:text-white"><ArrowLeft className="h-4 w-4" aria-hidden="true" />Team</a>
      <div className="mt-3 flex items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <Avatar userId={user.id} size={44} ring={false} />
          <div className="min-w-0">
            <h1 className="page-title truncate text-[26px] md:text-[30px] leading-none">{user.name}</h1>
            {user.timezone && <div className="mt-1 text-[12.5px] dimmer">{localClock(user.timezone)}</div>}
          </div>
        </div>
        <button type="button" onClick={() => setAdding(true)} aria-label={self ? 'New task' : `New task for ${user.name}`} title={self ? 'New task' : `New task for ${user.name}`}
          className="btn-primary inline-flex h-11 w-11 shrink-0 items-center justify-center gap-2 rounded-full font-semibold sm:w-auto sm:px-5">
          <Plus className="h-4 w-4" /><span className="hidden sm:inline">{self ? 'New task' : `New task for ${user.name.split(' ')[0]}`}</span>
        </button>
      </div>
      <div className="mt-6">
        {/* Waiting ones too: their Owner shows the amber ring until they're accepted (starting one accepts it). */}
        <PersonTasks rows={rows} personId={user.id} act={self} load={load} title={self ? 'My tasks' : 'Tasks'} />
      </div>
      {adding && <NewTaskModal onClose={() => setAdding(false)} owner={user.id} />}
    </div>
  );
}

/**
 * Team (docs/PHASE2.md §18): everyone's work on the team boards, so who has what and what comes first is in one place.
 * #/team: a card per active person; #/team/<id>: that person's tasks. No module of its own: each task keeps its board's
 * access rule for the viewer and the person (src/lib/work.js); personal notes never show here.
 */
export default function Team({ userId = '' }) {
  const { state } = useStore();
  const [view, setViewState] = useState(() => (readPref('team-view', 'people') === 'load' ? 'load' : 'people'));
  const setView = (v) => { setViewState(v); writePref('team-view', v); };
  const people = state.users.filter((u) => u.active !== false);
  const user = userId && people.find((u) => u.id === userId);
  if (user) return <Person key={user.id} user={user} />;
  return (
    <div>
      <PageHeader title="Team" />
      <div role="tablist" aria-label="View" className="mt-5 inline-flex gap-1 rounded-full glass p-1">
        {[['people', 'People'], ['load', 'Workload']].map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={view === k} onClick={() => setView(k)}
            className={cn('h-9 rounded-full px-4 text-[13.5px] font-semibold', view === k ? 'chip-on' : 'dim hover:text-white')}>{label}</button>
        ))}
      </div>
      {view === 'load' ? <Workload people={people} /> : (
        <div className="mt-6 grid gap-5 md:grid-cols-2 2xl:grid-cols-3">
          {people.map((u) => <PersonCard key={u.id} user={u} />)}
        </div>
      )}
    </div>
  );
}

const weekLabel = (today, w) => {
  const t = new Date(`${today}T00:00:00`);
  const monday = new Date(t.getFullYear(), t.getMonth(), t.getDate() - ((t.getDay() + 6) % 7) + 7 * w);
  return w === 0 ? 'This week' : w === 1 ? 'Next week' : monday.toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });
};

/**
 * Workload (§59): each person's open team-board tasks by the week they're due, so who is overloaded shows before work is
 * handed over. A cell's shade follows its count; a row opens that person's page.
 */
function Workload({ people }) {
  const { state } = useStore();
  const today = localYmd();
  const loads = useMemo(() => people.map((u) => ({ u, l: weeklyLoad(prioritiesFor(state, u.id, { today, teamOnly: true }), today) })), [state, people, today]);
  const max = Math.max(1, ...loads.flatMap(({ l }) => [l.overdue, ...l.weeks, l.later, l.none]));
  const cols = [['Overdue', (l) => l.overdue, true], ...Array.from({ length: LOAD_WEEKS }, (_, w) => [weekLabel(today, w), (l) => l.weeks[w], false]),
    ['Later', (l) => l.later, false], ['No date', (l) => l.none, false]];
  return (
    <div className="mt-6 overflow-x-auto scroll-thin rounded-[24px] glass glass-rim">
      <table className="w-full min-w-[720px] text-[13.5px]">
        <thead>
          <tr className="text-left text-[12px] dimmer">
            <th className="p-3 pl-5 font-semibold">Person</th>
            {cols.map(([label]) => <th key={label} className="p-3 text-center font-semibold">{label}</th>)}
            <th className="p-3 pr-5 text-right font-semibold">Open</th>
          </tr>
        </thead>
        <tbody>
          {loads.map(({ u, l }) => (
            <tr key={u.id} className="border-t rowline">
              <td className="p-3 pl-5">
                <a href={`#/team/${u.id}`} className="flex items-center gap-2.5 font-semibold hover:underline"><Avatar userId={u.id} size={28} ring={false} />{u.name}</a>
              </td>
              {cols.map(([label, get, late]) => {
                const n = get(l);
                const a = n ? 0.12 + 0.55 * (n / max) : 0;
                return (
                  <td key={label} className="p-1.5 text-center">
                    <span className={cn('inline-grid h-9 w-full min-w-[52px] place-items-center rounded-xl font-bold tnum', !n && 'dimmer font-normal')}
                      style={n ? { backgroundColor: late ? `rgba(226,68,92,${a})` : `rgba(87,155,252,${a})` } : undefined}>
                      {n || '–'}
                    </span>
                  </td>
                );
              })}
              <td className="p-3 pr-5 text-right font-bold tnum">{l.total}{l.urgent > 0 && <span className="ml-1.5 text-[11.5px] font-semibold text-rose-300">{l.urgent} urgent</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
