// Notifications (docs/PHASE2.md §53): one list per person of what needs them, from what Cortex already knows. Nothing is
// stored and no migration: each kind is worked out from state, only from boards the person can see (boardsFor /
// canViewBoard), and "read" is the time they last opened the list (kept on this device by the store's writePref).
//   mention   an @name in chat or a task update (given: Mentions' own mentionsOf())
//   handed    a task someone handed you that waits on you to accept it
//   accepted  a task you handed someone that they accepted
//   update    an update on a task you own, by someone else (one that @names you is a mention instead)
//   due       your open task due today            overdue   your open task due before today (more than three: one line)
//   followup  a deal of yours with no activity for two weeks (given: followUps(), §60), new at the start of your day
//   waiting   a proposal of yours sent 5+ days ago with no answer (given: proposalFollowUps(), §64), the same
//   opened    a proposal of yours opened by its reader (given: proposalOpens(), 0028)
import { canViewBoard } from './access.js';
import { dueKey, isWaiting, ownerOf } from './work.js';
import { mentionedUserIds } from './mentionText.js';

export const NOTIFY_DAYS = 14; // updates and acceptances older than this aren't news
export const NOTIFY_MAX = 50;
export const OVERDUE_EACH = 3;

const str = (v) => String(v ?? '');
const ymd = (v) => (/^\d{4}-\d{2}-\d{2}/.test(str(v)) ? str(v).slice(0, 10) : '');

/**
 * `personId`'s notifications, newest first: [{ id, kind, ts, user (who, '' for none), text, board, item, channel }].
 * `mentions`: the person's mentions (mentionsOf()). `today`: their day; due and overdue count as new at its start
 * (`todayTs`), so they come back once a day while they last.
 */
export function notificationsFor(state, personId, { mentions = [], followups = [], waiting = [], opens = [], today = '', todayTs = '', now = Date.now() } = {}) {
  if (!personId) return [];
  const since = new Date(now - NOTIFY_DAYS * 86400000).toISOString();
  const out = mentions.map((m) => ({
    id: `m:${m.id}`, kind: 'mention', ts: str(m.ts), user: m.user || '', text: str(m.text), board: m.board || null, item: m.item || null, channel: m.channel || '',
  }));
  followups.forEach((f) => out.push({
    id: `f:${f.deal.id}:${today}`, kind: 'followup', ts: str(todayTs), user: '', text: String(f.days), board: null, item: null, channel: '', deal: f.deal,
  }));
  waiting.forEach((w) => out.push({
    id: `w:${w.proposal.id}:${today}`, kind: 'waiting', ts: str(todayTs), user: '', text: String(w.days), board: null, item: null, channel: '', proposal: w.proposal,
  }));
  opens.forEach((o) => out.push({
    id: `po:${o.proposal.id}:${o.ts}`, kind: 'opened', ts: o.ts, user: '', text: '', board: null, item: null, channel: '', proposal: o.proposal,
  }));
  (state?.boards || []).filter((b) => canViewBoard(state, b, personId)).forEach((board) => board.groups.forEach((g) => g.items.forEach((item) => {
    const v = item.values || {};
    const mine = ownerOf(item) === personId;
    if (mine && !item.done && isWaiting(item)) {
      out.push({ id: `h:${item.id}`, kind: 'handed', ts: str(v.assignedAt), user: v.assignedBy || '', text: '', board, item, channel: '' });
    }
    if (!mine && v.assignedBy === personId && v.acceptedAt && str(v.acceptedAt) >= since) {
      out.push({ id: `a:${item.id}:${v.acceptedAt}`, kind: 'accepted', ts: str(v.acceptedAt), user: ownerOf(item), text: '', board, item, channel: '' });
    }
    if (mine) {
      (item.updates || []).filter((u) => u.user !== personId && str(u.ts) >= since && !mentionedUserIds(u.text, state.users || []).includes(personId))
        .forEach((u) => out.push({ id: `u:${u.id}`, kind: 'update', ts: str(u.ts), user: u.user || '', text: str(u.text), board, item, channel: '' }));
      const due = ymd(v[dueKey(board)]);
      if (!item.done && due && today && due <= today) {
        out.push({ id: `d:${item.id}:${today}`, kind: due < today ? 'overdue' : 'due', ts: str(todayTs), user: '', text: due, board, item, channel: '' });
      }
    }
  })));
  // More than OVERDUE_EACH overdue tasks are one line ("12 tasks overdue", to the Dashboard), so they don't bury the rest.
  const overdue = out.filter((n) => n.kind === 'overdue');
  const list = overdue.length > OVERDUE_EACH
    ? [...out.filter((n) => n.kind !== 'overdue'), { id: `o:${today}`, kind: 'overdue-many', ts: str(todayTs), user: '', text: String(overdue.length), board: null, item: null, channel: '' }]
    : out;
  return list.filter((n) => n.ts).sort((a, b) => b.ts.localeCompare(a.ts) || a.id.localeCompare(b.id)).slice(0, NOTIFY_MAX);
}

/** How many came after `seen` (an ISO time; '' = never opened: all of them). */
export const unreadCount = (list, seen) => list.filter((n) => !seen || n.ts > seen).length;
