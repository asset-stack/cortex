// The notifications bell (docs/PHASE2.md §53): what needs you, newest first (src/lib/notifications.js), with how many came
// since you last opened it. Opening it marks them read (on this device, through the store's readPref / writePref).
import { useMemo, useState } from 'react';
import { AlarmClock, AtSign, Bell, BellOff, CalendarClock, Check, Eye, FileClock, Handshake, MessageSquare, UserPlus } from 'lucide-react';
import { readPref, useStore, useUsers, writePref } from '@/data/store';
import { Avatar, Popover } from '@/components/ui';
import { openChat } from '@/components/chat/ChatDock';
import { mentionsOf } from '@/components/work/Mentions';
import { boardHref } from '@/lib/boards';
import { notificationsFor, unreadCount } from '@/lib/notifications';
import { SNOOZE_DAYS, followUps, liveSnoozes, proposalFollowUps, proposalFor, proposalOpens, proposalSnoozeKey, snoozeUntil } from '@/lib/followUps';
import { canView } from '@/lib/access';
import { ago, localYmd, shortDate } from '@/lib/format';
import { cn } from '@/lib/cn';

const ICONS = { followup: Handshake, waiting: FileClock, opened: Eye, mention: AtSign, handed: UserPlus, accepted: Check, update: MessageSquare, due: CalendarClock, overdue: AlarmClock, 'overdue-many': AlarmClock };
// A proposal opens its deal, else its company.
const proposalHref = (p) => (p.dealId ? `#/pipeline/${encodeURIComponent(p.dealId)}` : p.clientId ? `#/companies/${encodeURIComponent(p.clientId)}` : '#/pipeline');
// The bell's tabs: what each shows. Tabs appear once there are two kinds to choose between.
const FILTERS = [['all', 'All'], ['mentions', 'Mentions'], ['tasks', 'Tasks'], ['sales', 'Sales']];
const KIND_FILTER = { mention: 'mentions', followup: 'sales', waiting: 'sales', opened: 'sales' };
const inFilter = (n, f) => f === 'all' || (KIND_FILTER[n.kind] || 'tasks') === f;
const snippet = (t) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > 90 ? `${s.slice(0, 88)}…` : s; };

export function useNotifications(snoozes = {}) {
  const { state } = useStore();
  const me = state.users.find((u) => u.id === state.me);
  const today = localYmd();
  const list = useMemo(() => {
    const todayTs = new Date(`${today}T00:00:00`).toISOString();
    const pipeline = canView(state, 'pipeline');
    const followups = pipeline ? followUps(state, state.me, today, { snoozes }) : [];
    const waiting = pipeline ? proposalFollowUps(state, state.me, today, { snoozes }) : [];
    const opens = pipeline ? proposalOpens(state, state.me) : [];
    return notificationsFor(state, state.me, { mentions: mentionsOf(state, me), followups, waiting, opens, today, todayTs });
  }, [state, me, today, snoozes]);
  return list;
}

