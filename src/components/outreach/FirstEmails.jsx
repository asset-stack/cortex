// First emails (0029, docs/PHASE2.md §66): the drafts Kimi wrote, to check, save into the drafts mailbox's Gmail and
// send by hand from there. Outreach view reads; edit writes. Cortex never sends them.
import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Loader2, Mail, Sparkles } from 'lucide-react';
import { useStore } from '@/data/store';
import { useAccess } from '@/lib/access';
import { ConfirmModal, Drawer, Modal, Segmented } from '@/components/ui';
import {
  BLOCK_LABELS, DRAFT_STATUS_LABELS, SEND_GAP_MINUTES, blockText, domainOf, isHome, lintDraft, recipientNames,
} from '@/lib/outreachDraft';
import { ago, shortDate } from '@/lib/format';
import { hashParam } from '@/lib/router';
import { cn } from '@/lib/cn';

const TABS = ['draft', 'saved', 'sent', 'dropped'];
const BTN = 'inline-flex h-9 items-center gap-1.5 rounded-full px-4 font-semibold disabled:cursor-not-allowed disabled:opacity-50';

/** The drafts mailbox's Gmail state: { email, compose } or null (not connected), from outreach.draftMailboxes(). */
function useDraftBox() {
  const { state, outreach } = useStore();
  const [boxes, setBoxes] = useState(null);
  useEffect(() => {
    let on = true;
    outreach.draftMailboxes().then((r) => { if (on) setBoxes(r?.ok ? r.mailboxes : []); });
    return () => { on = false; };
  }, [outreach]);
  const id = state.outreachVoice?.mailboxId || '';
  const mailbox = (state.mailboxes || []).find((m) => m.id === id) || null;
  return { loaded: boxes !== null, mailbox, gmail: (boxes || []).find((b) => b.mailbox === id) || null };
}

