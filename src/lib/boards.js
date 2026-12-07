// The boards under Projects, Marketing, Outreach and Clients, and on the Pipeline page (state.boards, docs/PHASE2.md
// §11): team boards (Landing Page, Posting schedule, Sales Tasks, Demos, Work in Progress …) and each person's own
// Projects page (`owner` set). Pure helpers; access rules are in src/lib/access.js.
// Relative imports with extensions, so scripts/test-sync.mjs can load this file in Node.

import { isDealTasks } from '../data/boards.js';

export const BOARD_MODULES = ['projects', 'marketing', 'outreach', 'clients', 'pipeline'];
// What each board module is called on screen (its menu, a task's breadcrumb, Settings → Team). Projects is shown as
// Projects again since §29 (it was Operations from §18; its key, database and timesheet category stay 'projects').
export const MODULE_LABELS = { projects: 'Projects', marketing: 'Marketing', outreach: 'Outreach', clients: 'Clients', pipeline: 'Pipeline' };
// Modules whose boards sit on the module's own page, under its main content (Pipeline: Work in Progress under the
// deals), rather than in the sidebar; the others list theirs as sub-menus.
export const PAGE_BOARD_MODULES = ['pipeline'];
export const MENU_BOARD_MODULES = BOARD_MODULES.filter((m) => !PAGE_BOARD_MODULES.includes(m));

// What each module starts with: 0006 for Projects and Marketing, 0007 for Outreach and Clients, 0008 for Pipeline.
// `existing`: where the module's groups from before sub-boards go.
export const STARTING_BOARDS = {
  projects: ['Landing Page', 'Tender Portal', 'General'],
  marketing: ['Daily Automation', 'Posting schedule', 'Campaigns', 'Events'],
  outreach: ['Sales Tasks'],
  clients: ['Demos', 'Previews'],
  pipeline: ['Work in Progress'],
};
export const EXISTING_BOARD = { projects: 'General', marketing: 'Posting schedule' };
// The group a new board starts with, so it has somewhere to add tasks.
export const FIRST_GROUP = { projects: 'Active', marketing: 'To do', outreach: 'To do', clients: 'To do', pipeline: 'Active' };
// Modules whose menu starts with their own page (#/outreach: the email dashboard; #/clients: the client list), then
// their boards (#/<module>/<board id>). `id` is the menu entry's, unique across modules.
export const MODULE_HOMES = {
  outreach: { id: 'outreach:home', href: '#/outreach', title: 'Email dashboard' },
  clients: { id: 'clients:home', href: '#/clients', title: 'Clients' },
};
/**
 * A board's columns as shown (§22, §30): a `sparse` column only once a task on the board has a value in it (a Deal: one
 * for a deal that's still there). In a task's drawer (`drawer`), `sparse: true` (the Deal) always shows, so the first one
 * can be set; `sparse: 'board'` (Events' Location, Industry, Rating) only on a board that uses it, like the table.
 * A shown column with `lead` ([keys]) puts those columns, in that order, before Status (Events: Due, then Location).
 * `items`: the board's tasks; `deals`: state.deals.
 */
export function usedColumns(schema, items, { deals = [], drawer = false } = {}) {
  const used = (c, v) => (Array.isArray(v) ? v.length > 0 : Boolean(v)) && (c.type !== 'deal' || deals.some((d) => d.id === v));
  const shown = (schema?.columns || []).filter((c) => !c.sparse || (drawer && c.sparse !== 'board')
    || (items || []).some((it) => used(c, it.values?.[c.key])));
  const lead = shown.find((c) => c.lead)?.lead;
  const at = shown.findIndex((c) => c.key === 'status');
  if (!lead || at < 0) return shown;
  const first = lead.map((key) => shown.find((c) => c.key === key)).filter(Boolean);
  const rest = shown.filter((c) => !first.includes(c));
  const before = rest.findIndex((c) => c.key === 'status');
  return [...rest.slice(0, before), ...first, ...rest.slice(before)];
}

export const FIRST_GROUP_COLOR = '#c9ffe6';
export const GROUP_COLORS = ['#c9ffe6', '#bfe9ff', '#ead9ff', '#ffe6b0', '#ffd6e0', '#e6eaf2', '#d6e4ff'];

const list = (state) => state?.boards || [];

export const findBoard = (state, id) => list(state).find((b) => b.id === id);
export const personalBoard = (state, userId) => list(state).find((b) => b.module === 'projects' && b.owner === userId);
export const teamBoards = (state, module) => list(state).filter((b) => b.module === module && !b.owner);
export const boardOfItem = (state, itemId) => list(state).find((b) => b.groups.some((g) => g.items.some((i) => i.id === itemId)));
export const boardItems = (board) => (board?.groups || []).flatMap((g) => g.items);

