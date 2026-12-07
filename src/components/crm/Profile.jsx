// The CRM profile's sections (docs/PHASE2.md §19), shared by a deal's profile (Pipeline) and a client's (Clients):
// Tasks (board tasks linked to it), Timeline (notes and meetings) and Links. `target`: { dealId } or { clientId }.
import { useEffect, useId, useRef, useState } from 'react';
import { CalendarDays, ExternalLink, FileText, Link2, ListChecks, Mail, Pencil, Plus, StickyNote, Trash2 } from 'lucide-react';
import { useStore, useUsers } from '@/data/store';
import { PRIORITY } from '@/data/boards';
import { Avatar, AvatarStack } from '@/components/ui';
import NewTaskModal from '@/components/board/NewTaskModal';
import ApplyTemplate from '@/components/crm/ApplyTemplate';
import { useAccess } from '@/lib/access';
import { boardHref } from '@/lib/boards';
import { LINK_LABELS, URL_MAX, canAddEntry, canChangeEntry, linksOf, timelineOf, when as entryDay } from '@/lib/crm';
import { ago, localYmd, safeUrl, shortDate } from '@/lib/format';
import { clientTasks, dealTasks, isWaiting, whereOf } from '@/lib/work';
import { allContacts } from '@/lib/companies';
import { contactsOfRecord, emailStatus, lastAt, timelineWithEmails } from '@/lib/crmEmails';
import { cn } from '@/lib/cn';

const ICON = 'grid h-8 w-8 shrink-0 place-items-center rounded-full dimmer hover:bg-white/10 hover:text-white';
const SMALL_BTN = 'inline-flex h-9 items-center gap-1.5 rounded-full chip px-3.5 text-[13px] font-semibold';

function Heading({ children, actions }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 tabIndex={-1} data-focus="heading" className="font-bold outline-none">{children}</h3>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

// When a form closes or an entry goes, the focused button goes with it: hand focus to the section's `[data-focus=key]`
// (the button that opened the form, an entry's Edit), else its heading, as ItemDrawer does. → [section ref, focusOn]
function useSectionFocus() {
  const ref = useRef(null);
  const [key, setKey] = useState('');
  useEffect(() => {
    if (!key) return;
    const at = (k) => ref.current?.querySelector(`[data-focus="${CSS.escape(k)}"]`);
    (at(key) || at('heading'))?.focus({ preventScroll: true });
    setKey('');
  }, [key]);
  return [ref, setKey];
}

// A link the form can't keep: not a web address, or too long once saved. → the message, or ''
const linkProblem = (v) => {
  const url = safeUrl(String(v || '').trim());
  return !url ? 'That link isn’t a web address' : url.length > URL_MAX ? 'That link is too long' : '';
};
// Escape cancels the form, not the whole profile.
const escapeCancels = (cancel) => (e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); cancel(); } };

/** A deal's or client's Tasks: its open linked tasks (each opens it) and Add task (a task for someone, linked to it, with
 *  every task field: on Pipeline › Demos for a deal (§26; before 0015, a Projects or Outreach board); a Clients board
 *  for a client). It shows in its owner's Team view and Dashboard. */
