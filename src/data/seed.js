// Example data shaped on the Client Tracker, the monday.com Posting Schedule and the
// master-layout whiteboard. Demo mode only: live mode starts from what is in Supabase.
// The repo is public: organisations, people, invoices, payments and amounts are fictional and emails are
// placeholders (example.com). Never put real client names, ABNs, bank or contact details in this file.
// Relative imports with extensions, so scripts/test-sync.mjs can load this file in Node.
import {
  addDays, addMonths, contactPipelineLocal, ensureTodosLocal, generateDueInvoicesLocal, isoDow, makeTodo, uid,
} from '../lib/automations.js';
import { TEAM_TIMEZONE, localYmd } from '../lib/format.js';
import { DEAL_TASKS_BOARD, withPeople } from './boards.js';
import { TOOL_PRESETS } from '../lib/tools.js';
import { BOARD_MODULES, EXISTING_BOARD, FIRST_GROUP, FIRST_GROUP_COLOR, STARTING_BOARDS } from '../lib/boards.js';

let n = 0;
const id = (p) => `${p}_${(++n).toString(36)}`;
let now = Date.now(); // refreshed by createSeed, so Reset gives fresh relative times
const hoursAgo = (h) => new Date(now - h * 3600e3).toISOString();

const person = (id, name, initials, color, role, timezone) => ({ id, name, initials, color, email: `${id}@example.com`, role, active: true, timezone });

// SuperAdmin, Admin and Staff (the ops mailbox). Real names and emails live only in the database.
export const USERS = [
  person('david', 'David', 'DV', '#9cd326', 'superadmin', TEAM_TIMEZONE),
  person('josh', 'Josh', 'JS', '#579bfc', 'admin', 'Asia/Tbilisi'),
  person('hello', 'Hello', 'HE', '#a78bfa', 'staff', 'Asia/Manila'),
];

// Business details for invoices. Left blank in the demo: the real ones are entered in Settings.
export const ORG = {
  businessName: 'AssetStack', abn: '', address: '', email: '', phone: '', bankAccountName: '', bsb: '', accountNumber: '',
  paymentTermsDays: 30, invoicePrefix: 'INV-', contractTemplate: '', contractFolder: '',
};

const item = (name, values, extra = {}) => ({
  id: id('it'), name, values, updates: [], subtasks: [], done: values.status === 'Done', ...extra,
});

// Projects: everyone's own page, then the team boards; Marketing, Outreach, Clients and Pipeline: their team boards
// (docs/PHASE2.md §11).
// calendar (0009): Posting schedule starts with its calendar of this month above its tasks, as 0009 sets it once in the database.
const board = (module, name, groups, owner = '') => ({
  id: id('b'), module, name: owner ? '' : name, owner, calendar: !owner && module === 'marketing' && name === 'Posting schedule', groups,
});
const group = (name, color, items) => ({ id: id('g'), name, color, items });

// `clientId(name)` / `dealId(name)`: a seed client's or deal's id, for the Clients boards' Client column and the Outreach
// boards' Deal column (a next step on the deal's profile).
function boards(clientId = () => '', dealId = () => '') {
  return [
    board('projects', '', [
      group('Active', '#c9ffe6', [
        item('Investor update', { people: ['david'], status: 'Not started', priority: 'High', due: '2026-10-28' }),
        item('AssetStack Academy outline', { people: ['david'], status: 'Not started', priority: 'Low', due: '' }),
      ]),
    ], 'david'),
    board('projects', '', [
      group('Active', '#c9ffe6', [
        item('Partner pricing sheet', { people: ['josh'], status: 'In progress', priority: 'Medium', due: '2026-10-24' }),
      ]),
    ], 'josh'),
    board('projects', '', [
      group('Active', '#c9ffe6', [
        item('Order merchandise samples', { people: ['hello'], status: 'Not started', priority: 'Low', due: '2026-10-21' }),
        item('Tidy the shared drive', { people: ['hello'], status: 'Not started', priority: 'Low', due: '' }),
      ]),
    ], 'hello'),
    board('projects', 'Landing Page', [
      group('Active', '#c9ffe6', [
        // Also on (§20): David checks the copy; it's Hello's to answer for.
        item('Hero copy refresh', { people: ['hello'], also: ['david'], status: 'In progress', priority: 'High', due: '2026-10-23' },
          { updates: [{ id: id('u'), user: 'hello', text: 'First draft is in the doc. @David can you check the headline?', ts: hoursAgo(8) }] }),
        item('Council case study section', { people: ['david'], status: 'Not started', priority: 'Medium', due: '2026-11-06', department: 'marketing' }),
        item('Page speed audit', { people: ['josh'], status: 'Not started', priority: 'Low', due: '2026-11-13' }),
      ]),
      group('Backlog', '#e6eaf2', [
        item('Pricing page', { people: [], status: 'Not started', priority: 'Low', due: '' }),
      ]),
    ]),
    board('projects', 'Tender Portal', [
      group('Active', '#c9ffe6', [
        item('Free Tender Portal', { people: ['david'], also: ['josh'], status: 'In progress', priority: 'High', due: '2026-11-15' },
          { subtasks: [{ id: id('s'), text: 'Supplier sign-up flow', done: true }, { id: id('s'), text: 'Tender alert emails', done: false }] }),
        item('Tender alert emails', { people: ['josh'], status: 'Not started', priority: 'Medium', due: '2026-11-20' }),
      ]),
    ]),
    board('projects', 'General', [
      group('Active', '#c9ffe6', [
        item('Register NFP', { people: ['josh'], status: 'In progress', priority: 'High', due: '2026-10-30' },
          { subtasks: [{ id: id('s'), text: 'Draft constitution', done: true }, { id: id('s'), text: 'Lodge with the regulator', done: false }] }),
      ]),
      group('Backlog', '#e6eaf2', [
        item('AssetStack Academy', { people: ['hello'], status: 'Not started', priority: '', due: '' }),
      ]),
      // The former Admin board.
      group('Admin', '#ffe6b0', [
        item('Merchandise', { people: ['hello'], status: 'Not started', priority: 'Low', due: '2026-10-18', department: 'marketing' }),
        item('Trademark', { people: ['josh'], status: 'Stuck', priority: 'High', due: '2026-10-22' },
          { updates: [{ id: id('u'), user: 'josh', text: 'Waiting on the examiner response.', ts: hoursAgo(30) }] }),
        item('Insurance renewal', { people: ['josh', 'hello'], status: 'In progress', priority: 'High', due: '2026-10-31' }),
        item('Set up office phones', { people: ['hello'], status: 'Not started', priority: 'Medium', due: '2026-11-08' }),
        item('Outsource time logger', { people: ['david'], status: 'Done', priority: 'Low', due: '2026-10-09' }),
      ]),
    ]),
    // Pipeline › Demos (§25, §26): the deals' tasks; a Projects board underneath, with its fixed id, under Pipeline in
    // the sidebar. Clients › Demos' groups came here (0016).
    { ...board('projects', 'Demos', [
      group('Next steps', '#c9ffe6', [
        item('Book the Northside site visit', { deal: dealId('Northside Diocese'), people: ['david'], also: ['josh'], status: 'Not started', priority: 'Medium', due: '2026-11-04' }),
      ]),
      group('To do', '#c9ffe6', [
        item('Northside Diocese: asset register walkthrough', { deal: dealId('Northside Diocese'), people: ['david'], status: 'In progress', priority: 'Urgent', due: '2026-10-27' }),
        item('Coastal Rail: condition data demo', { deal: dealId('Coastal Rail'), people: ['josh'], status: 'Not started', priority: 'Medium', due: '2026-10-29' }),
        item('Harbour Construction: digital twin demo', { deal: dealId('Harbour Construction'), people: ['david'], status: 'Not started', priority: 'Low', due: '' }),
      ]),
      group('Done', '#bfe9ff', [
        item('Westbay Council: onboarding demo', { deal: dealId('Westbay Council'), people: ['josh'], status: 'Done', priority: 'High', due: '2026-10-14' }),
      ]),
    ]), id: DEAL_TASKS_BOARD },
    board('marketing', 'Daily Automation', [
      group('Every day', '#bfe9ff', [
        item('Morning LinkedIn post', { people: ['hello'], status: 'Not started', priority: 'Medium', type: 'Industry', channel: 'LinkedIn', approval: 'Yes', due: '' }),
        item('Engage with 10 council posts', { people: ['hello'], status: 'Not started', priority: 'Low', type: 'Industry', channel: 'LinkedIn', approval: '', due: '' }),
        item('Answer new reviews', { people: ['david'], status: 'Not started', priority: 'Low', type: 'Industry', channel: 'Reviews', approval: '', due: '' }),
      ]),
    ]),
    board('marketing', 'Posting schedule', [
      group('October', '#bfe9ff', [
        item('LinkedIn weekly engagement', { people: ['hello'], status: 'Not started', priority: 'Medium', type: 'Industry', channel: 'LinkedIn', approval: '', due: '2026-10-31' }),
        item('Golf Day promotion', { people: [], status: 'In progress', priority: 'High', type: 'Industry', channel: 'LinkedIn', approval: '', due: '2026-10-12' }),
        item('Team on site', { people: ['david'], status: 'Done', priority: 'Medium', type: 'Industry', channel: 'LinkedIn', approval: 'No', due: '2026-10-15' }),
        item('Golf Day content', { people: ['hello'], status: 'Done', priority: 'High', type: 'Industry', channel: 'Content', approval: '', due: '2026-10-16' }),
        item('Bridge project spotlight', { people: ['david'], status: 'Not started', type: 'Clients', channel: 'Website', approval: '', due: '2026-10-20' }),
        item('Monthly award', { people: ['josh'], status: 'Stuck', priority: 'Low', type: 'Internal', channel: 'LinkedIn', approval: 'No', due: '2026-10-28' }),
        item('Sponsorship announcement', { people: ['david'], status: 'Not started', priority: 'High', type: 'Industry', channel: 'LinkedIn', approval: 'Yes', due: '2026-10-24' }),
      ]),
      group('November', '#ead9ff', [
        item('LinkedIn weekly engagement', { people: [], status: 'Not started', priority: 'Medium', type: 'Other', channel: 'LinkedIn', approval: '', due: '2026-11-30' }),
        item('Westbay case study', { people: ['hello'], status: 'Not started', priority: 'High', type: 'Clients', channel: 'Website', approval: 'Pending', due: '2026-11-14' },
          { updates: [{ id: id('u'), user: 'david', text: '@Hello can you add the October usage numbers?', ts: hoursAgo(5) }] }),
        item('G2 + Google reviews', { people: ['david'], status: 'Not started', priority: 'Low', type: 'Industry', channel: 'Reviews', approval: '', due: '2026-11-21' }),
        item('Council landing page', {
          people: ['hello'], status: 'Not started', priority: 'Medium', type: 'Clients', channel: 'Content', approval: '', due: '2026-11-25',
          assignedBy: 'david', assignedAt: hoursAgo(4),
        }),
      ]),
    ]),
    board('marketing', 'Campaigns', [
      group('This quarter', '#ead9ff', [
        item('Council digital twin campaign', { people: ['david'], status: 'Not started', priority: 'High', type: 'Features', channel: 'LinkedIn', approval: 'Pending', due: '2026-11-28' }),
        item('Utilities email campaign', { people: ['josh'], status: 'Not started', priority: 'Medium', type: 'Industry', channel: 'Content', approval: '', due: '2026-12-05' }),
      ]),
    ]),
    board('marketing', 'Events', [
      group('Upcoming', '#ffe6b0', [
        item('Golf Day', { people: ['hello'], status: 'Done', priority: 'High', type: 'Industry', channel: 'LinkedIn', approval: 'Yes', due: '2026-10-12', location: 'Gold Coast', industry: 'Community', rating: 'Medium' }),
        item('Local government conference stand', { people: ['david'], status: 'Not started', priority: 'Medium', type: 'Industry', channel: 'Website', approval: '', due: '2026-11-19', location: 'Sydney', industry: 'Local government', rating: 'Essential' }),
        item('Water industry expo', { people: ['josh'], status: 'Not started', type: 'Industry', channel: '', approval: '', due: '2027-05-04', location: 'Melbourne', industry: 'Water and utilities', rating: 'High' }),
      ]),
    ]),
    board('outreach', 'Sales Tasks', [
      group('To do', '#c9ffe6', [
        item('Follow up the Riverbend Water referral', { people: ['david'], status: 'Not started', priority: 'High', due: '2026-10-22' }),
        item('Book a demo with Eastvale City Council', { people: ['josh'], status: 'Not started', priority: 'Urgent', due: '2026-10-24' }),
        item('Send Northside the scope document', { deal: dealId('Northside Diocese'), people: ['josh'], status: 'In progress', priority: 'High', due: '2026-10-29' }),
        item('Send pricing to Pinecrest Regional Council', { people: ['david'], status: 'Not started', priority: 'Medium', due: '2026-10-27' }),
        item('Prepare the Harbourside Ports proposal', { people: ['josh'], status: 'Stuck', priority: 'Medium', due: '2026-10-30' }),
        item('Call back Northbrook Shire Council', { people: ['josh'], status: 'Not started', priority: 'Low', due: '' }),
      ]),
      group('Done', '#bfe9ff', [
        item('Intro call with Glenmore Shire Council', { people: ['david'], status: 'Done', priority: 'Medium', due: '2026-10-15' }),
      ]),
    ]),
    board('clients', 'Previews', [
      group('To do', '#c9ffe6', [
        item('Northside Diocese preview site', { client: clientId('Northside Diocese'), people: ['josh'], status: 'In progress', priority: 'Urgent', due: '2026-10-28' }),
        // Handed to Josh by David: one he has accepted, and one that waits on him (Waiting on you on his Dashboard).
        item('Coastal Rail preview with sample assets', {
          client: clientId('Coastal Rail'), people: ['josh'], status: 'Not started', priority: 'Medium', due: '2026-11-04',
          assignedBy: 'david', assignedAt: hoursAgo(30), acceptedAt: hoursAgo(26),
        }),
        item('New video from the Northside preview', {
          client: clientId('Northside Diocese'), people: ['josh'], status: 'Not started', priority: 'High', due: '2026-10-30',
          assignedBy: 'david', assignedAt: hoursAgo(2),
        }),
      ]),
    ]),
    board('pipeline', 'Work in Progress', [
      group('Active', '#c9ffe6', [
        item('Westbay Council', { details: 'Onboarding: asset register import and staff training', status: 'In progress', people: ['david'] }),
        item('Northside Diocese', { details: 'Scope document for the condition audit', status: 'In progress', people: ['josh'] }),
        item('Harbour Construction', { details: 'Pilot review with the site team', status: 'Stuck', people: ['david', 'josh'] }),
        item('Coastal Rail', { details: 'Preview with sample assets', status: 'Not started', people: ['josh'] }),
      ]),
    ]),
  ];
}