/** Whether a task or group may move from one board to the other: the same module and the same audience (two team
 *  boards, or within one person's page), so who can see it never changes. same_audience() in 0006. */
export const sameAudience = (a, b) => Boolean(a && b) && a.module === b.module && (a.owner || '') === (b.owner || '');

/** Whether a task may move from one board to the other (§56): within one person's page, or between team boards; of any
 *  module once 0026 has run (`crossModule`), before it only within a module. Groups keep sameAudience. same_audience()
 *  in 0026. */
export const canMoveTask = (a, b, { crossModule = true } = {}) => Boolean(a && b) && (a.owner || '') === (b.owner || '')
  && (a.module === b.module || (crossModule && !a.owner));

/**
 * A board's groups with task `itemId` placed in group `toGroupId` just before task `beforeId` (null, or a task that isn't
 * in that group: at its end). Working from "before this task" rather than an index keeps a drop right while search or
 * filters hide rows. → the new groups (the task itself unchanged), or null when the task or group isn't on the board or
 * nothing would change.
 */
export function withItemPlaced(groups, itemId, toGroupId, beforeId = null) {
  const list = groups || [];
  const from = list.find((g) => g.items.some((i) => i.id === itemId));
  const to = list.find((g) => g.id === toGroupId);
  if (!from || !to || beforeId === itemId) return null;
  const item = from.items.find((i) => i.id === itemId);
  const out = list.map((g) => (g === from || g === to ? { ...g, items: g.items.filter((i) => i.id !== itemId) } : g));
  const target = out[list.indexOf(to)];
  const at = beforeId ? target.items.findIndex((i) => i.id === beforeId) : -1;
  target.items.splice(at < 0 ? target.items.length : at, 0, item);
  const ids = (g) => g.items.map((i) => i.id).join('\u0000');
  return from === to && ids(target) === ids(from) ? null : out;
}

// Where a drop lands (dropPlace): after task `rowId` in group `groupId`, i.e. just before the task
// that follows it in the group's full order (hidden tasks included), less the one moving.
function afterIn(groups, itemId, groupId, rowId) {
  const rest = ((groups || []).find((g) => g.id === groupId)?.items || []).filter((i) => i.id !== itemId);
  const k = rest.findIndex((i) => i.id === rowId);
  return { groupId, beforeId: k < 0 ? null : rest[k + 1]?.id ?? null };
}

/**
 * Where a dragged task lands: → { groupId, beforeId } for withItemPlaced / actions.placeItem, or null when it stays put.
 * `spot`: { group, shown, row, place: 'before' | 'after' } onto a row; { group, shown, top: true } onto the group's top
 * (before its first task); { group, end: true } onto the rest of the group (its end). `shown`: the ids of the group's
 * tasks on screen, in order (search, filters or a person's list may hide the others). Dropped onto itself, or against
 * the edge it already sits on in the rows shown, it stays: placing it would move it past hidden tasks with nothing
 * changing on screen. After a row means before the task that follows it in the full group.
 */
export function dropPlace(groups, itemId, spot = {}) {
  const group = (groups || []).find((g) => g.id === spot.group);
  if (!group || !itemId) return null;
  const shown = spot.shown || [];
  if (spot.end) return { groupId: group.id, beforeId: null };
  if (spot.top) {
    if (shown[0] === itemId) return null;
    return { groupId: group.id, beforeId: group.items.find((i) => i.id !== itemId)?.id ?? null };
  }
  if (!spot.row || spot.row === itemId) return null;
  const k = shown.indexOf(spot.row);
  if (k >= 0 && shown[spot.place === 'before' ? k - 1 : k + 1] === itemId) return null;
  return spot.place === 'before' ? { groupId: group.id, beforeId: spot.row } : afterIn(groups, itemId, group.id, spot.row);
}

// ── Department (docs/PHASE2.md §20): which part of the business a task belongs to, a board module ──
// The colour of each department's pill (Projects, Marketing, Outreach and Clients as their work categories).
export const DEPARTMENTS = { projects: '#579bfc', marketing: '#ff5ac4', outreach: '#fdab3d', clients: '#00c875', pipeline: '#784bd1' };
/** A task's department (a board module): the one set on it, else its board's. */
export const departmentOf = (board, item) => {
  const v = item?.values?.department;
  return BOARD_MODULES.includes(v) ? v : areaOf(board); // Pipeline › Demos' own is Pipeline (§25)
};
/** The module a board shows under (its menu label in a breadcrumb or a card title): its own, but Pipeline for Deal tasks
 *  (a Projects board underneath, §25). */
