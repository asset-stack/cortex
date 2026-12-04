// Contacts (docs/PHASE2.md §31): HubSpot's contacts index (#/contacts) and a contact's record (#/contacts/<id>).
import { useMemo, useState } from 'react';
import { Briefcase, CalendarDays, Mail, Phone, Plus, StickyNote, Trash2, Upload } from 'lucide-react';
import { useStore, useUsers } from '@/data/store';
import { dealStage } from '@/data/boards';
import { ConfirmModal, PageHeader } from '@/components/ui';
import IndexTable from '@/components/crm/IndexTable';
import { CreateContact, CreateDeal } from '@/components/crm/CreateForms';
import {
  AssocPicker, AssocRow, InlineSelect, LeadStatusPill, LifecyclePill, Monogram, OwnerCell, Panel, PanelAction, Property, QuickAction, RecordCard,
  RecordLayout,
} from '@/components/crm/Record';
import { Emails, Links, NextSteps, Timeline } from '@/components/crm/Profile';
import {
  LEAD_STATUSES, LIFECYCLES, allContacts, canAddCompany, canEditCompany, dealOrg, dealsOfContact, findCompany, findContact, lastActivity,
  lifecycleOf,
} from '@/lib/companies';
import { useAccess } from '@/lib/access';
import { compactMoney, shortDate } from '@/lib/format';

const href = (id) => `#/contacts/${encodeURIComponent(id)}`;

export default function Contacts({ sub }) {
  return sub ? <ContactRecord id={sub} /> : <ContactIndex />;
}

