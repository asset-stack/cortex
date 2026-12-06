// Tags across departments (docs/PHASE2.md §52): a task's `values.tags`, free labels such as "Video" shared by every team
// board, so one piece of work can be followed across Projects, Marketing and the rest. No migration (task values are
// JSON); a board shows its Tags column once one of its tasks has a tag (`sparse`). The Tags page lists, for each tag,
// the tasks on boards you can see (canViewBoard), so tags never show what a board doesn't.
import { canViewBoard } from './access.js';

export const TAG_MAX = 30;
export const TAGS_PER_TASK = 8;

const str = (v) => String(v ?? '');
/** A tag as compared: case and spacing don't make two tags. */
export const tagKey = (t) => str(t).replace(/\s+/g, ' ').trim().toLowerCase();

/** A task's tags, cleaned: trimmed, at most 30 characters, no '#', no repeats (case-insensitive, the first spelling
 *  kept), at most 8. */
export function cleanTags(list) {
  const seen = new Set();
  const out = [];
  (Array.isArray(list) ? list : []).forEach((t) => {
    const tag = str(t).replace(/\s+/g, ' ').trim().replace(/^#+\s*/, '').slice(0, TAG_MAX).trim();
    const k = tag.toLowerCase();
    if (!tag || seen.has(k) || out.length >= TAGS_PER_TASK) return;
    seen.add(k);
    out.push(tag);
  });
  return out;
}

/** A task's tags as stored (never anything but a clean array). */
export const tagsOf = (item) => cleanTags(item?.values?.tags);

/** The tasks on boards `viewer` can see, with their board: [{ board, item }]. */
const visibleTasks = (state, viewer) => (state?.boards || []).filter((b) => canViewBoard(state, b, viewer))
  .flatMap((board) => board.groups.flatMap((g) => g.items.map((item) => ({ board, item }))));

/** Every tag on a task `viewer` can see, with how many open tasks and how many in all, by name. */
export function allTags(state, { viewer = state?.me } = {}) {
  const by = new Map();
  visibleTasks(state, viewer).forEach(({ item }) => tagsOf(item).forEach((t) => {
    const k = tagKey(t);
    const x = by.get(k) || { tag: t, open: 0, total: 0 };
    x.total += 1;
    if (!item.done) x.open += 1;
    by.set(k, x);
  }));
  return [...by.values()].sort((a, b) => a.tag.localeCompare(b.tag, undefined, { sensitivity: 'base' }));
}

/** The tasks with `tag` on boards `viewer` can see: open first (by due date, undated last), then done. */
export function tasksWithTag(state, tag, { viewer = state?.me } = {}) {
  const k = tagKey(tag);
  if (!k) return [];
  return visibleTasks(state, viewer).filter(({ item }) => tagsOf(item).some((t) => tagKey(t) === k))
    .sort((a, b) => Number(a.item.done) - Number(b.item.done)
      || str(a.item.values?.due || '9999').localeCompare(str(b.item.values?.due || '9999'))
      || str(a.item.name).localeCompare(str(b.item.name)));
}