// `contact` is the deal owner's user id; `contactId` the outreach contact it came from.
// The CRM profile (0012), newest first: Northside's deal has a meeting (its notes a Google Doc), a note and its proposal;
// Westbay's history came with it when its deal was made a client (Make client), and it has a link of its own.
function crmDemo(deals, clients) {
  const dealOf = (name) => deals.find((dl) => dl.name === name);
  const clientOf = (name) => clients.find((c) => c.name === name);
  const northside = dealOf('Northside Diocese');
  const westbayDeal = dealOf('Westbay Council');
  const westbay = clientOf('Westbay Council');
  const entry = (fields) => ({
    id: id('crm'), dealId: '', clientId: '', kind: 'note', title: '', body: '', url: '', label: '', happenedOn: '', attendees: '', ...fields,
  });
  return [
    entry({ dealId: northside?.id || '', kind: 'link', label: 'Proposal', title: 'Asset program proposal', url: 'https://example.com/northside-proposal', user: 'josh', createdAt: hoursAgo(20) }),
    entry({ dealId: northside?.id || '', kind: 'meeting', title: 'Scope walkthrough', happenedOn: localYmd(new Date(now - 864e5)),
      attendees: 'Jordan Price, Josh', url: 'https://docs.google.com/document/d/example-northside-notes/edit',
      body: 'Wants the condition audit first, then the register. Board approves in November. Next: send the scope document.',
      user: 'josh', createdAt: hoursAgo(22) }),
    entry({ dealId: northside?.id || '', kind: 'note', body: 'Their board meets on the third Thursday of each month.', user: 'david', createdAt: hoursAgo(70) }),
    entry({ clientId: westbay?.id || '', kind: 'link', label: 'Demo', title: 'Onboarding recording', url: 'https://example.com/westbay-onboarding', user: 'david', createdAt: hoursAgo(30) }),
    entry({ dealId: westbayDeal?.id || '', clientId: westbay?.id || '', kind: 'meeting', title: 'Pilot review', happenedOn: '2026-10-02',
      attendees: 'Alex Taylor, David', url: 'https://docs.google.com/document/d/example-westbay-notes/edit',
      body: 'Pilot went well; signing for a year. Wants onboarding before the end of the month.', user: 'david', createdAt: hoursAgo(500) }),
  ];
}

const deal = (name, sector, value, priority, stage, contact, next, contactId = '', source = '') => ({
  id: id('d'), name, sector, value, priority, stage, contact, next, contactId, source,
});

const invoice = (number, issued, due, status, desc, rate, extra = {}) => ({
  id: id('i'), number, issued, due, status, planId: '', sentAt: '', paidOn: '', sentTo: '',
  lines: [{ id: id('l'), desc, qty: 1, rate }], ...extra,
});
const plan = (description, amount, frequency, nextDate, active = true) => ({
  id: id('bp'), description, amount, frequency, nextDate, anchorDay: nextDate ? Number(nextDate.slice(8, 10)) : 0, active,
});
const usage = (month, assets, sites, seats, credits = 0, notes = '') => ({ id: id('cu'), month, assets, sites, seats, credits, notes });
// A client's own people (client.contacts): invoices go to those marked billing.
const clientPerson = (name, role, email, billing = false, phone = '') => ({ id: id('pc'), name, role, email, phone, billing });
const contract = (fields) => ({
  id: id('k'), status: 'Draft', title: 'Software Subscription Agreement', docId: '', docUrl: '', startDate: '', endDate: '',
  annualFee: 0, paymentTerms: 'Invoiced annually in advance, payable within 14 days', userLimit: '1 master user & unlimited view only',
  platform: 'AssetStack - Property Management', customisations: 'Ten per 12-month period (clause 6)', mobileApp: 'Included',
  governingLaw: 'New South Wales', createdBy: 'david', sentBy: '', sentAt: '', signedAt: '', ...fields,
});

