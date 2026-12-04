// The AI inbox on your own Dashboard (docs/PHASE2.md §33): tasks the AI model (Kimi, §45) suggests from your new Gmail. Accept puts one on
// a board (with your edits), Dismiss hides it, and each links back to its thread in Gmail. Connect your Gmail (read only)
// to start; it checks when the Dashboard opens and every 10 minutes while it stays open. Draft reply (§44) has the AI
// write a reply to edit, copy or open in Gmail's compose window (nothing is saved anywhere).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Copy, ExternalLink, Inbox as InboxIcon, Loader2, Pencil, RefreshCw, Reply, X } from 'lucide-react';
import { useStore, useUsers } from '@/data/store';
import { PRIORITY } from '@/data/boards';
import { useAccess } from '@/lib/access';
import { boardHref, boardTitle, findBoard, personalBoard } from '@/lib/boards';
import { findCompany } from '@/lib/companies';
import { hashParam } from '@/lib/router';
import { ago, shortDate } from '@/lib/format';
import { Avatar } from '@/components/ui';
import { cn } from '@/lib/cn';

const EVERY = 10 * 60e3;
const SHOWN = 5;
const CONNECTED = { connected: 'Gmail connected. New mail will show here.', inbox_scope: 'Tick “Read your email” on Google’s page to use the inbox.', denied: 'Gmail wasn’t connected.' };

export default function Inbox() {
  const { state, actions, missing } = useStore();
  const access = useAccess();
  const users = useUsers();
  const [status, setStatus] = useState(null); // { connected, demo?, checked_at }
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(() => CONNECTED[hashParam('inbox')] || (hashParam('inbox') ? 'Gmail couldn’t be connected. Try again.' : ''));
  const [error, setError] = useState('');
  const [open, setOpen] = useState(true);
  const [all, setAll] = useState(false);
  const [editing, setEditing] = useState('');
  const [done, setDone] = useState({}); // suggestion id → { board, item }
  const off = missing.includes('inbox_suggestions'); // live, before 0020: the inbox waits (admins see the notice)

  const rows = useMemo(() => (state.inbox || []).filter((x) => x.user === state.me && (x.status === 'new' || done[x.id])), [state.inbox, state.me, done]);
  const shown = all ? rows : rows.slice(0, SHOWN);

  const check = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    const r = await actions.checkInbox();
    setBusy(false);
    if (r.ok) setNote(r.read ? `Read ${r.read} new email${r.read === 1 ? '' : 's'}${r.suggested ? `, ${r.suggested} to do` : ', nothing to do'}.` : 'No new mail.');
    else if (/(KIMI|ANTHROPIC)_API_KEY/.test(r.error || '') && /set up yet/.test(r.error || '')) setError(access.isAdmin ? 'Add KIMI_API_KEY to the google function’s secrets in Supabase to turn the AI inbox on.' : 'An admin needs to finish setting up the AI inbox.');
    else setError(r.error || 'Couldn’t read your inbox.');
  }, [actions, busy, access.isAdmin]);

  useEffect(() => {
    if (off) return undefined;
    let alive = true;
    actions.inboxStatus().then((s) => { if (alive) setStatus(s); });
    return () => { alive = false; };
  }, [actions, off]);

  // Live and connected: read now and every 10 minutes while the Dashboard is open.
  const checkRef = useRef(check);
  checkRef.current = check;
  useEffect(() => {
    if (!status?.connected || status.demo) return undefined;
    checkRef.current();
    const id = setInterval(() => checkRef.current(), EVERY);
    return () => clearInterval(id);
  }, [status?.connected, status?.demo]);

  if (off || !status) return null;

  const connect = async () => {
    const r = await actions.connectInbox();
    if (r.ok) window.location.href = r.url;
    else setError(r.error);
  };
  const stop = async () => {
    await actions.stopInbox();
    setStatus(await actions.inboxStatus());
    setNote('Gmail disconnected and its suggestions removed.');
  };

  return (
    <section aria-label="Inbox" className="glass rounded-[18px] p-5">
      <div className="flex items-center gap-2">
        <h2 className="min-w-0 flex-1">
          <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex items-center gap-2 text-left text-[15px] font-bold">
            <InboxIcon className="h-4 w-4" aria-hidden="true" />Inbox
            {rows.filter((x) => x.status === 'new').length > 0 && <span className="text-[12px] font-semibold dimmer tnum">{rows.filter((x) => x.status === 'new').length}</span>}
            <ChevronDown className={cn('h-4 w-4 dim transition-transform', !open && '-rotate-90')} aria-hidden="true" />
          </button>
        </h2>
        {status.connected && !status.demo && (
          <button type="button" onClick={check} disabled={busy} aria-label="Check now" title={status.checked_at ? `Checked ${ago(status.checked_at)}` : 'Check now'}
            className="grid h-8 w-8 place-items-center rounded-full chip disabled:opacity-60">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          </button>
        )}
      </div>
      {open && (
        <div className="mt-3">
          {!status.connected && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl chip px-4 py-3">
              <span className="dim">Connect your Gmail and AI turns emails that need doing into tasks.</span>
              <button type="button" onClick={connect} className="btn-primary rounded-full px-4 h-9 font-semibold">Connect Gmail</button>
            </div>
          )}
          {note && <p role="status" className="mb-2 text-[12.5px] dim">{note}</p>}
          {error && <p role="alert" className="mb-2 text-[12.5px] text-rose-200">{error}</p>}
          {status.connected && !rows.length && <p className="dimmer">Nothing to do from your email.</p>}
          <ul className="flex flex-col gap-2">
            {shown.map((x) => (
              <Suggestion key={x.id} x={x} users={users} state={state} actions={actions} access={access} editing={editing === x.id} onReconnect={connect}
                onEdit={() => setEditing((e) => (e === x.id ? '' : x.id))} added={done[x.id]}
                onAdded={(board, item) => { setDone((d) => ({ ...d, [x.id]: { board, item } })); setEditing(''); }} />
            ))}
          </ul>
          {rows.length > SHOWN && (
            <button type="button" onClick={() => setAll((a) => !a)} className="mt-2 rounded-full chip px-3.5 h-9 text-[13px] font-semibold">
              {all ? 'Show fewer' : `Show all ${rows.length}`}
            </button>
          )}
          {status.connected && !status.demo && (
            <button type="button" onClick={stop} className="mt-3 text-[12px] dimmer underline-offset-2 hover:underline">Disconnect Gmail</button>
          )}
        </div>
      )}
    </section>
  );
}

