// Task templates (0025, docs/PHASE2.md §51): a named set of tasks added in one go. Everyone reads them, admins write
// (0025's policies ⇄ the store's admin()). From template adds each task through the board's own rules, as the person
// using it (the store's applyTemplate).
import { PRIORITY } from '../data/boards.js';

export const TEMPLATE_LIMITS = { name: 80, items: 40, task: 200, days: 365 };

const str = (v) => String(v ?? '');

/** A template's tasks, cleaned: a name (blank ones dropped), a priority ('' none) and days after the start (null none). */
export function cleanTemplateItems(items) {
  return (Array.isArray(items) ? items : []).map((x) => {
    const name = str(x?.name).replace(/\s+/g, ' ').trim().slice(0, TEMPLATE_LIMITS.task);
    const priority = Object.hasOwn(PRIORITY, x?.priority) ? x.priority : '';
    const n = x?.days === '' || x?.days == null ? null : Math.round(Number(x.days));
    const days = Number.isFinite(n) ? Math.min(TEMPLATE_LIMITS.days, Math.max(0, n)) : null;
    return { name, priority, days };
  }).filter((x) => x.name).slice(0, TEMPLATE_LIMITS.items);
}

/** A template's name and tasks, cleaned. */
export const cleanTemplate = ({ name, items } = {}) => ({
  name: str(name).replace(/\s+/g, ' ').trim().slice(0, TEMPLATE_LIMITS.name),
  items: cleanTemplateItems(items),
});

const addDays = (ymd, n) => {
  const [y, m, d] = String(ymd).split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return Number.isNaN(t.getTime()) ? '' : t.toISOString().slice(0, 10);
};

/** The tasks a template makes from a start day: [{ name, priority, due ('' none) }]. */
export function templateTasks(template, { start } = {}) {
  const ok = /^\d{4}-\d{2}-\d{2}$/.test(str(start));
  return cleanTemplateItems(template?.items).map((x) => ({
    name: x.name, priority: x.priority, due: ok && x.days != null ? addDays(start, x.days) : '',
  }));
}