function clients(today) {
  const thisMonth = `${today.slice(0, 7)}-01`;
  // Westbay's licence is due on the 1st: createSeed runs generateDueInvoicesLocal, which bills this month.
  const westbayPlan = plan('Platform licence (monthly)', 2400, 'monthly', thisMonth);
  const harbourPlan = plan('Pilot licence (quarterly)', 7250, 'quarterly', addMonths(thisMonth, 2));
  return [
    {
      id: id('c'), name: 'Westbay Council', group: 'Onboarding', status: 'Onboarding', priority: 'P1', source: 'lyco',
      next: 'David to finalise onboarding meeting', sector: 'Government', contact: 'josh', team: ['josh', 'david'],
      lastContact: '2026-05-19', demo: 'Live site with client', demoUrl: 'https://demo.example.com',
      platformUrl: 'https://westbay.example.com', avatar: '#3b82f6', abn: '', billingAddress: '',
      contacts: [
        clientPerson('Alex Taylor', 'Asset manager', 'alex.taylor@example.com', false, '0400 000 001'),
        clientPerson('Accounts payable', 'Finance', 'accounts.westbay@example.com', true),
      ],
      contracts: [contract({
        status: 'Sent for signature', startDate: '2026-11-01', endDate: '2027-10-31', annualFee: 28800, platform: 'AssetStack - Asset Management',
        paymentTerms: 'Invoiced monthly in advance, payable within 30 days', sentBy: 'josh', sentAt: hoursAgo(30),
      })],
      notes: [
        { id: id('n'), user: 'david', text: 'Kick-off went well. Alex wants the asset register imported before training.', ts: hoursAgo(72) },
        { id: id('n'), user: 'josh', text: 'Sent the capability statement and onboarding plan.', ts: hoursAgo(120) },
        { id: id('n'), user: 'hello', text: 'Data template shared with their GIS team.', ts: hoursAgo(200) },
      ],
      tasks: [{ id: id('t'), text: 'Book onboarding meeting', done: false }, { id: id('t'), text: 'Import asset register', done: false }],
      invoices: [
        invoice('INV-1017', '2026-10-08', '2026-11-07', 'Sent', 'Onboarding – Phase 1', 18450, { sentAt: '2026-10-08T01:00:00.000Z' }),
        invoice('INV-1012', '2026-09-01', '2026-10-01', 'Overdue', 'Asset data capture', 12600, { sentAt: '2026-09-01T01:00:00.000Z' }),
      ],
      access: [
        { id: id('a'), name: 'Alex Taylor', email: 'alex.taylor@example.com', role: 'Client admin' },
        { id: id('a'), name: 'Field team (3 seats)', email: 'field-team@example.com', role: 'Field user' },
        { id: id('a'), name: 'David', email: 'david@example.com', role: 'AssetStack' },
        { id: id('a'), name: 'Josh', email: 'josh@example.com', role: 'AssetStack' },
      ],
      plans: [westbayPlan],
      usage: [
        usage('2026-10-01', 5200, 12, 6, 1840, 'Asset register import'), usage('2026-09-01', 3400, 9, 5, 1210), usage('2026-08-01', 1250, 4, 3, 430),
      ],
    },
    {
      id: id('c'), name: 'Northside Diocese', group: 'Active', status: 'Proposal sent', priority: 'P1', source: 'assetstack',
      next: 'Josh to send scope', sector: 'Healthcare', contact: 'josh', team: ['hello', 'david', 'josh'],
      lastContact: '2026-05-17', demo: 'Demo with client', demoUrl: '', platformUrl: '', avatar: '#6366f1', abn: '', billingAddress: '',
      contacts: [clientPerson('Jordan Price', 'Facilities lead', 'jordan.price@example.com', true)], contracts: [],
      notes: [], tasks: [{ id: id('t'), text: 'Send scope document', done: false }], invoices: [],
      access: [{ id: id('a'), name: 'Jordan Price', email: 'jordan.price@example.com', role: 'Client admin' }, { id: id('a'), name: 'Hello', email: 'hello@example.com', role: 'AssetStack' }],
      plans: [plan('Support retainer (from signing)', 1800, 'monthly', '', false)],
      usage: [],
    },
    {
      id: id('c'), name: 'Coastal Rail', group: 'Active', status: 'Passive', priority: 'P2', source: 'lyco',
      next: 'Re-send demo link (blocked on their network)', sector: 'Transport', contact: 'hello', team: ['hello'],
      lastContact: '2026-08-11', demo: 'Re-send demo link', demoUrl: '', platformUrl: '', avatar: '#f59e0b', abn: '', billingAddress: '',
      contacts: [clientPerson('Casey Ng', 'Senior engineer', 'casey.ng@example.com', true)], contracts: [],
      notes: [{ id: id('n'), user: 'hello', text: 'Spoke with their senior engineer. Previous demo link would not open on their network.', ts: hoursAgo(1400) }],
      tasks: [], invoices: [], access: [], plans: [], usage: [],
    },
    {
      id: id('c'), name: 'Harbour Construction', group: 'Active', status: 'Active', priority: 'P2', source: '',
      next: 'Pilot running on two sites', sector: 'Construction', contact: 'david', team: ['david', 'hello'],
      lastContact: '2026-10-02', demo: 'Pilot', demoUrl: '', platformUrl: 'https://harbour.example.com', avatar: '#ef4444', abn: '', billingAddress: '',
      contacts: [clientPerson('Jamie Park', 'Project director', 'jamie.park@example.com', true)],
      contracts: [contract({
        status: 'Signed', startDate: '2026-07-01', endDate: '2027-06-30', annualFee: 29000, platform: 'AssetStack - Construction',
        paymentTerms: 'Invoiced quarterly in advance, payable within 30 days', createdBy: 'david', sentBy: 'david',
        sentAt: '2026-06-20T01:00:00.000Z', signedAt: '2026-06-24',
      })],
      notes: [], tasks: [],
      invoices: [invoice('INV-1014', '2026-09-12', '2026-10-12', 'Paid', 'Pilot licence (quarterly)', 7250, {
        planId: harbourPlan.id, sentAt: '2026-09-12T01:00:00.000Z', paidOn: '2026-10-06',
      })],
      access: [{ id: id('a'), name: 'Jamie Park', email: 'jamie.park@example.com', role: 'Client admin' }],
      plans: [harbourPlan],
      usage: [usage('2026-10-01', 960, 2, 4, 310), usage('2026-09-01', 820, 2, 4, 280, 'Pilot')],
    },
  ];
}

function chat() {
  const general = id('ch'), sales = id('ch'), marketing = id('ch'), westbay = id('ch');
  return {
    channels: [
      { id: general, name: 'general', members: USERS.map((u) => u.id) },
      { id: sales, name: 'sales', members: ['david', 'josh', 'hello'] },
      { id: marketing, name: 'marketing', members: ['david', 'hello'] },
      { id: westbay, name: 'westbay-onboarding', members: ['david', 'josh'] },
    ],
    messages: [
      { id: id('m'), channel: general, user: 'hello', text: 'Morning all. Golf Day is Monday 12th, shirts arrive Friday.', ts: hoursAgo(26) },
      { id: id('m'), channel: general, user: 'hello', text: '@David can you approve the sponsorship post before lunch?', ts: hoursAgo(3) },
      { id: id('m'), channel: sales, user: 'hello', text: 'Coastal Rail still cannot open the demo link on their network. Trying a PDF walkthrough instead.', ts: hoursAgo(20) },
      { id: id('m'), channel: sales, user: 'josh', text: '@Hello send it through, I will add it to the Diocese scope pack too.', ts: hoursAgo(19) },
      { id: id('m'), channel: sales, user: 'josh', text: 'Bayview Water replied to the utilities sequence. It is in Pipeline now.', ts: hoursAgo(2.5) },
      { id: id('m'), channel: westbay, user: 'josh', text: '@David Alex is free Thursday 10am for the onboarding meeting.', ts: hoursAgo(1.5) },
      { id: id('m'), channel: marketing, user: 'hello', text: 'Case study draft for Westbay is in the Marketing board.', ts: hoursAgo(48) },
    ],
    // Read positions are per viewer: { [userId]: { [channelId]: ts } }.
    lastRead: Object.fromEntries(USERS.map((u) => [u.id, { [general]: hoursAgo(10), [sales]: hoursAgo(1), [marketing]: hoursAgo(1), [westbay]: hoursAgo(5) }])),
  };
}

// Daily marketing routines for the ops role, and a weekly one for the SuperAdmin.
const routines = () => [
  { id: id('r'), title: 'LinkedIn engagement', category: 'LinkedIn', minutes: 60, assignee: 'hello', weekdays: [1, 2, 3, 4, 5], start: '09:00', active: true },
  { id: id('r'), title: 'Company page post', category: 'Marketing', minutes: 30, assignee: 'hello', weekdays: [1, 3, 5], start: '11:00', active: true },
  { id: id('r'), title: 'Check outreach replies', category: 'Outreach', minutes: 15, assignee: 'hello', weekdays: [1, 2, 3, 4, 5], start: '15:00', active: true },
  { id: id('r'), title: 'Pipeline review', category: 'Meetings', minutes: 30, assignee: 'david', weekdays: [1], start: '08:30', active: true },
];

// Outreach (docs/PHASE2.md §12): three outreach mailboxes, two weeks of what the outreach agent logs in its sheet
// (fictional organisations and people), and the team's notes. Deterministic for a given day. `idf(prefix)` makes ids.
const OUTREACH_ORGS = [
  ['Northbrook Shire Council', 'Local government', 'Northbrook VIC'], ['Eastvale City Council', 'Local government', 'Eastvale NSW'],
  ['Riverbend Water', 'Water utility', 'Riverbend QLD'], ['Pinecrest Regional Council', 'Local government', 'Pinecrest WA'],
  ['Harbourside Ports', 'Ports', 'Harbourside SA'], ['Glenmore Shire Council', 'Local government', 'Glenmore TAS'],
  ['Westfield Health District', 'Health', 'Westfield NSW'], ['Lakeside Education Trust', 'Education', 'Lakeside VIC'],
  ['Sunridge City Council', 'Local government', 'Sunridge QLD'], ['Coastline Housing', 'Community housing', 'Coastline NSW'],
  ['Redgum Shire Council', 'Local government', 'Redgum SA'], ['Bayport Transit', 'Transport', 'Bayport VIC'],
];
const OUTREACH_PEOPLE = ['Alex Morgan', 'Sam Rivera', 'Jordan Blake', 'Casey Nguyen', 'Taylor Brooks', 'Morgan Ellis', 'Riley Chen',
  'Jamie Patel', 'Avery Quinn', 'Drew Hartley', 'Robin Shaw', 'Cameron Lee'];
const OUTREACH_ROLES = ['Manager Facilities', 'Asset Manager', 'Director Infrastructure', 'Manager Property', 'Chief Financial Officer'];
const OUTREACH_SIGNALS = ['Open tender: building condition audit', 'Asset management plan due for review', 'Capital works program published',
  'New facilities manager started', 'Council budget names an asset register refresh'];
const OUTREACH_SKIPS = ['skipped-unverified', 'skipped-colleague', 'skipped-held', 'draft-saved'];
const OUTREACH_REPLIES = [['negative', 'Not a priority this year.'], ['referral', 'Pointed us to their asset team lead.'],
  ['positive', 'Keen to see a short demo.'], ['neutral', 'Asked for a one-page overview.']];

