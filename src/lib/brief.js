// The morning brief (docs/PHASE2.md §34): a few lines at the top of your Dashboard saying what needs you today, from what
// Cortex already knows. No AI, nothing stored. Pure, relative imports (scripts/test-sync.mjs runs it in Node).
import { canView, isAdmin } from './access.js';
import { prioritiesFor } from './work.js';
import { STUCK_DAYS, daysSince, isOpen, isStuck } from './companies.js';
import { PROPOSAL_WAIT_DAYS, QUIET_DAYS, followUps, proposalFollowUps, proposalFor } from './followUps.js';

const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);

/**
 * What needs `me` today → [{ id, tone: 'urgent' | 'warn' | 'info', text, href }], most pressing first, at most `limit`.
 * - tasks of theirs due today, and overdue
 * - suggestions waiting in their AI inbox
 * - invoices awaiting approval (admins)
 * - their open deals (or, for admins, any) with no note, meeting or link for 14 days, closing soon or past their close date,
 *   or stuck in one stage for STUCK_DAYS+ days (0023)
 * - their proposals sent PROPOSAL_WAIT_DAYS+ days ago with no answer (§64)
 */
export function morningBrief(state, { today, me = state?.me, limit = 6, snoozes = {} } = {}) {
  const out = [];
  const rows = prioritiesFor(state, me, { today });
  const dueToday = rows.filter((r) => r.due === today);
  const overdue = rows.filter((r) => r.overdue);
  if (overdue.length) out.push({ id: 'overdue', tone: 'urgent', text: `${overdue.length} overdue task${overdue.length === 1 ? '' : 's'}`, href: '#/dashboard' });
  if (dueToday.length) {
    const first = dueToday[0].item.name;
    out.push({ id: 'today', tone: 'warn', text: dueToday.length === 1 ? `Due today: ${first}` : `${dueToday.length} tasks due today, starting with ${first}`, href: '#/dashboard' });
  }
  const inbox = (state.inbox || []).filter((x) => x.user === me && x.status === 'new');
  if (inbox.length) out.push({ id: 'inbox', tone: 'info', text: `${inbox.length} email${inbox.length === 1 ? '' : 's'} to turn into tasks`, href: '#/dashboard' });
  if (isAdmin(state, me)) {
    const waiting = (state.clients || []).flatMap((c) => (c.invoices || []).filter((i) => i.status === 'Awaiting approval'));
    if (waiting.length) out.push({ id: 'invoices', tone: 'warn', text: `${waiting.length} invoice${waiting.length === 1 ? '' : 's'} awaiting approval`, href: '#/clients?tab=invoices' });
  }
  if (canView(state, 'pipeline', me)) {
    const mine = (state.deals || []).filter((d) => isOpen(d) && (d.contact === me || (isAdmin(state, me) && !d.contact)));
    const late = mine.filter((d) => d.closeDate && d.closeDate < today);
    late.slice(0, 2).forEach((d) => out.push({
      id: `late:${d.id}`, tone: 'warn', text: `${d.name} was due to close ${daysBetween(d.closeDate, today)} days ago`, href: `#/pipeline/${encodeURIComponent(d.id)}`,
    }));
    // Quiet (§60): followUps(), the bell's rule, with the person's snoozes.
    const quiet = followUps(state, me, today, { snoozes }).filter((x) => !late.includes(x.deal)).map((x) => ({ d: x.deal, days: x.days }));
    if (quiet.length) {
      const { d, days } = quiet[0];
      out.push({
        id: 'quiet', tone: 'info', href: quiet.length === 1 ? `#/pipeline/${encodeURIComponent(d.id)}` : '#/pipeline',
        text: quiet.length === 1 ? `${d.name} has been quiet for ${days} days` : `${quiet.length} deals quiet for ${QUIET_DAYS}+ days, longest ${d.name} (${days})`,
      });
    }
    // Proposals with no answer (§64), with the same snoozes.
    const waiting = proposalFollowUps(state, me, today, { snoozes });
    if (waiting.length) {
      const { proposal: p, days } = waiting[0];
      const href = p.dealId ? `#/pipeline/${encodeURIComponent(p.dealId)}` : '#/pipeline';
      out.push({
        id: 'proposals', tone: 'info', href: waiting.length === 1 ? href : '#/pipeline',
        text: waiting.length === 1 ? `No answer to proposal ${p.number} for ${proposalFor(state, p)} after ${days} days`
          : `${waiting.length} proposals with no answer after ${PROPOSAL_WAIT_DAYS}+ days, longest ${proposalFor(state, p)} (${days})`,
      });
    }
    // Stuck (0023): in one stage for STUCK_DAYS+ days, not already said above.
    const said = new Set([...late, ...quiet.map((x) => x.d)]);
    const stuck = mine.filter((d) => !said.has(d) && isStuck(d)).sort((a, b) => String(a.stageAt).localeCompare(String(b.stageAt)));
    if (stuck.length) {
      const d = stuck[0];
      out.push({
        id: 'stuck', tone: 'info', href: stuck.length === 1 ? `#/pipeline/${encodeURIComponent(d.id)}` : '#/pipeline',
        text: stuck.length === 1 ? `${d.name} has been in ${d.stage} for ${daysSince(d.stageAt)} days`
          : `${stuck.length} deals stuck ${STUCK_DAYS}+ days in a stage, longest ${d.name} (${daysSince(d.stageAt)})`,
      });
    }
  }
  const order = { urgent: 0, warn: 1, info: 2 };
  return out.map((x, i) => [x, i]).sort(([a, i], [b, j]) => order[a.tone] - order[b.tone] || i - j).map(([x]) => x).slice(0, limit);
}