export const areaOf = (board) => (isDealTasks(board) ? 'pipeline' : board?.module || '');
/** What `values.department` keeps for department `key` on `board`: '' for the board's own (or an unknown one), so the
 *  stored value only says where a task differs from its board. */
export const departmentValue = (board, key) => (BOARD_MODULES.includes(key) && key !== areaOf(board) ? key : '');

/**
 * A group's tasks in Sort's order. `by`: 'due' (the soonest due first, no date last; ties by priority) or 'priority'
 * (in `priorities`' order, e.g. High, Medium, Low, then none; ties by the soonest due). Stable: tasks that tie keep their
 * order. `dateKey`: the board's date column.
 */
export function sortedItems(items, by, { priorities = [], dateKey = 'due' } = {}) {
  const day = (i) => { const v = String(i.values?.[dateKey] ?? ''); return /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : ''; };
  const due = (a, b) => { const x = day(a); const y = day(b); return x === y ? 0 : !x ? 1 : !y ? -1 : x < y ? -1 : 1; };
  const rank = (i) => { const k = priorities.indexOf(i.values?.priority); return k < 0 ? priorities.length : k; };
  const pri = (a, b) => rank(a) - rank(b);
  const cmp = by === 'priority' ? (a, b) => pri(a, b) || due(a, b) : (a, b) => due(a, b) || pri(a, b);
  return (items || []).map((it, n) => [it, n]).sort(([a, x], [b, y]) => cmp(a, b) || x - y).map(([it]) => it);
}

export const firstName = (name) => String(name ?? '').trim().split(/\s+/)[0] || 'Someone';

/** "Landing Page", or "Shem’s notes" for a personal board (its owner's page, on their Dashboard as My notes). */
export function boardTitle(state, board) {
  if (!board) return '';
  if (!board.owner) return String(board.name ?? '').trim() || 'Untitled board';
  const owner = (state?.users || []).find((u) => u.id === board.owner);
  return `${firstName(owner?.name)}’s notes`;
}

/** #/projects/<board id>, optionally opening a task. */
export const boardHref = (board, itemId) => (board
  ? `#/${board.module}/${board.id}${itemId ? `?item=${encodeURIComponent(itemId)}` : ''}`
  : '#/dashboard');

/**
 * The board a #/<module>/<sub> address shows, from the boards `visible` to the signed-in user (in state order):
 * the board named by `sub`; else the one holding `itemId` (old #/projects?item= links); else the module's default
 * (its first team board: team work comes first; for Projects with none you can see, your own page). null when there
 * is none. A module with its own page
 * (MODULE_HOMES: Outreach, Clients) has no default board: #/<module> is that page, so only a named board (or the one
 * holding `itemId`) is shown.
 */
export function resolveBoard(state, visible, module, sub, itemId) {
  const mine = visible.filter((b) => b.module === module);
  if (!mine.length) return null;
  const named = sub && mine.find((b) => b.id === sub);
  if (named) return named;
  const holding = itemId && mine.find((b) => b.groups.some((g) => g.items.some((i) => i.id === itemId)));
  if (holding) return holding;
  if (MODULE_HOMES[module] || PAGE_BOARD_MODULES.includes(module)) return null;
  // Deal tasks is never a module's default (it's in no menu, §25); only its own address opens it.
  return mine.find((b) => !b.owner && !isDealTasks(b)) || (module === 'projects' && mine.find((b) => b.owner === state?.me))
    || mine.find((b) => !isDealTasks(b)) || null;
}

/**
 * Where Alt+↑ / Alt+↓ moves a task on its board (§54): one place up or down its group, against the board's full order
 * (`groups` as the board keeps them); off the top of a group to the end of the one above, off the bottom to the top of
 * the one below. → { groupId, beforeId (null: the group's end) } for placeItem, or null when it can't move.
 */
export function keyMovePlace(groups, itemId, dir) {
  const gi = (groups || []).findIndex((g) => g.items.some((i) => i.id === itemId));
  if (gi < 0 || (dir !== -1 && dir !== 1)) return null;
  const items = groups[gi].items;
  const at = items.findIndex((i) => i.id === itemId);
  if (dir === -1) {
    if (at > 0) return { groupId: groups[gi].id, beforeId: items[at - 1].id };
    return gi > 0 ? { groupId: groups[gi - 1].id, beforeId: null } : null;
  }
  if (at < items.length - 1) return { groupId: groups[gi].id, beforeId: items[at + 2]?.id ?? null };
  return gi < groups.length - 1 ? { groupId: groups[gi + 1].id, beforeId: groups[gi + 1].items[0]?.id ?? null } : null;
}