export default function FirstEmails() {
  const { state } = useStore();
  const drafts = state.outreachDrafts || [];
  const [tab, setTab] = useState('draft');
  const [open, setOpen] = useState(() => hashParam('draft') || '');
  useEffect(() => {
    const d = drafts.find((x) => x.id === open);
    if (d && d.status !== tab) setTab(d.status);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const box = useDraftBox();
  const counts = Object.fromEntries(TABS.map((s) => [s, drafts.filter((d) => d.status === s).length]));
  const list = drafts.filter((d) => d.status === tab);
  const voice = state.outreachVoice || {};
  return (
    <div className="mt-6 flex flex-col gap-4">
      <DraftBoxLine box={box} waiting={counts.saved} />
      <Segmented label="First emails" value={tab} onChange={setTab}
        options={TABS.map((s) => ({ id: s, label: `${DRAFT_STATUS_LABELS[s]}${counts[s] ? ` ${counts[s]}` : ''}` }))} />
      {!list.length ? (
        <p className="dim">{tab === 'draft' ? 'Nothing to check. Open a prospect company and click Email to write one.' : 'None.'}</p>
      ) : (
        <ul className="rounded-[26px] glass glass-rim p-2">
          {list.map((d) => {
            const lint = lintDraft({ ...d, home: d.market === 'home' }, voice);
            return (
              <li key={d.id}>
                <button type="button" onClick={() => setOpen(d.id)} className="flex w-full items-start gap-3 rounded-2xl px-3 py-2.5 text-left hover:bg-white/5">
                  <Mail className="mt-1 h-4 w-4 shrink-0 dimmer" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold break-words">{d.companyName || d.domain}</span>
                    <span className="block text-[13px] dim break-words">{d.subject || 'No subject'} · {recipientNames(d)}</span>
                  </span>
                  <span className="shrink-0 text-right text-[12px] dimmer">
                    {d.status === 'draft' && lint.problems.length > 0 && <span className="block font-semibold text-amber-200">{lint.problems.length} to fix</span>}
                    {ago(d.sentAt || d.savedAt || d.createdAt)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <DraftDrawer id={open} box={box} onClose={() => { setOpen(''); if (hashParam('draft')) window.history.replaceState(window.history.state, '', '#/outreach?view=first'); }} />
    </div>
  );
}

// Where drafts go, and whether that works yet.
function DraftBoxLine({ box, waiting }) {
  const { state, outreach } = useStore();
  const engine = state.outreachEngine;
  let text;
  let warn = false;
  if (!box.mailbox) { text = 'Choose the drafts mailbox in Settings → Outreach.'; warn = true; }
  else if (!outreach.live) text = `Drafts go to ${box.mailbox.name}'s Gmail (demo: not really).`;
  else if (!box.loaded) text = '';
  else if (!box.gmail) { text = `Connect Gmail for ${box.mailbox.name} in Settings → Outreach.`; warn = true; }
  else if (!box.gmail.compose) { text = `Reconnect Gmail for ${box.mailbox.name} in Settings → Outreach to allow drafts.`; warn = true; }
  else text = `Drafts go to ${box.gmail.email}.`;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
      {text && <span className={warn ? 'text-amber-200' : 'dim'}>{text}</span>}
      <span className="dimmer">{waiting} waiting in Gmail</span>
      {engine?.active && <span className="dimmer">Daily drafts: {engine.dayCount} of {engine.dailyTarget} today</span>}
      {engine?.active && engine.lastError && <span className="text-amber-200">{engine.lastError}</span>}
    </div>
  );
}

function DraftDrawer({ id, box, onClose }) {
  const { state, actions, outreach } = useStore();
  const editable = useAccess().canEdit('outreach');
  const d = (state.outreachDrafts || []).find((x) => x.id === id) || null;
  const voice = state.outreachVoice || {};
  const [blocks, setBlocks] = useState([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [confirm, setConfirm] = useState('');
  useEffect(() => { setMessage(null); }, [id]);
  const emails = (d?.recipients || []).map((r) => r.email).join(',');
  useEffect(() => {
    let on = true;
    if (!d || d.status !== 'draft') { setBlocks([]); return undefined; }
    outreach.check(d.domain, emails.split(',').filter(Boolean), d.id).then((r) => { if (on) setBlocks(r?.ok ? r.blocks : []); });
    return () => { on = false; };
  }, [d?.id, d?.status, d?.domain, emails, outreach]); // eslint-disable-line react-hooks/exhaustive-deps
  const others = useMemo(() => (state.outreachDrafts || []).filter((x) => x.id !== id && x.status !== 'dropped').map((x) => x.body), [state.outreachDrafts, id]);
  if (!d) return <Drawer open={false} onClose={onClose} title="" />;
  const lint = lintDraft({ ...d, home: d.market === 'home' }, voice, { others });
  const canEditText = editable && d.status === 'draft';
  const ready = box.mailbox && (!outreach.live || box.gmail?.compose);
  const lastSent = (state.outreachDrafts || []).map((x) => x.sentAt).filter(Boolean).sort().pop();
  const sinceLast = lastSent ? (Date.now() - Date.parse(lastSent)) / 60000 : Infinity;
  const save = async () => {
    setBusy(true);
    setMessage(null);
    const res = await actions.saveFirstEmailToGmail(d.id);
    setBusy(false);
    if (res?.ok) setMessage({ ok: true, text: res.demo ? 'Marked as in Gmail (demo).' : `In ${res.email || 'Gmail'}'s Drafts. Send it from Gmail.` });
    else setMessage({ ok: false, text: res?.blocks?.length ? res.blocks.map(blockText).join(' · ') : res?.error || 'Couldn’t save it to Gmail.' });
  };
  const gmailDrafts = box.gmail?.email ? `https://mail.google.com/mail/u/${encodeURIComponent(box.gmail.email)}/#drafts` : 'https://mail.google.com/mail/u/0/#drafts';
  const hook = d.hook || {};
  return (
    <Drawer open onClose={onClose} title={d.companyName || d.domain} width={640}>
      <div className="flex flex-col gap-4 px-6 pb-6">
        <div className="flex flex-wrap items-center gap-2 text-[13px]">
          <span className="rounded-full chip px-2.5 py-0.5 font-semibold">{DRAFT_STATUS_LABELS[d.status]}</span>
          <span className="dim break-words">To {(d.recipients || []).map((r) => `${r.name || r.email}${r.role ? ` (${r.role})` : ''}`).join(' and ')}</span>
          {d.market === 'home' && <span className="dimmer">Home market</span>}
        </div>
        {blocks.length > 0 && (
          <div role="alert" className="rounded-2xl bg-rose-400/10 px-3 py-2 text-[13px] text-rose-100">
            {blocks.map((b) => <div key={`${b.code}${b.detail}`}>{blockText(b)}</div>)}
          </div>
        )}
        <label className="flex flex-col gap-1.5">
          <span className="text-[12px] dimmer">Subject</span>
          <input className="field" value={d.subject} readOnly={!canEditText} maxLength={200}
            onChange={(e) => actions.updateFirstEmail(d.id, { subject: e.target.value })} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-[12px] dimmer">Email</span>
          <textarea className="field resize-y !rounded-[18px] leading-relaxed" rows={14} value={d.body} readOnly={!canEditText} maxLength={4000}
            onChange={(e) => actions.updateFirstEmail(d.id, { body: e.target.value })} />
        </label>
        {(lint.problems.length > 0 || lint.warnings.length > 0) && d.status === 'draft' && (
          <ul className="flex flex-col gap-1 text-[13px]">
            {lint.problems.map((p) => <li key={p} className="text-amber-200">{p}</li>)}
            {lint.warnings.map((w) => <li key={w} className="dim">{w}</li>)}
          </ul>
        )}
        {(hook.fact || hook.quote) && (
          <section className="rounded-2xl chip p-3 text-[13px]">
            <div className="flex flex-wrap items-center gap-2 font-semibold">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              {hook.kind === 'dated' ? `Dated fact${hook.date ? `, ${hook.date}` : ''}` : 'Standing fact'}
              {hook.verified && <span className="font-normal dimmer">{hook.verified === 'page' ? 'checked on the page' : hook.verified === 'search' ? 'checked in the search result' : 'demo'}{hook.checked ? ` ${shortDate(hook.checked)}` : ''}</span>}
            </div>
            {hook.quote && <p className="mt-1.5 break-words italic">“{hook.quote}”</p>}
            {hook.url && (
              <a href={hook.url} target="_blank" rel="noreferrer" className="mt-1.5 inline-flex max-w-full items-center gap-1 break-all dim hover:text-white hover:underline">
                <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{domainOf(hook.url)}
              </a>
            )}
          </section>
        )}
        {message && <p role="status" className={message.ok ? 'text-emerald-200' : 'text-amber-200'}>{message.text}</p>}
        {editable && (
          <div className="flex flex-wrap items-center gap-2">
            {d.status === 'draft' && (
              <button type="button" onClick={save} disabled={busy || lint.problems.length > 0 || blocks.length > 0 || !ready} className={cn(BTN, 'btn-primary')}
                title={!ready ? 'Set up the drafts mailbox in Settings → Outreach' : undefined}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}Save to Gmail drafts
              </button>
            )}
            {d.status === 'saved' && (
              <>
                <a href={gmailDrafts} target="_blank" rel="noreferrer" className={cn(BTN, 'btn-primary')}><ExternalLink className="h-4 w-4" aria-hidden="true" />Open Gmail drafts</a>
                <button type="button" onClick={() => actions.setFirstEmailStatus(d.id, 'sent')} className={cn(BTN, 'chip')}>Mark sent</button>
              </>
            )}
            {['draft', 'saved'].includes(d.status) && <button type="button" onClick={() => setConfirm('drop')} className={cn(BTN, 'chip')}>Drop</button>}
            {d.status === 'draft' && <button type="button" onClick={() => setConfirm('delete')} className={cn(BTN, 'text-rose-200 hover:bg-white/10')}>Delete</button>}
          </div>
        )}
        {d.status === 'saved' && sinceLast < SEND_GAP_MINUTES && (
          <p className="text-[13px] text-amber-200">Last one marked sent {Math.max(0, Math.round(sinceLast))} min ago: leave 2 to 3 minutes between sends.</p>
        )}
        {d.status === 'saved' && <p className="text-[12.5px] dimmer">Send it from Gmail in their business hours. Changes now are made in Gmail.</p>}
      </div>
      <ConfirmModal open={confirm === 'drop'} onClose={() => setConfirm('')} onConfirm={() => { actions.setFirstEmailStatus(d.id, 'dropped'); onClose(); }}
        action="Drop" title={`Drop the first email to ${d.companyName || d.domain}?`}>
        {d.status === 'saved' ? 'It stays in Gmail’s Drafts until you delete it there. ' : ''}The organisation can get another first email.
      </ConfirmModal>
      <ConfirmModal open={confirm === 'delete'} onClose={() => setConfirm('')} onConfirm={() => { actions.removeFirstEmail(d.id); onClose(); }}
        title="Delete this draft?">
        It isn’t in Gmail yet.
      </ConfirmModal>
    </Drawer>
  );
}

/** Email on a company's record: pick one or two contacts, see whether they can be emailed, and have Kimi write it. */
export function WriteFirstEmail({ company, open, onClose }) {
  const { state, actions, outreach } = useStore();
  const voice = state.outreachVoice || null;
  const contacts = (company?.contacts || []).filter((c) => /@/.test(c.email || ''));
  const [picked, setPicked] = useState(() => contacts.slice(0, 2).map((c) => c.id));
  const [home, setHome] = useState(() => isHome(company?.domain || contacts[0]?.email, voice));
  const [blocks, setBlocks] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const emails = contacts.filter((c) => picked.includes(c.id)).map((c) => c.email.toLowerCase());
  const key = emails.join(',');
  useEffect(() => {
    let on = true;
    if (!open) return undefined;
    setBlocks(null);
    outreach.check(company?.domain || '', key ? key.split(',') : []).then((r) => { if (on) setBlocks(r?.ok ? r.blocks : []); });
    return () => { on = false; };
  }, [open, company?.domain, key, outreach]);
  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= 2 ? [p[1], id] : [...p, id]));
  const write = async () => {
    setBusy(true);
    setError('');
    const res = await actions.writeFirstEmail({ companyId: company.id, contactIds: picked, home });
    setBusy(false);
    if (res?.ok) { onClose(); window.location.hash = `#/outreach?view=first&draft=${res.id}`; return; }
    setError(res?.blocks?.length ? res.blocks.map(blockText).join(' · ') : res?.error || 'Couldn’t write it.');
  };
  const noVoice = !voice || !String(voice.clientLine || voice.clientLineOther || '').trim();
  return (
    <Modal open={open} onClose={busy ? () => {} : onClose} title={`First email to ${company?.name || ''}`} width={480}>
      <div className="flex flex-col gap-4">
        {noVoice && <p className="text-amber-200">Set the email wording (client line, asks, capabilities) in Settings → Outreach first.</p>}
        {!contacts.length ? <p className="dim">Add a contact with an email address first.</p> : (
          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1 text-[12px] dimmer">To (one or two people)</legend>
            {contacts.map((c) => (
              <label key={c.id} className="flex items-center gap-2.5 rounded-xl px-2 py-1.5 hover:bg-white/5">
                <input type="checkbox" checked={picked.includes(c.id)} onChange={() => toggle(c.id)} className="h-4 w-4" />
                <span className="min-w-0 flex-1 break-words"><b>{c.name || c.email}</b>{c.role ? <span className="dim"> · {c.role}</span> : null}</span>
              </label>
            ))}
          </fieldset>
        )}
        <label className="flex items-center gap-2.5 text-[13.5px]">
          <input type="checkbox" checked={home} onChange={(e) => setHome(e.target.checked)} className="h-4 w-4" />
          Home market (no opt-out line, a soft close)
        </label>
        {blocks === null ? <p className="text-[13px] dimmer">Checking…</p> : blocks.length ? (
          <div role="alert" className="rounded-2xl bg-rose-400/10 px-3 py-2 text-[13px] text-rose-100">
            {blocks.map((b) => <div key={`${b.code}${b.detail}`}>{blockText(b)}</div>)}
          </div>
        ) : <p className="text-[13px] text-emerald-200">Clear to email: not contacted, not warm, not a customer, not on the list.</p>}
        {error && <p role="alert" className="text-amber-200">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy} className={cn(BTN, 'chip')}>Cancel</button>
          <button type="button" onClick={write} disabled={busy || noVoice || !picked.length || blocks === null || blocks.length > 0} className={cn(BTN, 'btn-primary')}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Sparkles className="h-4 w-4" aria-hidden="true" />}
            {busy ? 'Researching and writing…' : 'Write with Kimi'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export { BLOCK_LABELS };
