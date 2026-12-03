// Settings → Automations (docs/PHASE2.md §35): admins' "when this happens, create that task" rules (src/lib/rules.js).
import { useState } from 'react';
import { Pencil, Plus, Trash2, Zap } from 'lucide-react';
import { useStore } from '@/data/store';
import { ALL_STAGES, PRIORITY } from '@/data/boards';
import { LIFECYCLES } from '@/lib/companies';
import { MODULE_LABELS, areaOf, boardTitle } from '@/lib/boards';
import { OWNERS, TOKENS, TRIGGERS, describeRule } from '@/lib/rules';
import { ConfirmModal, Modal } from '@/components/ui';
import { cn } from '@/lib/cn';

const STATUSES = ['Not started', 'In progress', 'Stuck', 'Done'];
// "Pipeline › Demos": a board with its area, as the sidebar files it.
const fullName = (state, b) => (b ? (b.owner ? boardTitle(state, b) : `${MODULE_LABELS[areaOf(b)] || MODULE_LABELS[b.module] || ''} › ${boardTitle(state, b)}`) : '');
const MATCHES = {
  deal_stage: ALL_STAGES.map((s) => ({ value: s, label: s })),
  task_status: STATUSES.map((s) => ({ value: s, label: s })),
  company_lifecycle: Object.entries(LIFECYCLES).map(([k, l]) => ({ value: k, label: l.label })),
};

export default function Automations() {
  const { state, actions, missing } = useStore();
  const [editing, setEditing] = useState(null); // a rule, or {} for a new one
  const [removing, setRemoving] = useState(null);
  if (missing.includes('automation_rules')) {
    return <p className="dim">Run <code>0021_rules.sql</code> in the Supabase SQL editor to turn on automations.</p>;
  }
  const rules = state.rules || [];
  const boardName = (id) => fullName(state, (state.boards || []).find((b) => b.id === id)) || 'a board that’s gone';
  const userName = (id) => state.users.find((u) => u.id === id)?.name || '';
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-[16px] font-bold"><Zap className="h-4 w-4" aria-hidden="true" />Automations</h2>
        <button type="button" onClick={() => setEditing({})} className="btn-primary inline-flex h-10 items-center gap-2 rounded-full px-4 font-semibold">
          <Plus className="h-4 w-4" aria-hidden="true" />New rule
        </button>
      </div>
      <ul className="mt-4 flex flex-col gap-2">
        {rules.map((r) => (
          <li key={r.id} className={cn('flex items-center gap-3 rounded-xl glass px-4 py-3', !r.active && 'opacity-60')}>
            <label className="flex shrink-0 items-center" title={r.active ? 'On' : 'Off'}>
              <input type="checkbox" checked={r.active} onChange={(e) => actions.updateRule(r.id, { active: e.target.checked })} aria-label={`${r.name || 'Rule'} on`} />
            </label>
            <div className="min-w-0 flex-1">
              {r.name && <div className="font-semibold">{r.name}</div>}
              <div className="text-[13px] dim">{describeRule(r, { boardName: boardName(r.boardId), userName: userName(r.owner) })}</div>
            </div>
            <button type="button" onClick={() => setEditing(r)} aria-label={`Edit ${r.name || 'rule'}`} className="grid h-8 w-8 place-items-center rounded-full chip"><Pencil className="h-3.5 w-3.5" /></button>
            <button type="button" onClick={() => setRemoving(r)} aria-label={`Delete ${r.name || 'rule'}`} className="grid h-8 w-8 place-items-center rounded-full chip"><Trash2 className="h-3.5 w-3.5" /></button>
          </li>
        ))}
        {!rules.length && <li className="dimmer">No rules yet.</li>}
      </ul>
      {editing && <RuleForm rule={editing} onClose={() => setEditing(null)} />}
      <ConfirmModal open={Boolean(removing)} onClose={() => setRemoving(null)} title={`Delete ${removing?.name || 'this rule'}?`}
        onConfirm={() => { actions.removeRule(removing.id); setRemoving(null); }}>
        Tasks it already made stay.
      </ConfirmModal>
    </div>
  );
}