export function outreachDemo(today, idf = (p) => `${p}_${uid()}`) {
  const mailboxes = [
    { id: idf('mb'), name: 'David', addresses: ['david@example.com'], owner: 'david', active: true },
    { id: idf('mb'), name: 'Josh', addresses: ['josh@example.com'], owner: 'josh', active: true },
    { id: idf('mb'), name: 'Sarah', addresses: ['sarah@example.com'], owner: '', active: true },
  ];
  let r = 7; // a small fixed pseudo-random sequence, so the demo is the same every time
  const rnd = (k) => { r = (r * 1103515245 + 12345) % 2147483648; return Math.floor(r / 65536) % k; };
  const emails = [];
  // The last 12 working days: David sends throughout, Josh for the last 6, Sarah for the last 3.
  const days = [];
  for (let d = today; days.length < 12; d = addDays(d, -1)) if (isoDow(d) <= 5) days.unshift(d);
  // A contact is logged once a day (the sheet's row key is the contact's email and the day): first and last names
  // mixed, never the same person twice in a day.
  const FIRST = OUTREACH_PEOPLE.map((x) => x.split(' ')[0]);
  const LAST = OUTREACH_PEOPLE.map((x) => x.split(' ')[1]);
  let taken = new Set();
  const person = () => {
    for (;;) {
      const name = `${FIRST[rnd(FIRST.length)]} ${LAST[rnd(LAST.length)]}`;
      const email = `${name.toLowerCase().replace(/[^a-z]+/g, '.')}@example.com`;
      if (!taken.has(email)) { taken.add(email); return { name, email }; }
    }
  };
  days.forEach((day, di) => {
    taken = new Set();
    mailboxes.forEach((m, mi) => {
      if ((mi === 1 && di < 6) || (mi === 2 && di < 9)) return;
      const logged = [9, 7, 6][mi] + rnd(5);
      for (let k = 0; k < logged; k++) {
        const [organisation, vertical, location] = OUTREACH_ORGS[rnd(OUTREACH_ORGS.length)];
        const { name, email } = person();
        const sent = rnd(10) < 7;
        const status = sent ? 'sent' : OUTREACH_SKIPS[rnd(OUTREACH_SKIPS.length)];
        const id = idf('oe');
        const e = {
          id, rowKey: '', mailbox: m.id, sender: m.addresses[0], dateLogged: day, vertical, organisation, domain: 'example.com', location,
          contactName: name, contactRole: OUTREACH_ROLES[rnd(OUTREACH_ROLES.length)],
          contactEmail: email, tier: ['A', 'B', 'C'][rnd(3)],
          signal: OUTREACH_SIGNALS[rnd(OUTREACH_SIGNALS.length)], subject: sent ? `${organisation}: asset condition data` : '',
          variant: sent ? ['v1', 'v2'][rnd(2)] : '', status, sentOn: sent ? day : '', messageId: sent ? `msg-${id}` : '',
          threadId: sent ? `thr-${id}` : '', sequenceStatus: sent ? 'active' : '', followupStage: 0,
          nextFollowup: sent ? addDays(day, 4) : '', bounced: false, replyStatus: '', replyOn: '', replySummary: '', note: '',
          meetingOn: '', inSheet: true,
        };
        e.rowKey = `${e.contactEmail}|${day}`;
        if (sent && rnd(100) < 2) { e.bounced = true; e.sequenceStatus = 'bounced'; }
        else if (sent && rnd(100) < 7) {
          const replyOn = addDays(day, 1 + rnd(3));
          if (replyOn <= today) {
            const [kind, summary] = OUTREACH_REPLIES[rnd(OUTREACH_REPLIES.length)];
            Object.assign(e, { replyStatus: kind, replyOn, replySummary: summary, sequenceStatus: `replied-${kind}` });
            if (kind === 'positive') e.meetingOn = addDays(replyOn, 2) <= today ? addDays(replyOn, 2) : '';
          }
        }
        emails.push(e);
        // Some emails go to two people at the organisation (one Gmail message, a row each, as the agent logs them).
        if (sent && rnd(10) < 2) {
          const other = person();
          emails.push({ ...e, id: idf('oe'), rowKey: `${other.email}|${day}`, contactName: other.name, contactEmail: other.email,
            contactRole: OUTREACH_ROLES[rnd(OUTREACH_ROLES.length)], bounced: false, sequenceStatus: e.bounced ? 'active' : e.sequenceStatus });
        }
      }
    });
  });
  // At least one meeting booked, so every number on the page has something to show.
  if (!emails.some((e) => e.meetingOn)) {
    const e = emails.find((x) => x.sentOn && x.sentOn <= addDays(today, -4) && !x.bounced);
    if (e) Object.assign(e, { replyStatus: 'positive', replyOn: addDays(e.sentOn, 1), replySummary: OUTREACH_REPLIES[2][1],
      sequenceStatus: 'replied-positive', meetingOn: addDays(e.sentOn, 3) });
  }
  const notes = [ // newest first, as in state
    { id: idf('on'), mailbox: mailboxes[1].id, pinned: false, author: 'josh', createdAt: `${addDays(today, -1)}T03:40:00.000Z`,
      body: 'Water utilities reply more to the v2 subject line. Keep v1 for councils.' },
    { id: idf('on'), mailbox: '', pinned: true, author: 'david', createdAt: `${addDays(today, -2)}T09:15:00.000Z`,
      body: 'What works now: open with the live tender or capital works item in the first line, keep it under 90 words, one ask (a 15-minute call).' },
  ];
  return { mailboxes, outreachNotes: notes, outreachEmails: emails, outreachSheet: '', ...outreachGmailDemo(emails, mailboxes, today) };
}

// Gmail (0010) for demo mode: the first two mailboxes (David's and Josh's) connected and read, Sarah's still counted from
// the sheet, so the page shows both. A cold thread per email they sent (one per Gmail message), with follow-ups 3 and 7
// days on while unanswered, the sheet's replies and bounces, some auto-replies, and two emails sent by hand (not in the
// sheet). Shaped as the store reads them: threadFromRow() and { mailbox, messageId, threadId, kind, at, day }.
export function outreachGmailDemo(emails, mailboxes, today) {
  const connected = (mailboxes || []).slice(0, 2).filter((m) => m.active !== false);
  const outreachGmail = Object.fromEntries(connected.map((m) => [m.id, {
    email: m.addresses?.[0] || '', connectedAt: `${addDays(today, -21)}T01:00:00.000Z`, syncedAt: `${today}T00:00:00.000Z`,
    readyAt: `${addDays(today, -21)}T01:20:00.000Z`,
  }]));
  const at = (day, hm) => `${day}T${hm}:00.000Z`; // UTC morning: the same day in Sydney
  const threads = [];
  const messages = [];
  const add = (t, sentDays) => {
    threads.push(t);
    sentDays.forEach((day, k) => messages.push({ mailbox: t.mailbox, messageId: `${t.threadId}-s${k}`, threadId: t.threadId, kind: 'sent', at: at(day, '00:30'), day }));
    if (t.replyDay) messages.push({ mailbox: t.mailbox, messageId: t.replyMessageId, threadId: t.threadId, kind: 'reply', at: t.replyAt, day: t.replyDay });
    if (t.autoDay) messages.push({ mailbox: t.mailbox, messageId: `${t.threadId}-a`, threadId: t.threadId, kind: 'auto', at: t.autoAt, day: t.autoDay });
    if (t.bounceDay) messages.push({ mailbox: t.mailbox, messageId: `${t.threadId}-b`, threadId: t.threadId, kind: 'bounce', at: t.bounceAt, day: t.bounceDay });
  };
  const groups = new Map();
  (emails || []).filter((e) => e.sentOn && outreachGmail[e.mailbox]).forEach((e) => {
    const k = e.messageId || e.id;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(e);
  });
  let n = 0;
  groups.forEach((rows) => {
    const e = rows[0];
    n += 1;
    const replied = rows.find((x) => x.replyOn);
    const bounced = rows.some((x) => x.bounced);
    const auto = !replied && !bounced && n % 8 === 3;
    const sentDays = [e.sentOn];
    [3, 7].forEach((d) => {
      const day = addDays(e.sentOn, d);
      if (day <= today && !bounced && (!replied || day < replied.replyOn)) sentDays.push(day);
    });
    const threadId = e.threadId || `thr-${e.id}`;
    add({
      id: `gt-${threadId}`, mailbox: e.mailbox, threadId, sender: e.sender, prospectEmail: e.contactEmail.toLowerCase(), prospectName: e.contactName,
      recipients: rows.length, subject: e.subject, firstAt: at(e.sentOn, '00:30'), firstDay: e.sentOn, lastSentAt: at(sentDays.at(-1), '00:30'),
      sentCount: sentDays.length, replyAt: replied ? at(replied.replyOn, '03:10') : '', replyDay: replied?.replyOn || '',
      replyMessageId: replied ? `${threadId}-r` : '', autoAt: auto ? at(e.sentOn, '00:31') : '', autoDay: auto ? e.sentOn : '',
      bounceAt: bounced ? at(e.sentOn, '00:31') : '', bounceDay: bounced ? e.sentOn : '', replyKind: '', organisation: '', contactRole: '', tier: '', sheetReplyStatus: '',
    }, sentDays);
  });
  // Three cold emails David sent by hand: Gmail counts them (one answered, one bounced), the sheet never had them.
  const david = connected[0];
  if (david) {
    [['casey.ng@example.com', 'Casey Ng', 'Following up from the asset management expo', 2, 'reply'],
      ['jordan.lee@example.com', 'Jordan Lee', 'Condition data for your bridges', 1, ''],
      ['sam.taylor@example.com', 'Sam Taylor', 'Your asset register', 3, 'bounce']].forEach(([email, name, subject, back, outcome]) => {
      const day = addDays(today, -back);
      const threadId = `thr-hand-${back}`;
      const answered = outcome === 'reply';
      const bounced = outcome === 'bounce';
      add({
        id: `gt-${threadId}`, mailbox: david.id, threadId, sender: david.addresses?.[0] || '', prospectEmail: email, prospectName: name, recipients: 1,
        subject, firstAt: at(day, '01:00'), firstDay: day, lastSentAt: at(day, '01:00'), sentCount: 1,
        replyAt: answered ? at(today, '00:10') : '', replyDay: answered ? today : '', replyMessageId: answered ? `${threadId}-r` : '',
        autoAt: '', autoDay: '', bounceAt: bounced ? at(day, '01:01') : '', bounceDay: bounced ? day : '', replyKind: '',
        organisation: '', contactRole: '', tier: '', sheetReplyStatus: '',
      }, [day]);
    });
  }
  return { outreachGmail, outreachThreads: threads, outreachMessages: messages };
}

const previousWeekday = (day) => { let d = addDays(day, -1); while (isoDow(d) > 5) d = addDays(d, -1); return d; };

// Hello's last working day, as saved from the 16:30 prompt.
const timesheet = (day) => [
  ['09:00', 'LinkedIn', 'Engagement on council posts', 'suggested'],
  ['10:00', 'Outreach', 'Replies and follow-ups', 'suggested'],
  ['11:00', 'Marketing', 'Company page post', 'suggested'],
  ['12:00', 'Email marketing', 'Utilities sequence, step 2', 'manual'],
  ['13:00', 'Marketing', 'Westbay case study draft', 'manual'],
  ['14:00', 'Admin', 'Phone quotes', 'manual'],
  ['15:00', 'Outreach', 'Outreach replies', 'suggested'],
  ['16:00', 'Other', '', 'suggested'],
].map(([start, category, note, source]) => ({ id: id('te'), user: 'hello', day, start, minutes: 60, category, note, source }));

// Calendar (0009). Team events relative to today: a planning meeting this Monday, an expo over a month's end and a
// reminder next month. Times are the browser's, as the event form makes them.
export function demoCalendarEvents(today, idf = uid) {
  const monday = addDays(today, 1 - isoDow(today));
  const at = (day, hm) => new Date(`${day}T${hm}:00`).toISOString();
  const monthEnd = addDays(addMonths(`${today.slice(0, 7)}-01`, 1), -1);
  const nextMonth = addMonths(`${today.slice(0, 7)}-01`, 1);
  return [
    { id: idf('ce'), kind: 'meeting', title: 'Team planning', day: monday, endDay: '', startsAt: at(monday, '09:30'), endsAt: at(monday, '10:30'),
      people: ['david', 'josh', 'hello'], createdBy: 'david' },
    { id: idf('ce'), kind: 'event', title: 'Asset Management Expo', day: addDays(monthEnd, -1), endDay: addDays(monthEnd, 1), startsAt: '', endsAt: '',
      people: ['david', 'josh'], createdBy: 'josh' },
    { id: idf('ce'), kind: 'reminder', title: 'Renew public liability insurance', day: addDays(nextMonth, 4), endDay: '', startsAt: '', endsAt: '',
      people: ['josh'], createdBy: 'josh' },
  ];
}