function ContactIndex() {
  const { state, actions } = useStore();
  const access = useAccess();
  const users = useUsers();
  const [adding, setAdding] = useState(false);
  const [confirm, setConfirm] = useState(null); // rows to delete
  const canAdd = canAddCompany(state, 'lead');
  const rows = useMemo(() => {
    const last = lastActivity(state);
    return allContacts(state).map((x) => {
      const company = findCompany(state, x.companyId);
      const deals = dealsOfContact(state, x.id);
      // Its company's latest activity, or its deals'.
      const lastDay = [company && last.company.get(company.id), ...deals.map((d) => last.deal.get(d.id))].filter(Boolean).sort().at(-1) || '';
      return { ...x, company, deals: deals.length, lastDay };
    });
  }, [state]);
  const userOptions = state.users.filter((u) => u.active !== false).map((u) => ({ value: u.id, label: u.name }));
  const ownerOptions = [{ value: '', label: 'No owner' }, ...userOptions];
  const leadOptions = [{ value: '', label: 'No lead status' }, ...Object.keys(LEAD_STATUSES).map((s) => ({ value: s, label: s }))];
  const locked = (r) => !canEditCompany(state, r.company);

  const columns = [
    {
      id: 'name', label: 'Name', fixed: true, get: (r) => r.name || r.email, text: (r) => r.name,
      render: (r) => (
        <a href={href(r.id)} className="flex min-w-[200px] items-center gap-2.5">
          <Monogram name={r.name || r.email} size={32} color="#0ea5e9" />
          <span className="min-w-0">
            <span className="block truncate hover:underline">{r.name || r.email}</span>
            {r.name && r.email && <span className="block truncate text-[12px] font-normal dimmer">{r.email}</span>}
          </span>
        </a>
      ),
    },
    { id: 'email', label: 'Email', hidden: true, get: (r) => r.email, render: (r) => (r.email ? <a href={`mailto:${r.email}`} className="hover:underline">{r.email}</a> : <span className="dimmer">—</span>) },
    { id: 'company', label: 'Company', get: (r) => r.company?.name || '', render: (r) => (r.company ? <a href={`#/companies/${encodeURIComponent(r.company.id)}`} className="hover:underline">{r.company.name}</a> : <span className="dimmer">—</span>) },
    { id: 'role', label: 'Job title', get: (r) => r.role, render: (r) => r.role || <span className="dimmer">—</span> },
    { id: 'phone', label: 'Phone', get: (r) => r.phone, render: (r) => r.phone || <span className="dimmer">—</span> },
    { id: 'owner', label: 'Contact owner', get: (r) => users[r.owner]?.name || '', render: (r) => <InlineSelect label="Contact owner" value={r.owner || ''} options={ownerOptions} readOnly={locked(r)} onSave={(v) => actions.updatePerson(r.id, { owner: v })}><OwnerCell userId={r.owner} /></InlineSelect> },
    { id: 'lead', label: 'Lead status', get: (r) => r.leadStatus, render: (r) => <InlineSelect label="Lead status" value={r.leadStatus || ''} options={leadOptions} readOnly={locked(r)} onSave={(v) => actions.updatePerson(r.id, { leadStatus: v })}><LeadStatusPill value={r.leadStatus} /></InlineSelect> },
    { id: 'lifecycle', label: 'Lifecycle stage', get: (r) => (r.company ? LIFECYCLES[lifecycleOf(r.company)].label : 'Lead'), render: (r) => <LifecyclePill company={r.company} value={r.company ? undefined : 'lead'} /> },
    { id: 'deals', label: 'Deals', hidden: true, get: (r) => r.deals, render: (r) => <span className="tnum">{r.deals}</span> },
    { id: 'billing', label: 'Billing', hidden: true, get: (r) => (r.billing ? 1 : 0), text: (r) => (r.billing ? 'Yes' : ''), render: (r) => (r.billing ? 'Billing' : '') },
    { id: 'last', label: 'Last activity', get: (r) => r.lastDay, render: (r) => (r.lastDay ? <span className="whitespace-nowrap">{shortDate(r.lastDay)}</span> : <span className="dimmer">—</span>) },
    { id: 'created', label: 'Create date', hidden: true, get: (r) => r.createdAt, render: (r) => (r.createdAt ? shortDate(r.createdAt.slice(0, 10)) : <span className="dimmer">—</span>) },
  ];
  const views = [
    { id: 'all', label: 'All contacts' },
    { id: 'mine', label: 'My contacts', filter: (r) => r.owner === state.me },
    { id: 'unassigned', label: 'Unassigned', filter: (r) => !r.owner },
  ];
  const filters = [
    { id: 'owner', label: 'Owner', options: userOptions, test: (r, v) => r.owner === v },
    { id: 'lead', label: 'Lead status', options: Object.keys(LEAD_STATUSES).map((s) => ({ value: s, label: s })), test: (r, v) => r.leadStatus === v },
    { id: 'lifecycle', label: 'Lifecycle', options: Object.entries(LIFECYCLES).map(([k, l]) => ({ value: k, label: l.label })), test: (r, v) => (r.company ? lifecycleOf(r.company) : 'lead') === v },
    { id: 'company', label: 'Company', options: [{ value: 'yes', label: 'Has one' }, { value: 'no', label: 'None' }], test: (r, v) => (v === 'yes' ? Boolean(r.company) : !r.company) },
  ];
  const editableRows = (picked) => picked.filter((r) => canEditCompany(state, r.company));
  const bulk = (picked, clear) => {
    const mine = editableRows(picked);
    if (!mine.length) return <span className="dimmer">View only</span>;
    return (
      <>
        <select className="field !w-auto !rounded-full !py-1 text-[13px]" aria-label="Assign owner" value=""
          onChange={(e) => { mine.forEach((r) => actions.updatePerson(r.id, { owner: e.target.value })); clear(); }}>
          <option value="" disabled>Assign owner…</option>
          {userOptions.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
        </select>
        <select className="field !w-auto !rounded-full !py-1 text-[13px]" aria-label="Set lead status" value=""
          onChange={(e) => { mine.forEach((r) => actions.updatePerson(r.id, { leadStatus: e.target.value })); clear(); }}>
          <option value="" disabled>Lead status…</option>
          {Object.keys(LEAD_STATUSES).map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <button type="button" onClick={() => setConfirm(mine)} className="inline-flex h-8 items-center gap-1 rounded-full px-3 font-semibold text-rose-200 hover:bg-white/10">
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />Delete
        </button>
      </>
    );
  };
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageHeader title="Contacts" />
        <div className="flex items-center gap-2">
          {access.isAdmin && <a href="#/settings?tab=import&kind=people" className="inline-flex h-11 items-center gap-2 rounded-full chip px-5 font-semibold"><Upload className="h-4 w-4" aria-hidden="true" />Import</a>}
          {canAdd && <button type="button" onClick={() => setAdding(true)} className="btn-primary inline-flex h-11 items-center gap-2 rounded-full px-5 font-semibold"><Plus className="h-4 w-4" aria-hidden="true" />Create contact</button>}
        </div>
      </div>
      <div className="mt-6">
        <IndexTable peek="contact" memory="contacts" rows={rows} columns={columns} views={views} filters={filters} noun="contacts" searchLabel="Search name, email, company or phone"
          textOf={(r) => [r.name, r.email, r.phone, r.role, r.company?.name].join(' ')} bulk={bulk} />
      </div>
      <CreateContact open={adding} onClose={() => setAdding(false)} onCreated={(id) => { window.location.hash = `/contacts/${encodeURIComponent(id)}`; }} />
      <ConfirmModal open={Boolean(confirm)} onClose={() => setConfirm(null)} title={`Delete ${confirm?.length} contact${confirm?.length === 1 ? '' : 's'}?`}
        onConfirm={() => { confirm.forEach((r) => actions.removePerson(r.id)); setConfirm(null); }}>
        They come off their companies and deals. Billing contacts stop receiving invoices.
      </ConfirmModal>
    </div>
  );
}

function ContactRecord({ id }) {
  const { state, actions } = useStore();
  const users = useUsers();
  const access = useAccess();
  const person = findContact(state, id);
  const company = person ? findCompany(state, person.companyId) : null;
  const [picking, setPicking] = useState(''); // 'company' | 'deal'
  const [dealOpen, setDealOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [tab, setTab] = useState('activity');
  if (!person) {
    return (
      <div>
        <a href="#/contacts" className="text-[13px] font-semibold dim hover:text-white">← Contacts</a>
        <p className="mt-6 dim">This contact isn’t here any more.</p>
      </div>
    );
  }
  const editable = canEditCompany(state, company);
  const save = (k) => (v) => actions.updatePerson(person.id, { [k]: v });
  const deals = dealsOfContact(state, person.id);
  const companies = state.clients.filter((c) => c.id !== company?.id && canEditCompany(state, c));
  const canDeal = access.canEdit('pipeline');

  const left = (
    <>
      <RecordCard badge={<Monogram name={person.name || person.email} size={52} color="#0ea5e9" />} title={person.name || person.email}
        subtitle={[person.role, company?.name].filter(Boolean).join(' at ') || person.email}
        actions={(
          <>
            <QuickAction icon={StickyNote} label="Note" onClick={() => setTab('activity')} />
            {person.email && <QuickAction icon={Mail} label="Email" href={`mailto:${person.email}`} />}
            {person.phone && <QuickAction icon={Phone} label="Call" href={`tel:${person.phone.replace(/\s/g, '')}`} />}
            {canDeal && <QuickAction icon={Briefcase} label="Deal" onClick={() => setDealOpen(true)} />}
          </>
        )} />
      <Panel title="About this contact">
        <Property label="Name" value={person.name} onSave={save('name')} readOnly={!editable} />
        <Property label="Email" kind="email" value={person.email} onSave={save('email')} readOnly={!editable}
          display={person.email && <a href={`mailto:${person.email}`} onClick={(e) => e.stopPropagation()} className="hover:underline">{person.email}</a>} />
        <Property label="Phone number" kind="tel" value={person.phone} onSave={save('phone')} readOnly={!editable} />
        <Property label="Job title" value={person.role} onSave={save('role')} readOnly={!editable} />
        <Property label="Contact owner" kind="person" value={person.owner} onSave={save('owner')} readOnly={!editable} />
        <Property label="Lead status" kind="select" value={person.leadStatus} onSave={save('leadStatus')} readOnly={!editable}
          options={[{ value: '', label: 'Not set' }, ...Object.keys(LEAD_STATUSES).map((s) => ({ value: s, label: s }))]}
          display={person.leadStatus && <LeadStatusPill value={person.leadStatus} />} />
        <Property label="Lifecycle stage" readOnly value="" display={<LifecyclePill company={company} value={company ? undefined : 'lead'} />} />
        {company && (
          <Property label="Billing contact" kind="select" value={person.billing ? 'yes' : 'no'} readOnly={!editable || !access.canEdit('clients')}
            options={[{ value: 'no', label: 'No' }, { value: 'yes', label: 'Yes: invoices go to them' }]} onSave={(v) => save('billing')(v === 'yes')} />
        )}
        <Property label="Create date" readOnly value={person.createdAt ? shortDate(person.createdAt.slice(0, 10)) : ''} />
        {editable && (
          <button type="button" onClick={() => setConfirm(true)} className="mt-2 inline-flex h-9 items-center gap-1.5 rounded-full px-3 font-semibold text-rose-200 hover:bg-white/10">
            <Trash2 className="h-4 w-4" aria-hidden="true" />Delete contact
          </button>
        )}
      </Panel>
    </>
  );

  const right = (
    <>
      <Panel title="Company" count={company ? 1 : 0} action={editable && !picking && <PanelAction label={company ? 'Change' : 'Add'} onClick={() => setPicking('company')} />}>
        {picking === 'company' && (
          <AssocPicker options={companies.map((c) => ({ id: c.id, label: c.name, sub: LIFECYCLES[lifecycleOf(c)].label }))}
            placeholder="Search companies" onCancel={() => setPicking('')} onPick={(cid) => { actions.updatePerson(person.id, { companyId: cid }); setPicking(''); }} />
        )}
        {company ? (
          <ul className="flex flex-col gap-2">
            <AssocRow href={`#/companies/${encodeURIComponent(company.id)}`} badge={<Monogram name={company.name} size={30} square />} title={company.name}
              sub={[company.domain, LIFECYCLES[lifecycleOf(company)].label].filter(Boolean).join(' · ')}
              onRemove={editable ? () => actions.updatePerson(person.id, { companyId: '' }) : undefined} removeLabel={`Remove ${company.name}`} />
          </ul>
        ) : !picking && <p className="dimmer">Not at a company yet.</p>}
      </Panel>
      <Panel title="Deals" count={deals.length} action={canDeal && !picking && <PanelAction label="Add" onClick={() => setPicking('deal')} />}>
        {picking === 'deal' && (
          <AssocPicker options={state.deals.filter((d) => !deals.includes(d)).map((d) => ({ id: d.id, label: d.name, sub: `${dealStage(d)} · ${dealOrg(state, d)}` }))}
            placeholder="Search deals" onCancel={() => setPicking('')} createLabel="Create deal" onCreate={() => { setPicking(''); setDealOpen(true); }}
            onPick={(did) => { const d = state.deals.find((x) => x.id === did); actions.updateDeal(did, { contactIds: [...(d.contactIds || []), person.id] }); setPicking(''); }} />
        )}
        {deals.length ? (
          <ul className="flex flex-col gap-2">
            {deals.map((d) => (
              <AssocRow key={d.id} href={`#/pipeline/${encodeURIComponent(d.id)}`} badge={<Monogram name={d.name} size={30} square color="#f59e0b" />}
                title={d.name} sub={`${dealStage(d)} · ${compactMoney(d.value)}${d.closeDate ? ` · closes ${shortDate(d.closeDate)}` : ''}`}
                onRemove={canDeal && (d.contactIds || []).includes(person.id) ? () => actions.updateDeal(d.id, { contactIds: d.contactIds.filter((x) => x !== person.id) }) : undefined}
                removeLabel={`Remove ${d.name}`} />
            ))}
          </ul>
        ) : picking !== 'deal' && <p className="dimmer">No deals.</p>}
      </Panel>
    </>
  );

  return (
    <RecordLayout back="#/contacts" backLabel="Contacts" left={left} right={right}>
      <div role="tablist" aria-label="Contact sections" className="flex gap-1 border-b border-white/15">
        {[['activity', 'Activity'], ['tasks', 'Tasks']].map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`-mb-px border-b-2 px-3.5 py-2 text-[13.5px] font-semibold ${tab === k ? 'border-white' : 'border-transparent dim hover:text-white'}`}>{l}</button>
        ))}
      </div>
      <div className="mt-5 flex flex-col gap-7 rounded-[24px] glass glass-rim p-5">
        {tab === 'activity' && <Emails target={{ contactId: person.id }} />}
        {company ? (
          <>
            {tab === 'activity' && <><Timeline target={{ clientId: company.id }} /><Links target={{ clientId: company.id }} /></>}
            {tab === 'tasks' && <NextSteps target={{ clientId: company.id }} />}
            <p className="text-[12.5px] dimmer">Activity is kept on {company.name}, shared by everyone there.</p>
          </>
        ) : deals.length ? (
          <>
            {deals.map((d) => (
              <section key={d.id}>
                <div className="mb-2 flex items-center gap-2 text-[13px] dim"><CalendarDays className="h-4 w-4" aria-hidden="true" />On the deal <a href={`#/pipeline/${encodeURIComponent(d.id)}`} className="font-semibold hover:underline">{d.name}</a></div>
                {tab === 'activity' ? <Timeline target={{ dealId: d.id }} /> : <NextSteps target={{ dealId: d.id }} />}
              </section>
            ))}
          </>
        ) : (
          <p className="dimmer">Add {person.name || 'this contact'} to a company or a deal to log notes, meetings and tasks with them.</p>
        )}
      </div>
      <CreateDeal open={dealOpen} onClose={() => setDealOpen(false)} contactId={person.id} companyId={company?.id || ''}
        onCreated={(did) => { window.location.hash = `/pipeline/${encodeURIComponent(did)}`; }} />
      <ConfirmModal open={confirm} onClose={() => setConfirm(false)} title={`Delete ${person.name || person.email}?`}
        onConfirm={() => { actions.removePerson(person.id); setConfirm(false); window.location.hash = '/contacts'; }}>
        {users[person.owner] ? `Owned by ${users[person.owner].name}. ` : ''}They come off their company and deals.
      </ConfirmModal>
    </RecordLayout>
  );
}
