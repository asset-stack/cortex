// Settings → Outreach: first emails (0029, docs/PHASE2.md §66). The wording every first email keeps word for word (the
// SuperAdmin's, like the playbook's tone guide), the drafts mailbox, and the never-email and same-organisation lists.
import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useStore } from '@/data/store';
import { useAccess, isSuperadmin } from '@/lib/access';
import { capabilitiesText, parseCapabilities } from '@/lib/outreachDraft';
import { cn } from '@/lib/cn';
import { Field } from './controls';

const BTN = 'inline-flex h-9 shrink-0 items-center rounded-full px-4 font-semibold disabled:cursor-not-allowed disabled:opacity-50';
const toForm = (v) => ({
  senderName: v.senderName || '', mailboxId: v.mailboxId || '', homeTld: v.homeTld || '', clientLine: v.clientLine || '',
  clientLineOther: v.clientLineOther || '', showLine: v.showLine || '', optOut: v.optOut || '', asks: (v.asks || []).join('\n'),
  closes: (v.closes || []).join('\n'), signoff: v.signoff || '', capabilities: capabilitiesText(v.capabilities), banned: (v.banned || []).join('\n'),
  hookMonths: String(v.hookMonths || 18),
});

function Voice({ boxes }) {
  const { state, actions } = useStore();
  const voice = state.outreachVoice;
  const editable = isSuperadmin(state);
  const [form, setForm] = useState(() => toForm(voice || {}));
  const [saved, setSaved] = useState('');
  useEffect(() => { setForm(toForm(voice || {})); }, [voice]);
  if (!voice) return null;
  const set = (k) => (e) => { setSaved(''); setForm((f) => ({ ...f, [k]: e.target.value })); };
  const save = () => {
    const ok = actions.saveVoice({
      ...form, asks: form.asks, closes: form.closes, banned: form.banned, capabilities: parseCapabilities(form.capabilities), hookMonths: Number(form.hookMonths),
    });
    setSaved(ok ? 'Saved' : 'Couldn’t save');
  };
  const dirty = JSON.stringify(form) !== JSON.stringify(toForm(voice));
  const common = { readOnly: !editable };
  return (
    <section className="rounded-[26px] glass glass-rim p-5 sm:p-6">
      <h2 className="font-extrabold text-[16px]">First emails</h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <Field label="Written as" value={form.senderName} onChange={set('senderName')} maxLength={80} {...common} />
        <label className="flex flex-col gap-1.5">
          <span className="text-[12px] dimmer">Drafts mailbox</span>
          <select className="field" value={form.mailboxId} onChange={set('mailboxId')} disabled={!editable}>
            <option value="">None</option>
            {(state.mailboxes || []).filter((m) => m.active !== false).map((m) => {
              const g = boxes?.find((b) => b.mailbox === m.id);
              return <option key={m.id} value={m.id}>{m.name}{boxes ? (g ? (g.compose ? '' : ': reconnect Gmail to allow drafts') : ': Gmail not connected') : ''}</option>;
            })}
          </select>
        </label>
        <Field label="Client line, home market" value={form.clientLine} onChange={set('clientLine')} multiline rows={3} maxLength={600} className="sm:col-span-2" {...common} />
        <Field label="Client line, other markets" value={form.clientLineOther} onChange={set('clientLineOther')} multiline rows={3} maxLength={600} className="sm:col-span-2" {...common} />
        <Field label="Show you line ([company] is their name)" value={form.showLine} onChange={set('showLine')} maxLength={300} className="sm:col-span-2" {...common} />
        <Field label="Opt-out line (other markets)" value={form.optOut} onChange={set('optOut')} maxLength={300} className="sm:col-span-2" {...common} />
        <Field label="Asks (one a line, taken in turn)" value={form.asks} onChange={set('asks')} multiline rows={3} {...common} />
        <Field label="Soft closes, home market (one a line)" value={form.closes} onChange={set('closes')} multiline rows={3} {...common} />
        <Field label="Capabilities (one a line; “water, ports | sentence” for some industries)" value={form.capabilities} onChange={set('capabilities')}
          multiline rows={5} className="sm:col-span-2" {...common} />
        <Field label="Sign-off (blank when Gmail adds your signature)" value={form.signoff} onChange={set('signoff')} multiline rows={3} maxLength={300} {...common} />
        <Field label="Never say (one a line, on top of the playbook’s)" value={form.banned} onChange={set('banned')} multiline rows={3} {...common} />
        <Field label="Home market domain ending (e.g. au)" value={form.homeTld} onChange={set('homeTld')} maxLength={20} {...common} />
        <Field label="Oldest fact, in months" type="number" min={1} max={36} value={form.hookMonths} onChange={set('hookMonths')} {...common} />
      </div>
      {editable ? (
        <div className="mt-4 flex items-center gap-3">
          <button type="button" onClick={save} disabled={!dirty} className={cn(BTN, 'btn-primary')}>Save</button>
          {saved && <span role="status" className="text-[13px] dim">{saved}</span>}
        </div>
      ) : <p className="mt-4 text-[12.5px] dimmer">Only the SuperAdmin changes this wording.</p>}
    </section>
  );
}

