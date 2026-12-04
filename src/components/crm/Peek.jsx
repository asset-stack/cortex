// Quick peek (docs/PHASE2.md §37): a contact, company or deal in a side panel over its list, so you keep your place.
// Read-only: the record's key properties, its associations, open tasks and latest activity, and a link to the record.
import { useEffect } from 'react';
import { ArrowRight, ChevronDown, ChevronUp, Mail, Phone } from 'lucide-react';
import { useStore, useUsers } from '@/data/store';
import { dealStage } from '@/data/boards';
import { Drawer } from '@/components/ui';
import { LeadStatusPill, LifecyclePill, Monogram, OwnerCell } from '@/components/crm/Record';
import {
  allContacts, companyIdOf, daysSince, dealsOfCompany, dealsOfContact, findCompany, isOpen, isStuck, weighted,
} from '@/lib/companies';
import { timelineOf } from '@/lib/crm';
import { clientTasks, dealTasks } from '@/lib/work';
import { boardHref } from '@/lib/boards';
import { compactMoney, shortDate } from '@/lib/format';

const recordHref = (kind, id) => `#/${kind === 'deal' ? 'pipeline' : kind === 'company' ? 'companies' : 'contacts'}/${encodeURIComponent(id)}`;

function Row({ label, children }) {
  return (
    <div className="flex items-start justify-between gap-3 py-1.5 text-[13.5px]">
      <span className="shrink-0 dimmer">{label}</span>
      <span className="min-w-0 text-right">{children || <span className="dimmer">—</span>}</span>
    </div>
  );
}

function Section({ title, count, children }) {
  return (
    <section className="mt-5">
      <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-wide dimmer">{title}{count != null && <span className="ml-1.5 tnum">{count}</span>}</h3>
      {children}
    </section>
  );
}

function Links({ items, empty }) {
  if (!items.length) return <p className="text-[13px] dimmer">{empty}</p>;
  return (
    <ul className="space-y-1">
      {items.slice(0, 5).map((x) => (
        <li key={x.id}><a href={x.href} className="flex items-center justify-between gap-2 rounded-xl px-2 py-1.5 text-[13.5px] hover:bg-white/5">
          <span className="truncate font-semibold">{x.title}</span>{x.sub && <span className="shrink-0 text-[12px] dimmer">{x.sub}</span>}
        </a></li>
      ))}
      {items.length > 5 && <li className="px-2 text-[12px] dimmer">and {items.length - 5} more</li>}
    </ul>
  );
}

function Activity({ entries }) {
  const users = useUsers();
  if (!entries.length) return <p className="text-[13px] dimmer">No notes or meetings yet.</p>;
  return (
    <ul className="space-y-2">
      {entries.slice(0, 3).map((e) => (
        <li key={e.id} className="rounded-2xl chip p-3 text-[13px]">
          <div className="mb-1 flex justify-between gap-2 text-[12px] dimmer">
            <span>{e.kind === 'meeting' ? 'Meeting' : 'Note'}{users[e.user] ? ` · ${users[e.user].name}` : ''}</span>
            <span>{shortDate(String(e.happenedOn || e.createdAt || '').slice(0, 10))}</span>
          </div>
          {e.title && <div className="font-semibold">{e.title}</div>}
          {e.body && <p className="line-clamp-3 whitespace-pre-wrap break-words">{e.body}</p>}
        </li>
      ))}
    </ul>
  );
}

const taskLinks = (tasks) => tasks.map(({ item, board }) => ({
  id: item.id, href: boardHref(board, item.id), title: item.name.trim() || 'Untitled task', sub: item.values?.due ? shortDate(item.values.due) : '',
}));
const dealLinks = (deals) => deals.map((d) => ({ id: d.id, href: recordHref('deal', d.id), title: d.name, sub: `${dealStage(d)} · ${compactMoney(d.value)}` }));

