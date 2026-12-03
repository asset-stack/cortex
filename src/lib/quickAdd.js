// Quick add (docs/PHASE2.md §32): a task typed in plain words, as the ⌘K bar takes it.
//   "Call Stu re cement demo tomorrow !urgent @Josh #landing"
//   → { name: 'Call Stu re cement demo', due: '<tomorrow>', priority: 'Urgent', owner: 'josh', board: <Landing Page> }
// Dates: today, tomorrow, a weekday (the next one; "next fri" a week later), next week (Monday), in N days / weeks,
// 3 Dec / Dec 3 / 3/12 (day first, the next such day). Priority: !urgent !high !medium !low, or p1–p4. Owner: @ and a
// teammate's first name (or "@me"). Board: # and the start of a board's name, spaces left out. Pure, relative imports.

const WEEKDAYS = {
  sun: 0, sunday: 0, mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2, wed: 3, weds: 3, wednesday: 3, thu: 4, thur: 4, thurs: 4, thursday: 4,
  fri: 5, friday: 5, sat: 6, saturday: 6,
};
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const PRIORITY_WORDS = { urgent: 'Urgent', high: 'High', medium: 'Medium', med: 'Medium', low: 'Low', p1: 'Urgent', p2: 'High', p3: 'Medium', p4: 'Low' };

const pad = (n) => String(n).padStart(2, '0');
const ymdOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromYmd = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const plus = (s, n) => { const d = fromYmd(s); d.setDate(d.getDate() + n); return ymdOf(d); };
const squash = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** The next day-of-month date on or after `today` (this year, else next). */
function nextDate(today, month, day) {
  const year = Number(today.slice(0, 4));
  for (const y of [year, year + 1]) {
    const d = new Date(y, month, day);
    if (d.getMonth() !== month) return '';
    const s = ymdOf(d);
    if (s >= today) return s;
  }
  return '';
}

/** The last date words in `words` → { due, used: Set of indexes }. */
function findDate(words, today) {
  const w = words.map((x) => x.toLowerCase().replace(/[.,]$/, ''));
  // From the end: the date usually comes last, and a title may start with a day ("Monday standup notes next week").
  for (let i = w.length - 1; i >= 0; i--) {
    const one = w[i];
    const two = w[i + 1] || '';
    if (one === 'today' || one === 'tonight') return { due: today, used: [i] };
    if (one === 'tomorrow' || one === 'tmr' || one === 'tmrw') return { due: plus(today, 1), used: [i] };
    if (one === 'next' && two === 'week') {
      const dow = fromYmd(today).getDay();
      return { due: plus(today, ((8 - dow) % 7) || 7), used: [i, i + 1] };
    }
    const dayAt = (word) => (Object.hasOwn(WEEKDAYS, word) ? WEEKDAYS[word] : -1);
    const di = dayAt(one);
    if (di >= 0) {
      const nextDay = w[i - 1] === 'next'; // "next fri": the one after this week's
      const dow = fromYmd(today).getDay();
      let n = (di - dow + 7) % 7 || 7;
      if (nextDay) n += n < 7 ? 7 : 0;
      return { due: plus(today, n), used: nextDay ? [i - 1, i] : [i] };
    }
    if (one === 'in' && /^\d+$/.test(two) && /^(days?|weeks?)$/.test(w[i + 2] || '')) {
      const n = Number(two) * (w[i + 2].startsWith('week') ? 7 : 1);
      return { due: plus(today, n), used: [i, i + 1, i + 2] };
    }
    const mi = (word) => MONTHS.indexOf(word.slice(0, 3));
    if (/^\d{1,2}$/.test(one) && mi(two) >= 0 && /^[a-z]{3,9}$/.test(two)) {
      const due = nextDate(today, mi(two), Number(one));
      if (due) return { due, used: [i, i + 1] };
    }
    if (mi(one) >= 0 && /^[a-z]{3,9}$/.test(one) && /^\d{1,2}(st|nd|rd|th)?$/.test(two)) {
      const due = nextDate(today, mi(one), parseInt(two, 10));
      if (due) return { due, used: [i, i + 1] };
    }
    const slash = one.match(/^(\d{1,2})\/(\d{1,2})$/);
    if (slash) {
      const due = nextDate(today, Number(slash[2]) - 1, Number(slash[1]));
      if (due) return { due, used: [i] };
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(one)) return { due: one, used: [i] };
  }
  return { due: '', used: [] };
}

/**
 * `text` → { name, due ('' | 'YYYY-MM-DD'), priority ('' | Urgent…Low), owner ('' | user id), board ('' | board id) }.
 * `users`: [{ id, name }]; `boards`: [{ id, name }] the task may go on; `me`: the typist's id; `today`: 'YYYY-MM-DD'.
 */
export function parseQuickAdd(text, { users = [], boards = [], me = '', today } = {}) {
  const words = String(text ?? '').trim().split(/\s+/).filter(Boolean);
  const used = new Set();
  let priority = '';
  let owner = '';
  let board = '';
  words.forEach((word, i) => {
    const w = word.toLowerCase();
    const bare = w.replace(/^!/, '');
    if ((w.startsWith('!') || /^p[1-4]$/.test(w)) && PRIORITY_WORDS[bare]) { priority = PRIORITY_WORDS[bare]; used.add(i); return; }
    if (w.startsWith('@') && w.length > 1) {
      const who = w.slice(1);
      const u = who === 'me' ? users.find((x) => x.id === me) : users.find((x) => squash(x.name.split(/\s+/)[0]) === squash(who))
        || users.find((x) => squash(x.name).startsWith(squash(who)));
      if (u) { owner = u.id; used.add(i); }
      return;
    }
    if (w.startsWith('#') && w.length > 1) {
      const b = boards.find((x) => squash(x.name) === squash(w)) || boards.find((x) => squash(x.name).startsWith(squash(w)));
      if (b) { board = b.id; used.add(i); }
    }
  });
  const rest = words.map((w, i) => (used.has(i) ? null : w));
  const kept = rest.map((w, i) => [w, i]).filter(([w]) => w !== null);
  const { due, used: dateIdx } = findDate(kept.map(([w]) => w), today || ymdOf(new Date()));
  const dateSet = new Set(dateIdx.map((k) => kept[k][1]));
  // "… by Friday" / "… on 3 Dec" / "… due tomorrow": the little word goes with the date.
  if (dateIdx.length) {
    const before = kept[dateIdx[0] - 1];
    if (before && /^(by|on|due|before)$/i.test(before[0])) dateSet.add(before[1]);
  }
  const name = words.filter((_, i) => !used.has(i) && !dateSet.has(i)).join(' ').replace(/\s+([,.;:])/g, '$1').replace(/[\s,;:-]+$/, '').trim();
  return { name, due, priority, owner, board };
}
