import { useState } from 'react';
import { useStore } from '@/data/store';
import { hashParam } from '@/lib/router';
import { PageHeader, Segmented } from '@/components/ui';
import { useAccess } from '@/lib/access';
import Emails from '@/components/outreach/Emails';
import Contacts from '@/components/outreach/Contacts';
import FirstEmails from '@/components/outreach/FirstEmails';
import Analysis from '@/components/outreach/Analysis';

const VIEWS = [{ id: 'emails', label: 'Emails' }, { id: 'analysis', label: 'Analysis' }, { id: 'contacts', label: 'Contacts' }]; // Analysis: §70
const FIRST = { id: 'first', label: 'First emails' }; // 0029 (§66)

// Emails: what the outreach agent sends from each mailbox (read from its Google Sheet). Contacts: the people the team
// works by hand; Replied or Meeting booked moves them into Pipeline.
export default function Outreach() {
  const editable = useAccess().canEdit('outreach');
  const { missing } = useStore();
  const views = missing.includes('outreach_drafts') ? VIEWS : [...VIEWS, FIRST];
  const [view, setView] = useState(() => (views.some((v) => v.id === hashParam('view')) ? hashParam('view') : 'emails'));
  const [adding, setAdding] = useState(false);
  const contacts = view === 'contacts';
  return (
    <div>
      <PageHeader title="Outreach" action={contacts && editable ? 'Add contact' : undefined} onAction={() => setAdding(true)} />
      <div className="mt-6"><Segmented label="Outreach views" value={view} onChange={setView} options={views} /></div>
      {contacts ? <div className="mt-6"><Contacts adding={adding} onCloseAdd={() => setAdding(false)} /></div> : view === 'first' ? <FirstEmails /> : view === 'analysis' ? <Analysis /> : <Emails />}
    </div>
  );
}
