// Proposals on a deal (0024, docs/PHASE2.md §48): drafted, previewed and downloaded as AssetStack's designed PDF (§61:
// a cover and sections, src/lib/proposalPdf.js), emailed (admins, §49) and marked Sent / Accepted / Declined in Cortex.
// Started from AssetStack's standard document or a proposal template (§62), and saved as one. Pipeline view reads them, Pipeline edit writes them (the store's
// editing('pipeline') ⇄ 0024's policies). Marking one Sent moves its open deal to Proposal sent at the proposal's
// ex-GST total (statusChange in src/lib/proposals.js).
import { useEffect, useRef, useState } from 'react';
import { BookmarkPlus, Copy, Download, Eye, FileText, Paperclip, Plus, Send, Trash2, Trophy, X } from 'lucide-react';
import { useStore } from '@/data/store';
import { useAccess } from '@/lib/access';
import { ConfirmModal, Drawer, Modal, Popover } from '@/components/ui';
import { CoverEditor, SectionsEditor } from '@/components/crm/ProposalDoc';
import { coverEyebrow, docFrom } from '@/lib/proposalDoc';
import { INDUSTRIES, industryOf } from '@/lib/industries';
import { Labelled, MODAL_FORM } from '@/pages/clients/shared';
import { makeProposalPdf } from '@/integrations/google';
import { isEmail } from '@/lib/taxInvoice';
import { companyIdOf, findCompany } from '@/lib/companies';
import { companyDeals } from '@/lib/crm';
import { PROPOSAL_LIMITS, PROPOSAL_STATUS, TEMPLATE_NAME_MAX, fillClient, proposalContacts, proposalEmail, proposalModel, proposalTotals, proposalsOf, proposalsOfCompany } from '@/lib/proposals';
import { money2, shortDate } from '@/lib/format';
import { cn } from '@/lib/cn';

const str = (v) => String(v ?? '');
const BTN = 'inline-flex h-9 items-center gap-1.5 rounded-full chip px-3.5 text-[13px] font-semibold disabled:cursor-not-allowed disabled:opacity-50';

const ROW = 'flex w-full items-center gap-3 rounded-2xl bg-white/[0.06] p-3 text-left hover:bg-white/10';

// When its reader last opened it (0028, §64): "Opened 3 Dec", "Opened 3 times, last 5 Dec". '' when never.
const openedText = (p) => (!p.lastOpenedAt ? '' : p.openCount > 1
  ? `Opened ${p.openCount} times, last ${shortDate(String(p.lastOpenedAt).slice(0, 10))}`
  : `Opened ${shortDate(String(p.lastOpenedAt).slice(0, 10))}`);

function ProposalRow({ p, extra = '' }) {
  return (
    <>
      <FileText className="h-4 w-4 shrink-0 dim" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block line-clamp-2 break-words font-semibold leading-snug">{p.title || 'Untitled proposal'}</span>
        <span className="block text-[12.5px] dim">{[p.number, p.issuedOn && shortDate(p.issuedOn), extra, openedText(p)].filter(Boolean).join(' · ')}</span>
      </span>
      <span className="shrink-0 text-right">
        <span className="block font-bold tnum">{money2(proposalTotals(p).total)}</span>
        <ProposalPill status={p.status} />
      </span>
    </>
  );
}