// Google meetings for demo mode, shaped like calendar_meetings rows (the store reads them as live mode reads the table).
// Made fresh from today each time, never saved: last month's (the Archive), this week's (one Private, shown as Busy, and
// one at 10:00 Sydney, which is the evening before in Tbilisi), and next month's.
export function demoMeetings(today) {
  const monday = addDays(today, 1 - isoDow(today));
  const lastMonth = addMonths(`${today.slice(0, 7)}-01`, -1);
  const nextMonth = addMonths(`${today.slice(0, 7)}-01`, 1);
  const timed = (key, user, title, day, utc, minutes, busy = false) => {
    const start = new Date(`${day}T${utc}:00Z`);
    const end = new Date(start.getTime() + minutes * 60e3);
    return {
      id: `gm-${key}`, user_id: user, google_id: `g-${key}`, title: busy ? '' : title, busy, all_day: false, start_date: start.toISOString().slice(0, 10),
      end_date: end.toISOString().slice(0, 10), start_at: start.toISOString(), end_at: end.toISOString(),
    };
  };
  return [
    timed('1', 'david', 'Northside Diocese check-in', addDays(lastMonth, 9), '00:00', 30),
    timed('2', 'josh', 'Investor call', addDays(lastMonth, 16), '06:00', 45),
    timed('3', 'david', 'Westbay onboarding call', addDays(monday, 1), '23:00', 60), // Wednesday 10:00 Sydney
    timed('4', 'josh', 'Dentist', addDays(monday, 2), '08:00', 60, true),
    timed('5', 'hello', 'Content shoot', addDays(monday, 3), '01:00', 120),
    { id: 'gm-6', user_id: 'hello', google_id: 'g-6', title: 'Leave', busy: false, all_day: true, start_date: addDays(nextMonth, 6), end_date: addDays(nextMonth, 8),
      start_at: null, end_at: null },
    timed('7', 'david', 'Harbour Construction demo', addDays(nextMonth, 12), '00:30', 60),
    timed('8', 'josh', 'Weekly pipeline review', today, '03:00', 45), // today, so the Dashboard's meetings show one (§27)
  ];
}

export function createSeed() {
  n = 0;
  now = Date.now();
  const today = localYmd(new Date(now));
  const lastWorkday = previousWeekday(today);
  const seedClients = clients(today);
  const [westbay, , , harbour] = seedClients;

  // Newest first. Bayview Water has just replied (the automation below turns it into a deal and a to-do).
  const contacts = [
    { id: id('p'), name: 'Quinn Avery', org: 'Bayview Water', email: 'quinn.avery@example.com', stage: 'Opportunity', status: 'Replied', last: hoursAgo(3), owner: 'hello' },
    { id: id('p'), name: 'Drew Lennox', org: 'Hillcrest Shire', email: 'drew.lennox@example.com', stage: 'Opportunity', status: 'New', last: '', owner: 'hello' },
    { id: id('p'), name: 'Alex Taylor', org: 'Westbay Council', email: 'alex.taylor@example.com', stage: 'Won', status: 'Replied', last: hoursAgo(48), owner: 'josh' },
    { id: id('p'), name: 'Jordan Price', org: 'Northside Diocese', email: 'jordan.price@example.com', stage: 'Demo', status: 'Opened', last: hoursAgo(96), owner: 'josh' },
    { id: id('p'), name: 'Riley Shaw', org: 'Riverbend Water', email: 'riley.shaw@example.com', stage: 'Opportunity', status: 'Sent', last: hoursAgo(6), owner: 'david' },
    { id: id('p'), name: 'Casey Ng', org: 'Coastal Rail', email: 'casey.ng@example.com', stage: 'Opportunity', status: 'No reply', last: hoursAgo(216), owner: 'hello' },
    { id: id('p'), name: 'Morgan Hale', org: 'Shire of Southcliff', email: 'morgan.hale@example.com', stage: 'First meeting', status: 'Meeting booked', last: hoursAgo(24), owner: 'josh' },
  ];
  const contactId = (name) => contacts.find((c) => c.name === name).id;

  // Deals that came from an outreach contact keep the link, so a later reply or booking moves them on.
  const deals = [
    deal('City of Lakeside', 'Government', 70000, 'P2', 'Opportunities', 'josh', 'Intro call'),
    deal('Riverbend Water', 'Utilities', 220000, 'P1', 'Opportunities', 'david', 'Send digital twin brief', contactId('Riley Shaw'), 'assetstack'),
    deal('Coastal Rail', 'Transport', 160000, 'P2', 'Contacted', 'hello', 'PDF walkthrough', contactId('Casey Ng'), 'lyco'),
    deal('Shire of Southcliff', 'Government', 55000, 'P2', 'First meetings', 'josh', 'Thursday 10am walkthrough', contactId('Morgan Hale'), 'assetstack'),
    deal('Eastgate University Facilities', 'Education', 90000, 'P3', 'First meetings', 'david', 'Confirm campus list'),
    deal('Northside Diocese', 'Healthcare', 110000, 'P1', 'Demos', 'josh', 'Scope document', contactId('Jordan Price'), 'assetstack'),
    deal('Harbour Construction', 'Construction', 190000, 'P1', 'Proposal sent', 'david', 'Pilot review', '', 'lyco'),
    deal('Westbay Council', 'Government', 130000, 'P1', 'Demos', 'david', 'Onboarding', contactId('Alex Taylor'), 'lyco'),
  ];
  // Westbay was made a client: its deal is linked, so it has left the board and counts in Made clients.
  deals.forEach((dl) => {
    if (dl.name !== 'Westbay Council') return;
    const c = seedClients.find((x) => x.name === dl.name);
    if (c) dl.clientId = c.id;
  });

  // Money in: the week's bank screenshot hasn't been attached in the demo (files never go in the repo).
  const statement = { id: id('bs'), weekStart: '2026-10-05', filePath: '', note: 'Two client payments', uploadedBy: 'david', createdAt: '2026-10-09T06:00:00.000Z' };
  const invoiceNo = (c, number) => c.invoices.find((i) => i.number === number).id;

  const state = {
    version: 1,
    me: 'david',
    users: USERS.map((u) => ({ ...u })),
    // No overrides: staff start on the defaults (outreach hidden, pipeline and clients view-only). The SuperAdmin
    // switches modules on per person in Settings → Team.
    moduleAccess: [],
    org: { ...ORG },
    boards: boards((name) => seedClients.find((c) => c.name === name)?.id || '', (name) => deals.find((dl) => dl.name === name)?.id || ''),
    crmEntries: crmDemo(deals, seedClients),
    // My list (0017, §27): David's own lines at the top of his Dashboard (each person sees only theirs).
    myList: [
      { id: id('ml'), user: 'david', text: 'Call Stu about the cement demo', done: false, position: 0, createdAt: hoursAgo(26) },
      { id: id('ml'), user: 'david', text: 'Ideas for the webinar deck', done: false, position: 1, createdAt: hoursAgo(20) },
      { id: id('ml'), user: 'david', text: 'Send Josh the meeting notes', done: true, position: 2, createdAt: hoursAgo(5) },
    ],
    deals,
    clients: seedClients,
    contacts,
    emails: [
      { id: id('e'), kind: 'reply', contactId: contactId('Quinn Avery'), contact: 'Quinn Avery', subject: 'Re: Digital twin for water assets', snippet: 'Keen to see it. Could you send a short overview first?', ts: hoursAgo(3) },
      { id: id('e'), kind: 'reply', contactId: contactId('Morgan Hale'), contact: 'Morgan Hale', subject: 'Re: Asset register walkthrough', snippet: 'Thursday 10am works, can you include our facilities lead?', ts: hoursAgo(24) },
      { id: id('e'), kind: 'open', contactId: contactId('Jordan Price'), contact: 'Jordan Price', subject: 'Proposal – asset program', snippet: 'Opened 3 times', ts: hoursAgo(96) },
      { id: id('e'), kind: 'sent', contactId: contactId('Riley Shaw'), contact: 'Riley Shaw', subject: 'Digital twin for treatment sites', snippet: 'Sequence: Utilities intro, step 1 of 4', ts: hoursAgo(6) },
    ],
    sequences: [
      { id: id('q'), name: 'Council intro', steps: 4, enrolled: 18, replyRate: 0.22 },
      { id: id('q'), name: 'Utilities intro', steps: 4, enrolled: 9, replyRate: 0.11 },
      { id: id('q'), name: 'Post-demo follow-up', steps: 3, enrolled: 6, replyRate: 0.5 },
    ],
    approvals: [],
    ...chat(),
    routines: routines(),
    todos: [],
    routineRuns: [], // demo only: the routine runs ensureTodosLocal has made (routine_runs in the database)
    seededBoards: [...BOARD_MODULES, 'dealTasks', 'pipelineDemos'], // demo only: modules whose starting boards this demo has (migrate() adds new ones once; 'dealTasks' §25, 'pipelineDemos' §26)
    calendarSeeded: true, // demo only: Posting schedule's calendar was switched on (migrate() does it once for older data)
    calendarEvents: demoCalendarEvents(today, id),
    payments: [
      { id: id('pay'), invoiceId: invoiceNo(westbay, 'INV-1012'), clientId: westbay.id, amount: 5000, receivedOn: '2026-10-07', reference: 'Part payment INV-1012', statementId: statement.id },
      { id: id('pay'), invoiceId: invoiceNo(harbour, 'INV-1014'), clientId: harbour.id, amount: 7975, receivedOn: '2026-10-06', reference: 'INV-1014', statementId: statement.id },
    ],
    bankStatements: [statement],
    // Amounts include GST (GST = amount / 11).
    expenses: [
      { id: id('x'), date: '2026-10-09', vendor: 'Office supplies', category: 'Office', amount: 88, gst: 8, clientId: '', receiptPath: '', notes: 'Printer paper and toner', createdBy: 'josh' },
      { id: id('x'), date: '2026-10-07', vendor: 'Regional flights', category: 'Travel', amount: 412.5, gst: 37.5, clientId: westbay.id, receiptPath: '', notes: 'Onboarding visit', createdBy: 'david' },
      { id: id('x'), date: '2026-10-03', vendor: 'Coastal Golf Club', category: 'Marketing', amount: 1650, gst: 150, clientId: '', receiptPath: '', notes: 'Golf Day hole sponsorship', createdBy: 'david' },
    ],
    subscriptions: [
      { id: id('sub'), name: 'Google Workspace', vendor: 'Google', category: 'Software', amount: 69, cycle: 'monthly', renewsOn: '2026-11-01', active: true, notes: '3 seats' },
      { id: id('sub'), name: 'Supabase Pro', vendor: 'Supabase', category: 'Hosting', amount: 40, cycle: 'monthly', renewsOn: '2026-11-03', active: true, notes: '' },
      { id: id('sub'), name: 'Claude Team', vendor: 'Anthropic', category: 'Software', amount: 150, cycle: 'monthly', renewsOn: '2026-10-20', active: true, notes: '' },
      { id: id('sub'), name: 'Domain names', vendor: 'Registrar', category: 'Hosting', amount: 60, cycle: 'annually', renewsOn: '2027-03-14', active: true, notes: '' },
      { id: id('sub'), name: 'Project boards', vendor: 'Boards app', category: 'Software', amount: 48, cycle: 'monthly', renewsOn: '', active: false, notes: 'Replaced by Cortex' },
    ],
    timeEntries: timesheet(lastWorkday),
    ...outreachDemo(today, id),
    // Hello's logins and links in My Work (set up by an admin).
    tools: ['Gmail', 'Google Drive', 'Apollo', 'Claude'].map((name) => {
      const preset = TOOL_PRESETS.find((x) => x.name === name);
      return { id: id('wt'), user: 'hello', ...preset, username: 'hello@example.com', notes: '', createdBy: 'david' };
    }),
  };

  // The automations, run the way the app runs them, so the demo data follows the same rules.
  const opts = { uid: () => id('td') };
  generateDueInvoicesLocal(state, today, { uid: () => id('i') }); // Westbay's licence for this month: Awaiting approval
  contactPipelineLocal(state, contactId('Quinn Avery'), 'Sent', { ...opts, day: today, me: 'josh', uid: () => id('d') });

  // Hello's last working day: routines done except one, left undone (the Dashboard lists only the day's to-dos, §27).
  ensureTodosLocal(state, lastWorkday, { ...opts, me: 'hello' });
  state.todos.forEach((t) => {
    if (t.day === lastWorkday && t.title !== 'Check outreach replies') Object.assign(t, { done: true, doneAt: `${lastWorkday}T07:00:00.000Z` });
  });
  // Today: routines (on weekdays) and work the admins assigned.
  ensureTodosLocal(state, today, { ...opts, me: 'hello' });
  const todo = (fields) => state.todos.push(makeTodo({ day: today, ...fields }, opts.uid));
  todo({ assignee: 'hello', createdBy: 'david', title: 'Update Westbay case study draft', start: '13:00', minutes: 45, category: 'Marketing' });
  todo({ assignee: 'hello', createdBy: 'josh', title: 'Golf Day photos to the Marketing board', minutes: 30, category: 'Marketing' });
  todo({ assignee: 'hello', createdBy: 'josh', title: 'Book a room for Thursday onboarding', minutes: 15, category: 'Admin', done: true, doneAt: new Date(now).toISOString() });
  todo({ assignee: 'josh', createdBy: 'josh', title: 'Prepare Shire of Southcliff walkthrough', start: '10:00', minutes: 60, category: 'Demos' });
  // Do today: David put his Urgent Northside walkthrough on his day (a to-do linked to the task, src/lib/work.js).
  const walkthrough = state.boards.flatMap((b) => b.groups.flatMap((g) => g.items)).find((i) => i.name === 'Northside Diocese: asset register walkthrough');
  if (walkthrough) todo({ assignee: 'david', createdBy: 'david', title: walkthrough.name, start: '14:00', minutes: 60, category: 'Clients', ref: `item:${walkthrough.id}` });
  crmObjectsDemo(state);
  inboxDemo(state);
  rulesDemo(state);
  closeDatesDemo(state);
  stageTimesDemo(state);
  crmMoreDemo(state);
  templatesDemo(state);
  tagsDemo(state);
  return state;
}


