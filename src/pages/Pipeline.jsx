// Pipeline (docs/PHASE2.md §14, §21, §31): HubSpot's deals. A board with a column per stage (each with its count, total
// and weighted amount) through Closed won and Closed lost, or a table; a deal's record at #/pipeline/<id>, with its
// company and contacts. Closed won makes the deal's company a customer (Pipeline and Clients edit, as Make client did).
import { useCallback, useMemo, useState } from 'react';
import { BarChart3, Building2, Hourglass, MoreHorizontal, PieChart, CalendarDays, Columns3, List, StickyNote, Trash2, Trophy, XCircle } from 'lucide-react';
import { useStore, useUsers } from '@/data/store';
import { ALL_STAGES, DEAL_PRIORITIES, DEAL_STAGES, LEADS, LOST, STAGE_PROBABILITY, WON, dealStage, leadOf } from '@/data/boards';
import { useAccess } from '@/lib/access';
import { Avatar, ConfirmModal, KpiRow, Modal, PageHeader, Popover, Segmented } from '@/components/ui';
import { compactMoney, localYmd, shortDate } from '@/lib/format';
import { teamBoards } from '@/lib/boards';
import Board from '@/components/board/Board';
import LeadIcon from '@/components/LeadIcon';
import IndexTable from '@/components/crm/IndexTable';
import { CreateContact, CreateDeal, parseAmountText } from '@/components/crm/CreateForms';
import {
  AssocPicker, AssocRow, InlineSelect, Monogram, OwnerCell, Panel, PanelAction, Property, QuickAction, RecordCard, RecordLayout,
} from '@/components/crm/Record';
import { Links, NextSteps, Timeline } from '@/components/crm/Profile';
import Proposals from '@/components/crm/Proposals';
import {
  LIFECYCLES, allContacts, canEditCompany, companyIdOf, dealOrg, findCompany, findContact, forecast, isOpen, lifecycleOf, pipelineReport, weighted,
  STUCK_DAYS, closedByMonth, daysSince, isStuck,
} from '@/lib/companies';
import { cn } from '@/lib/cn';

const PRIORITY_BG = { P1: 'bg-rose-500', P2: 'bg-amber-500', P3: 'bg-sky-500' };
const href = (id) => `#/pipeline/${encodeURIComponent(id)}`;
const LEAD_FILTER = [
  { id: '', label: 'All' },
  ...Object.entries(LEADS).map(([id, l]) => ({ id, label: l.label, icon: (p) => <LeadIcon lead={id} decorative {...p} /> })),
];
const STAGE_TINT = { [WON]: 'rgba(31,191,134,.22)', [LOST]: 'rgba(226,68,92,.16)' };
// The Board or Table layout, kept while Cortex stays open.
const LAYOUT = { view: 'board' };
const sum = (list, f = (d) => Number(d.value) || 0) => list.reduce((t, d) => t + f(d), 0);

export default function Pipeline({ sub }) {
  const { state } = useStore();
  if (sub && state.deals.some((d) => d.id === sub)) return <DealRecord id={sub} />;
  if (sub) {
    return (
      <div>
        <a href="#/pipeline" className="text-[13px] font-semibold dim hover:text-white">← Pipeline</a>
        <p className="mt-6 dim">This deal isn’t here any more.</p>
      </div>
    );
  }
  return <PipelineIndex />;
}

/** Moving a deal to a closed stage asks first: Closed won makes its company a customer; Closed lost asks why. */
function useCloser() {
  const { state, actions } = useStore();
  const access = useAccess();
  const [closing, setClosing] = useState(null); // { id, stage }
  const [reason, setReason] = useState('');
  const canWin = access.canEdit('pipeline') && access.canEdit('clients');
  const move = (id, stage) => {
    const deal = state.deals.find((d) => d.id === id);
    if (!deal || dealStage(deal) === stage) return;
    if (stage === WON || stage === LOST) { setReason(''); setClosing({ id, stage }); return; }
    actions.moveDeal(id, stage);
  };
  const deal = closing && state.deals.find((d) => d.id === closing.id);
  const org = deal ? dealOrg(state, deal) : '';
  const done = () => setClosing(null);
  const dialogs = (
    <>
      <ConfirmModal open={closing?.stage === WON && canWin} onClose={done} action="Mark as won" title={`Mark ${deal?.name || ''} as won?`}
        onConfirm={() => { actions.convertDeal(closing.id); done(); }}>
        {org} becomes a customer and moves to Clients for onboarding.
      </ConfirmModal>
      <Modal open={closing?.stage === WON && !canWin} onClose={done} title="Ask a Clients editor">
        <p className="dim">Marking a deal won makes {org || 'its company'} a customer, which needs edit access to Clients.</p>
      </Modal>
      <Modal open={closing?.stage === LOST} onClose={done} title={`Mark ${deal?.name || ''} as lost?`}>
        <form className="flex flex-col gap-3" onSubmit={(e) => {
          e.preventDefault();
          actions.moveDeal(closing.id, LOST);
          actions.updateDeal(closing.id, { lostReason: reason, ...(deal?.closeDate ? {} : { closeDate: localYmd() }) });
          done();
        }}>
          <input className="field" placeholder="Closed lost reason (optional)" aria-label="Closed lost reason" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
          <button type="submit" className="btn-primary rounded-full h-11 font-semibold">Mark as lost</button>
        </form>
      </Modal>
    </>
  );
  return { move, dialogs, canWin };
}

