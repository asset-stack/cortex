// Settings → Templates (docs/PHASE2.md §51): admins' sets of tasks, added in one go with From template on a deal's or
// client's Tasks (src/components/crm/ApplyTemplate.jsx). Rules in src/lib/templates.js.
import { useState } from 'react';
import { ListChecks, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useStore } from '@/data/store';
import { PRIORITY } from '@/data/boards';
import { TEMPLATE_LIMITS, cleanTemplate } from '@/lib/templates';
import { ConfirmModal, Modal } from '@/components/ui';
import { cn } from '@/lib/cn';

const dueText = (days) => (days == null ? 'no due date' : days === 0 ? 'on the day' : `day ${days}`);

export default function Templates() {
  const { state, actions, missing } = useStore();
  const [editing, setEditing] = useState(null); // a template, or {} for a new one
  const [removing, setRemoving] = useState(null);
  if (missing.includes('task_templates')) {
    return <p className="dim">Run <code>0025_task_templates.sql</code> in the Supabase SQL editor to turn on templates.</p>;
  }
  const list = state.templates || [];
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-[16px] font-bold"><ListChecks className="h-4 w-4" aria-hidden="true" />Templates</h2>
        <button type="button" onClick={() => setEditing({})} className="btn-primary inline-flex h-10 items-center gap-2 rounded-full px-4 font-semibold">
          <Plus className="h-4 w-4" aria-hidden="true" />New template
        </button>
      </div>
      <ul className="mt-4 flex flex-col gap-2">
        {list.map((t) => (
          <li key={t.id} className="flex items-start gap-3 rounded-xl glass px-4 py-3">
            <div className="min-w-0 flex-1">
              <div className="font-semibold">{t.name}</div>
              <div className="mt-0.5 text-[13px] dim">
                {t.items.length ? t.items.map((x) => `${x.name} (${dueText(x.days)})`).join(' · ') : 'No tasks yet'}
              </div>
            </div>
            <button type="button" onClick={() => setEditing(t)} aria-label={`Edit ${t.name}`} className="grid h-8 w-8 shrink-0 place-items-center rounded-full chip"><Pencil className="h-3.5 w-3.5" /></button>
            <button type="button" onClick={() => setRemoving(t)} aria-label={`Delete ${t.name}`} className="grid h-8 w-8 shrink-0 place-items-center rounded-full chip"><Trash2 className="h-3.5 w-3.5" /></button>
          </li>
        ))}
        {!list.length && <li className="dimmer">No templates yet.</li>}
      </ul>
      {editing && <TemplateForm template={editing} onClose={() => setEditing(null)} />}
      <ConfirmModal open={Boolean(removing)} onClose={() => setRemoving(null)} title={`Delete ${removing?.name || 'this template'}?`}
        onConfirm={() => { actions.removeTemplate(removing.id); setRemoving(null); }}>
        Tasks it already added stay.
      </ConfirmModal>
    </div>
  );
}

let rowKey = 0;
const withKey = (x) => ({ ...x, key: `r${++rowKey}`, days: x.days == null ? '' : String(x.days) });

function TemplateForm({ template, onClose }) {
  const { actions } = useStore();
  const [name, setName] = useState(template.name || '');
  const [rows, setRows] = useState(() => (template.items?.length ? template.items : [{ name: '', priority: 'Medium', days: 0 }]).map(withKey));
  const [err, setErr] = useState('');
  const setRow = (key, k) => (e) => { setErr(''); setRows((rs) => rs.map((r) => (r.key === key ? { ...r, [k]: e.target.value } : r))); };
  const save = (e) => {
    e.preventDefault();
    const clean = cleanTemplate({ name, items: rows });
    if (!clean.name) { setErr('Name the template'); return; }
    if (!clean.items.length) { setErr('Add at least one task'); return; }
    const ok = template.id ? actions.updateTemplate(template.id, clean) : actions.addTemplate(clean);
    if (!ok) { setErr('Couldn’t save this template'); return; }
    onClose();
  };
  return (
    <Modal open onClose={onClose} title={template.id ? 'Edit template' : 'New template'} width={640}>
      <form onSubmit={save} className="flex max-h-[calc(100dvh-8rem)] flex-col gap-3 overflow-y-auto scroll-thin -m-1 p-1">
        <label className="flex flex-col gap-1.5">
          <span className="text-[12px] dimmer">Name</span>
          <input className="field" value={name} maxLength={TEMPLATE_LIMITS.name} onChange={(e) => { setErr(''); setName(e.target.value); }} placeholder="Demo prep" autoFocus />
        </label>
        <div>
          <div className="mb-1.5 grid grid-cols-[1fr_auto] gap-2 text-[12px] dimmer sm:grid-cols-[1fr_120px_84px_36px]">
            <span>Task</span><span className="hidden sm:block">Priority</span><span className="hidden sm:block">Due (days)</span>
          </div>
          <ul className="flex flex-col gap-2">
            {rows.map((r, i) => (
              <li key={r.key} className="grid grid-cols-[1fr_1fr_36px] gap-2 rounded-2xl bg-white/[0.05] p-2 sm:grid-cols-[1fr_120px_84px_36px] sm:bg-transparent sm:p-0">
                <input className="field col-span-3 sm:col-span-1" aria-label={`Task ${i + 1}`} value={r.name} maxLength={TEMPLATE_LIMITS.task} onChange={setRow(r.key, 'name')} placeholder="Task name" />
                <select className="field" aria-label={`Task ${i + 1} priority`} value={r.priority} onChange={setRow(r.key, 'priority')}>
                  <option value="">No priority</option>
                  {Object.keys(PRIORITY).map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
                <input className="field tnum" inputMode="numeric" aria-label={`Task ${i + 1} due, days after the start`} title="Days after the start; blank for no due date"
                  value={r.days} onChange={setRow(r.key, 'days')} placeholder="–" />
                <button type="button" aria-label={`Remove task ${i + 1}`} disabled={rows.length < 2} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                  className="grid h-9 w-9 place-items-center self-center rounded-full hover:bg-white/10 disabled:opacity-30"><X className="h-4 w-4" aria-hidden="true" /></button>
              </li>
            ))}
          </ul>
          {rows.length < TEMPLATE_LIMITS.items && (
            <button type="button" onClick={() => setRows((rs) => [...rs, withKey({ name: '', priority: 'Medium', days: '' })])}
              className="mt-2 inline-flex h-9 items-center gap-1.5 rounded-full chip px-3.5 text-[13px] font-semibold">
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />Add task
            </button>
          )}
        </div>
        {err && <p role="alert" className="text-[12.5px] text-rose-200">{err}</p>}
        <div className="mt-1 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="inline-flex h-10 items-center rounded-full chip px-4 font-semibold">Cancel</button>
          <button type="submit" className={cn('btn-primary inline-flex h-10 items-center rounded-full px-5 font-semibold')}>Save</button>
        </div>
      </form>
    </Modal>
  );
}