export default function Notifications({ className = '' }) {
  const { state } = useStore();
  const users = useUsers();
  const snoozeKey = `deal-snooze:${state.me}`;
  const [snoozes, setSnoozes] = useState(() => liveSnoozes(readPref(snoozeKey, {}), localYmd()));
  const [snoozed, setSnoozed] = useState(null); // { label, until, before }: the last snooze, to say so and undo it
  const keep = (next) => { setSnoozes(next); writePref(snoozeKey, next); };
  const snooze = (key, label) => {
    const until = snoozeUntil(localYmd());
    setSnoozed({ label, until, before: snoozes });
    keep({ ...liveSnoozes(snoozes, localYmd()), [key]: until });
  };
  const undo = () => { if (snoozed) keep(snoozed.before); setSnoozed(null); };
  const [filter, setFilter] = useState('all');
  const all = useNotifications(snoozes);
  const counts = Object.fromEntries(FILTERS.map(([k]) => [k, all.filter((n) => inFilter(n, k)).length]));
  const list = all.filter((n) => inFilter(n, filter));
  const key = `notif-seen:${state.me}`;
  const [seen, setSeen] = useState(() => readPref(key, ''));
  const [shownSince, setShownSince] = useState(seen); // what was new when it opened stays marked while it's open
  const [anchor, setAnchor] = useState(null);
  const [open, setOpen] = useState(false);
  const unread = unreadCount(all, seen);
  const toggle = () => {
    if (!open) {
      const now = new Date().toISOString();
      setSnoozed(null);
      setFilter('all');
      setShownSince(seen);
      setSeen(now);
      writePref(key, now);
    }
    setOpen((o) => !o);
  };
  const name = (id) => users[id]?.name || 'Someone';
  const title = (n) => {
    const task = n.item?.name?.trim() || 'a task';
    if (n.kind === 'mention') return <><b>{name(n.user)}</b> mentioned you</>;
    if (n.kind === 'handed') return <><b>{name(n.user)}</b> handed you <b>{task}</b></>;
    if (n.kind === 'accepted') return <><b>{name(n.user)}</b> accepted <b>{task}</b></>;
    if (n.kind === 'update') return <><b>{name(n.user)}</b> commented on <b>{task}</b></>;
    if (n.kind === 'due') return <>Due today: <b>{task}</b></>;
    if (n.kind === 'overdue-many') return <><b>{n.text} tasks overdue</b></>;
    if (n.kind === 'followup') return <>No activity on <b>{n.deal.name}</b> for {n.text} days</>;
    if (n.kind === 'waiting') return <>No answer to <b>{n.proposal.number || 'a proposal'}</b> for <b>{proposalFor(state, n.proposal)}</b> after {n.text} days</>;
    if (n.kind === 'opened') return <><b>{proposalFor(state, n.proposal)}</b> opened proposal <b>{n.proposal.number}</b>{n.proposal.openCount > 1 ? ` (${n.proposal.openCount} times)` : ''}</>;
    return <>Overdue since {shortDate(n.text)}: <b>{task}</b></>;
  };
  return (
    <>
      <button type="button" ref={setAnchor} onClick={toggle} aria-expanded={open} aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'}
        className={cn('relative grid h-9 w-9 shrink-0 place-items-center rounded-full chip', className)}>
        <Bell className="h-4 w-4" aria-hidden="true" />
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 min-w-[18px] rounded-full bg-[#e2445c] px-1 text-center text-[10.5px] font-bold leading-[18px] text-white tnum">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} width={360} align="right">
        <div className="max-h-[min(70vh,560px)] overflow-y-auto scroll-thin p-2">
          <div className="flex items-center gap-2 px-2 pb-1.5 pt-1">
            <span className="flex-1 text-[13px] font-bold">Notifications</span>
            {all.some((n) => !shownSince || n.ts > shownSince) && (
              <button type="button" onClick={() => setShownSince(new Date().toISOString())} className="rounded-full px-2 py-1 text-[12px] font-semibold dim hover:bg-white/10 hover:text-white">Mark all read</button>
            )}
          </div>
          {FILTERS.filter(([k]) => k !== 'all' && counts[k]).length > 1 && (
            <div role="group" aria-label="Show" className="flex gap-1 px-2 pb-2">
              {FILTERS.filter(([k]) => k === 'all' || counts[k]).map(([k, label]) => (
                <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}
                  className={cn('h-7 rounded-full px-2.5 text-[12px] font-semibold', filter === k ? 'chip-on' : 'chip')}>{label}</button>
              ))}
            </div>
          )}
          {snoozed && (
            <div role="status" className="mx-2 mb-2 flex items-center gap-2 rounded-xl bg-white/10 px-2.5 py-2 text-[12.5px]">
              <span className="min-w-0 flex-1">Snoozed <b>{snoozed.label}</b> until {shortDate(snoozed.until)}</span>
              <button type="button" onClick={undo} className="shrink-0 rounded-full px-2 py-0.5 font-semibold underline hover:bg-white/10">Undo</button>
            </div>
          )}
          {!list.length && <p className="px-2 pb-2 dimmer">Nothing needs you.</p>}
          <ol className="flex flex-col">
            {list.map((n) => {
              const Icon = ICONS[n.kind] || Bell;
              const fresh = !shownSince || n.ts > shownSince;
              const where = n.item ? n.item.name?.trim() : state.channels.find((c) => c.id === n.channel)?.name;
              const body = (
                <>
                  {n.user ? <Avatar userId={n.user} size={28} ring={false} /> : (
                    <span className={cn('grid h-7 w-7 shrink-0 place-items-center rounded-full', n.kind.startsWith('overdue') ? 'bg-rose-500/25 text-rose-100' : 'bg-white/10')}>
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] leading-snug">{title(n)}</span>
                    {(n.kind === 'mention' || n.kind === 'update') && n.text && <span className="block text-[12.5px] dim">{snippet(n.text)}</span>}
                    <span className="block text-[11.5px] dimmer">
                      {[n.kind === 'mention' && where, !['due', 'overdue', 'overdue-many', 'followup', 'waiting'].includes(n.kind) && ago(n.ts)].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  {fresh && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#579bfc]" aria-label="New" />}
                </>
              );
              const cls = 'flex w-full items-start gap-2.5 rounded-xl p-2 text-left hover:bg-white/10';
              return (
                <li key={n.id}>
                  {n.kind === 'followup' ? (
                    <div className="flex items-start gap-1">
                      <a href={`#/pipeline/${encodeURIComponent(n.deal.id)}`} onClick={() => setOpen(false)} className={cn(cls, 'min-w-0 flex-1')}>{body}</a>
                      <button type="button" onClick={() => snooze(n.deal.id, n.deal.name)} aria-label={`Snooze ${n.deal.name} for ${SNOOZE_DAYS} days`} title={`Snooze ${SNOOZE_DAYS} days`}
                        className="mt-2 grid h-8 w-8 shrink-0 place-items-center rounded-full dimmer hover:bg-white/10 hover:text-white"><BellOff className="h-3.5 w-3.5" aria-hidden="true" /></button>
                    </div>
                  )
                    : n.kind === 'waiting' ? (
                      <div className="flex items-start gap-1">
                        <a href={proposalHref(n.proposal)} onClick={() => setOpen(false)} className={cn(cls, 'min-w-0 flex-1')}>{body}</a>
                        <button type="button" onClick={() => snooze(proposalSnoozeKey(n.proposal.id), n.proposal.number || 'the proposal')} aria-label={`Snooze ${n.proposal.number} for ${SNOOZE_DAYS} days`} title={`Snooze ${SNOOZE_DAYS} days`}
                          className="mt-2 grid h-8 w-8 shrink-0 place-items-center rounded-full dimmer hover:bg-white/10 hover:text-white"><BellOff className="h-3.5 w-3.5" aria-hidden="true" /></button>
                      </div>
                    )
                    : n.kind === 'opened' ? <a href={proposalHref(n.proposal)} onClick={() => setOpen(false)} className={cls}>{body}</a>
                    : n.kind === 'overdue-many' ? <a href="#/dashboard" onClick={() => setOpen(false)} className={cls}>{body}</a>
                    : n.board ? <a href={boardHref(n.board, n.item.id)} onClick={() => setOpen(false)} className={cls}>{body}</a>
                    : <button type="button" onClick={() => { setOpen(false); openChat(n.channel); }} className={cls}>{body}</button>}
                </li>
              );
            })}
          </ol>
        </div>
      </Popover>
    </>
  );
}
