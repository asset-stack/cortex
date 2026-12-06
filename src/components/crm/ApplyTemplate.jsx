// From template (docs/PHASE2.md §51): a template's tasks onto a board, for one owner, due from a start day, for a deal
// (its tasks' home, Pipeline › Demos, §25/§26) or a client (Clients boards). Each task goes through the board's own
// rules (the store's applyTemplate). Closes once they're added.
import { useState } from 'react';
import { useStore } from '@/data/store';
import { isDealTasks } from '@/data/boards';
import { canEditBoard, useAccess } from '@/lib/access';
import { BOARD_MODULES, MODULE_LABELS, areaOf, boardTitle } from '@/lib/boards';
import { hasDeal, hasOwner } from '@/lib/work';
import { templateTasks } from '@/lib/templates';
import { localYmd, shortDate } from '@/lib/format';
import { Modal, OwnerPicker } from '@/components/ui';

export default function ApplyTemplate({ onClose, dealId = '', clientId = '', modules = null }) {
  const { state, actions } = useStore();
  const access = useAccess();
  const templates = (state.templates || []).filter((t) => t.items.length);
  // Where they can go: as New task (team boards you can edit in those modules; a deal's tasks on Pipeline › Demos).
  const fits = state.boards.filter((b) => hasOwner(b) && !b.owner && access.canEditBoard(b)
    && (!modules || modules.includes(b.module)) && (dealId ? hasDeal(b) : !isDealTasks(b)));
  const dealHome = dealId && fits.find(isDealTasks);
  const targets = dealHome ? [dealHome] : fits;
  const [f, setF] = useState({ template: templates[0]?.id || '', board: targets[0]?.id || '', owner: state.me, start: localYmd() });
  const [err, setErr] = useState('');
  const set = (k, v) => { setErr(''); setF((x) => ({ ...x, [k]: v })); };
  const board = targets.find((b) => b.id === f.board) || null;
  const template = templates.find((t) => t.id === f.template) || null;
  const tasks = template ? templateTasks(template, { start: f.start }) : [];
  const ownerName = state.users.find((u) => u.id === f.owner)?.name || '';

  const submit = (e) => {
    e.preventDefault();
    if (!template) { setErr('Pick a template'); return; }
    if (!board) { setErr('Pick where they go'); return; }
    if (f.owner && !canEditBoard(state, board, f.owner)) { setErr(`${ownerName} can’t edit ${boardTitle(state, board)}: pick another owner`); return; }
    const n = actions.applyTemplate(template.id, { boardId: board.id, owner: f.owner, start: f.start, dealId, clientId });
    if (!n) { setErr('Couldn’t add these tasks'); return; }
    onClose();
  };

  return (
    <Modal open onClose={onClose} title="From template" width={480}>
      {!templates.length ? <p className="dim">No templates yet. Admins add them in Settings → Templates.</p>
        : !targets.length ? <p className="dim">There’s no board here you can add to.</p> : (
          <form className="flex flex-col gap-3" onSubmit={submit}>
            <label className="flex flex-col gap-1.5"><span className="text-[12px] dimmer">Template</span>
              <select className="field" value={f.template} onChange={(e) => set('template', e.target.value)} autoFocus>
                {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
            {targets.length > 1 && (
              <label className="flex flex-col gap-1.5"><span className="text-[12px] dimmer">Where</span>
                <select className="field" value={f.board} onChange={(e) => set('board', e.target.value)}>
                  {BOARD_MODULES.map((m) => targets.some((b) => areaOf(b) === m) && (
                    <optgroup key={m} label={MODULE_LABELS[m]}>
                      {targets.filter((b) => areaOf(b) === m).map((b) => <option key={b.id} value={b.id}>{boardTitle(state, b)}</option>)}
                    </optgroup>
                  ))}
                </select>
              </label>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5"><span className="text-[12px] dimmer">Owner</span>
                <div className="flex h-[42px] items-center"><OwnerPicker value={f.owner ? [f.owner] : []} board={board} size={32} onChange={(v) => set('owner', v)} /></div>
              </div>
              <label className="flex flex-col gap-1.5"><span className="text-[12px] dimmer">Start</span>
                <input type="date" className="field" value={f.start} onChange={(e) => set('start', e.target.value)} />
              </label>
            </div>
            {tasks.length > 0 && (
              <ul className="flex flex-col gap-1 rounded-2xl bg-white/[0.05] p-3 text-[13px]">
                {tasks.map((x, i) => (
                  <li key={i} className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0">{x.name}</span>
                    <span className="shrink-0 dimmer tnum">{x.due ? shortDate(x.due) : ''}</span>
                  </li>
                ))}
              </ul>
            )}
            {err && <p role="alert" className="text-[12.5px] text-rose-200">{err}</p>}
            <div className="flex justify-end">
              <button type="submit" className="btn-primary inline-flex h-10 items-center rounded-full px-5 font-semibold">
                Add {tasks.length} {tasks.length === 1 ? 'task' : 'tasks'}
              </button>
            </div>
          </form>
        )}
    </Modal>
  );
}