function Suggestion({ x, users, state, actions, access, editing, onEdit, added, onAdded, onReconnect }) {
  const [drafting, setDrafting] = useState(false); // the steer box is open
  const [steer, setSteer] = useState('');
  const [draft, setDraft] = useState(null); // { busy } | { ok, to, subject, text } | { error, reconnect }
  const [reply, setReply] = useState(''); // the reply, as edited
  const [copied, setCopied] = useState(false);
  const makeDraft = async () => {
    setDraft({ busy: true });
    const r = await actions.draftReply(x.id, steer);
    setDraft(r);
    if (r.ok) { setReply(r.text); setCopied(false); }
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(reply); setCopied(true); } catch { setCopied(false); }
  };
  // Gmail's compose window, filled in (a new message to the sender; very long replies are copied instead).
  const compose = draft?.ok ? `https://mail.google.com/mail/?${new URLSearchParams({ view: 'cm', fs: '1', to: draft.to, su: draft.subject, body: reply })}` : '';
  const targets = (state.boards || []).filter((b) => access.canEditBoard(b));
  const home = personalBoard(state, x.owner) && access.canEditBoard(personalBoard(state, x.owner)) ? personalBoard(state, x.owner)
    : personalBoard(state, state.me) || targets.find((b) => b.module === 'projects') || targets[0];
  const [f, setF] = useState({ task: x.task, due: x.due, priority: x.priority, owner: x.owner || state.me, boardId: home?.id || '' });
  const company = findCompany(state, x.companyId);
  const accept = () => {
    const id = actions.acceptSuggestion(x.id, f);
    if (id) onAdded(findBoard(state, f.boardId), id);
  };
  if (added) {
    return (
      <li className="flex items-center gap-2 rounded-xl chip px-3 py-2 text-[13px]">
        <Check className="h-4 w-4 text-emerald-300" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">Added to <a href={boardHref(added.board, added.item)} className="font-semibold hover:underline">{boardTitle(state, added.board)}</a></span>
      </li>
    );
  }
  return (
    <li className="rounded-xl border border-[var(--line)] px-3 py-2.5 hover:border-[var(--line-2)]">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-3">
        <div className="min-w-0 flex-1">
          <div className="break-words font-semibold">{x.task}</div>
          <div className="mt-0.5 break-words text-[13px] dim">{x.summary}</div>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[12px] dimmer">
            <span>{x.fromName || x.fromEmail}</span>
            {company && <a href={`#/companies/${encodeURIComponent(company.id)}`} className="chip-xs hover:text-white">{company.name}</a>}
            {x.receivedAt && <span>· {ago(x.receivedAt)}</span>}
            {x.due && <span className="chip-xs">Due {shortDate(x.due)}</span>}
            {x.priority && <span className="chip-xs" style={{ color: PRIORITY[x.priority] }}>{x.priority}</span>}
            {x.owner && x.owner !== state.me && users[x.owner] && <span className="inline-flex items-center gap-1"><Avatar userId={x.owner} size={16} ring={false} />{users[x.owner].name}</span>}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button type="button" onClick={accept} disabled={!f.boardId} className="btn-primary inline-flex h-8 items-center gap-1 rounded-full px-3 text-[12.5px] font-semibold">
            <Check className="h-3.5 w-3.5" aria-hidden="true" />Accept
          </button>
          {x.messageId && (
            <button type="button" onClick={() => { setDrafting((o) => !o); setDraft(null); }} aria-label="Draft reply" title="Draft reply" aria-expanded={drafting}
              className={cn('grid h-8 w-8 place-items-center rounded-full', drafting ? 'chip-on' : 'chip')}><Reply className="h-3.5 w-3.5" /></button>
          )}
          <button type="button" onClick={onEdit} aria-label="Edit before accepting" aria-expanded={editing} className="grid h-8 w-8 place-items-center rounded-full chip"><Pencil className="h-3.5 w-3.5" /></button>
          {x.threadId && (
            <a href={`https://mail.google.com/mail/u/0/#all/${encodeURIComponent(x.threadId)}`} target="_blank" rel="noreferrer" aria-label="Open in Gmail" title="Open in Gmail"
              className="grid h-8 w-8 place-items-center rounded-full chip"><ExternalLink className="h-3.5 w-3.5" /></a>
          )}
          <button type="button" onClick={() => actions.dismissSuggestion(x.id)} aria-label="Dismiss" title="Dismiss" className="grid h-8 w-8 place-items-center rounded-full chip"><X className="h-3.5 w-3.5" /></button>
        </div>
      </div>
      {drafting && (
        <div className="mt-3 flex flex-col gap-2">
          <div className="flex flex-col gap-2 sm:flex-row">
            <input className="field flex-1" aria-label="What should the reply say?" placeholder="What should it say? (optional)" maxLength={500}
              value={steer} onChange={(e) => setSteer(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !draft?.busy) makeDraft(); }} />
            <button type="button" onClick={makeDraft} disabled={draft?.busy} className="btn-primary inline-flex h-10 items-center justify-center gap-1.5 rounded-full px-4 text-[13px] font-semibold disabled:opacity-60">
              {draft?.busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Reply className="h-4 w-4" aria-hidden="true" />}
              {draft?.ok ? 'Draft again' : 'Draft reply'}
            </button>
          </div>
          {draft?.ok && (
            <div className="flex flex-col gap-2">
              <textarea className="field min-h-[140px] text-[13.5px] leading-relaxed" aria-label="Reply" value={reply} onChange={(e) => { setReply(e.target.value); setCopied(false); }} />
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={copy} className="inline-flex h-9 items-center gap-1.5 rounded-full chip px-3.5 text-[13px] font-semibold">
                  {copied ? <Check className="h-4 w-4 text-emerald-300" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}{copied ? 'Copied' : 'Copy'}
                </button>
                {compose.length < 8000 && (
                  <a href={compose} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-full chip px-3.5 text-[13px] font-semibold">
                    <ExternalLink className="h-4 w-4" aria-hidden="true" />Open in Gmail
                  </a>
                )}
                <span className="text-[12px] dimmer">To {draft.to}</span>
              </div>
            </div>
          )}
          {draft?.error && (
            <p role="alert" className="text-[12.5px] text-rose-200">
              {draft.error}{draft.reconnect && <> <button type="button" onClick={onReconnect} className="font-semibold underline underline-offset-2">Reconnect Gmail</button></>}
            </p>
          )}
        </div>
      )}
      {editing && (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <input className="field sm:col-span-2" aria-label="Task" value={f.task} onChange={(e) => setF((v) => ({ ...v, task: e.target.value }))} />
          <select className="field" aria-label="Board" value={f.boardId} onChange={(e) => setF((v) => ({ ...v, boardId: e.target.value }))}>
            {targets.map((b) => <option key={b.id} value={b.id}>{boardTitle(state, b)}</option>)}
          </select>
          <select className="field" aria-label="Owner" value={f.owner} onChange={(e) => setF((v) => ({ ...v, owner: e.target.value }))}>
            {state.users.filter((u) => u.active !== false).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
          <input className="field" type="date" aria-label="Due" value={f.due} onChange={(e) => setF((v) => ({ ...v, due: e.target.value }))} />
          <select className="field" aria-label="Priority" value={f.priority} onChange={(e) => setF((v) => ({ ...v, priority: e.target.value }))}>
            <option value="">No priority</option>
            {Object.keys(PRIORITY).map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </div>
      )}
    </li>
  );
}