function RuleForm({ rule, onClose }) {
  const { state, actions } = useStore();
  const boards = (state.boards || []).filter((b) => !b.owner || b.owner === state.me);
  const [f, setF] = useState({
    name: rule.name || '', trigger: rule.trigger || 'deal_stage', match: rule.match ?? 'Demos', sourceBoard: rule.sourceBoard || '',
    boardId: rule.boardId || boards[0]?.id || '', task: rule.task || '', owner: rule.owner || 'record',
    dueIn: rule.dueIn ?? '', priority: rule.priority || '', active: rule.active !== false,
  });
  const [err, setErr] = useState('');
  const set = (k) => (e) => { setErr(''); setF((x) => ({ ...x, [k]: e.target.value })); };
  const submit = (e) => {
    e.preventDefault();
    if (!f.task.trim()) { setErr('Name the task it makes'); return; }
    const ok = rule.id ? actions.updateRule(rule.id, f) : actions.addRule(f);
    if (!ok) { setErr('Couldn’t save the rule'); return; }
    onClose();
  };
  const matches = MATCHES[f.trigger];
  return (
    <Modal open onClose={onClose} title={rule.id ? 'Edit rule' : 'New rule'} width={560}>
      <form className="flex flex-col gap-3" onSubmit={submit}>
        <input className="field" placeholder="Rule name (optional)" aria-label="Rule name" value={f.name} onChange={set('name')} />
        <div className="text-[12px] font-semibold uppercase tracking-wider dimmer">When</div>
        <div className="grid gap-2 sm:grid-cols-2">
          <select className="field" aria-label="Trigger" value={f.trigger}
            onChange={(e) => setF((x) => ({ ...x, trigger: e.target.value, match: MATCHES[e.target.value]?.[0]?.value ?? '' }))}>
            {Object.entries(TRIGGERS).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}
          </select>
          {matches && (
            <select className="field" aria-label="Is" value={f.match} onChange={set('match')}>
              <option value="">Any</option>
              {matches.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
            </select>
          )}
          {f.trigger === 'task_status' && (
            <select className="field sm:col-span-2" aria-label="On board" value={f.sourceBoard} onChange={set('sourceBoard')}>
              <option value="">On any board</option>
              {boards.map((b) => <option key={b.id} value={b.id}>On {fullName(state, b)}</option>)}
            </select>
          )}
        </div>
        <div className="text-[12px] font-semibold uppercase tracking-wider dimmer">Create a task</div>
        <input className="field" placeholder="e.g. Prepare demo for {deal}" aria-label="Task name" value={f.task} onChange={set('task')} />
        <div className="-mt-1 flex flex-wrap gap-1.5 text-[12px] dimmer">
          {TOKENS.map((t) => (
            <button key={t} type="button" onClick={() => setF((x) => ({ ...x, task: `${x.task}${x.task && !x.task.endsWith(' ') ? ' ' : ''}${t}` }))} className="chip-xs hover:text-white">{t}</button>
          ))}
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <select className="field" aria-label="On board" value={f.boardId} onChange={set('boardId')}>
            {boards.map((b) => <option key={b.id} value={b.id}>{fullName(state, b)}</option>)}
          </select>
          <select className="field" aria-label="Owner" value={f.owner} onChange={set('owner')}>
            {Object.entries(OWNERS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            {state.users.filter((u) => u.active !== false).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
          <label className="field flex items-center gap-2 !py-1.5">
            <span className="dimmer">Due in</span>
            <input type="number" min="0" max="365" className="w-16 bg-transparent outline-none" aria-label="Due in days" value={f.dueIn} onChange={set('dueIn')} placeholder="—" />
            <span className="dimmer">days</span>
          </label>
          <select className="field" aria-label="Priority" value={f.priority} onChange={set('priority')}>
            <option value="">No priority</option>
            {Object.keys(PRIORITY).map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </div>
        {err && <div role="alert" className="text-[12.5px] text-rose-200">{err}</div>}
        <button type="submit" className="btn-primary h-11 rounded-full font-semibold">Save</button>
      </form>
    </Modal>
  );
}
