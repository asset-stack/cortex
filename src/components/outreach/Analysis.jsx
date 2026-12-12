import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '@/data/store';
import { Segmented } from '@/components/ui';
import { periodRange } from '@/lib/outreach';
import { analyseOutreach } from '@/lib/outreachAnalysis';
import { localYmd, shortDate } from '@/lib/format';
import { cn } from '@/lib/cn';
import { pct } from './shared';

const PERIODS = [{ id: '30', label: '30 days' }, { id: '90', label: '90 days' }, { id: '180', label: '180 days' }];
const PAGE = 1000;
const MAX = 20000;

const GROUPS = [
  ['week', 'By week sent'], ['sector', 'By sector'], ['mailbox', 'By mailbox'], ['emails', 'By emails per prospect'],
  ['weekday', 'By day sent'], ['hour', 'By time sent'], ['subject', 'By subject length'], ['tier', 'By tier'],
];

function Kpi({ value, label, tint }) {
  return (
    <div className="glass glass-rim rounded-[22px] p-4" style={{ background: `linear-gradient(155deg, ${tint}99, ${tint}33)` }}>
      <div className="font-black text-[26px] leading-none tracking-[-0.03em] tnum">{value}</div>
      <div className="mt-2 text-[12.5px] dim">{label}</div>
    </div>
  );
}

/** One breakdown: each value's prospects, replies and reply rate, the bar scaled to the best rate in the table. */
function Table({ title, rows, week }) {
  if (!rows.length) return null;
  const top = Math.max(...rows.map((r) => r.replyRate), 0.0001);
  return (
    <section className="min-w-0 rounded-[26px] glass glass-rim p-5">
      <h2 className="font-extrabold text-[16px]">{title}</h2>
      <table className="mt-3 w-full text-[12.5px]">
        <thead>
          <tr className="dimmer text-left">
            <th className="py-1 font-normal" />
            <th className="py-1 pl-2 text-right font-normal">Prospects</th>
            <th className="py-1 pl-2 text-right font-normal">Replies</th>
            <th className="py-1 pl-3 font-normal">Reply rate</th>
            <th className="hidden py-1 text-right font-normal sm:table-cell">Bounced</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-t border-white/5">
              <td className="max-w-[9rem] truncate py-1.5 pr-2 dim">{week ? `Week of ${shortDate(r.key)}` : r.label}</td>
              <td className="py-1.5 text-right tnum">{r.started}</td>
              <td className="py-1.5 text-right tnum">{r.replied}</td>
              <td className="py-1.5 pl-3">
                <div className="flex items-center gap-2">
                  <div className="h-1.5 w-full min-w-[3rem] rounded-full bg-white/10" aria-hidden="true">
                    <div className="h-full rounded-full bg-[#0f9f6f]" style={{ width: `${(r.replyRate / top) * 100}%` }} />
                  </div>
                  <span className="w-12 shrink-0 text-right tnum font-semibold">{pct(r.replyRate)}</span>
                </div>
              </td>
              <td className="hidden py-1.5 text-right tnum dim sm:table-cell">{pct(r.bounceRate)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

const replyTime = (h) => (h == null ? '—' : h < 48 ? `${Math.max(1, Math.round(h))}h` : `${Math.round(h / 24)}d`);

/** The Analysis view: what works in the cold emails tracked from Gmail (§70), from every prospect emailed in the period. */
export default function Analysis() {
  const { state, outreach } = useStore();
  const [period, setPeriod] = useState('90');
  const today = localYmd();
  const { from, to } = useMemo(() => periodRange(Number(period), today), [period, today]);
  const api = useRef(outreach);
  api.current = outreach;
  const [data, setData] = useState({ key: '', threads: [], error: '', loading: true });
  const seq = useRef(0);
  const source = outreach.live ? 'live' : String(state.outreachThreads?.length || 0); // demo: changes only with a reset

  useEffect(() => {
    const n = ++seq.current;
    setData((d) => ({ ...d, loading: true }));
    (async () => {
      const all = [];
      for (let offset = 0; offset < MAX; offset += PAGE) {
        const r = await api.current.threads({ mailbox: null, from, to, only: 'sent', limit: PAGE, offset });
        if (!r?.ok) return { error: r?.error || 'Couldn’t load the emails', threads: all };
        all.push(...r.rows);
        if (!r.more) break;
      }
      return { error: '', threads: all };
    })().then((r) => { if (n === seq.current) setData({ key: `${from}|${to}`, ...r, loading: false }); });
  }, [from, to, source]);

  const timeZone = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, []);
  const a = useMemo(
    () => analyseOutreach(data.threads, { mailboxes: state.mailboxes || [], timeZone, today }),
    [data.threads, state.mailboxes, timeZone, today],
  );

  return (
    <div className={cn('transition-opacity', data.loading && 'opacity-80')}>
      <div className="mt-4"><Segmented label="Period" value={period} onChange={setPeriod} options={PERIODS} /></div>
      {data.error && <p role="alert" className="mt-3 text-[13px] text-amber-200">{data.error}</p>}

      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <Kpi value={a.totals.started} label="Prospects" tint="#3157a4" />
        <Kpi value={a.totals.replied} label="Replied" tint="#0f9f6f" />
        <Kpi value={pct(a.totals.replyRate)} label="Reply rate" tint="#0f766e" />
        <Kpi value={pct(a.totals.bounceRate)} label="Bounce rate" tint="#9f1239" />
        <Kpi value={replyTime(a.medianReplyHours)} label="Median time to reply" tint="#2f6f86" />
        <Kpi value={a.due} label="Due a follow-up" tint="#c98500" />
      </div>

      <section className="mt-6 rounded-[26px] glass glass-rim p-5">
        <h2 className="font-extrabold text-[16px]">Findings</h2>
        {a.findings.length ? (
          <ul className="mt-3 flex list-disc flex-col gap-2 pl-5 text-[13.5px]">
            {a.findings.map((f) => <li key={f}>{f}</li>)}
          </ul>
        ) : <p className="mt-3 text-[13px] dimmer">{data.loading ? 'Reading…' : 'No prospects emailed in this period'}</p>}
      </section>

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-2">
        {GROUPS.map(([g, title]) => <Table key={g} title={title} rows={a.groups[g]} week={g === 'week'} />)}
      </div>
    </div>
  );
}