// The HubSpot-style CRM (0018, §31) in the demo, as the live backfill does it: every company is a customer unless it
// says otherwise; each open deal gets its company (the customer of the same name, else a new prospect: a lead in
// Opportunities, an opportunity after it) and the outreach contact it came from as its contact. Runs once.
function crmObjectsDemo(data) {
  data.looseContacts ??= [];
  (data.clients || []).forEach((c) => {
    c.lifecycle ??= 'customer';
    c.domain ??= '';
    c.phone ??= '';
    c.city ??= '';
    (c.contacts || []).forEach((x) => { x.owner ??= c.contact || ''; x.leadStatus ??= ''; x.createdAt ??= ''; });
  });
  if (data.crmSeeded) return;
  data.crmSeeded = true;
  const norm = (v) => String(v ?? '').trim().toLowerCase();
  const CITY = { 'Riverbend Water': 'Brisbane', 'City of Lakeside': 'Perth', 'Shire of Southcliff': 'Albany', 'Eastgate University Facilities': 'Adelaide' };
  (data.deals || []).forEach((dl) => {
    dl.contactIds ??= [];
    dl.closeDate ??= '';
    dl.lostReason ??= '';
    if (dl.clientId) { dl.companyId ||= dl.clientId; return; }
    if (dl.companyId) return;
    let company = (data.clients || []).find((c) => norm(c.name) === norm(dl.name));
    if (!company) {
      company = {
        id: uid(), name: dl.name, group: '', status: '', priority: '', next: '', sector: dl.sector || '', contact: dl.contact || '',
        team: dl.contact ? [dl.contact] : [], lastContact: '', demo: '', demoUrl: '', platformUrl: '', avatar: '#6366f1', abn: '',
        billingAddress: '', source: dl.source || '', lifecycle: dl.stage === 'Opportunities' ? 'lead' : 'opportunity',
        domain: `${norm(dl.name).replace(/[^a-z0-9]+/g, '')}.example.com`, phone: '', city: CITY[dl.name] || '',
        contacts: [], contracts: [], notes: [], tasks: [], invoices: [], access: [], plans: [], usage: [],
      };
      data.clients.push(company);
    }
    dl.companyId = company.id;
    const from = (data.contacts || []).find((x) => x.id === dl.contactId);
    if (from && (from.name || from.email)) {
      let person = company.contacts.find((x) => (from.email && norm(x.email) === norm(from.email)) || norm(x.name) === norm(from.name));
      if (!person) {
        person = { id: uid(), name: from.name, role: '', email: norm(from.email), phone: '', billing: false, owner: from.owner || dl.contact || '',
          leadStatus: 'Open deal', createdAt: from.last || '' };
        company.contacts.push(person);
      }
      if (!dl.contactIds.includes(person.id)) dl.contactIds.push(person.id);
    }
  });
  // A couple of people met at events, not at a company in Cortex yet.
  if (!data.looseContacts.length) {
    data.looseContacts.push(
      { id: uid(), name: 'Sam Rivera', role: 'Asset manager', email: 'sam.rivera@example.com', phone: '', billing: false, owner: 'josh', leadStatus: 'New', createdAt: '' },
      { id: uid(), name: 'Priya Natarajan', role: 'Head of facilities', email: 'priya.n@example.com', phone: '', billing: false, owner: 'david', leadStatus: 'Attempted to contact', createdAt: '' },
    );
  }
}

// The AI inbox (0020, §33) in the demo: what Claude would suggest from a few of David's and Josh's emails. Added once.
function inboxDemo(data) {
  if (data.inboxSeeded) { data.inbox ??= []; return; }
  data.inboxSeeded = true;
  const byName = (n) => (data.clients || []).find((c) => c.name === n);
  const west = byName('Westbay Council');
  const river = byName('Riverbend Water');
  const at = (h) => new Date(Date.now() - h * 3600e3).toISOString();
  const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  const row = (o) => ({ id: uid(), threadId: '', contactId: '', dealId: '', status: 'new', itemId: '', createdAt: at(0), due: '', priority: '', companyId: '', ...o, messageId: `demo-${uid()}` });
  data.inbox = [
    row({ user: 'david', fromName: 'Alex Taylor', fromEmail: 'alex.taylor@example.com', companyId: west?.id || '', owner: 'josh', task: 'Send Westbay the onboarding schedule',
      summary: 'Alex wants the onboarding schedule and who from their side should attend before Thursday.', due: day(2), priority: 'High', receivedAt: at(1) }),
    row({ user: 'david', fromName: 'Riley Shaw', fromEmail: 'riley.shaw@example.com', companyId: river?.id || '', owner: 'david', task: 'Reply to Riley with digital twin pricing',
      summary: 'Riley asks for indicative pricing for three treatment sites and whether a pilot is possible.', due: day(3), priority: 'Medium', receivedAt: at(5),
      dealId: (data.deals || []).find((x) => x.companyId === river?.id)?.id || '' }),
    row({ user: 'david', fromName: 'Accounts payable', fromEmail: 'accounts.westbay@example.com', companyId: west?.id || '', owner: 'david', task: 'Resend invoice with PO number',
      summary: 'Westbay accounts need invoice INV-1042 reissued with their PO number on it.', priority: 'Urgent', due: day(0), receivedAt: at(20) }),
    row({ user: 'josh', fromName: 'Morgan Hale', fromEmail: 'morgan.hale@example.com', companyId: byName('Shire of Southcliff')?.id || '', owner: 'josh', task: 'Book a follow-up demo with Southcliff',
      summary: 'Morgan liked the demo and wants a second session for their finance team next week.', priority: 'High', due: day(6), receivedAt: at(3) }),
  ];
}

// Automation rules (0021, §35) in the demo: three to show how they work. Added once.
function rulesDemo(data) {
  if (data.rulesSeeded) { data.rules ??= []; return; }
  data.rulesSeeded = true;
  const clientsBoard = (data.boards || []).find((b) => b.module === 'clients' && !b.owner);
  const at = new Date().toISOString();
  data.rules = [
    { id: uid(), name: 'Prep every demo', trigger: 'deal_stage', match: 'Demos', sourceBoard: '', boardId: DEAL_TASKS_BOARD, task: 'Prepare demo for {deal}',
      owner: 'record', dueIn: 2, priority: 'High', active: true, createdBy: 'david', createdAt: at },
    { id: uid(), name: 'Ask why we lost', trigger: 'deal_stage', match: 'Closed lost', sourceBoard: '', boardId: DEAL_TASKS_BOARD, task: 'Ask {company} for feedback',
      owner: 'record', dueIn: 7, priority: 'Low', active: true, createdBy: 'david', createdAt: at },
    ...(clientsBoard ? [{ id: uid(), name: 'Kick off new customers', trigger: 'company_lifecycle', match: 'customer', sourceBoard: '', boardId: clientsBoard.id,
      task: 'Kick-off call with {company}', owner: 'record', dueIn: 3, priority: 'High', active: true, createdBy: 'david', createdAt: at }] : []),
  ];
}

