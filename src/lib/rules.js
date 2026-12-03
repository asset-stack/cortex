// Automation rules (docs/PHASE2.md §35, 0021): "when this happens, create that task". Admins write them in Settings →
// Automations; the store runs them inside the action that sets them off, as the person doing it (so a task is only made
// on a board they may edit, and nothing runs in the background). Pure, relative imports (scripts/test-sync.mjs).

// What sets a rule off, and what its "is" value picks.
export const TRIGGERS = {
  deal_created: { label: 'A deal is created', match: null },
  deal_stage: { label: 'A deal reaches a stage', match: 'stage' },
  task_status: { label: 'A task reaches a status', match: 'status' },
  company_lifecycle: { label: 'A company becomes', match: 'lifecycle' },
};
// Who owns the task: the record's owner (the deal's, the company's or the task's), whoever set it off, or a teammate.
export const OWNERS = { record: 'Its owner', actor: 'Whoever made the change' };
export const TOKENS = ['{deal}', '{company}', '{task}', '{stage}'];

/** A rule as saved (both modes): trigger, match ('' = any), board, task name, owner ('record' | 'actor' | user id),
 *  due in N days (null = none), priority, active. */
export function cleanRule(r = {}, id) {
  const trigger = Object.hasOwn(TRIGGERS, r.trigger) ? r.trigger : 'deal_stage';
  const due = r.dueIn === '' || r.dueIn == null ? null : Math.max(0, Math.min(365, Math.round(Number(r.dueIn)) || 0));
  return {
    id,
    name: String(r.name ?? '').trim().slice(0, 120),
    trigger,
    match: String(r.match ?? '').trim().slice(0, 60),
    boardId: String(r.boardId ?? ''),
    sourceBoard: String(r.sourceBoard ?? ''), // task_status: only tasks on this board ('' = any)
    task: String(r.task ?? '').trim().slice(0, 200),
    owner: String(r.owner ?? 'record') || 'record',
    dueIn: due,
    priority: ['Urgent', 'High', 'Medium', 'Low'].includes(r.priority) ? r.priority : '',
    active: r.active !== false,
  };
}

/** The task name with {deal}, {company}, {task} and {stage} filled in (unknown ones left blank), tidied. */
export function fillName(template, vars = {}) {
  return String(template ?? '').replace(/\{(deal|company|task|stage)\}/g, (_, k) => String(vars[k] ?? '').trim())
    .replace(/\s+/g, ' ').replace(/\s+([,.:;])/g, '$1').replace(/[\s:–-]+$/, '').trim();
}

/** The active rules an event sets off. event: { trigger, value, board (task_status: the task's board id) }. */
export function rulesFor(state, event) {
  return (state?.rules || []).filter((r) => r.active !== false && r.trigger === event.trigger
    && (!r.match || r.match.toLowerCase() === String(event.value ?? '').toLowerCase())
    && (event.trigger !== 'task_status' || !r.sourceBoard || r.sourceBoard === event.board));
}

/** 'YYYY-MM-DD' `n` days after `today`, or '' for none. */
export function dueDay(today, n) {
  if (n == null || !/^\d{4}-\d{2}-\d{2}$/.test(today || '')) return '';
  const [y, m, d] = today.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

/**
 * What a rule makes for an event, or null: { boardId, name, owner, due, priority, deal, client }.
 * ctx: { today, me, owner (the record's owner), vars ({ deal, company, task, stage }), deal (id), client (company id) }.
 * users: the team (an owner who isn't active becomes the actor).
 */
export function taskFor(rule, ctx, users = []) {
  const name = fillName(rule.task, ctx.vars);
  if (!name || !rule.boardId) return null;
  const active = (id) => users.some((u) => u.id === id && u.active !== false);
  const pick = rule.owner === 'record' ? ctx.owner : rule.owner === 'actor' ? ctx.me : rule.owner;
  return {
    boardId: rule.boardId, name, owner: active(pick) ? pick : ctx.me, due: dueDay(ctx.today, rule.dueIn), priority: rule.priority,
    deal: ctx.deal || '', client: ctx.client || '',
  };
}

/** Whether `board` already has an open task with this name for the same deal or company (a rule never makes it twice). */
export function alreadyThere(board, spec) {
  const norm = (s) => String(s ?? '').trim().toLowerCase();
  return (board?.groups || []).some((g) => g.items.some((it) => !it.done && norm(it.name) === norm(spec.name)
    && (spec.deal ? it.values?.deal === spec.deal : true) && (spec.client ? it.values?.client === spec.client : true)));
}

/** A rule in a sentence, for the list in Settings. */
export function describeRule(rule, { boardName = '', userName = '' } = {}) {
  const when = {
    deal_created: 'When a deal is created',
    deal_stage: `When a deal reaches ${rule.match || 'any stage'}`,
    task_status: `When a task becomes ${rule.match || 'any status'}`,
    company_lifecycle: `When a company becomes ${rule.match ? rule.match.replace(/^\w/, (c) => c.toUpperCase()) : 'anything'}`,
  }[rule.trigger];
  const who = rule.owner === 'record' ? 'its owner' : rule.owner === 'actor' ? 'whoever made the change' : userName || 'a teammate';
  const due = rule.dueIn == null ? '' : rule.dueIn === 0 ? ', due that day' : `, due in ${rule.dueIn} day${rule.dueIn === 1 ? '' : 's'}`;
  return `${when}: “${rule.task}” on ${boardName || 'a board'} for ${who}${due}${rule.priority ? `, ${rule.priority}` : ''}`;
}
