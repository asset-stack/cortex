// Companies (docs/PHASE2.md §31): HubSpot's companies index (#/companies) and a company's record (#/companies/<id>).
// Prospects (leads, opportunities) and customers in one list; a customer's invoices, billing, contract, usage and access
// are tabs of its record.
import { useMemo, useState } from 'react';
import { Briefcase, Globe, Mail, Phone, StickyNote, Trash2, UserPlus } from 'lucide-react';
import { useStore, useUsers } from '@/data/store';
import { LEADS, dealStage, leadOf } from '@/data/boards';
import { ConfirmModal, Modal, PageHeader } from '@/components/ui';
import IndexTable from '@/components/crm/IndexTable';
import { CreateCompany, CreateContact, CreateDeal } from '@/components/crm/CreateForms';
import {
  AssocPicker, AssocRow, InlineSelect, LifecyclePill, Monogram, OwnerCell, Panel, PanelAction, Property, QuickAction, RecordCard, RecordLayout,
} from '@/components/crm/Record';
import { Links, NextSteps, Timeline } from '@/components/crm/Profile';
import { CompanyProposals } from '@/components/crm/Proposals';
import { WriteFirstEmail } from '@/components/outreach/FirstEmails';
import LeadIcon from '@/components/LeadIcon';
import { CLIENT_SECTIONS, ClientSection } from '@/pages/clients/ClientsTab';
import {
  LIFECYCLES, PROSPECT, allContacts, canAddCompany, canEditCompany, dealsOfCompany, duplicateGroups, findCompany, isCustomer, isOpen, isProspect, lastActivity,
  lifecycleOf,
} from '@/lib/companies';
import { useAccess } from '@/lib/access';
import { compactMoney, shortDate } from '@/lib/format';
import { cn } from '@/lib/cn';

const href = (id) => `#/companies/${encodeURIComponent(id)}`;
const webHref = (domain) => (domain ? `https://${domain}` : '');

export default function Companies({ sub }) {
  return sub ? <CompanyRecord id={sub} /> : <CompanyIndex />;
}