function PipelineIndex() {
  const { state, actions } = useStore();
  const users = useUsers();
  const access = useAccess();
  const editable = access.canEdit('pipeline');
  const [view, setView] = useState(() => LAYOUT.view);
  const [lead, setLead] = useState('');
  const [owner, setOwner] = useState('');
  const [over, setOver] = useState(null);
  const [adding, setAdding] = useState(null); // the stage New deal starts in
  const { move, dialogs } = useCloser();
  const lists = teamBoards(state, 'pipeline').filter(access.canViewBoard);
  const shown = useMemo(() => state.deals.filter((d) => (!lead || leadOf(findCompany(state, companyIdOf(d)) || d) === lead || leadOf(d) === lead)
    && (!owner || d.contact === owner)), [state, lead, owner]);
  const open = shown.filter(isOpen);
  const won = shown.filter((d) => dealStage(d) === WON);
  const drop = (stage) => (editable ? {
    onDragOver: (e) => { e.preventDefault(); setOver(stage); },
    onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(null); },
    onDrop: (e) => { e.preventDefault(); setOver(null); const id = e.dataTransfer.getData('text/plain'); if (id) move(id, stage); },
  } : {});
  const closeNew = useCallback(() => setAdding(null), []);
  const [removing, setRemoving] = useState(null); // deals to delete
  // Selected rows (§39): owner, priority and an open stage for any you can edit; a won deal keeps its stage and is never
  // deleted here (it made a customer). Closed won and Closed lost are set one deal at a time (they ask first).
  const bulk = (picked, clear) => {
    if (!editable) return <span className="dimmer">View only</span>;
    const notWon = picked.filter((d) => dealStage(d) !== WON);
    const each = (list, f) => { list.forEach(f); clear(); };
    return (
      <>
        <select className="field !w-auto !rounded-full !py-1 text-[13px]" aria-label="Assign owner" value=""
          onChange={(e) => each(picked, (d) => actions.updateDeal(d.id, { contact: e.target.value }))}>
          <option value="" disabled>Assign owner…</option>
          {dealOwners.filter((o) => o.value).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        {notWon.length > 0 && (
          <select className="field !w-auto !rounded-full !py-1 text-[13px]" aria-label="Move to stage" value=""
            onChange={(e) => each(notWon, (d) => actions.moveDeal(d.id, e.target.value))}>
            <option value="" disabled>Move to…</option>
            {DEAL_STAGES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        )}
        <select className="field !w-auto !rounded-full !py-1 text-[13px]" aria-label="Set priority" value=""
          onChange={(e) => each(picked, (d) => actions.updateDeal(d.id, { priority: e.target.value }))}>
          <option value="" disabled>Priority…</option>
          {DEAL_PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        {notWon.length > 0 && (
          <button type="button" onClick={() => setRemoving({ list: notWon, clear })} className="inline-flex h-8 items-center gap-1 rounded-full px-3 font-semibold text-rose-200 hover:bg-white/10">
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />Delete{notWon.length < picked.length ? ` ${notWon.length}` : ''}
          </button>
        )}
      </>
    );
  };
  const ownerOptions = [{ id: '', label: 'Everyone' }, { id: state.me, label: 'My deals' }];
  const dealOwners = [{ value: '', label: 'No owner' }, ...state.users.filter((u) => u.active !== false).map((u) => ({ value: u.id, label: u.name }))];

  const columns = [
    {
      id: 'name', label: 'Deal name', fixed: true, get: (d) => d.name,
      render: (d) => <a href={href(d.id)} className="flex min-w-[180px] items-center gap-2"><LeadIcon lead={leadOf(d)} className="shrink-0" /><span className="hover:underline">{d.name}</span></a>,
    },
    { id: 'stage', label: 'Deal stage', get: (d) => ALL_STAGES.indexOf(dealStage(d)), text: dealStage, render: (d) => (
      // Through the board's own move: Closed won and Closed lost ask first (Make client, the reason). A won deal stays won.
      <InlineSelect label="Deal stage" value={dealStage(d)} options={ALL_STAGES.filter((s) => s !== WON || access.canEdit('clients')).map((s) => ({ value: s, label: s }))} readOnly={!editable || dealStage(d) === WON} onSave={(v) => move(d.id, v)}>
        <span className="whitespace-nowrap rounded-full chip px-2.5 py-1 text-[12px]">{dealStage(d)}</span>
      </InlineSelect>
    ) },
    { id: 'amount', label: 'Amount', get: (d) => Number(d.value) || 0, render: (d) => <span className="font-bold tnum">{compactMoney(d.value)}</span> },
    { id: 'instage', label: 'Days in stage', get: (d) => (isOpen(d) ? daysSince(d.stageAt) ?? -1 : -1), text: (d) => (isOpen(d) ? String(daysSince(d.stageAt) ?? '') : ''), render: (d) => <InStage deal={d} /> },
    { id: 'created', label: 'Create date', hidden: true, get: (d) => d.createdAt || '', render: (d) => (d.createdAt ? <span className="whitespace-nowrap">{shortDate(d.createdAt.slice(0, 10))}</span> : <span className="dimmer">—</span>) },
    { id: 'closed', label: 'Closed on', hidden: true, get: (d) => (isOpen(d) ? '' : d.closedAt || ''), render: (d) => (!isOpen(d) && d.closedAt ? <span className="whitespace-nowrap">{shortDate(d.closedAt.slice(0, 10))}</span> : <span className="dimmer">—</span>) },
    { id: 'close', label: 'Close date', get: (d) => d.closeDate, render: (d) => (d.closeDate ? <span className="whitespace-nowrap">{shortDate(d.closeDate)}</span> : <span className="dimmer">—</span>) },
    { id: 'owner', label: 'Deal owner', get: (d) => users[d.contact]?.name || '', render: (d) => <InlineSelect label="Deal owner" value={d.contact || ''} options={dealOwners} readOnly={!editable} onSave={(v) => actions.updateDeal(d.id, { contact: v })}><OwnerCell userId={d.contact} /></InlineSelect> },
    {
      id: 'company', label: 'Company', get: (d) => findCompany(state, companyIdOf(d))?.name || '',
      render: (d) => { const c = findCompany(state, companyIdOf(d)); return c ? <a href={`#/companies/${encodeURIComponent(c.id)}`} className="hover:underline">{c.name}</a> : <span className="dimmer">—</span>; },
    },
    { id: 'lead', label: 'Lead', hidden: true, get: (d) => leadOf(d), text: (d) => LEADS[leadOf(d)]?.label || '', render: (d) => (leadOf(d) ? LEADS[leadOf(d)].label : <span className="dimmer">—</span>) },
    { id: 'weighted', label: 'Weighted amount', hidden: true, get: weighted, render: (d) => <span className="tnum">{compactMoney(weighted(d))}</span> },
    { id: 'priority', label: 'Priority', hidden: true, get: (d) => d.priority, render: (d) => <span className={cn('rounded-full px-2 text-[11px] font-bold', PRIORITY_BG[d.priority])}>{d.priority}</span> },
    { id: 'next', label: 'Next step', hidden: true, get: (d) => d.next, render: (d) => d.next || <span className="dimmer">—</span> },
  ];

  return (
    <div>
      <PageHeader title="Pipeline" action={editable ? 'Create deal' : undefined} onAction={() => setAdding(DEAL_STAGES[0])} />
      <KpiRow items={[
        { value: open.length, label: 'Open deals', tint: '#94a3b8' },
        { value: compactMoney(sum(open)), label: 'Open deal amount', tint: '#7c3aed' },
        { value: compactMoney(sum(open, weighted)), label: 'Weighted amount', tint: '#0f9f8f' },
        { value: compactMoney(sum(won)), label: `Won (${won.length})`, tint: '#f59e0b' },
      ]} />
      <div className="mt-6 flex flex-wrap items-center gap-2">
        <Segmented label="Layout" value={view} onChange={(v) => { LAYOUT.view = v; setView(v); }} options={[{ id: 'board', label: 'Board', icon: Columns3 }, { id: 'table', label: 'Table', icon: List }, { id: 'forecast', label: 'Forecast', icon: BarChart3 }, { id: 'reports', label: 'Reports', icon: PieChart }]} />
        <Segmented label="Lead" options={LEAD_FILTER} value={lead} onChange={setLead} />
        <Segmented label="Owner" options={ownerOptions} value={owner} onChange={setOwner} />
      </div>
      {view === 'reports' ? <Reports deals={shown} /> : view === 'forecast' ? <Forecast deals={shown} /> : view === 'table' ? (
        <div className="mt-2">
          <IndexTable peek="deal" memory="deals" rows={shown} columns={columns} noun="deals" searchLabel="Search deals or companies"
            views={[{ id: 'all', label: 'All deals' }, { id: 'open', label: 'Open', filter: isOpen }, { id: 'won', label: 'Closed won', filter: (d) => dealStage(d) === WON }, { id: 'lost', label: 'Closed lost', filter: (d) => dealStage(d) === LOST }]}
            filters={[
              { id: 'stage', label: 'Stage', options: ALL_STAGES.map((s) => ({ value: s, label: s })), test: (d, v) => dealStage(d) === v },
              { id: 'priority', label: 'Priority', options: DEAL_PRIORITIES.map((p) => ({ value: p, label: p })), test: (d, v) => d.priority === v },
            ]}
            textOf={(d) => [d.name, dealOrg(state, d), d.next].join(' ')} bulk={bulk} />
          <ConfirmModal open={Boolean(removing)} onClose={() => setRemoving(null)}
            title={`Delete ${removing?.list.length === 1 ? removing.list[0].name : `${removing?.list.length} deals`}?`}
            onConfirm={() => { removing.list.forEach((d) => actions.removeDeal(d.id)); removing.clear(); setRemoving(null); }}>
            Their notes, meetings and links go too. Their companies and contacts stay.
          </ConfirmModal>
        </div>
      ) : (
        <div className="mt-4 overflow-x-auto scroll-thin pb-2">
          <div className="grid gap-3 min-w-[1500px]" style={{ gridTemplateColumns: `repeat(${ALL_STAGES.length}, minmax(0, 1fr))` }}>
            {ALL_STAGES.map((stage) => {
              const items = shown.filter((d) => dealStage(d) === stage);
              return (
                <div key={stage} className={cn('flex flex-col rounded-[22px] glass p-2.5', over === stage && 'drag-over')} style={STAGE_TINT[stage] ? { background: STAGE_TINT[stage] } : undefined} {...drop(stage)}>
                  <div className="mb-2 px-1.5 pt-1">
                    <div className="flex items-center justify-between gap-2 text-[13px] font-bold uppercase tracking-wide">
                      <span className="truncate">{stage}</span><span className="rounded-full chip px-2 text-[12px] tnum normal-case">{items.length}</span>
                    </div>
                  </div>
                  <div className="flex min-h-[90px] flex-1 flex-col gap-2">
                    {items.map((d) => <DealCard key={d.id} d={d} draggable={editable && !d.clientId} />)}
                    {editable && !STAGE_TINT[stage] && (
                      <button type="button" onClick={() => setAdding(stage)} className="rounded-2xl px-2 py-1.5 text-left text-[12.5px] font-semibold dimmer hover:bg-white/10 hover:text-white">+ Create deal</button>
                    )}
                  </div>
                  <div className="mt-2 border-t border-white/15 px-1.5 pt-2 text-[12px] dim">
                    <div className="flex justify-between gap-2"><span>Total</span><span className="font-bold tnum text-white">{compactMoney(sum(items))}</span></div>
                    <div className="flex justify-between gap-2"><span>Weighted ({Math.round(STAGE_PROBABILITY[stage] * 100)}%)</span><span className="tnum">{compactMoney(sum(items, weighted))}</span></div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {lists.map((b) => (
        <section key={b.id} className="mt-12">
          <Board board={b} embedded />
        </section>
      ))}
      {adding && <CreateDeal open onClose={closeNew} stage={adding} />}
      {dialogs}
    </div>
  );
}

// Open deals by the month they should close (§37): a bar per month (total, with the weighted part solid), then each
// month's deals.
const pct = (x) => (x == null ? '—' : `${Math.round(x * 100)}%`);

/** Reports (§41): win rate and average won deal, the stage funnel, and the pipeline by owner and by lead, for the deals
 *  the Lead and Owner filters above leave. */
function Reports({ deals }) {
  const users = useUsers();
  const r = pipelineReport(deals);
  const top = Math.max(1, ...r.funnel.map((f) => f.reached));
  // 0023's stage times: closed by month and stuck deals (none before it has run).
  const months = closedByMonth(deals, localYmd());
  const topWon = Math.max(1, ...months.map((m) => m.wonValue));
  const stuck = deals.filter((d) => isStuck(d)).sort((a, b) => (a.stageAt || '').localeCompare(b.stageAt || ''));
  const cycles = deals.filter((d) => dealStage(d) === WON && d.createdAt && d.closedAt).map((d) => (new Date(d.closedAt) - new Date(d.createdAt)) / 86400000);
  const cycle = cycles.length ? Math.round(cycles.reduce((x, y) => x + y, 0) / cycles.length) : null;
  const table = (title, rows, nameOf) => (
    <section className="glass rounded-[18px] p-5">
      <h2 className="text-[15px] font-bold">{title}</h2>
      <div className="-mx-2 mt-3 overflow-x-auto scroll-thin px-2">
        <table className="w-full min-w-[520px] text-[13.5px]">
          <thead><tr className="text-left text-[12px] uppercase tracking-wide dimmer">
            <th className="py-2 pr-3 font-semibold">{title.replace('By ', '')}</th>
            <th className="py-2 pr-3 text-right font-semibold">Open</th><th className="py-2 pr-3 text-right font-semibold">Open amount</th>
            <th className="py-2 pr-3 text-right font-semibold">Weighted</th><th className="py-2 pr-3 text-right font-semibold">Won</th>
            <th className="py-2 text-right font-semibold">Win rate</th>
          </tr></thead>
          <tbody>
            {rows.map((o) => (
              <tr key={o.key || 'none'} className="border-t rowline">
                <td className="py-2.5 pr-3">{nameOf(o.key)}</td>
                <td className="py-2.5 pr-3 text-right tnum">{o.open}</td>
                <td className="py-2.5 pr-3 text-right font-bold tnum">{compactMoney(o.openValue)}</td>
                <td className="py-2.5 pr-3 text-right tnum">{compactMoney(o.weighted)}</td>
                <td className="py-2.5 pr-3 text-right tnum">{o.won ? `${o.won} · ${compactMoney(o.wonValue)}` : '0'}</td>
                <td className="py-2.5 text-right tnum">{pct(o.won + o.lost ? o.won / (o.won + o.lost) : null)}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={6} className="py-6 text-center dimmer">No deals.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
  return (
    <div className="mt-4 space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ['Win rate', pct(r.winRate), `${r.won} won · ${r.lost} lost`],
          ['Average won deal', r.avgWon == null ? '—' : compactMoney(r.avgWon), cycle != null ? `${cycle} days to win on average` : `${compactMoney(r.wonValue)} won in all`],
          ['Open pipeline', compactMoney(r.openValue), `${r.open} open deals`],
          ['Weighted', compactMoney(r.weighted), r.openValue ? `${pct(r.weighted / r.openValue)} of open` : '—'],
        ].map(([label, value, sub]) => (
          <div key={label} className="glass rounded-[18px] p-4 md:p-5">
            <div className="text-[12.5px] dim">{label}</div>
            <div className="mt-2 text-[26px] font-bold leading-none tracking-[-0.03em] tnum">{value}</div>
            <div className="mt-2 text-[12px] dimmer">{sub}</div>
          </div>
        ))}
      </div>
      <section className="glass rounded-[18px] p-5">
        <h2 className="text-[15px] font-bold" title="Deals that reached each stage: won deals, and lost ones up to the stage they were lost from">Funnel</h2>
        <ol className="mt-4 space-y-2.5">
          {r.funnel.map((f, i) => (
            <li key={f.stage} className="grid grid-cols-[110px_1fr] items-center gap-3 text-[13px] sm:grid-cols-[150px_1fr_150px]">
              <span className="truncate dim">{f.stage}</span>
              <span className="h-7 overflow-hidden rounded-lg bg-white/5">
                <span className="flex h-full items-center rounded-lg bg-[var(--accent)] px-2 text-[12px] font-semibold tnum"
                  style={{ width: `${Math.max(f.reached ? 8 : 0, (f.reached / top) * 100)}%` }}>{f.reached}</span>
              </span>
              <span className="col-start-2 text-[12px] dimmer sm:col-start-auto sm:text-right">
                {f.count} here · {compactMoney(f.value)}{i > 0 && r.funnel[i - 1].reached ? ` · ${pct(f.reached / r.funnel[i - 1].reached)} on` : ''}
              </span>
            </li>
          ))}
        </ol>
      </section>
      <div className="grid gap-4 xl:grid-cols-2">
        {months.some((m) => m.won || m.lost) && (
          <section className="glass rounded-[18px] p-5 xl:col-span-2">
            <h2 className="text-[15px] font-bold">Closed by month</h2>
            <div className="-mx-2 mt-4 overflow-x-auto scroll-thin px-2">
              <div className="flex h-[180px] min-w-[520px] items-end gap-3" role="list" aria-label="Deals closed by month">
                {months.map((m) => (
                  <div key={m.key} role="listitem" className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5"
                    aria-label={`${m.label}: ${m.won} won (${compactMoney(m.wonValue)}), ${m.lost} lost${m.days != null ? `, ${m.days} days to win` : ''}`}>
                    <span className="text-[12px] font-bold tnum">{m.wonValue ? compactMoney(m.wonValue) : ''}</span>
                    <span className="w-full max-w-[64px] rounded-t-lg bg-emerald-400/80" style={{ height: `${(m.wonValue / topWon) * 100}%`, minHeight: m.won ? 6 : 0 }} />
                    <span className="text-[12px] font-semibold">{m.label}</span>
                    <span className="text-[11px] dimmer tnum">{m.won} won · {m.lost} lost</span>
                    <span className="text-[11px] dimmer tnum">{m.days != null ? `${m.days}d to win` : ' '}</span>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}
        {stuck.length > 0 && (
          <section className="glass rounded-[18px] p-5 xl:col-span-2">
            <h2 className="text-[15px] font-bold">Stuck <span className="ml-1 dimmer tnum">{stuck.length}</span></h2>
            <ul className="mt-3 divide-y divide-white/10">
              {stuck.map((d) => (
                <li key={d.id}><a href={href(d.id)} className="flex items-center justify-between gap-3 py-2.5 text-[13.5px] hover:underline">
                  <span className="min-w-0 truncate font-semibold">{d.name}</span>
                  <span className="flex shrink-0 items-center gap-3"><span className="font-bold tnum">{compactMoney(d.value)}</span><InStage deal={d} long /></span>
                </a></li>
              ))}
            </ul>
          </section>
        )}
        {table('By owner', r.owners, (k) => (k && users[k] ? <OwnerCell userId={k} /> : <span className="dimmer">No owner</span>))}
        {table('By lead', r.leads, (k) => (k ? <span className="inline-flex items-center gap-2"><LeadIcon lead={k} />{LEADS[k].label}</span> : <span className="dimmer">Not set</span>))}
      </div>
    </div>
  );
}

function Forecast({ deals }) {
  const { state } = useStore();
  const buckets = forecast(deals, localYmd());
  const max = Math.max(1, ...buckets.map((b) => b.total));
  const [open, setOpen] = useState('');
  return (
    <div className="mt-4 glass rounded-[18px] p-5">
      <div className="-mx-2 overflow-x-auto scroll-thin px-2">
      <div className="flex h-[220px] min-w-[600px] items-end gap-2 sm:gap-3" role="list" aria-label="Forecast by close month">
        {buckets.map((b) => (
          <button key={b.key} type="button" role="listitem" onClick={() => setOpen((o) => (o === b.key ? '' : b.key))} aria-expanded={open === b.key}
            aria-label={`${b.label}: ${b.count} deals, ${compactMoney(b.total)}, weighted ${compactMoney(b.weighted)}`}
            className={cn('group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5 rounded-xl px-1 pb-1 pt-2', open === b.key ? 'bg-white/10' : 'hover:bg-white/5')}>
            <span className="text-[11.5px] font-semibold tnum">{b.total ? compactMoney(b.total) : ''}</span>
            <span className="relative w-full max-w-[56px] overflow-hidden rounded-t-md bg-[rgba(91,99,246,.28)]" style={{ height: `${Math.max(b.total ? 4 : 0, (b.total / max) * 150)}px` }}>
              <span className="absolute inset-x-0 bottom-0 bg-[var(--accent)]" style={{ height: `${b.total ? (b.weighted / b.total) * 100 : 0}%` }} />
            </span>
            <span className={cn('w-full truncate text-center text-[11.5px]', b.key === 'late' ? 'text-rose-300' : 'dim')}>{b.label}</span>
            <span className="text-[11px] dimmer tnum">{b.count}</span>
          </button>
        ))}
      </div>
      </div>
      <div className="mt-3 flex items-center gap-4 text-[12px] dim">
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[var(--accent)]" />Weighted</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[rgba(91,99,246,.28)]" />Total</span>
      </div>
      {open && (() => {
        const b = buckets.find((x) => x.key === open);
        return (
          <ul className="mt-4 divide-y divide-[var(--line)] border-t border-[var(--line)]">
            {b.deals.map((d) => (
              <li key={d.id}>
                <a href={href(d.id)} className="flex items-center gap-3 py-2.5 hover:bg-white/5">
                  <span className="min-w-0 flex-1 truncate font-semibold">{d.name}</span>
                  <span className="hidden truncate text-[12.5px] dimmer sm:block">{dealOrg(state, d) !== d.name ? dealOrg(state, d) : ''}</span>
                  <span className="text-[12.5px] dim">{dealStage(d)}</span>
                  <span className="w-16 text-right text-[12.5px] dim">{d.closeDate ? shortDate(d.closeDate) : '—'}</span>
                  <span className="w-16 text-right font-bold tnum">{compactMoney(d.value)}</span>
                </a>
              </li>
            ))}
            {!b.deals.length && <li className="py-3 dimmer">No deals.</li>}
          </ul>
        );
      })()}
    </div>
  );
}

/** How long an open deal has been in its stage (0023): "12d", amber once it's stuck. Nothing without stage times. */
function InStage({ deal, long = false }) {
  const days = isOpen(deal) ? daysSince(deal.stageAt) : null;
  if (days == null) return null;
  const stuck = isStuck(deal);
  const text = long ? `${days} day${days === 1 ? '' : 's'} in ${dealStage(deal)}` : `${days}d`;
  return (
    <span title={`${days} day${days === 1 ? '' : 's'} in ${dealStage(deal)}${stuck ? ` (stuck: ${STUCK_DAYS}+ days)` : ''}`}
      className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[11px] font-semibold tnum', stuck ? 'bg-amber-400/20 text-amber-200' : 'dimmer')}>
      {stuck && <Hourglass className="h-3 w-3" aria-hidden="true" />}{text}
    </span>
  );
}

function DealCard({ d, draggable }) {
  const { state } = useStore();
  const company = findCompany(state, companyIdOf(d));
  const people = (d.contactIds || []).map((id) => findContact(state, id)).filter(Boolean);
  return (
    <a href={href(d.id)} data-deal={d.id} draggable={draggable} onDragStart={draggable ? (e) => e.dataTransfer.setData('text/plain', d.id) : undefined}
      className={cn('float block rounded-[16px] chip p-3 hover:bg-white/20', draggable && 'cursor-grab active:cursor-grabbing')}
      style={leadOf(d) ? { boxShadow: `inset 3px 0 0 ${LEADS[leadOf(d)].edge}` } : undefined}>
      <div className="flex items-start justify-between gap-2">
        <span className="min-w-0 font-bold leading-snug break-words">{d.name}</span>
        <span className={cn('shrink-0 rounded-full px-1.5 text-[10.5px] font-bold', PRIORITY_BG[d.priority])}>{d.priority}</span>
      </div>
      {company && company.name !== d.name && <div className="mt-0.5 flex items-center gap-1 truncate text-[12px] dim"><Building2 className="h-3 w-3 shrink-0" aria-hidden="true" />{company.name}</div>}
      <div className="mt-1.5 text-[12.5px]"><span className="dimmer">Amount: </span><span className="font-extrabold tnum">{compactMoney(d.value)}</span></div>
      {d.closeDate && <div className="text-[12px]"><span className="dimmer">Close date: </span>{shortDate(d.closeDate)}</div>}
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5">
          {d.contact && <Avatar userId={d.contact} size={22} />}
          <InStage deal={d} />
        </span>
        {people.length > 0 && <span className="truncate text-[11.5px] dimmer">{people.map((p) => p.name || p.email).join(', ')}</span>}
      </div>
    </a>
  );
}

// ── A deal's record ──────────────────────────────────────────────────────────────────────────────────────────────

function DealRecord({ id }) {
  const { state, actions } = useStore();
  const access = useAccess();
  const deal = state.deals.find((d) => d.id === id);
  const editable = access.canEdit('pipeline');
  const { move, dialogs, canWin } = useCloser();
  const [picking, setPicking] = useState(''); // 'company' | 'contact'
  const [making, setMaking] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const company = findCompany(state, companyIdOf(deal));
  const people = (deal.contactIds || []).map((cid) => findContact(state, cid)).filter(Boolean);
  const stage = dealStage(deal);
  const won = Boolean(deal.clientId) || stage === WON;
  const save = (k) => (v) => actions.updateDeal(deal.id, { [k]: v });
  const stageOptions = ALL_STAGES.filter((s) => s !== WON || canWin || stage === WON).map((s) => ({ value: s, label: s }));
  const candidates = allContacts(state).filter((x) => !(deal.contactIds || []).includes(x.id));

  const left = (
    <>
      <RecordCard badge={<Monogram name={deal.name} size={52} square color="#f59e0b" />} title={deal.name}
        subtitle={<span className="flex flex-wrap items-center gap-x-2"><span className="font-extrabold text-white tnum">{compactMoney(deal.value)}</span>
          <span>{stage}</span>{deal.closeDate && <span>· Close date {shortDate(deal.closeDate)}</span>}<InStage deal={deal} long /></span>}
        actions={(
          <>
            <QuickAction icon={StickyNote} label="Note" onClick={() => document.getElementById('deal-activity')?.scrollIntoView({ behavior: 'smooth' })} />
            {editable && !won && canWin && <QuickAction icon={Trophy} label="Won" onClick={() => move(deal.id, WON)} />}
            {editable && !won && stage !== LOST && <QuickAction icon={XCircle} label="Lost" onClick={() => move(deal.id, LOST)} />}
            {company && <QuickAction icon={Building2} label="Company" href={`#/companies/${encodeURIComponent(company.id)}`} />}
            {editable && !won && <MoreAction onDelete={() => setConfirm(true)} />}
          </>
        )} />
      <Panel title="About this deal">
        <Property label="Deal name" value={deal.name} onSave={save('name')} readOnly={!editable} />
        <Property label="Amount (AUD / yr)" kind="number" value={deal.value ? String(deal.value) : ''} readOnly={!editable}
          display={deal.value ? compactMoney(deal.value) : ''} onSave={(v) => { const n = parseAmountText(v); if (n !== null) save('value')(n); }} />
        <Property label="Deal stage" kind="select" value={stage} options={stageOptions} readOnly={!editable || won} onSave={(v) => move(deal.id, v)} />
        <Property label="Close date" kind="date" value={deal.closeDate} display={deal.closeDate && shortDate(deal.closeDate)} onSave={save('closeDate')} readOnly={!editable} />
        <Property label="Deal owner" kind="person" value={deal.contact} onSave={save('contact')} readOnly={!editable} />
        <Property label="Priority" kind="select" value={deal.priority} options={DEAL_PRIORITIES.map((p) => ({ value: p, label: p }))} onSave={save('priority')} readOnly={!editable} />
        <Property label="Lead" kind="select" value={leadOf(deal)} onSave={save('source')} readOnly={!editable}
          options={[{ value: '', label: 'Not set' }, ...Object.entries(LEADS).map(([k, l]) => ({ value: k, label: l.title }))]}
          display={leadOf(deal) && <span className="inline-flex items-center gap-1.5"><LeadIcon lead={leadOf(deal)} decorative />{LEADS[leadOf(deal)].title}</span>} />
        <Property label="Next step" value={deal.next} onSave={save('next')} readOnly={!editable} />
        {deal.sector && <Property label="Industry" value={deal.sector} onSave={save('sector')} readOnly={!editable} />}
        {stage === LOST && <Property label="Closed lost reason" value={deal.lostReason} onSave={save('lostReason')} readOnly={!editable} />}
        {stage === LOST && deal.lostFrom && <Property label="Lost from" value={deal.lostFrom} readOnly />}
        {deal.createdAt && <Property label="Create date" value={shortDate(deal.createdAt.slice(0, 10))} readOnly />}
        {deal.closedAt && !isOpen(deal) && <Property label={stage === LOST ? 'Closed lost on' : 'Closed won on'} value={shortDate(deal.closedAt.slice(0, 10))} readOnly />}
      </Panel>
    </>
  );

  const right = (
    <>
      <Panel title="Company" count={company ? 1 : 0} action={editable && !won && !picking && <PanelAction label={company ? 'Change' : 'Add'} onClick={() => setPicking('company')} />}>
        {picking === 'company' && (
          <AssocPicker options={state.clients.filter((c) => c.id !== company?.id).map((c) => ({ id: c.id, label: c.name, sub: LIFECYCLES[lifecycleOf(c)].label }))}
            placeholder="Search companies" onCancel={() => setPicking('')} onPick={(cid) => { actions.updateDeal(deal.id, { companyId: cid }); setPicking(''); }} />
        )}
        {company ? (
          <ul className="flex flex-col gap-2">
            <AssocRow href={`#/companies/${encodeURIComponent(company.id)}`} badge={<Monogram name={company.name} size={30} square color={company.avatar || '#6366f1'} />}
              title={company.name} sub={[company.domain, LIFECYCLES[lifecycleOf(company)].label].filter(Boolean).join(' · ')}
              onRemove={editable && !won ? () => actions.updateDeal(deal.id, { companyId: '' }) : undefined} removeLabel={`Remove ${company.name}`} />
          </ul>
        ) : picking !== 'company' && <p className="dimmer">No company yet.</p>}
      </Panel>
      <Panel title="Contacts" count={people.length} action={editable && !picking && <PanelAction label="Add" onClick={() => setPicking('contact')} />}>
        {picking === 'contact' && (
          <AssocPicker options={candidates.map((x) => ({ id: x.id, label: x.name || x.email, sub: [x.email, findCompany(state, x.companyId)?.name].filter(Boolean).join(' · ') }))}
            placeholder="Search contacts" onCancel={() => setPicking('')}
            createLabel={canEditCompany(state, company) ? 'Create contact' : undefined} onCreate={canEditCompany(state, company) ? () => { setPicking(''); setMaking(true); } : undefined}
            onPick={(pid) => { actions.updateDeal(deal.id, { contactIds: [...(deal.contactIds || []), pid] }); setPicking(''); }} />
        )}
        {people.length ? (
          <ul className="flex flex-col gap-2">
            {people.map((x) => (
              <AssocRow key={x.id} href={`#/contacts/${encodeURIComponent(x.id)}`} badge={<Monogram name={x.name || x.email} size={30} color="#0ea5e9" />}
                title={x.name || x.email} sub={[x.role, x.email].filter(Boolean).join(' · ')}
                onRemove={editable ? () => actions.updateDeal(deal.id, { contactIds: deal.contactIds.filter((v) => v !== x.id) }) : undefined} removeLabel={`Remove ${x.name || x.email}`} />
            ))}
          </ul>
        ) : picking !== 'contact' && <p className="dimmer">No contacts yet.</p>}
      </Panel>
    </>
  );

  return (
    <RecordLayout back="#/pipeline" backLabel="Pipeline" left={left} right={right}>
      <StageBar stage={stage} options={stageOptions} onMove={editable && !won ? (s) => move(deal.id, s) : null} />
      <div id="deal-activity" className="mt-5 flex flex-col gap-7 rounded-[24px] glass glass-rim p-5">
        <NextSteps target={{ dealId: deal.id }} />
        <Proposals deal={deal} onWin={canWin && !won ? () => move(deal.id, WON) : undefined} />
        <Timeline target={{ dealId: deal.id }} emails />
        <Links target={{ dealId: deal.id }} />
      </div>
      {company && making && (
        <CreateContact open onClose={() => setMaking(false)} companyId={company.id}
          onCreated={(pid) => actions.updateDeal(deal.id, { contactIds: [...(deal.contactIds || []), pid] })} />
      )}
      {!company && making && (
        <CreateContact open onClose={() => setMaking(false)}
          onCreated={(pid) => actions.updateDeal(deal.id, { contactIds: [...(deal.contactIds || []), pid] })} />
      )}
      <ConfirmModal open={confirm} onClose={() => setConfirm(false)} title={`Delete ${deal.name}?`}
        onConfirm={() => { actions.removeDeal(deal.id); setConfirm(false); window.location.hash = '/pipeline'; }} />
      {dialogs}
    </RecordLayout>
  );
}

/** More on a deal's record: Delete deal, out of the way (a confirm follows). */
function MoreAction({ onDelete }) {
  const [anchor, setAnchor] = useState(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" ref={setAnchor} onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu"
        className="flex w-[58px] flex-col items-center gap-1 rounded-xl py-1 hover:bg-white/5">
        <span className="grid h-9 w-9 place-items-center rounded-full chip"><MoreHorizontal className="h-4 w-4" aria-hidden="true" /></span>
        <span className="text-[11.5px] dim">More</span>
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} width={180} align="right">
        <div role="menu" className="p-1.5">
          <button type="button" role="menuitem" onClick={() => { setOpen(false); onDelete(); }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13.5px] font-semibold text-rose-200 hover:bg-white/10">
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />Delete deal
          </button>
        </div>
      </Popover>
    </>
  );
}

/** The deal's stages as a row of steps (HubSpot's stage bar); a click moves it there. On a phone, one picker. */
function StageBar({ stage, options, onMove }) {
  const at = ALL_STAGES.indexOf(stage);
  const probability = <><CalendarDays className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />Probability {Math.round(STAGE_PROBABILITY[stage] * 100)}%</>;
  return (
    <>
    <div className="flex items-center gap-3 md:hidden">
      <label className="flex min-w-0 flex-1 items-center gap-2">
        <span className="text-[12.5px] dimmer">Stage</span>
        <select className="field !h-9 min-w-0 flex-1 !py-0 font-semibold" value={stage} disabled={!onMove} onChange={(e) => onMove?.(e.target.value)} aria-label="Deal stage">
          {(options || ALL_STAGES.map((s) => ({ value: s, label: s }))).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </label>
      <span className="shrink-0 text-[12px] dimmer">{probability}</span>
    </div>
    <ol className="hidden flex-wrap gap-1.5 md:flex" aria-label="Deal stage">
      {ALL_STAGES.map((s, i) => {
        const current = s === stage;
        const passed = stage !== LOST && i < at && s !== LOST;
        return (
          <li key={s}>
            <button type="button" disabled={!onMove || current} onClick={() => onMove?.(s)} aria-current={current ? 'step' : undefined}
              className={cn('inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-semibold',
                current ? (s === LOST ? 'bg-rose-500/80' : s === WON ? 'bg-emerald-500/80' : 'chip-on') : passed ? 'bg-white/25' : 'chip',
                onMove && !current && 'hover:bg-white/30')}>
              {s === WON && <Trophy className="h-3.5 w-3.5" aria-hidden="true" />}{s}
            </button>
          </li>
        );
      })}
      <li className="ml-auto self-center text-[12px] dimmer">{probability}</li>
    </ol>
    </>
  );
}
