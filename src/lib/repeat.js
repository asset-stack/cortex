// Recurring tasks (docs/PHASE2.md §58): a task's `values.repeat` ({ every: 'day' | 'week' | 'month' | 'year', n }) makes
// finishing it add the next one, once (`values.repeatedTo` remembers it, so reopening and finishing again adds no
// second), due one period after this one's due date (or after today when it had none). No migration: task values are
// JSON, and the next task is added by the store's updateItem as the person finishing it, on the same board and group,
// through the board's own rules (boardValues).

export const REPEATS = [
  { key: '', label: 'Doesn’t repeat' },
  { key: 'day:1', label: 'Every day' },
  { key: 'week:1', label: 'Every week' },
  { key: 'week:2', label: 'Every 2 weeks' },
  { key: 'month:1', label: 'Every month' },
  { key: 'month:3', label: 'Every 3 months' },
  { key: 'month:6', label: 'Every 6 months' },
  { key: 'year:1', label: 'Every year' },
];
const EVERY = ['day', 'week', 'month', 'year'];

/** A repeat, cleaned: { every, n (1–12) }, or null for none. Takes the object or a REPEATS key ('week:2'). */
export function cleanRepeat(r) {
  const [every, n] = typeof r === 'string' ? r.split(':') : [r?.every, r?.n];
  const k = Math.round(Number(n || 1));
  return EVERY.includes(every) && k >= 1 && k <= 12 ? { every, n: k } : null;
}
export const repeatKey = (r) => { const c = cleanRepeat(r); return c ? `${c.every}:${c.n}` : ''; };
export const repeatLabel = (r) => REPEATS.find((x) => x.key === repeatKey(r))?.label
  || (cleanRepeat(r) ? `Every ${cleanRepeat(r).n} ${cleanRepeat(r).every}s` : '');

/** `ymd` moved on by one repeat; a month or year from the 31st lands on the month's last day. */
export function nextDue(ymd, r) {
  const c = cleanRepeat(r);
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(ymd || ''));
  if (!c || !m) return '';
  let [y, mo, d] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])];
  if (c.every === 'day' || c.every === 'week') {
    const t = new Date(Date.UTC(y, mo, d + c.n * (c.every === 'week' ? 7 : 1)));
    return t.toISOString().slice(0, 10);
  }
  mo += c.every === 'month' ? c.n : 12 * c.n;
  y += Math.floor(mo / 12);
  mo = ((mo % 12) + 12) % 12;
  const last = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, mo, Math.min(d, last))).toISOString().slice(0, 10);
}

/**
 * The task that comes after `item` once it's finished, or null (no repeat, or the next one was already made). Keeps the
 * name, owner, priority, department, tags, Also on, deal, client and the repeat; subtasks come back unticked; no updates.
 * `dueKey`: the board's date column.
 */
export function nextRepeatTask(item, { dueKey = 'due', today = '', makeId = () => '' } = {}) {
  const v = item?.values || {};
  const r = cleanRepeat(v.repeat);
  if (!r || v.repeatedTo) return null;
  const from = /^\d{4}-\d{2}-\d{2}/.test(String(v[dueKey] || '')) ? v[dueKey] : today;
  const keep = ['people', 'priority', 'department', 'tags', 'also', 'deal', 'client'];
  const values = Object.fromEntries(keep.filter((k) => v[k] !== undefined).map((k) => [k, v[k]]));
  return {
    id: makeId(), name: item.name, done: false, updates: [],
    subtasks: (item.subtasks || []).map((s) => ({ ...s, id: makeId(), done: false })),
    values: { ...values, status: 'Not started', [dueKey]: nextDue(from, r), repeat: r },
  };
}