// Close dates on the demo's open deals (§37's forecast), spread over the next months by stage. Added once.
function closeDatesDemo(data) {
  if (data.closeDatesSeeded) return;
  data.closeDatesSeeded = true;
  const plus = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  const days = { Opportunities: 95, Contacted: 70, 'First meetings': 45, Demos: 28, 'Proposal sent': 12 };
  (data.deals || []).forEach((d, i) => { if (!d.clientId && !d.closeDate && days[d.stage]) d.closeDate = plus(days[d.stage] + (i % 3) * 9 - (i === 1 ? 120 : 0)); });
}

// Stage times (0023, §43) in the demo: when each deal was added, entered its stage and closed (a few days to a couple of
// months back, one open deal stuck), and five deals closed over the last months, so Reports has months to show. Runs once.
function stageTimesDemo(data) {
  (data.deals || []).forEach((d) => { d.createdAt ??= ''; d.stageAt ??= ''; d.closedAt ??= ''; d.lostFrom ??= ''; });
  if (data.stageTimesSeeded) return;
  data.stageTimesSeeded = true;
  const ago = (n) => new Date(Date.now() - n * 86400000).toISOString();
  const inStage = { Opportunities: 9, Contacted: 41, 'First meetings': 12, Demos: 6, 'Proposal sent': 18 };
  (data.deals || []).forEach((d, i) => {
    if (d.createdAt) return;
    const stay = inStage[d.stage] ?? 20;
    d.createdAt = ago(stay + 20 + i * 7);
    d.stageAt = ago(stay);
    if (d.clientId || d.stage === 'Closed won' || d.stage === 'Closed lost') d.closedAt = ago(stay);
  });
  // Earlier deals with today's companies: wins with customers, losses with prospects. A company the demo doesn't have
  // (an older save) skips its deal, so the linker never makes one up.
  const past = [
    ['Coastal Rail pilot', 'Coastal Rail', 85000, 'Closed won', 'hello', 'lyco', 128, 34, ''],
    ['Northside Diocese phase 1', 'Northside Diocese', 140000, 'Closed won', 'josh', 'assetstack', 150, 63, ''],
    ['Bayview Water tender', 'Bayview Water', 40000, 'Closed lost', 'hello', '', 90, 75, 'Demos'],
    ['Eastgate library pilot', 'Eastgate University Facilities', 60000, 'Closed lost', 'david', '', 70, 101, 'First meetings'],
    ['Harbour Construction trial', 'Harbour Construction', 95000, 'Closed won', 'david', 'lyco', 210, 128, ''],
  ];
  past.forEach(([name, org, value, stage, contact, source, made, closed, lostFrom]) => {
    const company = (data.clients || []).find((c) => c.name === org);
    if (!company || (data.deals || []).some((d) => d.name === name)) return;
    data.deals.push({
      id: `d-past-${name.toLowerCase().replace(/\W+/g, '-')}`, name, sector: company.sector || '', value, priority: 'P2', stage, contact, next: '',
      contactId: '', source, companyId: company.id, contactIds: [], closeDate: ago(closed).slice(0, 10),
      lostReason: stage === 'Closed lost' ? 'Budget moved to next year' : '', createdAt: ago(made), stageAt: ago(closed), closedAt: ago(closed), lostFrom,
    });
  });
}

// 0024 (§46–§48) in the demo, once: David's two saved views, a sent proposal on Harbour Construction and a draft on
// Northside Diocese, and two more outreach threads with deal contacts (Riverbend's Riley, Southcliff's Morgan) so deals'
// Emails show something (Coastal Rail's Casey already has one of David's by hand).
function crmMoreDemo(data) {
  data.listViews ??= [];
  data.proposals ??= [];
  if (data.crmMoreSeeded) return;
  data.crmMoreSeeded = true;
  const ago = (n) => new Date(Date.now() - n * 86400000).toISOString();
  const day = (n) => ago(n).slice(0, 10);
  const year = day(0).slice(0, 4);
  if (data.users?.some((u) => u.id === 'david')) {
    data.listViews.push(
      { id: id('lv'), user: 'david', list: 'deals', name: 'Biggest open', position: 0, createdAt: ago(3),
        config: { view: 'open', q: '', filters: {}, sort: { id: 'amount', dir: 'desc' }, columns: ['amount', 'close', 'company', 'instage', 'owner', 'stage'] } },
      { id: id('lv'), user: 'david', list: 'contacts', name: 'Open deals', position: 0, createdAt: ago(2),
        config: { view: 'all', q: '', filters: { lead: 'Open deal' }, sort: { id: '', dir: 'asc' }, columns: [] } },
    );
  }
  const deal = (name) => (data.deals || []).find((d) => d.name === name && !d.clientId);
  const harbour = deal('Harbour Construction');
  const northside = deal('Northside Diocese');
  const terms = 'Prices are in Australian dollars. This proposal is valid for 30 days from its date. Annual subscriptions are invoiced in advance; services are invoiced on completion of each stage. Payment terms are 14 days.';
  if (harbour) {
    data.proposals.push({
      id: id('pr'), dealId: harbour.id, clientId: harbour.companyId || '', number: `P-${year}-001`, title: 'AssetStack for Harbour Construction',
      status: 'sent', issuedOn: day(9), validUntil: day(-21),
      intro: 'Thanks for the walkthrough of the yard and fleet. This covers the register for plant and site assets, condition inspections from the field app, and the first year of capital planning.',
      terms, gst: true, createdBy: 'david', sentAt: ago(9), decidedAt: '', createdAt: ago(10), openedAt: ago(8), lastOpenedAt: ago(2), openCount: 3,
      items: [
        { id: id('li'), desc: 'AssetStack platform: annual subscription (up to 25 users)', qty: 1, unit: 120000 },
        { id: id('li'), desc: 'Asset register set-up and data load', qty: 1, unit: 45000 },
        { id: id('li'), desc: 'Field inspection training (half-day sessions)', qty: 5, unit: 5000 },
      ],
    });
  }
  if (northside) {
    data.proposals.push({
      id: id('pr'), dealId: northside.id, clientId: northside.companyId || '', number: `P-${year}-002`, title: 'AssetStack for Northside Diocese',
      status: 'draft', issuedOn: day(0), validUntil: day(-30), intro: '', terms, gst: true, createdBy: 'david', sentAt: '', decidedAt: '', createdAt: ago(1),
      items: [{ id: id('li'), desc: 'AssetStack platform: annual subscription', qty: 1, unit: 110000 }],
    });
  }
  const josh = (data.mailboxes || []).find((m) => m.name === 'Josh');
  if (josh && Array.isArray(data.outreachThreads)) {
    [['riley.shaw@example.com', 'Riley Shaw', 'Riverbend’s treatment plant renewals', 12, 10],
      ['morgan.hale@example.com', 'Morgan Hale', 'Southcliff’s road network condition', 20, 0]].forEach(([email, name, subject, back, reply]) => {
      const threadId = `thr-crm-${email.split('@')[0]}`;
      if (data.outreachThreads.some((t) => t.threadId === threadId)) return;
      data.outreachThreads.push({
        id: `gt-${threadId}`, mailbox: josh.id, threadId, sender: josh.addresses?.[0] || 'josh@example.com', prospectEmail: email, prospectName: name,
        recipients: 1, subject, firstAt: ago(back), firstDay: day(back), lastSentAt: ago(reply ? back : back - 7), sentCount: reply ? 1 : 2,
        replyAt: reply ? ago(reply) : '', replyDay: reply ? day(reply) : '', replyMessageId: reply ? `${threadId}-r` : '', autoAt: '', autoDay: '',
        bounceAt: '', bounceDay: '', replyKind: '', organisation: '', contactRole: '', tier: '', sheetReplyStatus: '',
      });
    });
  }
}

// 0029 (§66) in the demo: sample wording (never a real client's: the live wording is typed into Settings), Josh's
// mailbox for drafts, and empty lists.
function firstEmailsDemo(data) {
  data.outreachDrafts ??= [];
  data.outreachSuppress ??= [];
  data.outreachAliases ??= [];
  // 0030 (§67): the daily run, off, with sample markets.
  data.outreachEngine ??= {
    active: false, dailyTarget: 200, weekdaysOnly: true, locations: ['Australia', 'United States'], keywords: ['water utility', 'local government', 'ports'],
    titles: ['asset manager', 'maintenance manager', 'engineering manager', 'operations manager'], sizes: ['201,1000', '1001,5000'], perOrg: 2,
    day: '', dayCount: 0, dayCredits: 0, lastRun: '', lastError: '',
  };
  if (data.outreachVoice) return;
  const josh = (data.mailboxes || []).find((m) => /josh/i.test(m.name)) || (data.mailboxes || [])[0];
  data.outreachVoice = {
    senderName: 'Josh', mailboxId: josh?.id || '', homeTld: 'au',
    clientLine: 'At AssetStack, we provide the intelligence layer behind asset owners across water, transport and local government.',
    clientLineOther: 'At AssetStack, we provide the intelligence layer behind asset owners across water, ports and mining.',
    showLine: 'I\'d love the chance to show you how that could work for [company].',
    optOut: 'If this isn\'t for you, just say and I won\'t write again.',
    asks: ['Worth a short chat?', 'Open to a quick look?'], closes: ['No rush at all.'], signoff: '',
    capabilities: [
      { industries: ['water', 'utilities'], text: 'Engineers grade assets from phone photos, and those grades flow straight into the renewal forecast.' },
      { industries: [], text: 'Every asset gets one live record, with its condition, work history and photos in one place.' },
    ],
    banned: [], hookMonths: 18,
  };
}

// §52 in the demo, once: tags on a few tasks across departments ("Video" on Marketing, Projects and Clients tasks).
function tagsDemo(data) {
  data.taskOrders ??= []; // 0026 (§55): personal task orders, none to start
  data.proposalTemplates ??= []; // 0027 (§62): proposal templates, none to start
  firstEmailsDemo(data);
  if (data.tagsSeeded) return;
  data.tagsSeeded = true;
  const want = {
    'Team on site': ['Video'], 'Bridge project spotlight': ['Video', 'Case study'], 'New video from the Northside preview': ['Video'],
    'Council case study section': ['Case study'], 'Hero copy refresh': ['Website'], 'Page speed audit': ['Website'], 'Golf Day content': ['Video', 'Golf Day'],
    'Golf Day promotion': ['Golf Day'], 'Golf Day': ['Golf Day'],
  };
  (data.boards || []).filter((b) => !b.owner).forEach((b) => b.groups.forEach((g) => g.items.forEach((it) => {
    if (want[it.name] && !(it.values?.tags || []).length) it.values = { ...it.values, tags: want[it.name] };
  })));
}