function ContactPeek({ state, id }) {
  const x = allContacts(state).find((c) => c.id === id);
  if (!x) return <p className="dimmer">This contact was removed.</p>;
  const company = findCompany(state, x.companyId);
  return (
    <>
      <Head name={x.name || x.email} sub={[x.role, company?.name].filter(Boolean).join(' · ')} color="#0ea5e9" />
      <div className="mt-3 flex gap-2">
        {x.email && <a href={`mailto:${x.email}`} className="inline-flex h-9 items-center gap-1.5 rounded-full chip px-3.5 text-[13px] font-semibold"><Mail className="h-4 w-4" aria-hidden="true" />Email</a>}
        {x.phone && <a href={`tel:${x.phone.replace(/\s/g, '')}`} className="inline-flex h-9 items-center gap-1.5 rounded-full chip px-3.5 text-[13px] font-semibold"><Phone className="h-4 w-4" aria-hidden="true" />Call</a>}
      </div>
      <Section title="About">
        <Row label="Email">{x.email && <span className="break-all">{x.email}</span>}</Row>
        <Row label="Phone">{x.phone}</Row>
        <Row label="Owner"><OwnerCell userId={x.owner} /></Row>
        <Row label="Lead status"><LeadStatusPill value={x.leadStatus} /></Row>
        <Row label="Company">{company && <a href={recordHref('company', company.id)} className="font-semibold hover:underline">{company.name}</a>}</Row>
      </Section>
      <Section title="Deals" count={dealsOfContact(state, id).length}><Links items={dealLinks(dealsOfContact(state, id))} empty="No deals." /></Section>
      {company && <Section title="Latest on the company"><Activity entries={timelineOf(state, { clientId: company.id })} /></Section>}
    </>
  );
}

function CompanyPeek({ state, id }) {
  const c = findCompany(state, id);
  if (!c) return <p className="dimmer">This company was removed.</p>;
  const contacts = allContacts(state).filter((x) => x.companyId === id);
  const deals = dealsOfCompany(state, id);
  const open = deals.filter(isOpen);
  const tasks = clientTasks(state, id);
  return (
    <>
      <Head name={c.name} sub={[c.sector, c.city].filter(Boolean).join(' · ')} color={c.avatar || '#6366f1'} square />
      <Section title="About">
        <Row label="Lifecycle"><LifecyclePill company={c} /></Row>
        <Row label="Owner"><OwnerCell userId={c.contact} /></Row>
        <Row label="Website">{c.domain}</Row>
        <Row label="Phone">{c.phone}</Row>
        <Row label="Open deals"><span className="font-bold tnum">{open.length ? `${open.length} · ${compactMoney(open.reduce((s, d) => s + (Number(d.value) || 0), 0))}` : '0'}</span></Row>
      </Section>
      <Section title="Contacts" count={contacts.length}>
        <Links items={contacts.map((x) => ({ id: x.id, href: recordHref('contact', x.id), title: x.name || x.email, sub: x.role }))} empty="No contacts." />
      </Section>
      <Section title="Deals" count={deals.length}><Links items={dealLinks(deals)} empty="No deals." /></Section>
      <Section title="Open tasks" count={tasks.length}><Links items={taskLinks(tasks)} empty="No open tasks." /></Section>
      <Section title="Latest activity"><Activity entries={timelineOf(state, { clientId: id })} /></Section>
    </>
  );
}