function CompanyIndex() {
  const { state, actions } = useStore();
  const users = useUsers();
  const [adding, setAdding] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const canAdd = canAddCompany(state, 'lead') || canAddCompany(state, 'customer');
  const access = useAccess();
  const [reviewing, setReviewing] = useState(false);
  // Groups with something to fold away (a prospect besides the first).
  const dupes = useMemo(() => duplicateGroups(state.clients).filter((g) => g.slice(1).some(isProspect)), [state.clients]);
  const rows = useMemo(() => {
    const last = lastActivity(state);
    return state.clients.map((c) => {
      const deals = dealsOfCompany(state, c.id);
      const open = deals.filter(isOpen);
      return {
        ...c, contactsCount: (c.contacts || []).length, openDeals: open.length, openValue: open.reduce((t, d) => t + (Number(d.value) || 0), 0),
        lastDay: [last.company.get(c.id), c.lastContact].filter(Boolean).sort().at(-1) || '',
      };
    });
  }, [state]);
  const userOptions = state.users.filter((u) => u.active !== false).map((u) => ({ value: u.id, label: u.name }));
  const ownerOptions = [{ value: '', label: 'No owner' }, ...userOptions];
  // Only Clients edit makes (or unmakes) a customer; a Pipeline editor moves prospects between Lead and Opportunity.
  const lifecycleOptions = (r) => Object.entries(LIFECYCLES).filter(([k]) => access.canEdit('clients') || PROSPECT.includes(k)).map(([k, l]) => ({ value: k, label: l.label }));
  const locked = (r) => !canEditCompany(state, r);

  const columns = [
    {
      id: 'name', label: 'Company name', fixed: true, get: (r) => r.name,
      render: (r) => (
        <a href={href(r.id)} className="flex min-w-[200px] items-center gap-2.5">
          <Monogram name={r.name} size={32} square color={r.avatar || '#6366f1'} />
          <span className="min-w-0">
            <span className="flex items-center gap-1.5"><span className="truncate hover:underline">{r.name}</span><LeadIcon lead={leadOf(r)} className="shrink-0" /></span>
            {r.domain && <span className="block truncate text-[12px] font-normal dimmer">{r.domain}</span>}
          </span>
        </a>
      ),
    },
    { id: 'owner', label: 'Company owner', get: (r) => users[r.contact]?.name || '', render: (r) => <InlineSelect label="Company owner" value={r.contact || ''} options={ownerOptions} readOnly={locked(r)} onSave={(v) => actions.updateCompany(r.id, { owner: v })}><OwnerCell userId={r.contact} /></InlineSelect> },
    { id: 'lifecycle', label: 'Lifecycle stage', get: (r) => Object.keys(LIFECYCLES).indexOf(lifecycleOf(r)), text: (r) => LIFECYCLES[lifecycleOf(r)].label, render: (r) => <InlineSelect label="Lifecycle stage" value={lifecycleOf(r)} options={lifecycleOptions(r)} readOnly={locked(r) || (!isProspect(r) && !access.canEdit('clients'))} onSave={(v) => actions.updateCompany(r.id, { lifecycle: v })}><LifecyclePill company={r} /></InlineSelect> },
    { id: 'industry', label: 'Industry', get: (r) => r.sector, render: (r) => r.sector || <span className="dimmer">—</span> },
    { id: 'city', label: 'City', get: (r) => r.city, render: (r) => r.city || <span className="dimmer">—</span> },
    { id: 'phone', label: 'Phone', hidden: true, get: (r) => r.phone, render: (r) => r.phone || <span className="dimmer">—</span> },
    { id: 'contacts', label: 'Contacts', get: (r) => r.contactsCount, render: (r) => <span className="tnum">{r.contactsCount}</span> },
    { id: 'deals', label: 'Open deals', get: (r) => r.openDeals, render: (r) => <span className="tnum">{r.openDeals}</span> },
    { id: 'value', label: 'Open deal value', get: (r) => r.openValue, render: (r) => <span className="font-bold tnum">{r.openValue ? compactMoney(r.openValue) : '—'}</span> },
    { id: 'lead', label: 'Lead', hidden: true, get: (r) => leadOf(r), text: (r) => LEADS[leadOf(r)]?.label || '', render: (r) => (leadOf(r) ? LEADS[leadOf(r)].label : <span className="dimmer">—</span>) },
    { id: 'domain', label: 'Domain', hidden: true, get: (r) => r.domain, render: (r) => r.domain || <span className="dimmer">—</span> },
    { id: 'last', label: 'Last activity', get: (r) => r.lastDay, render: (r) => (r.lastDay ? <span className="whitespace-nowrap">{shortDate(r.lastDay)}</span> : <span className="dimmer">—</span>) },
  ];
  const views = [
    { id: 'all', label: 'All companies' },
    { id: 'mine', label: 'My companies', filter: (r) => r.contact === state.me },
    { id: 'prospects', label: 'Prospects', filter: isProspect },
    { id: 'customers', label: 'Customers', filter: (r) => lifecycleOf(r) === 'customer' },
  ];
  const filters = [
    { id: 'owner', label: 'Owner', options: userOptions, test: (r, v) => r.contact === v },
    { id: 'lifecycle', label: 'Lifecycle', options: Object.entries(LIFECYCLES).map(([k, l]) => ({ value: k, label: l.label })), test: (r, v) => lifecycleOf(r) === v },
    { id: 'lead', label: 'Lead', options: Object.entries(LEADS).map(([k, l]) => ({ value: k, label: l.label })), test: (r, v) => leadOf(r) === v },
    { id: 'industry', label: 'Industry', options: [...new Set(state.clients.map((c) => c.sector).filter(Boolean))].sort().map((s) => ({ value: s, label: s })), test: (r, v) => r.sector === v },
  ];
  const bulk = (picked, clear) => {
    const mine = picked.filter((r) => canEditCompany(state, r));
    if (!mine.length) return <span className="dimmer">View only</span>;
    const removable = mine.filter(isProspect);
    return (
      <>
        <select className="field !w-auto !rounded-full !py-1 text-[13px]" aria-label="Assign owner" value=""
          onChange={(e) => { mine.forEach((r) => actions.updateCompany(r.id, { owner: e.target.value })); clear(); }}>
          <option value="" disabled>Assign owner…</option>
          {userOptions.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
        </select>
        {removable.length > 0 && (
          <button type="button" onClick={() => setConfirm(removable)} className="inline-flex h-8 items-center gap-1 rounded-full px-3 font-semibold text-rose-200 hover:bg-white/10">
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />Delete {removable.length < mine.length ? `${removable.length} prospect${removable.length === 1 ? '' : 's'}` : ''}
          </button>
        )}
      </>
    );
  };
  return (
    <div>
      <PageHeader title="Companies" action={canAdd ? 'Create company' : undefined} onAction={() => setAdding(true)} />
      {access.isAdmin && dupes.length > 0 && (
        <div className="mt-5 flex flex-wrap items-center gap-3 rounded-xl chip px-4 py-2.5 text-[13px]">
          <span className="dim">{dupes.length} possible duplicate{dupes.length === 1 ? '' : 's'}</span>
          <button type="button" onClick={() => setReviewing(true)} className="rounded-full px-3 h-8 font-semibold hover:bg-white/10">Review</button>
        </div>
      )}
      <div className="mt-6">
        <IndexTable peek="company" memory="companies" rows={rows} columns={columns} views={views} filters={filters} noun="companies" searchLabel="Search name, domain, industry or city"
          textOf={(r) => [r.name, r.domain, r.sector, r.city, r.phone].join(' ')} bulk={bulk} />
      </div>
      {reviewing && <Duplicates groups={dupes} onClose={() => setReviewing(false)} />}
      <CreateCompany open={adding} onClose={() => setAdding(false)} onCreated={(id) => { window.location.hash = `/companies/${encodeURIComponent(id)}`; }} />
      <ConfirmModal open={Boolean(confirm)} onClose={() => setConfirm(null)} title={`Delete ${confirm?.length} compan${confirm?.length === 1 ? 'y' : 'ies'}?`}
        onConfirm={() => { confirm.forEach((r) => actions.removeCompany(r.id)); setConfirm(null); }}>
        Their contacts stay, at no company, and their deals keep their names. Customers can’t be deleted.
      </ConfirmModal>
    </div>
  );
}

// Admins: each group of look-alikes, the one to keep picked (a customer by default), then Merge folds the prospects into it.
function Duplicates({ groups, onClose }) {
  const { state, actions } = useStore();
  const [keep, setKeep] = useState(() => Object.fromEntries(groups.map((g) => [g[0].id, g[0].id])));
  const [done, setDone] = useState([]);
  const merge = (g) => {
    const k = keep[g[0].id];
    g.filter((c) => c.id !== k && isProspect(c)).forEach((c) => actions.mergeCompanies(k, c.id));
    setDone((x) => [...x, g[0].id]);
  };
  return (
    <Modal open onClose={onClose} title="Possible duplicates" width={620}>
      <ul className="flex max-h-[60vh] flex-col gap-3 overflow-y-auto scroll-thin">
        {groups.map((g) => (
          <li key={g[0].id} className="rounded-xl border border-[var(--line)] p-3">
            {done.includes(g[0].id) ? <p className="text-emerald-300">Merged.</p> : (
              <>
                <div className="text-[12px] dimmer">Keep</div>
                {g.map((c) => (
                  <label key={c.id} className="mt-1 flex cursor-pointer items-center gap-2.5 rounded-lg px-1 py-1 hover:bg-white/5">
                    <input type="radio" name={`keep-${g[0].id}`} checked={keep[g[0].id] === c.id} onChange={() => setKeep((x) => ({ ...x, [g[0].id]: c.id }))} />
                    <span className="min-w-0 flex-1 truncate font-semibold">{c.name}</span>
                    <span className="truncate text-[12px] dimmer">{[c.domain, `${(c.contacts || []).length} contacts`, `${dealsOfCompany(state, c.id).length} deals`].filter(Boolean).join(' · ')}</span>
                    <LifecyclePill company={c} />
                  </label>
                ))}
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="text-[12px] dimmer">{g.some((c) => c.id !== keep[g[0].id] && !isProspect(c)) ? 'Customers aren’t merged away.' : ''}</span>
                  <button type="button" onClick={() => merge(g)} disabled={!g.some((c) => c.id !== keep[g[0].id] && isProspect(c))}
                    className="btn-primary rounded-full px-4 h-9 font-semibold">Merge</button>
                </div>
              </>
            )}
          </li>
        ))}
      </ul>
    </Modal>
  );
}

function CompanyRecord({ id }) {
  const { state, actions, missing } = useStore();
  const access = useAccess();
  const company = findCompany(state, id);
  const [writing, setWriting] = useState(false); // First email (0029, §66)
  const [tab, setTab] = useState('overview');
  const [picking, setPicking] = useState(''); // 'contact' | 'deal'
  const [making, setMaking] = useState(''); // 'contact' | 'deal'
  const [confirm, setConfirm] = useState(false);
  if (!company) {
    return (
      <div>
        <a href="#/companies" className="text-[13px] font-semibold dim hover:text-white">← Companies</a>
        <p className="mt-6 dim">This company isn’t here any more.</p>
      </div>
    );
  }
  const editable = canEditCompany(state, company);
  const save = (k) => (v) => actions.updateCompany(company.id, { [k]: v });
  const customer = isCustomer(company);
  const deals = dealsOfCompany(state, company.id);
  const contacts = company.contacts || [];
  const others = allContacts(state).filter((x) => x.companyId !== company.id && canEditCompany(state, findCompany(state, x.companyId)));
  const lifecycleOptions = Object.entries(LIFECYCLES)
    .filter(([k]) => k === lifecycleOf(company) || access.canEdit('clients') || (isProspect(company) && PROSPECT.includes(k)))
    .map(([k, l]) => ({ value: k, label: l.label }));
  const tabs = [{ id: 'overview', label: 'Overview' }, ...(customer && access.canView('clients') ? CLIENT_SECTIONS : [])];
  const canDeal = access.canEdit('pipeline');

  const left = (
    <>
      <RecordCard badge={<Monogram name={company.name} size={52} square color={company.avatar || '#6366f1'} />} title={company.name}
        subtitle={[company.domain, company.sector, company.city].filter(Boolean).join(' · ')}
        actions={(
          <>
            <QuickAction icon={StickyNote} label="Note" onClick={() => setTab('overview')} />
            {company.domain && <QuickAction icon={Globe} label="Website" href={webHref(company.domain)} />}
            {company.phone && <QuickAction icon={Phone} label="Call" href={`tel:${company.phone.replace(/\s/g, '')}`} />}
            {editable && <QuickAction icon={UserPlus} label="Contact" onClick={() => setMaking('contact')} />}
            {canDeal && <QuickAction icon={Briefcase} label="Deal" onClick={() => setMaking('deal')} />}
            {!customer && access.canEdit('outreach') && !missing.includes('outreach_drafts') && <QuickAction icon={Mail} label="Email" onClick={() => setWriting(true)} />}
          </>
        )} />
      {writing && <WriteFirstEmail company={company} open onClose={() => setWriting(false)} />}
      <Panel title="About this company">
        <Property label="Company name" value={company.name} onSave={save('name')} readOnly={!editable} />
        <Property label="Company domain" value={company.domain} onSave={save('domain')} readOnly={!editable}
          display={company.domain && <a href={webHref(company.domain)} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="hover:underline">{company.domain}</a>} />
        <Property label="Industry" value={company.sector} onSave={save('sector')} readOnly={!editable} />
        <Property label="Phone number" kind="tel" value={company.phone} onSave={save('phone')} readOnly={!editable} />
        <Property label="City" value={company.city} onSave={save('city')} readOnly={!editable} />
        <Property label="Company owner" kind="person" value={company.contact} onSave={save('owner')} readOnly={!editable} />
        <Property label="Lifecycle stage" kind="select" value={lifecycleOf(company)} options={lifecycleOptions} onSave={save('lifecycle')}
          readOnly={!editable || lifecycleOptions.length < 2} display={<LifecyclePill company={company} />} />
        <Property label="Lead" kind="select" value={leadOf(company)} onSave={save('source')} readOnly={!editable}
          options={[{ value: '', label: 'Not set' }, ...Object.entries(LEADS).map(([k, l]) => ({ value: k, label: l.title }))]}
          display={leadOf(company) && <span className="inline-flex items-center gap-1.5"><LeadIcon lead={leadOf(company)} decorative />{LEADS[leadOf(company)].title}</span>} />
        {customer && company.status && <Property label="Client status" readOnly value={company.status} />}
        {editable && isProspect(company) && (
          <button type="button" onClick={() => setConfirm(true)} className="mt-2 inline-flex h-9 items-center gap-1.5 rounded-full px-3 font-semibold text-rose-200 hover:bg-white/10">
            <Trash2 className="h-4 w-4" aria-hidden="true" />Delete company
          </button>
        )}
      </Panel>
    </>
  );

  const right = (
    <>
      <Panel title="Contacts" count={contacts.length} action={editable && !picking && <PanelAction label="Add" onClick={() => setPicking('contact')} />}>
        {picking === 'contact' && (
          <AssocPicker options={others.map((x) => ({ id: x.id, label: x.name || x.email, sub: [x.email, findCompany(state, x.companyId)?.name].filter(Boolean).join(' · ') }))}
            placeholder="Search contacts" onCancel={() => setPicking('')} createLabel="Create contact" onCreate={() => { setPicking(''); setMaking('contact'); }}
            onPick={(pid) => { actions.updatePerson(pid, { companyId: company.id }); setPicking(''); }} />
        )}
        {contacts.length ? (
          <ul className="flex flex-col gap-2">
            {contacts.map((x) => (
              <AssocRow key={x.id} href={`#/contacts/${encodeURIComponent(x.id)}`} badge={<Monogram name={x.name || x.email} size={30} color="#0ea5e9" />}
                title={x.name || x.email} sub={[x.role, x.email, x.billing ? 'Billing' : ''].filter(Boolean).join(' · ')}
                onRemove={editable ? () => actions.updatePerson(x.id, { companyId: '' }) : undefined} removeLabel={`Remove ${x.name || x.email}`} />
            ))}
          </ul>
        ) : picking !== 'contact' && <p className="dimmer">No contacts yet.</p>}
      </Panel>
      <Panel title="Deals" count={deals.length} action={canDeal && !picking && <PanelAction label="Add" onClick={() => setPicking('deal')} />}>
        {picking === 'deal' && (
          <AssocPicker options={state.deals.filter((d) => !d.companyId && !d.clientId).map((d) => ({ id: d.id, label: d.name, sub: dealStage(d) }))}
            placeholder="Search deals with no company" onCancel={() => setPicking('')} createLabel="Create deal" onCreate={() => { setPicking(''); setMaking('deal'); }}
            onPick={(did) => { actions.updateDeal(did, { companyId: company.id }); setPicking(''); }} />
        )}
        {deals.length ? (
          <ul className="flex flex-col gap-2">
            {deals.map((d) => (
              <AssocRow key={d.id} href={`#/pipeline/${encodeURIComponent(d.id)}`} badge={<Monogram name={d.name} size={30} square color="#f59e0b" />}
                title={d.name} sub={`${dealStage(d)} · ${compactMoney(d.value)}${d.closeDate ? ` · closes ${shortDate(d.closeDate)}` : ''}`} />
            ))}
          </ul>
        ) : picking !== 'deal' && <p className="dimmer">No deals yet.</p>}
      </Panel>
    </>
  );

  return (
    <RecordLayout back="#/companies" backLabel="Companies" left={left} right={right}>
      <div role="tablist" aria-label="Company sections" className="flex flex-wrap gap-1 border-b border-white/15">
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
            className={cn('-mb-px border-b-2 px-3.5 py-2 text-[13.5px] font-semibold', tab === t.id ? 'border-white' : 'border-transparent dim hover:text-white')}>{t.label}</button>
        ))}
      </div>
      <div className="mt-5 rounded-[24px] glass glass-rim p-5">
        {tab === 'overview' ? (
          <div className="flex flex-col gap-7">
            <NextSteps target={{ clientId: company.id }} />
            <CompanyProposals companyId={company.id} />
            <Timeline target={{ clientId: company.id }} emails />
            <Links target={{ clientId: company.id }} />
          </div>
        ) : <ClientSection c={company} tab={tab} />}
      </div>
      <CreateContact open={making === 'contact'} onClose={() => setMaking('')} companyId={company.id} />
      <CreateDeal open={making === 'deal'} onClose={() => setMaking('')} companyId={company.id}
        onCreated={(did) => { window.location.hash = `/pipeline/${encodeURIComponent(did)}`; }} />
      <ConfirmModal open={confirm} onClose={() => setConfirm(false)} title={`Delete ${company.name}?`}
        onConfirm={() => { actions.removeCompany(company.id); setConfirm(false); window.location.hash = '/companies'; }}>
        Its contacts stay, at no company, and its deals keep their names.
      </ConfirmModal>
    </RecordLayout>
  );
}