function ListSection({ title, rows, render, onRemove, children }) {
  return (
    <section className="rounded-[26px] glass glass-rim p-5 sm:p-6">
      <h2 className="font-extrabold text-[16px]">{title}</h2>
      {rows.length > 0 && (
        <ul className="mt-3 flex flex-col">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center gap-2 rounded-xl px-1 py-1.5 text-[13.5px]">
              <span className="min-w-0 flex-1 break-words">{render(r)}</span>
              {onRemove && (
                <button type="button" onClick={() => onRemove(r.id)} aria-label="Remove" className="grid h-8 w-8 shrink-0 place-items-center rounded-full dimmer hover:bg-white/10 hover:text-white">
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {children}
    </section>
  );
}

function DoNotEmail() {
  const { state, actions } = useStore();
  const editable = useAccess().canEdit('outreach');
  const [f, setF] = useState({ value: '', reason: '', until: '' });
  const [err, setErr] = useState('');
  const add = (e) => {
    e.preventDefault();
    if (!actions.addSuppress(f.value, f.reason, f.until)) { setErr('Not an email address or domain, or already listed'); return; }
    setF({ value: '', reason: '', until: '' });
    setErr('');
  };
  return (
    <ListSection title="Never email" rows={state.outreachSuppress || []} onRemove={editable ? actions.removeSuppress : null}
      render={(r) => <><b>{r.value}</b>{r.reason && <span className="dim"> · {r.reason}</span>}<span className="dimmer"> · {r.until ? `until ${r.until}` : 'for good'}</span></>}>
      {editable && (
        <form onSubmit={add} className="mt-3 grid gap-2 sm:grid-cols-[1.3fr_1fr_150px_auto]">
          <input className="field" placeholder="Address or domain" aria-label="Address or domain" value={f.value} onChange={(e) => { setErr(''); setF({ ...f, value: e.target.value }); }} />
          <input className="field" placeholder="Reason" aria-label="Reason" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} maxLength={200} />
          <input className="field" type="date" aria-label="Until (blank for good)" value={f.until} onChange={(e) => setF({ ...f, until: e.target.value })} />
          <button type="submit" disabled={!f.value.trim()} className={cn(BTN, 'chip')}>Add</button>
          {err && <span role="alert" className="text-[12.5px] text-amber-200 sm:col-span-4">{err}</span>}
        </form>
      )}
    </ListSection>
  );
}

function SameOrganisation() {
  const { state, actions } = useStore();
  const editable = useAccess().canEdit('outreach');
  const [f, setF] = useState({ alias: '', canonical: '' });
  const [err, setErr] = useState('');
  const add = (e) => {
    e.preventDefault();
    if (!actions.addAlias(f.alias, f.canonical)) { setErr('Two different domains, the first not listed yet'); return; }
    setF({ alias: '', canonical: '' });
    setErr('');
  };
  return (
    <ListSection title="Same organisation" rows={state.outreachAliases || []} onRemove={editable ? actions.removeAlias : null}
      render={(r) => <><b>{r.alias}</b><span className="dim"> is {r.canonical}</span></>}>
      {editable && (
        <form onSubmit={add} className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <input className="field" placeholder="Mail domain" aria-label="Mail domain" value={f.alias} onChange={(e) => { setErr(''); setF({ ...f, alias: e.target.value }); }} />
          <input className="field" placeholder="Organisation’s domain" aria-label="Organisation’s domain" value={f.canonical} onChange={(e) => { setErr(''); setF({ ...f, canonical: e.target.value }); }} />
          <button type="submit" disabled={!f.alias.trim() || !f.canonical.trim()} className={cn(BTN, 'chip')}>Add</button>
          {err && <span role="alert" className="text-[12.5px] text-amber-200 sm:col-span-3">{err}</span>}
        </form>
      )}
    </ListSection>
  );
}

/** The three sections, once 0029 has run. `boxes`: outreach.draftMailboxes()'s list, or null while loading. */
export default function FirstEmailSettings({ boxes }) {
  const { missing } = useStore();
  if (missing.includes('outreach_drafts')) return null;
  return (
    <>
      <Voice boxes={boxes} />
      <DoNotEmail />
      <SameOrganisation />
    </>
  );
}
