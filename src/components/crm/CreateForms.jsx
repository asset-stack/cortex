// Create contact, Create company and Create deal (docs/PHASE2.md §31), as HubSpot's create panels: the record's main
// properties and what it is associated with. Each returns the new id through `onCreated`.
import { useState } from 'react';
import { useStore } from '@/data/store';
import { DEAL_STAGES, LEADS } from '@/data/boards';
import { Modal, PersonPicker } from '@/components/ui';
import { useAccess } from '@/lib/access';
import { LEAD_STATUSES, LIFECYCLES, PROSPECT, allContacts, canAddCompany, canEditCompany, findCompany } from '@/lib/companies';
import { cn } from '@/lib/cn';

const byName = (a, b) => a.name.localeCompare(b.name);

function Row({ children }) {
  return <div className="grid grid-cols-2 gap-3">{children}</div>;
}
function Owner({ value, onChange }) {
  return (
    <div className="field flex items-center gap-2 !py-1"><span className="dimmer">Owner</span>
      <PersonPicker value={value} onChange={onChange} size={26} />
    </div>
  );
}

// A company select: the companies the viewer can add to (contacts, deals), or a new prospect by name.
function CompanyField({ value, onChange, newName, onNewName, allowNone = true }) {
  const { state, missing } = useStore();
  const companies = state.clients.filter((c) => canEditCompany(state, c)).sort(byName);
  const ready = !missing.some((m) => m.endsWith('#columns')); // live, before 0018: no prospects, no contact at no company
  const canNew = ready && canAddCompany(state, 'opportunity');
  allowNone = allowNone && ready;
  return (
    <>
      <select className="field" aria-label="Company" value={value} onChange={(e) => onChange(e.target.value)}>
        {allowNone && <option value="">No company</option>}
        {canNew && <option value="__new">+ New company…</option>}
        {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
      {value === '__new' && <input className="field" placeholder="New company name" aria-label="New company name" value={newName} onChange={(e) => onNewName(e.target.value)} />}
    </>
  );
}

/** The company picked in a CompanyField: an existing id, a new prospect (made now), or ''. null when a new one fails. */
function resolveCompany(actions, value, newName) {
  if (value !== '__new') return value;
  if (!newName.trim()) return null;
  return actions.addCompany({ name: newName.trim(), lifecycle: 'opportunity' }) || null;
}

export function CreateContact({ open, onClose, onCreated, companyId = '' }) {
  const { state, actions } = useStore();
  const blank = { name: '', email: '', role: '', phone: '', leadStatus: 'New', owner: state.me, companyId, newCompany: '' };
  const [f, setF] = useState(blank);
  const [err, setErr] = useState('');
  const set = (k) => (e) => { setErr(''); setF((x) => ({ ...x, [k]: e.target.value })); };
  const submit = (e) => {
    e.preventDefault();
    if (!f.name.trim() && !f.email.trim()) { setErr('Add a name or an email'); return; }
    const company = resolveCompany(actions, f.companyId, f.newCompany);
    if (company === null) { setErr('Name the new company'); return; }
    const id = actions.addPerson({ ...f, companyId: company });
    if (!id) { setErr('You can’t add a contact there'); return; }
    setF(blank);
    onClose();
    onCreated?.(id);
  };
  return (
    <Modal open={open} onClose={onClose} title="Create contact" width={480}>
      <form className="flex flex-col gap-3" onSubmit={submit}>
        <input className="field" placeholder="Name" aria-label="Name" value={f.name} onChange={set('name')} autoFocus />
        <input className="field" placeholder="Email" aria-label="Email" type="email" value={f.email} onChange={set('email')} />
        <Row>
          <input className="field" placeholder="Job title" aria-label="Job title" value={f.role} onChange={set('role')} />
          <input className="field" placeholder="Phone" aria-label="Phone" type="tel" value={f.phone} onChange={set('phone')} />
        </Row>
        {!companyId && <CompanyField value={f.companyId} onChange={(v) => setF((x) => ({ ...x, companyId: v }))} newName={f.newCompany} onNewName={(v) => setF((x) => ({ ...x, newCompany: v }))} />}
        <Row>
          <Owner value={f.owner} onChange={(v) => setF((x) => ({ ...x, owner: v }))} />
          <select className="field" aria-label="Lead status" value={f.leadStatus} onChange={set('leadStatus')}>
            <option value="">Lead status not set</option>
            {Object.keys(LEAD_STATUSES).map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </Row>
        {err && <div role="alert" className="text-[12.5px] text-rose-200">{err}</div>}
        <button type="submit" className="btn-primary rounded-full h-11 font-semibold">Create</button>
      </form>
    </Modal>
  );
}

export function CreateCompany({ open, onClose, onCreated }) {
  const { state, actions } = useStore();
  const access = useAccess();
  const lifecycles = Object.entries(LIFECYCLES).filter(([k]) => canAddCompany(state, k));
  const blank = { name: '', domain: '', sector: '', city: '', phone: '', lifecycle: PROSPECT.includes('lead') && canAddCompany(state, 'lead') ? 'lead' : 'customer', owner: state.me, source: '' };
  const [f, setF] = useState(blank);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const submit = (e) => {
    e.preventDefault();
    if (!f.name.trim()) return;
    const id = actions.addCompany(f);
    if (!id) return;
    setF(blank);
    onClose();
    onCreated?.(id);
  };
  void access;
  return (
    <Modal open={open} onClose={onClose} title="Create company" width={480}>
      <form className="flex flex-col gap-3" onSubmit={submit}>
        <input className="field" placeholder="Company name" aria-label="Company name" value={f.name} onChange={set('name')} autoFocus />
        <input className="field" placeholder="Company domain (example.com)" aria-label="Company domain" value={f.domain} onChange={set('domain')} />
        <Row>
          <input className="field" placeholder="Industry" aria-label="Industry" value={f.sector} onChange={set('sector')} />
          <input className="field" placeholder="City" aria-label="City" value={f.city} onChange={set('city')} />
        </Row>
        <Row>
          <input className="field" placeholder="Phone" aria-label="Phone" type="tel" value={f.phone} onChange={set('phone')} />
          <select className="field" aria-label="Lifecycle stage" value={f.lifecycle} onChange={set('lifecycle')}>
            {lifecycles.map(([k, l]) => <option key={k} value={k}>{l.label}</option>)}
          </select>
        </Row>
        <Row>
          <Owner value={f.owner} onChange={(v) => setF((x) => ({ ...x, owner: v }))} />
          <select className="field" aria-label="Lead" value={f.source} onChange={set('source')}>
            <option value="">Lead not set</option>
            {Object.entries(LEADS).map(([id, l]) => <option key={id} value={id}>{l.title}</option>)}
          </select>
        </Row>
        <button type="submit" className="btn-primary rounded-full h-11 font-semibold">Create</button>
      </form>
    </Modal>
  );
}

// '250,000' | '$250k' | '1.2m' → number; '' → 0; anything else → null.
export function parseAmountText(s) {
  const t = String(s ?? '').replace(/[$,\s]/g, '').toLowerCase();
  if (!t) return 0;
  const m = t.match(/^(\d+(?:\.\d+)?)([km])?$/);
  if (!m) return null;
  return Math.round(Number(m[1]) * (m[2] === 'm' ? 1e6 : m[2] === 'k' ? 1e3 : 1));
}

export function CreateDeal({ open, onClose, onCreated, companyId = '', contactId = '', stage = DEAL_STAGES[0] }) {
  const { state, actions } = useStore();
  const person = contactId ? allContacts(state).find((x) => x.id === contactId) : null;
  const start = { name: '', value: '', stage, closeDate: '', owner: state.me, companyId: companyId || person?.companyId || '', newCompany: '', source: '', priority: 'P2' };
  const [f, setF] = useState(start);
  const [err, setErr] = useState('');
  const set = (k) => (e) => { setErr(''); setF((x) => ({ ...x, [k]: e.target.value })); };
  const submit = (e) => {
    e.preventDefault();
    const value = parseAmountText(f.value);
    if (value === null) { setErr('Enter an amount, e.g. 250000, 250,000 or 250k'); return; }
    const company = resolveCompany(actions, f.companyId, f.newCompany);
    if (company === null) { setErr('Name the new company'); return; }
    const name = f.name.trim() || findCompany(state, company)?.name || f.newCompany.trim();
    if (!name) { setErr('Name the deal or pick its company'); return; }
    const id = actions.addDeal({
      name, value, stage: f.stage, closeDate: f.closeDate, contact: f.owner, companyId: company || '', priority: f.priority, source: f.source,
      contactIds: contactId ? [contactId] : [],
    });
    if (!id) { setErr('You can’t add deals'); return; }
    setF(start);
    onClose();
    onCreated?.(id);
  };
  return (
    <Modal open={open} onClose={onClose} title="Create deal" width={480}>
      <form className="flex flex-col gap-3" onSubmit={submit}>
        {!companyId && <CompanyField value={f.companyId} onChange={(v) => setF((x) => ({ ...x, companyId: v }))} newName={f.newCompany} onNewName={(v) => setF((x) => ({ ...x, newCompany: v }))} />}
        <input className="field" placeholder="Deal name (defaults to the company)" aria-label="Deal name" value={f.name} onChange={set('name')} autoFocus={Boolean(companyId)} />
        <Row>
          <input className={cn('field', err.startsWith('Enter') && '!border-rose-400')} placeholder="Amount (AUD / yr)" aria-label="Amount" inputMode="numeric" value={f.value} onChange={set('value')} />
          <input className="field" type="date" aria-label="Close date" value={f.closeDate} onChange={set('closeDate')} />
        </Row>
        <Row>
          <select className="field" aria-label="Deal stage" value={f.stage} onChange={set('stage')}>
            {DEAL_STAGES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <select className="field" aria-label="Priority" value={f.priority} onChange={set('priority')}>
            {['P1', 'P2', 'P3'].map((p) => <option key={p}>{p}</option>)}
          </select>
        </Row>
        <Row>
          <Owner value={f.owner} onChange={(v) => setF((x) => ({ ...x, owner: v }))} />
          <select className="field" aria-label="Lead" value={f.source} onChange={set('source')}>
            <option value="">Lead not set</option>
            {Object.entries(LEADS).map(([id, l]) => <option key={id} value={id}>{l.title}</option>)}
          </select>
        </Row>
        {err && <div role="alert" className="text-[12.5px] text-rose-200">{err}</div>}
        <button type="submit" className="btn-primary rounded-full h-11 font-semibold">Create</button>
      </form>
    </Modal>
  );
}