/** A company's proposals, from all its deals (§48): each opens its deal. Hidden when there are none. */
export function CompanyProposals({ companyId }) {
  const { state, missing } = useStore();
  const access = useAccess();
  if (missing.includes('proposals') || !access.canView('pipeline')) return null;
  const deals = companyDeals(state, companyId);
  const list = proposalsOfCompany(state, companyId, deals.map((d) => d.id));
  if (!list.length) return null;
  const dealName = new Map(deals.map((d) => [d.id, d.name]));
  return (
    <section>
      <h3 className="font-bold">Proposals<span className="ml-1.5 dimmer font-semibold">({list.length})</span></h3>
      <ul className="mt-3 flex flex-col gap-2">
        {list.map((p) => (
          <li key={p.id}>
            {p.dealId
              ? <a href={`#/pipeline/${p.dealId}`} className={ROW}><ProposalRow p={p} extra={dealName.get(p.dealId)} /></a>
              : <div className={ROW}><ProposalRow p={p} /></div>}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ProposalPill({ status }) {
  const s = PROPOSAL_STATUS[status] || PROPOSAL_STATUS.draft;
  return <span className={cn('rounded-full px-2 py-0.5 text-[11.5px] font-semibold', s.tone)}>{s.label}</span>;
}

/** The deal's proposals panel: the list, New proposal and the editor. `onWin` makes the deal Closed won. */
export default function Proposals({ deal, onWin }) {
  const { state, actions, missing } = useStore();
  const access = useAccess();
  const [openId, setOpenId] = useState('');
  const [anchor, setAnchor] = useState(null);
  const [picking, setPicking] = useState(false);
  const [removing, setRemoving] = useState(null);
  const [industry, setIndustry] = useState('');
  if (missing.includes('proposals') || !access.canView('pipeline')) return null;
  const editable = access.canEdit('pipeline');
  const list = proposalsOf(state, deal.id);
  const open = list.find((p) => p.id === openId);
  const templates = missing.includes('proposal_templates') ? [] : state.proposalTemplates || [];
  const detected = industryOf(findCompany(state, companyIdOf(deal))?.sector || deal.sector).key;
  const create = (templateId = '') => { setPicking(false); const id = actions.addProposal(deal.id, templateId, industry || detected); if (id) setOpenId(id); };
  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold">Proposals{list.length > 0 && <span className="ml-1.5 dimmer font-semibold">({list.length})</span>}</h3>
        {editable && (
          <button type="button" ref={setAnchor} aria-expanded={picking} onClick={() => setPicking((o) => !o)} className={BTN}>
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />New proposal
          </button>
        )}
        <Popover anchor={anchor} open={picking} onClose={() => setPicking(false)} width={280} align="right">
          <div className="flex flex-col p-1.5">
            <label className="flex flex-col gap-1 px-2.5 pb-2 pt-1.5">
              <span className="text-[12px] dimmer">Industry</span>
              <select className="field !h-9 !py-0 text-[13.5px]" value={industry || detected} onChange={(e) => setIndustry(e.target.value)}>
                {INDUSTRIES.map((i) => <option key={i.key} value={i.key}>{i.label}</option>)}
              </select>
            </label>
            <button type="button" onClick={() => create()} className="rounded-lg px-2.5 py-2 text-left text-[13.5px] font-semibold hover:bg-white/10">Standard document</button>
            {templates.length > 0 && <div className="mt-1 border-t border-white/10 px-2.5 pb-1 pt-2 text-[12px] dimmer">Templates</div>}
            {templates.map((t) => (
              <div key={t.id} className="flex items-center gap-1">
                <button type="button" onClick={() => create(t.id)} className="min-w-0 flex-1 truncate rounded-lg px-2.5 py-2 text-left text-[13.5px] font-semibold hover:bg-white/10">{t.name}</button>
                <button type="button" aria-label={`Delete template ${t.name}`} onClick={() => setRemoving(t)}
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-full dimmer hover:bg-white/10 hover:text-white"><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /></button>
              </div>
            ))}
          </div>
        </Popover>
        <ConfirmModal open={Boolean(removing)} onClose={() => setRemoving(null)} title={`Delete the template ${removing?.name || ''}?`}
          onConfirm={() => { actions.removeProposalTemplate(removing.id); setRemoving(null); }}>
          Proposals made from it stay as they are.
        </ConfirmModal>
      </div>
      {list.length === 0 && !editable && <p className="mt-1 dimmer">No proposals yet.</p>}
      {list.length > 0 && (
        <ul className="mt-3 flex flex-col gap-2">
          {list.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => setOpenId(p.id)} className={ROW}><ProposalRow p={p} /></button>
            </li>
          ))}
        </ul>
      )}
      <Drawer open={Boolean(open)} onClose={() => setOpenId('')} title={open ? open.number || 'Proposal' : ''} width={680}>
        {open && <ProposalEditor key={open.id} p={open} deal={deal} editable={editable} onWin={onWin} onRemoved={() => setOpenId('')} onOpen={setOpenId} />}
      </Drawer>
    </section>
  );
}

/** A number field's text while typing ('' and '1.' allowed), saved as a number. */
const numText = (v) => (v === 0 || v ? String(v) : '');

function ProposalEditor({ p, deal, editable, onWin, onRemoved, onOpen }) {
  const { state, actions, missing } = useStore();
  // The document (cover and sections, §61) once 0027 has run; before it, the details only.
  const docReady = !missing.includes('proposals#columns');
  const [tab, setTab] = useState('details');
  const [draft, setDraft] = useState(() => ({
    ...p, cover: p.cover || {}, sections: p.sections || [], items: p.items.map((x) => ({ ...x, qty: numText(x.qty), unit: numText(x.unit) })),
  }));
  const [naming, setNaming] = useState(null); // the template name being typed, or null
  const [saved, setSaved] = useState('');
  const [confirm, setConfirm] = useState(false);
  useEffect(() => { setDraft((d) => ({ ...d, status: p.status, sentAt: p.sentAt, decidedAt: p.decidedAt })); }, [p.status, p.sentAt, p.decidedAt]);
  const readOnly = !editable;
  const set = (k) => (e) => setDraft((d) => ({ ...d, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const setItem = (id, k) => (e) => setDraft((d) => ({ ...d, items: d.items.map((x) => (x.id === id ? { ...x, [k]: e.target.value } : x)) }));
  const fields = ['title', 'number', 'issuedOn', 'validUntil', 'intro', 'terms', 'gst'];
  const docFields = docReady ? ['cover', 'sections'] : [];
  const dirty = fields.some((k) => draft[k] !== p[k])
    || docFields.some((k) => JSON.stringify(draft[k]) !== JSON.stringify(p[k] || (k === 'cover' ? {} : [])))
    || JSON.stringify(draft.items.map((x) => [x.id, x.desc, Number(x.qty || 0), Number(x.unit || 0)]))
      !== JSON.stringify(p.items.map((x) => [x.id, x.desc, Number(x.qty || 0), Number(x.unit || 0)]));
  const save = () => (dirty ? actions.updateProposal(p.id, Object.fromEntries([...fields, ...docFields, 'items'].map((k) => [k, draft[k]]))) !== false : true);
  const saveTemplate = () => {
    if (!naming?.trim() || !save()) return;
    if (actions.saveProposalTemplate(p.id, naming)) { setSaved(naming.trim()); setNaming(null); }
  };
  const templatesReady = docReady && !missing.includes('proposal_templates');
  // Leaving the editor (or printing, or changing status) saves what's typed.
  const latest = useRef(save);
  latest.current = save;
  useEffect(() => () => { if (editable) latest.current(); }, [editable]);
  const t = proposalTotals({ ...draft, items: draft.items.map((x) => ({ ...x, qty: x.qty === '' ? 1 : x.qty })) });
  const status = (s) => { if (save()) actions.setProposalStatus(p.id, s); };
  // Preview: the PDF in a new tab (the same file PDF downloads and Email attaches).
  const preview = async () => {
    if (editable) save();
    setPdfError('');
    const tab = window.open('', '_blank');
    const pdf = await makeProposalPdf(input);
    if (!pdf.ok) { tab?.close(); setPdfError(pdf.error); return; }
    const href = URL.createObjectURL(new Blob([pdf.bytes], { type: 'application/pdf' }));
    if (tab) tab.location.href = href; else window.open(href, '_blank');
    setTimeout(() => URL.revokeObjectURL(href), 300_000);
  };
  const access = useAccess();
  const [emailing, setEmailing] = useState(false);
  const [pdfError, setPdfError] = useState('');
  const input = { p: { ...draft, items: draft.items.map((x) => ({ ...x, qty: x.qty === '' ? 1 : x.qty })) }, deal,
    company: findCompany(state, p.clientId || companyIdOf(deal)), contacts: proposalContacts(state, deal), org: state.org || {} };
  const download = async () => {
    if (editable) save();
    setPdfError('');
    const pdf = await makeProposalPdf(input);
    if (!pdf.ok) { setPdfError(pdf.error); return; }
    const href = URL.createObjectURL(new Blob([pdf.bytes], { type: 'application/pdf' }));
    const a = Object.assign(document.createElement('a'), { href, download: pdf.filename });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 60_000);
  };
  const won = Boolean(deal.clientId);
  const field = 'field';

  return (
    <div>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <ProposalPill status={p.status} />
          <span className="text-[12.5px] dim">
            {[p.sentAt && `Sent ${shortDate(p.sentAt.slice(0, 10))}`, openedText(p), p.decidedAt && `${PROPOSAL_STATUS[p.status]?.label} ${shortDate(p.decidedAt.slice(0, 10))}`].filter(Boolean).join(' · ')}
          </span>
          <span className="ml-auto flex flex-wrap gap-2">
            <button type="button" onClick={preview} className={BTN}><Eye className="h-3.5 w-3.5" aria-hidden="true" />Preview</button>
            <button type="button" onClick={download} className={BTN}><Download className="h-3.5 w-3.5" aria-hidden="true" />PDF</button>
            {access.isAdmin && (
              <button type="button" onClick={() => { if (save()) setEmailing(true); }} className={BTN}><Send className="h-3.5 w-3.5" aria-hidden="true" />Email</button>
            )}
          </span>
        </div>
        {pdfError && <p role="alert" className="text-[12.5px] text-rose-200">{pdfError}</p>}
        {editable && (
          <div className="flex flex-wrap gap-2">
            {p.status === 'draft' && <button type="button" onClick={() => status('sent')} className="btn-primary inline-flex h-9 items-center rounded-full px-4 text-[13px] font-semibold">Mark sent</button>}
            {p.status !== 'draft' && p.status !== 'accepted' && <button type="button" onClick={() => status('accepted')} className={BTN}>Accepted</button>}
            {p.status !== 'draft' && p.status !== 'declined' && <button type="button" onClick={() => status('declined')} className={BTN}>Declined</button>}
            {p.status !== 'draft' && <button type="button" onClick={() => status('draft')} className={BTN}>Back to draft</button>}
          </div>
        )}
        {p.status === 'accepted' && !won && onWin && editable && (
          <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-emerald-400/15 p-3 text-[13px]">
            <span className="flex-1">Accepted. Close the deal as won to make {deal.name} a client.</span>
            <button type="button" onClick={onWin} className={BTN}><Trophy className="h-3.5 w-3.5" aria-hidden="true" />Won</button>
          </div>
        )}

        {docReady && (
          <div role="tablist" aria-label="Proposal" className="flex gap-1 border-b border-white/15">
            {[['details', 'Details'], ['cover', 'Cover'], ['sections', `Sections (${draft.sections.length})`]].map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
                className={cn('-mb-px rounded-t-xl border-b-2 px-3.5 py-2 text-[13.5px] font-semibold', tab === k ? 'border-white text-white' : 'border-transparent dim hover:text-white')}>{label}</button>
            ))}
          </div>
        )}
        {docReady && tab === 'cover' && (
          <CoverEditor cover={draft.cover} readOnly={readOnly} autoEyebrow={coverEyebrow({}, draft.issuedOn)} onChange={(cover) => setDraft((d) => ({ ...d, cover }))} />
        )}
        {docReady && tab === 'sections' && (
          <>
            {!draft.sections.length && !readOnly && (
              <button type="button" className={cn(BTN, 'self-start')} onClick={() => setDraft((d) => {
                const company = findCompany(state, p.clientId || companyIdOf(deal));
                const doc = fillClient(docFrom(null, () => `s-${Math.random().toString(36).slice(2, 10)}`, industryOf(company?.sector || deal.sector)), company?.name || deal.name);
                return { ...d, sections: doc.sections, cover: d.cover?.headline ? d.cover : doc.cover };
              })}>Start from the standard document</button>
            )}
            <SectionsEditor sections={draft.sections} readOnly={readOnly} onChange={(sections) => setDraft((d) => ({ ...d, sections }))} />
          </>
        )}
        {(!docReady || tab === 'details') && (<>
        <label className="block">
          <span className="mb-1 block text-[12.5px] dim">Title</span>
          <input className={field} value={draft.title} maxLength={PROPOSAL_LIMITS.title} onChange={set('title')} readOnly={readOnly} />
        </label>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="block">
            <span className="mb-1 block text-[12.5px] dim">Number</span>
            <input className={field} value={draft.number} maxLength={PROPOSAL_LIMITS.number} onChange={set('number')} readOnly={readOnly} />
          </label>
          <label className="block">
            <span className="mb-1 block text-[12.5px] dim">Date</span>
            <input type="date" className={field} value={draft.issuedOn} onChange={set('issuedOn')} readOnly={readOnly} />
          </label>
          <label className="block">
            <span className="mb-1 block text-[12.5px] dim">Valid until</span>
            <input type="date" className={field} value={draft.validUntil} onChange={set('validUntil')} readOnly={readOnly} />
          </label>
        </div>
        <label className="block">
          <span className="mb-1 block text-[12.5px] dim">Introduction</span>
          <textarea className={cn(field, 'min-h-[96px]')} value={draft.intro} maxLength={PROPOSAL_LIMITS.intro} onChange={set('intro')} readOnly={readOnly} />
        </label>

        <div>
          <div className="mb-1 text-[12.5px] dim">Items (ex GST)</div>
          <ul className="flex flex-col gap-2">
            {draft.items.map((x, i) => (
              <li key={x.id} className="grid grid-cols-[72px_1fr] gap-2 rounded-2xl bg-white/[0.05] p-2 sm:grid-cols-[1fr_70px_120px_auto]">
                <input className={cn(field, 'col-span-2 sm:col-span-1')} aria-label={`Item ${i + 1}`} placeholder="Description" value={x.desc}
                  maxLength={PROPOSAL_LIMITS.desc} onChange={setItem(x.id, 'desc')} readOnly={readOnly} />
                <input className={cn(field, 'tnum')} inputMode="decimal" aria-label={`Item ${i + 1} quantity`} placeholder="Qty" value={x.qty} onChange={setItem(x.id, 'qty')} readOnly={readOnly} />
                <div className="flex items-center gap-2">
                  <input className={cn(field, 'tnum')} inputMode="decimal" aria-label={`Item ${i + 1} unit price`} placeholder="Unit price" value={x.unit} onChange={setItem(x.id, 'unit')} readOnly={readOnly} />
                  {editable && draft.items.length > 1 && (
                    <button type="button" aria-label={`Remove item ${i + 1}`} onClick={() => setDraft((d) => ({ ...d, items: d.items.filter((y) => y.id !== x.id) }))}
                      className="grid h-9 w-9 shrink-0 place-items-center rounded-full hover:bg-white/10 sm:hidden"><X className="h-4 w-4" aria-hidden="true" /></button>
                  )}
                </div>
                {editable && draft.items.length > 1 && (
                  <button type="button" aria-label={`Remove item ${i + 1}`} onClick={() => setDraft((d) => ({ ...d, items: d.items.filter((y) => y.id !== x.id) }))}
                    className="hidden h-9 w-9 place-items-center self-center rounded-full hover:bg-white/10 sm:grid"><X className="h-4 w-4" aria-hidden="true" /></button>
                )}
              </li>
            ))}
          </ul>
          {editable && draft.items.length < PROPOSAL_LIMITS.items && (
            <button type="button" onClick={() => setDraft((d) => ({ ...d, items: [...d.items, { id: `li-${Math.random().toString(36).slice(2, 10)}`, desc: '', qty: '1', unit: '' }] }))} className={cn(BTN, 'mt-2')}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />Add item
            </button>
          )}
          <dl className="mt-3 ml-auto grid w-full max-w-[280px] grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-[13.5px] tnum">
            <dt className="dim">Subtotal</dt><dd className="text-right">{money2(t.subtotal)}</dd>
            <dt className="dim">GST</dt><dd className="text-right">{money2(t.gst)}</dd>
            <dt className="font-bold">Total</dt><dd className="text-right font-bold">{money2(t.total)}</dd>
          </dl>
          <label className="mt-2 flex items-center justify-end gap-2 text-[13px]">
            <input type="checkbox" checked={draft.gst !== false} onChange={set('gst')} disabled={readOnly} />Add GST (10%)
          </label>
        </div>

        <label className="block">
          <span className="mb-1 block text-[12.5px] dim">Terms</span>
          <textarea className={cn(field, 'min-h-[96px]')} value={draft.terms} maxLength={PROPOSAL_LIMITS.terms} onChange={set('terms')} readOnly={readOnly} />
        </label>
        </>)}

        {editable && (
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={save} disabled={!dirty} className="btn-primary inline-flex h-10 items-center rounded-full px-5 font-semibold disabled:opacity-50">Save</button>
            <button type="button" onClick={() => { save(); const id = actions.duplicateProposal(p.id); if (id) onOpen(id); }} className={BTN}>
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />Duplicate
            </button>
            {templatesReady && naming === null && (
              <button type="button" onClick={() => { setSaved(''); setNaming(draft.title.replace(/^AssetStack for /, '')); }} className={BTN}>
                <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />Save as template
              </button>
            )}
            <button type="button" onClick={() => setConfirm(true)} className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-full px-3 font-semibold text-rose-200 hover:bg-white/10">
              <Trash2 className="h-4 w-4" aria-hidden="true" />Delete
            </button>
          </div>
        )}
      </div>
      {naming !== null && (
        <form onSubmit={(e) => { e.preventDefault(); saveTemplate(); }} className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl bg-white/[0.06] p-3">
          <input className="field min-w-0 flex-1" autoFocus aria-label="Template name" placeholder="Template name" value={naming} maxLength={TEMPLATE_NAME_MAX} onChange={(e) => setNaming(e.target.value)} />
          <button type="submit" disabled={!naming.trim()} className="btn-primary inline-flex h-9 items-center rounded-full px-4 text-[13px] font-semibold disabled:opacity-50">Save template</button>
          <button type="button" onClick={() => setNaming(null)} className={BTN}>Cancel</button>
        </form>
      )}
      {saved && <p role="status" className="mt-2 text-[12.5px] text-emerald-200">Saved as the template “{saved}”. New proposal offers it.</p>}
      {emailing && <SendProposal p={p} input={input} onClose={() => setEmailing(false)} />}
      <ConfirmModal open={confirm} onClose={() => setConfirm(false)} title={`Delete ${p.number || 'this proposal'}?`}
        onConfirm={() => { latest.current = () => true; actions.removeProposal(p.id); setConfirm(false); onRemoved(); }} />
    </div>
  );
}

const SEND_BTN = 'inline-flex h-10 items-center gap-2 rounded-full px-4 font-semibold disabled:cursor-not-allowed disabled:opacity-50';
const MAX_TO = 10; // the google function's limit

/** Admins: the email a proposal goes out with, its PDF attached, from your own Gmail (§49). Mounted while open; it
 *  can't be closed mid-send (the proposal would be emailed twice). */
function SendProposal({ p, input, onClose }) {
  const { state, actions, google } = useStore();
  const [form, setForm] = useState(() => {
    const sender = state.users.find((u) => u.id === state.me) || {};
    const d = proposalEmail({ p, model: proposalModel(input), contacts: input.contacts, sender });
    return { to: d.to.join(', '), subject: d.subject, text: d.text };
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const all = [...new Set(form.to.split(/[,;\s]+/).map((x) => x.trim().toLowerCase()).filter(Boolean))];
  const to = all.filter(isEmail);
  const bad = all.filter((x) => !isEmail(x));
  const hint = bad.length ? `Not an email address: ${bad.join(', ')}` : to.length > MAX_TO ? `Send to ${MAX_TO} addresses at most`
    : !to.length ? 'Add a contact to the deal, or type an address' : '';
  const canSend = google.connected && !hint && Boolean(form.subject.trim()) && !busy;
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const send = async () => {
    setBusy(true);
    setError('');
    const res = await actions.emailProposal(p.id, { to, subject: form.subject.trim(), text: form.text });
    if (res.ok) { onClose(); return; }
    setError(res.error || 'Couldn’t send the proposal.');
    setBusy(false);
  };
  return (
    <Modal open onClose={onClose} closable={!busy} title={`Email ${p.number || 'proposal'}`} width={520}>
      <div className={MODAL_FORM}>
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="text-[12px] dimmer">From</span>
          {google.connected
            ? <span className="truncate font-semibold">{google.email}</span>
            : <a href="#/settings?tab=business" className="self-start text-amber-200 underline underline-offset-2 hover:text-white">Connect Google in Settings</a>}
        </div>
        <Labelled label="To">
          <input className={cn('field', hint && '!border-amber-300')} type="text" inputMode="email" autoComplete="off" value={form.to} onChange={set('to')} aria-invalid={hint ? true : undefined} />
          {hint && <span className="text-[12px] text-amber-200">{hint}</span>}
        </Labelled>
        <Labelled label="Subject">
          <input className={cn('field', !form.subject.trim() && '!border-amber-300')} autoComplete="off" value={form.subject} onChange={set('subject')} />
        </Labelled>
        <Labelled label="Message">
          <textarea className="field resize-none !rounded-[18px]" rows={8} value={form.text} onChange={set('text')} />
        </Labelled>
        <div className="flex min-w-0 items-center gap-1.5 text-[12.5px] dim">
          <Paperclip className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{proposalModel(input).filename}</span>
        </div>
        {p.status === 'draft' && <p className="text-[12.5px] dim">Sending marks it Sent and moves the deal to Proposal sent.</p>}
        {error && <div role="alert" className="text-[12.5px] text-rose-200">{error}</div>}
        <div className="mt-1 flex justify-end">
          <button type="button" onClick={send} disabled={!canSend} className={cn(SEND_BTN, 'btn-primary')}>
            <Send className="h-4 w-4" aria-hidden="true" />{busy ? 'Sending…' : 'Send'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