// 0025 (§51) in the demo, once: three task templates.
function templatesDemo(data) {
  data.templates ??= [];
  if (data.templatesSeeded) return;
  data.templatesSeeded = true;
  const at = new Date(Date.now() - 5 * 86400000).toISOString();
  const t = (name, items) => ({ id: id('tt'), name, items, createdBy: 'david', createdAt: at });
  data.templates.push(
    t('Demo prep', [
      { name: 'Confirm attendees and time', priority: 'High', days: 0 },
      { name: 'Load their sample assets into the demo site', priority: 'High', days: 1 },
      { name: 'Tailor the demo script to their asset classes', priority: 'Medium', days: 2 },
      { name: 'Send the follow-up and next steps', priority: 'Medium', days: 4 },
    ]),
    t('Onboarding', [
      { name: 'Kick-off call', priority: 'High', days: 0 },
      { name: 'Collect their asset register', priority: 'High', days: 3 },
      { name: 'Set up users and roles', priority: 'Medium', days: 5 },
      { name: 'Data load and check', priority: 'Medium', days: 10 },
      { name: 'Field app training', priority: 'Medium', days: 14 },
      { name: '30-day check-in', priority: 'Low', days: 30 },
    ]),
    t('Design update', [
      { name: 'Brief and references', priority: 'Medium', days: 0 },
      { name: 'First draft', priority: 'Medium', days: 3 },
      { name: 'Review and changes', priority: 'Medium', days: 5 },
      { name: 'Final files', priority: 'Low', days: 7 },
    ]),
  );
}

const COLLECTIONS = ['moduleAccess', 'todos', 'routines', 'payments', 'bankStatements', 'expenses', 'subscriptions', 'timeEntries', 'tools',
  'crmEntries', 'myList'];

// Brings demo data saved by older builds (localStorage) up to the current shape. Safe to run more than once.
export function migrate(data) {
  // lastRead used to be one map shared by everyone; it is now { [userId]: { [channelId]: ts } }.
  const lr = data.lastRead || {};
  if (Object.values(lr).some((v) => typeof v === 'string')) data.lastRead = Object.fromEntries(data.users.map((u) => [u.id, { ...lr }]));
  // Deal owners used to be display names; they are now user ids.
  const normName = (s) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  (data.deals || []).forEach((dl) => {
    const u = data.users.find((x) => x.id === dl.contact || normName(x.name) === normName(dl.contact));
    if (u) dl.contact = u.id;
  });
  // Business details, user accounts and client billing fields arrived with live mode.
  data.org = { ...ORG, ...data.org };

  // Phase 2 roles: member is now staff, and someone has to be SuperAdmin to manage access.
  data.users = data.users.map((u) => {
    const seed = USERS.find((x) => x.id === u.id);
    const user = { email: seed?.email ?? `${u.id}@example.com`, role: seed?.role ?? 'staff', active: true, ...u };
    if (!user.timezone) user.timezone = seed?.timezone || TEAM_TIMEZONE; // added in 0003
    if (!['superadmin', 'admin', 'staff'].includes(user.role)) user.role = 'staff'; // ROLES in src/lib/access.js
    return user;
  });
  if (!data.users.some((u) => u.role === 'superadmin' && u.active !== false)) {
    const first = data.users.find((u) => u.role === 'admin' && u.active !== false) || data.users.find((u) => u.active !== false);
    if (first) first.role = 'superadmin';
  }

  const firstGroup = (module) => ({ id: uid(), name: FIRST_GROUP[module], color: FIRST_GROUP_COLOR, items: [] });
  if (!Array.isArray(data.boards)) {
    // The Admin board merges into Projects (its groups move to the end; the seeded "To do" becomes "Admin"), as 0002
    // does in the database.
    const legacy = data.boards && typeof data.boards === 'object' ? data.boards : {};
    legacy.projects ||= { groups: [] };
    legacy.marketing ||= { groups: [] };
    if (legacy.admin) {
      (legacy.admin.groups || []).forEach((g) => legacy.projects.groups.push({ ...g, name: g.name === 'To do' ? 'Admin' : g.name }));
      delete legacy.admin;
    }
    // Sub-boards (0006): the Projects groups go on General and the Marketing ones on Posting schedule, next to the
    // other starting team boards; a board with no groups starts with one.
    data.boards = BOARD_MODULES.flatMap((module) => STARTING_BOARDS[module].map((name) => {
      const groups = name === EXISTING_BOARD[module] ? legacy[module].groups || [] : [];
      return { id: uid(), module, name, owner: '', groups: groups.length ? groups : [firstGroup(module)] };
    }));
  }
  // Everyone has their own Projects page (0006 and its new-profile trigger).
  const pages = data.users.filter((u) => !data.boards.some((b) => b.module === 'projects' && b.owner === u.id))
    .map((u) => ({ id: uid(), module: 'projects', name: '', owner: u.id, groups: [firstGroup('projects')] }));
  data.boards = [...pages, ...data.boards];
  // A module's starting boards that a newer build adds (Outreach's Sales Tasks, Clients' Demos and Previews: 0007) come
  // to older demo data once: seededBoards remembers it, so a starting board someone deleted stays deleted.
  data.seededBoards ||= ['projects', 'marketing'];
  BOARD_MODULES.filter((m) => !data.seededBoards.includes(m)).forEach((module) => {
    if (!data.boards.some((b) => b.module === module && !b.owner)) {
      data.boards.push(...STARTING_BOARDS[module].map((name) => ({ id: uid(), module, name, owner: '', groups: [firstGroup(module)] })));
    }
    data.seededBoards.push(module);
  });
  // Pipeline › Deal tasks (§25, 0015): older demo data gets the board once, after Projects' team boards.
  if (!data.boards.some((b) => b.id === DEAL_TASKS_BOARD) && !data.seededBoards.includes('dealTasks')) {
    const at = data.boards.findLastIndex((b) => b.module === 'projects' && !b.owner) + 1;
    data.boards.splice(at, 0, { id: DEAL_TASKS_BOARD, module: 'projects', name: 'Deal tasks', owner: '', calendar: false,
      groups: [{ id: uid(), name: 'Next steps', color: FIRST_GROUP_COLOR, items: [] }] });
  }
  if (!data.seededBoards.includes('dealTasks')) data.seededBoards.push('dealTasks');
  // Pipeline › Demos (§26, as 0016): the board is called Demos, and Clients' Demos boards' groups and tasks move onto it.
  if (!data.seededBoards.includes('pipelineDemos')) {
    const demos = data.boards.find((b) => b.id === DEAL_TASKS_BOARD);
    if (demos) {
      if (demos.name === 'Deal tasks') demos.name = 'Demos';
      const from = data.boards.filter((b) => b.module === 'clients' && !b.owner && b.name === 'Demos');
      from.forEach((b) => { (demos.groups ||= []).push(...(b.groups || [])); });
      data.boards = data.boards.filter((b) => !from.includes(b));
    }
    data.seededBoards.push('pipelineDemos');
  }
  // An item's single owner becomes its people, as the 0002 migration does in the database.
  const userIds = new Set(data.users.map((u) => u.id));
  data.boards.forEach((b) => {
    b.name ??= '';
    b.owner ??= '';
    b.calendar ??= false; // 0009
    (b.groups ||= []).forEach((g) => (g.items || []).forEach((it) => {
      const values = { ...it.values };
      if (!userIds.has(values.owner)) delete values.owner; // a stale owner is dropped
      it.values = withPeople(values);
    }));
  });

  (data.contacts || []).forEach((c) => { c.owner ??= ''; });
  (data.deals || []).forEach((dl) => { dl.contactId ??= ''; dl.source ??= ''; }); // source: the Lead (0013)
  // Won is no longer a stage (0008): a deal there moves to Demos (one made a client has left the board anyway).
  (data.deals || []).forEach((dl) => { if (dl.stage === 'Won') dl.stage = 'Demos'; });
  (data.clients || []).forEach((c) => {
    c.source ??= ''; // the Lead (0013)
    c.abn ??= '';
    c.billingAddress ??= '';
    c.plans ??= [];
    c.plans.forEach((p) => { p.anchorDay ??= /^\d{4}-\d{2}-\d{2}$/.test(p.nextDate || '') ? Number(p.nextDate.slice(8, 10)) : 0; });
    c.usage ??= [];
    c.usage.forEach((u) => { u.credits ??= 0; });
    (c.invoices ||= []).forEach((inv) => { inv.planId ??= ''; inv.sentAt ??= ''; inv.paidOn ??= ''; inv.sentTo ??= ''; });
    // 0004: the key contact / email become the client's first, billing contact; platform link and contracts are new.
    if (!Array.isArray(c.contacts)) {
      const name = String(c.keyContact ?? '').trim();
      const email = String(c.email ?? '').trim().toLowerCase();
      c.contacts = name || email ? [{ id: uid(), name, role: '', email, phone: '', billing: true }] : [];
    }
    delete c.keyContact;
    delete c.email;
    c.platformUrl ??= '';
    c.contracts ??= [];
  });
  COLLECTIONS.forEach((k) => { data[k] ??= []; });
  // Outreach (0007): demo data saved before it gets the demo mailboxes, emails and notes.
  if (!Array.isArray(data.mailboxes)) Object.assign(data, outreachDemo(localYmd()));
  data.outreachNotes ??= [];
  data.outreachEmails ??= [];
  // Gmail (0010): demo data saved before it gets David's and Josh's mailboxes connected, read from its sheet rows.
  if (!data.outreachGmail || typeof data.outreachGmail !== 'object') Object.assign(data, outreachGmailDemo(data.outreachEmails, data.mailboxes, localYmd()));
  data.outreachThreads ??= [];
  data.outreachMessages ??= [];
  // Calendar (0009): Posting schedule's calendar is switched on once (as 0009 does), so switching it off stays off;
  // older demo data gets the demo team events.
  if (!data.calendarSeeded) {
    data.boards.filter((b) => b.module === 'marketing' && !b.owner && b.name === 'Posting schedule').forEach((b) => { b.calendar = true; });
    data.calendarSeeded = true;
  }
  if (!Array.isArray(data.calendarEvents)) data.calendarEvents = demoCalendarEvents(localYmd());
  if (typeof data.outreachSheet !== 'string') data.outreachSheet = '';
  // Demo only: which routine runs ensureTodosLocal has made (the database's routine_runs), from the to-dos older
  // builds made, so a deleted one doesn't come back.
  data.routineRuns ??= data.todos.filter((t) => t.routineId).map((t) => `${t.day}|${t.routineId}|${t.assignee}`);
  crmObjectsDemo(data);
  inboxDemo(data);
  rulesDemo(data);
  closeDatesDemo(data);
  stageTimesDemo(data);
  crmMoreDemo(data);
  templatesDemo(data);
  tagsDemo(data);
  return data;
}