export function NextSteps({ target }) {
  const { state, missing } = useStore();
  const access = useAccess();
  const [adding, setAdding] = useState(false);
  const [fromTemplate, setFromTemplate] = useState(false);
  const templates = !missing.includes('task_templates') && (state.templates || []).some((t) => t.items.length);
  const rows = target.dealId ? dealTasks(state, target.dealId) : clientTasks(state, target.clientId);
  const modules = target.dealId ? ['projects', 'outreach'] : ['clients'];
  const boards = state.boards.filter((b) => modules.includes(b.module) && !b.owner);
  const canAdd = boards.some(access.canEditBoard);
  // Next steps live on those boards (and a client's also on its deal's): without any to see, say nothing.
  if (!rows.length && !boards.some(access.canViewBoard)) return null;
  return (
    <section>
      <Heading actions={canAdd && (
        <>
          {templates && <button type="button" onClick={() => setFromTemplate(true)} className={SMALL_BTN}><ListChecks className="h-3.5 w-3.5" aria-hidden="true" />From template</button>}
          <button type="button" onClick={() => setAdding(true)} className={SMALL_BTN}><Plus className="h-3.5 w-3.5" aria-hidden="true" />Add task</button>
        </>
      )}>
        Tasks
      </Heading>
      {fromTemplate && (
        <ApplyTemplate onClose={() => setFromTemplate(false)} modules={modules} {...(target.dealId ? { dealId: target.dealId } : { clientId: target.clientId })} />
      )}
      {adding && (
        <NewTaskModal title="New task" onClose={() => setAdding(false)} modules={modules}
          {...(target.dealId ? { dealId: target.dealId } : { clientId: target.clientId })} />
      )}
      {/* Empty: the heading and its buttons say enough; only someone who can't add is told there's none. */}
      {rows.length === 0 ? !canAdd && <p className="mt-1 dimmer">None open.</p> : (
        <ul className="mt-2 flex flex-col gap-1">
          {rows.map(({ item, board }) => (
            <li key={item.id}>
              <a href={boardHref(board, item.id)} className="flex items-center gap-2.5 rounded-xl px-2 py-1.5 hover:bg-white/5">
                <AvatarStack userIds={item.values.people} size={24} max={1} label="Owner" />
                <span className="min-w-0 flex-1">
                  <span className="block break-words font-semibold">{item.name.trim() || 'Untitled task'}</span>
                  <span className="block truncate text-[12.5px] dimmer">
                    {whereOf(state, board, item).join(' › ')}{item.values.due ? ` · ${shortDate(item.values.due)}` : ''}{isWaiting(item) ? ' · Waiting to be accepted' : ''}
                  </span>
                </span>
                {PRIORITY[item.values.priority] && (
                  <span className="pill !h-[22px] shrink-0 !px-2 !text-[11px]" style={{ backgroundColor: PRIORITY[item.values.priority] }}>
                    <span className="sr-only">Priority: </span>{item.values.priority}
                  </span>
                )}
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ── Timeline ──────────────────────────────────────────────────────────────────────────────────────────────────────

const blank = (kind) => ({ kind, title: '', body: '', url: '', happenedOn: kind === 'meeting' ? localYmd() : '', attendees: '' });

/** Add or edit a note or a meeting. A meeting: its date, title, who attended, a link to its notes (a Google Doc …) and a
 *  short summary of what was agreed and the next steps. */
function EntryForm({ initial, onSave, onCancel }) {
  const [f, setF] = useState(initial);
  const [err, setErr] = useState('');
  const ids = useId();
  const set = (k) => (e) => { setErr(''); setF((x) => ({ ...x, [k]: e.target.value })); };
  const meeting = f.kind === 'meeting';
  const submit = (e) => {
    e.preventDefault();
    const problem = meeting && String(f.url || '').trim() && linkProblem(f.url);
    if (problem) { setErr(problem); return; }
    if (!onSave(f)) setErr(meeting ? 'Add a title, a summary or a notes link' : 'Write something first');
  };
  return (
    <form onSubmit={submit} onKeyDown={escapeCancels(onCancel)} className="mt-3 flex flex-col gap-2 rounded-2xl chip p-3">
      {meeting && (
        <>
          <div className="grid grid-cols-[minmax(0,1fr)_150px] gap-2">
            <input className="field" placeholder="Meeting" aria-label="Meeting title" value={f.title} onChange={set('title')} maxLength={300} autoFocus />
            <input type="date" className="field" aria-label="Meeting date" value={f.happenedOn} onChange={set('happenedOn')} />
          </div>
          <input className="field" placeholder="Who attended" aria-label="Who attended" value={f.attendees} onChange={set('attendees')} maxLength={1000} />
          <input className="field" placeholder="Meeting notes link (Google Doc)" aria-label="Meeting notes link" inputMode="url" value={f.url} onChange={set('url')} />
        </>
      )}
      <textarea className="field resize-y !rounded-[18px]" rows={meeting ? 4 : 3} id={`${ids}-body`} value={f.body} onChange={set('body')}
        placeholder={meeting ? 'Summary and next steps' : 'Note'} aria-label={meeting ? 'Summary and next steps' : 'Note'} autoFocus={!meeting} />
      {err && <div role="alert" className="text-[12.5px] text-rose-200">{err}</div>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="rounded-full chip px-4 h-9 font-semibold">Cancel</button>
        <button type="submit" className="btn-primary rounded-full px-4 h-9 font-semibold">Save</button>
      </div>
    </form>
  );
}

function Entry({ e, onEdit, onRemoved }) {
  const { state, actions } = useStore();
  const users = useUsers();
  const own = !e.legacy && canChangeEntry(state, e);
  const notes = e.kind === 'meeting' && safeUrl(e.url);
  const Icon = e.kind === 'meeting' ? CalendarDays : StickyNote;
  const what = e.kind === 'meeting' ? e.title || 'meeting' : 'note';
  // There's no undo: ask first (as for contracts and expenses).
  const remove = () => {
    if (window.confirm(e.kind !== 'meeting' ? 'Delete this note?' : e.title ? `Delete the meeting ${e.title}?` : 'Delete this meeting?')
      && actions.removeEntry(e.id) !== false) onRemoved();
  };
  return (
    <li className="flex gap-3 rounded-2xl chip p-3">
      <Avatar userId={e.user} size={28} />
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-1.5 text-[12.5px] dimmer">
            <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span className="sr-only">{e.kind === 'meeting' ? 'Meeting' : 'Note'}: </span>
            <span className="truncate">{users[e.user]?.name || 'Someone'} · {ago(e.createdAt)}</span>
          </div>
          {own && (
            <div className="-mr-1.5 -mt-1.5 flex shrink-0">
              <button type="button" onClick={() => onEdit(e)} data-focus={`edit:${e.id}`} aria-label={`Edit ${what}`} title="Edit" className={ICON}><Pencil className="h-3.5 w-3.5" /></button>
              <button type="button" onClick={remove} aria-label={`Delete ${what}`} title="Delete" className={ICON}><Trash2 className="h-3.5 w-3.5" /></button>
            </div>
          )}
        </div>
        {e.kind === 'meeting' && (
          <div className="mt-1">
            <div className="font-semibold">{e.title || 'Meeting'}{e.happenedOn && <span className="font-normal dim"> · {shortDate(e.happenedOn)}</span>}</div>
            {e.attendees && <div className="text-[12.5px] dim">{e.attendees}</div>}
          </div>
        )}
        {e.body && <p className="mt-1 whitespace-pre-wrap break-words">{e.body}</p>}
        {notes && (
          <a href={notes} target="_blank" rel="noopener noreferrer" className={cn(SMALL_BTN, 'mt-2 !h-8')}>
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />Open notes<ExternalLink className="h-3 w-3 dimmer" aria-hidden="true" />
          </a>
        )}
      </div>
    </li>
  );
}

/** A deal's or client's notes and meetings, newest first; Note and Meeting add one (Pipeline edit for a deal, Clients
 *  edit for a client); their author, or an admin, edits or deletes them. */
const TIMELINE_KINDS = [['', 'All'], ['note', 'Notes'], ['meeting', 'Meetings'], ['email', 'Emails']];

/**
 * A deal's or company's timeline: notes and meetings, and (with `emails`, from 0024, §46) the emails with its contacts
 * in among them by day, with All / Notes / Meetings / Emails once there are emails.
 */
export function Timeline({ target, emails: withEmails = false }) {
  const { state, actions, missing } = useStore();
  const [form, setForm] = useState(null); // { kind, … } new, or an entry being edited
  const [kind, setKind] = useState('');
  const [ref, focusOn] = useSectionFocus();
  const mail = useRecordEmails(withEmails ? (target.dealId ? { dealId: target.dealId } : { companyId: target.clientId }) : null);
  const emailRows = mail?.ok ? mail.rows : [];
  const names = new Map(allContacts(state).map((c) => [c.id, c.name || c.email]));
  const items = timelineWithEmails(timelineOf(state, target), emailRows, { kind: emailRows.length ? kind : '', dayOf: entryDay });
  const list = items.filter((x) => x.type === 'entry').map((x) => x.e);
  // Not before 0012 has run (live mode: crm_entries missing); a client's older notes still show.
  const canAdd = !missing.includes('crm_entries')
    && canAddEntry(state, { ...target, clientId: target.clientId || state.deals.find((d) => d.id === target.dealId)?.clientId || '' });
  const save = (f) => (form.id
    ? actions.updateEntry(form.id, f) !== false
    : actions.addEntry({ ...f, ...target }) !== false);
  // Back to the entry's Edit, or to the button that opened the form.
  const close = () => { focusOn(form.id ? `edit:${form.id}` : form.kind); setForm(null); };
  return (
    <section ref={ref}>
      <Heading actions={canAdd && !form && (
        <>
          <button type="button" onClick={() => setForm(blank('note'))} data-focus="note" className={SMALL_BTN}><Plus className="h-3.5 w-3.5" aria-hidden="true" />Note</button>
          <button type="button" onClick={() => setForm(blank('meeting'))} data-focus="meeting" className={SMALL_BTN}><Plus className="h-3.5 w-3.5" aria-hidden="true" />Meeting</button>
        </>
      )}>
        Timeline
      </Heading>
      {emailRows.length > 0 && (
        <div role="group" aria-label="Show" className="mt-2 flex flex-wrap gap-1.5">
          {TIMELINE_KINDS.map(([k, label]) => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}
              className={cn('h-8 rounded-full px-3 text-[12.5px] font-semibold', kind === k ? 'chip-on' : 'chip')}>{label}</button>
          ))}
        </div>
      )}
      {form && <EntryForm key={form.id || form.kind} initial={form} onSave={(f) => { const ok = save(f); if (ok) close(); return ok; }} onCancel={close} />}
      {items.length === 0 && !form && !canAdd && <p className="mt-1 dimmer">Nothing yet.</p>}
      {mail && !mail.ok && !mail.missing && <p className="mt-1 text-rose-200">Couldn’t load emails.</p>}
      <ol className={cn('flex flex-col gap-2.5', items.length > 0 && 'mt-3')}>
        {items.map((x) => (x.type === 'email'
          ? <EmailItem key={`mail:${x.e.id}`} e={x.e} name={names.get(x.e.contactId)} />
          : form?.id === x.e.id ? null : <Entry key={x.e.id} e={x.e} onEdit={(y) => setForm({ ...y })} onRemoved={() => focusOn('heading')} />))}
      </ol>
    </section>
  );
}

// ── Emails ────────────────────────────────────────────────────────────────────────────────────────────────────────

const EMAIL_TONE = { Replied: 'bg-emerald-500/25 text-emerald-100', Bounced: 'bg-rose-500/25 text-rose-100', 'Auto-reply': 'bg-amber-500/25 text-amber-100', 'No reply yet': 'bg-white/10 dim' };

/**
 * Emails with a record's contacts (0024, §46): outreach threads from the team's connected mailboxes, matched by the
 * contact's address. Headers only (who, when, our subject, whether they replied); never the text. Read when the record
 * opens; hidden before 0024 has run.
 */
/** The emails with a record's contacts: null while loading (or with no target), then the store's result. */
function useRecordEmails(target) {
  const { state, crm } = useStore();
  const ids = target ? contactsOfRecord(state, target).map((c) => c.id).sort().join(',') : '';
  const [res, setRes] = useState(null);
  useEffect(() => {
    let live = true;
    if (!target || !crm) { setRes(null); return undefined; }
    if (!ids) { setRes({ ok: true, rows: [] }); return undefined; }
    crm.emails(ids.split(',')).then((r) => { if (live) setRes(r); });
    return () => { live = false; };
  }, [crm, ids, Boolean(target)]); // eslint-disable-line react-hooks/exhaustive-deps
  return res;
}

function EmailItem({ e, name }) {
  const status = emailStatus(e);
  const when = lastAt(e);
  return (
    <li className="flex items-start gap-3 rounded-2xl bg-white/[0.06] p-3">
      <Mail className="mt-0.5 h-4 w-4 shrink-0 dim" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 truncate font-semibold">{e.subject || '(no subject)'}</span>
          <span className={cn('rounded-full px-2 py-0.5 text-[11.5px] font-semibold', EMAIL_TONE[status])}>{status}</span>
        </div>
        <div className="mt-0.5 text-[12.5px] dim">
          {[`${e.sender || 'Us'} → ${name || e.to}`, e.sentCount > 1 && `${e.sentCount} emails`, when && shortDate(localYmd(new Date(when)))].filter(Boolean).join(' · ')}
        </div>
      </div>
    </li>
  );
}

/** A contact's emails, on its own (a contact has no timeline). */
export function Emails({ target }) {
  const { state, crm } = useStore();
  const res = useRecordEmails(target);
  if (!crm || res?.missing) return null;
  const names = new Map(allContacts(state).map((c) => [c.id, c.name || c.email]));
  const rows = res?.ok ? res.rows : [];
  return (
    <section>
      <Heading>Emails{rows.length > 0 && <span className="ml-1.5 dimmer font-semibold">({rows.length})</span>}</Heading>
      {!res && <p className="mt-1 dimmer">Loading…</p>}
      {res && !res.ok && <p className="mt-1 text-rose-200">Couldn’t load emails.</p>}
      {res?.ok && rows.length === 0 && <p className="mt-1 dimmer">No emails yet.</p>}
      {rows.length > 0 && (
        <ol className="mt-3 flex flex-col gap-2.5">
          {rows.map((e) => <EmailItem key={e.id} e={e} name={names.get(e.contactId)} />)}
        </ol>
      )}
    </section>
  );
}

// ── Links ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** A deal's or client's links (meeting notes, demo, deck, proposal, recording …), newest first; a client's Demo and
 *  Platform fields show here too. Add link: a label, a title and the address. */
export function Links({ target }) {
  const { state, actions, missing } = useStore();
  const [f, setF] = useState(null);
  const [err, setErr] = useState('');
  const [ref, focusOn] = useSectionFocus();
  const list = linksOf(state, target);
  const canAdd = !missing.includes('crm_entries')
    && canAddEntry(state, { ...target, clientId: target.clientId || state.deals.find((d) => d.id === target.dealId)?.clientId || '' });
  const close = () => { focusOn('add'); setF(null); };
  const submit = (e) => {
    e.preventDefault();
    const problem = String(f.url || '').trim() ? linkProblem(f.url) : 'Add a web address';
    if (problem) { setErr(problem); return; }
    if (actions.addEntry({ kind: 'link', ...f, ...target }) === false) { setErr('Couldn’t add this link'); return; }
    close();
  };
  return (
    <section ref={ref}>
      <Heading actions={canAdd && !f && (
        <button type="button" onClick={() => { setErr(''); setF({ label: 'Meeting notes', title: '', url: '' }); }} data-focus="add" className={SMALL_BTN}>
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />Add link
        </button>
      )}>
        Links
      </Heading>
      {f && (
        <form onSubmit={submit} onKeyDown={escapeCancels(close)} className="mt-3 flex flex-col gap-2 rounded-2xl chip p-3">
          <div className="grid grid-cols-[150px_minmax(0,1fr)] gap-2">
            <select className="field" aria-label="Kind of link" value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })}>
              {LINK_LABELS.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
            <input className="field" placeholder="Title" aria-label="Link title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={300} />
          </div>
          <input className="field" placeholder="https://" aria-label="Link address" inputMode="url" value={f.url} autoFocus
            onChange={(e) => { setErr(''); setF({ ...f, url: e.target.value }); }} />
          {err && <div role="alert" className="text-[12.5px] text-rose-200">{err}</div>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={close} className="rounded-full chip px-4 h-9 font-semibold">Cancel</button>
            <button type="submit" className="btn-primary rounded-full px-4 h-9 font-semibold">Add</button>
          </div>
        </form>
      )}
      {list.length === 0 && !f && !canAdd && <p className="mt-1 dimmer">No links yet.</p>}
      <ul className={cn('flex flex-col gap-1', list.length > 0 && 'mt-2')}>
        {list.map((l) => (
          <li key={l.id} className="flex items-center gap-2 rounded-xl px-2 py-1 hover:bg-white/5">
            <Link2 className="h-4 w-4 shrink-0 dimmer" aria-hidden="true" />
            <span className="w-[104px] shrink-0 truncate text-[12px] font-semibold dim">{l.label}</span>
            <a href={safeUrl(l.url)} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate font-semibold hover:underline">
              {l.title || l.url}<span className="sr-only"> (opens in a new tab)</span>
            </a>
            {!l.fixed && canChangeEntry(state, l) && (
              <button type="button" onClick={() => { if (actions.removeEntry(l.id) !== false) focusOn('heading'); }} aria-label={`Remove link ${l.title || l.url}`} title="Remove" className={ICON}>
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