function DealPeek({ state, id }) {
  const d = (state.deals || []).find((x) => x.id === id);
  if (!d) return <p className="dimmer">This deal was removed.</p>;
  const company = findCompany(state, companyIdOf(d));
  const contacts = allContacts(state).filter((x) => (d.contactIds || []).includes(x.id));
  const tasks = dealTasks(state, id);
  return (
    <>
      <Head name={d.name} sub={company && company.name !== d.name ? company.name : ''} color="#f59e0b" square />
      <Section title="About">
        <Row label="Stage"><span className="rounded-full chip px-2.5 py-1 text-[12px]">{dealStage(d)}</span></Row>
        <Row label="Amount"><span className="font-bold tnum">{compactMoney(d.value)}</span></Row>
        <Row label="Weighted"><span className="tnum">{compactMoney(weighted(d))}</span></Row>
        <Row label="Close date">{d.closeDate && shortDate(d.closeDate)}</Row>
        {isOpen(d) && daysSince(d.stageAt) != null && <Row label="In stage">{`${daysSince(d.stageAt)} days`}{isStuck(d) && <span className="ml-1.5 text-amber-200">· stuck</span>}</Row>}
        <Row label="Owner"><OwnerCell userId={d.contact} /></Row>
        <Row label="Next step">{d.next}</Row>
        <Row label="Company">{company && <a href={recordHref('company', company.id)} className="font-semibold hover:underline">{company.name}</a>}</Row>
      </Section>
      <Section title="Contacts" count={contacts.length}>
        <Links items={contacts.map((x) => ({ id: x.id, href: recordHref('contact', x.id), title: x.name || x.email, sub: x.role }))} empty="No contacts." />
      </Section>
      <Section title="Open tasks" count={tasks.length}><Links items={taskLinks(tasks)} empty="No open tasks." /></Section>
      <Section title="Latest activity"><Activity entries={timelineOf(state, { dealId: id })} /></Section>
    </>
  );
}

function Head({ name, sub, color, square }) {
  return (
    <div className="flex items-center gap-3">
      <Monogram name={name} size={44} color={color} square={square} />
      <div className="min-w-0">
        <div className="truncate text-[17px] font-extrabold">{name}</div>
        {sub && <div className="truncate text-[13px] dim">{sub}</div>}
      </div>
    </div>
  );
}

/** `kind` 'contact' | 'company' | 'deal'; `ids` the list's rows in order (for previous / next); `id` the one shown. */
export default function Peek({ kind, id, ids = [], onMove, onClose }) {
  const { state } = useStore();
  const at = ids.indexOf(id);
  const Body = kind === 'deal' ? DealPeek : kind === 'company' ? CompanyPeek : ContactPeek;
  const label = kind === 'deal' ? 'deal' : kind === 'company' ? 'company' : 'contact';
  // ↑ / ↓ (or k / j) step through the list while the panel is open.
  useEffect(() => {
    if (!id) return undefined;
    const key = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      if ((e.key === 'ArrowDown' || e.key === 'j') && at >= 0 && at < ids.length - 1) { e.preventDefault(); onMove(ids[at + 1]); }
      if ((e.key === 'ArrowUp' || e.key === 'k') && at > 0) { e.preventDefault(); onMove(ids[at - 1]); }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [id, at, ids, onMove]);
  return (
    <Drawer open={Boolean(id)} onClose={onClose} title="Preview" width={440}>
      <div>
        <div className="mb-4 flex items-center justify-between gap-2">
          <a href={id ? recordHref(kind, id) : '#'} className="btn-primary inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold">
            Open {label}<ArrowRight className="h-4 w-4" aria-hidden="true" />
          </a>
          {ids.length > 1 && at >= 0 && (
            <span className="flex items-center gap-1 text-[12px] dim">
              <span className="tnum">{at + 1} / {ids.length}</span>
              <button type="button" disabled={at <= 0} onClick={() => onMove(ids[at - 1])} aria-label={`Previous ${label}`} title="Previous (↑)"
                className="grid h-8 w-8 place-items-center rounded-full hover:bg-white/10 disabled:opacity-40"><ChevronUp className="h-4 w-4" /></button>
              <button type="button" disabled={at >= ids.length - 1} onClick={() => onMove(ids[at + 1])} aria-label={`Next ${label}`} title="Next (↓)"
                className="grid h-8 w-8 place-items-center rounded-full hover:bg-white/10 disabled:opacity-40"><ChevronDown className="h-4 w-4" /></button>
            </span>
          )}
        </div>
        {id && <Body state={state} id={id} />}
      </div>
    </Drawer>
  );
}
