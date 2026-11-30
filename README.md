# Cortex

AssetStack's internal operations platform. Repository: `asset-stack/cortex`. Treat it as public: demo data
uses placeholder people at `example.com`, and no keys or `.env` files are ever committed.

One workspace for the team's daily work, the departments and team chat:

| Area | What it does |
|---|---|
| **Dashboard** (was My Work) | Each person's master task list: **My list** first (their own private list of lines to tick, edit and delete, not linked to anything), **Waiting on you** (tasks handed to them, until they **Accept**), **Today's meetings** (everyone's Google meetings and the team's events for the day), **Today** (to-dos: work admins assign, daily routines generated each morning, automation follow-ups and reminders, which stay on Today until ticked, and board tasks put on the day with **Do today**), **My tasks** (every task they own: each board's own table, e.g. *Projects › Team Tasks*, with just their tasks, the same columns and editing as the board, a click opens the task, and **Today** puts one on their day) and **My notes** (their own page). **New task** from anywhere. @mentions in chat and in task updates, and for admins **Needs attention** (tasks overdue, stuck, not accepted after a day, with no owner or priority). Day navigator; admins pick anyone and add to their day. **Log time** for any day. **Tools**: each person's own logins and links (Gmail, Apollo, Claude…: link, username, how to sign in; no passwords), set up by admins from presets |
| **Team** | Everyone's work on the team boards: a card per person (waiting, urgent, in progress, overdue, open, top tasks), and each person's page: every task they own in their boards' own tables, edited by whoever can edit the board, and **New task for …**. Personal notes never show here |
| **Calendar** | The team calendar: everything dated in Cortex that you can see (board tasks and posts by due date, the team's meetings, events and reminders added on the Calendar, invoice due dates and contract dates with Clients access) and everyone's **Google Calendar** meetings (each person connects theirs once; Private events show as *Busy*). Twelve months from this one, each opening and closing like a board's group, a row per week from Monday; finished months move to the **Archive** at the bottom. Filters by person and kind; **New event** for anyone |
| **Projects / Marketing** (and the boards under Outreach and Clients) | Boards listed under each module in the sidebar. Projects: the team boards (Landing Page, Tender Portal, General; the owner renames General to BAU and adds Finance and Development). Each person's own page is their **My notes** on the Dashboard (*David’s notes*; the SuperAdmin sees everyone's, admins their own and staff's, staff their own). Marketing: Daily Automation, Posting schedule (with a calendar of this month's posts above the tasks; admins switch that calendar on for any board), Campaigns, Events. Admins add, rename, order and delete team boards. Each board is Monday.com-style: grouped tables with coloured status/label cells (drag a task's handle to reorder it or move it to another group, on desktop; **Sort** puts every group in due-date or priority order), Kanban (drag to change status), calendar, and a task drawer with subtasks and updates. Whoever can edit a board renames and deletes its groups, tasks and subtasks, and moves tasks between groups and between team boards; updates are edited or deleted by their author or an admin. Each task has one **Owner** (others it involves go on **Also on**: shown on the task, not in their lists), a **Department** (Projects, Marketing, Outreach, Clients or Pipeline: the board's own unless set, and a filter) and a **Priority** that says when: *Urgent* (today, one at a time), *High* (this week), *Medium* (this month), *Low* (when free); Clients boards also link each task to its **Client**, listed under **Tasks** in that client's drawer (with **Add task**; the client's simple checklist is now **Checklist**). An `@Name` in an update shows in that person's Mentions. A task handed to someone waits on them to accept it, and whoever had it stays on it as Also on. How the team uses it: `docs/HOW-WE-WORK.md` |
| **Outreach** | Its menu: **Email dashboard**, then its team boards (**Sales Tasks** …). The dashboard: the cold email sent from each outreach mailbox, per mailbox or all: emails sent per day, sent, prospects, replies and reply rate, bounces and meetings (opens aren't tracked yet), what became of each prospect, every email or prospect thread with a link to its Gmail thread, and the team's notes (the strategy that works). A mailbox whose **Gmail** an admin has connected is counted from Gmail: every cold email to a new outside contact, follow-ups, replies, auto-replies and bounces (Cortex keeps who, when and the subject, never the text); the others from the outreach agent's Google Sheet (the agent is a separate Claude agent), which also gives the meetings. It syncs when opened and with **Sync now**, and writes a **Summary** tab, a **Notes** tab and a tab per mailbox back to the sheet. The **Contacts** view keeps the contact list with owner and status: a contact moving to *Replied* or *Meeting booked* creates or advances its deal in Pipeline and gives its owner a follow-up to-do |
| **Leads** | Prospect lists imported from Apollo, LinkedIn or HubSpot CSV exports. Each lead is checked against the **suppress list** (emails and domains never to contact), suppressed accounts and Do not contact people in the CRM, and repeats on other lists; **Export for agent** downloads the ones ready to send as a CSV for the outreach agent and marks them *Sent to agent*. A lead's panel shows its contact history (what the agent sent, replies with their summary, meetings, the Gmail thread), the CRM record it already is, and **Convert to CRM** (an account and contact, optionally a deal). A **Scoreboard** shows how each sector and country answers. Outreach's access level |
| **Pipeline** | Its menu: **Pipeline** (the deals), then **Demos** (the deals' tasks). Deal Kanban: Opportunities → Contacted → First meetings → Demos → Proposal sent. Each deal (and client) has a **Lead**: LYCO (co-pitched) or AssetStack (direct), shown as its icon and a coloured edge on the card, with an All · LYCO · AssetStack filter on Pipeline and Clients. **Edit** on each card (organisation, sector, value, owner, priority, Lead, next step, stage; delete) for Pipeline edit; *Make client* on Proposal sent (it carries the Lead to the client), after which the deal leaves the board (counted in *Made clients*); deals that came from a contact are marked. A deal's name opens its **profile**: **Tasks** (**Add task**: tasks linked to the deal, kept on **Pipeline › Demos**, with owner, Also on, status, priority, due, department and a first update, shown in their owner's Dashboard and Team › their name), a **Timeline** of notes and meetings (a meeting keeps its date, who attended, a link to its notes, e.g. the Google Doc, and a short summary) and **Links** (meeting notes, demo, deck, proposal, recording). *Make client* carries all of it to the client. Under the deals, **Work in Progress**: a row per client with Details, Status and Contact (Pipeline edit edits it) The CRM sections: **Deal notes** (every deal's product type, owner, contacts, latest note and next step in one list); **Opportunities** (the deal board, or a table, with value in each deal's currency, probability and weighted value, expected close, who it's waiting on, days in stage (stalled from 14), Lost with a reason, and filters for Needs me, Waiting on us, Stalled and Lost); **Accounts** (every organisation: prospect, customer, partner or supplier, with its lifecycle New lead → … → Customer or Nurture with a revisit date, Watching for RFP, Not now, Suppressed; sector, country and time zone, guardrails (what not to say), prep pack, who referred it, its contacts and deals and one timeline); **Contacts** (the people at each account with their role in the deal and the time where they are); **Reports** (the forecast by close month, each stage's deals, time in stage and how many go on, won and lost with the lost reasons, deals by sector or country). Every deal keeps its stage history. The Dashboard's **My deals** lists your deals that need you and accounts due a revisit. Accounts and CRM contacts import from HubSpot, Apollo or LinkedIn CSV exports, skipping duplicates. |
| **Clients** | Its menu: **Clients**, then its team boards (**Previews** …; Demos moved under Pipeline). The client list: tabs **Clients · Invoices · Money in · Expenses · Usage**. Client cards and a drawer with overview (platform link, contacts with a **Billing** switch) and the client's **profile**: **Tasks** (their linked tasks, **Add task**), checklist, a timeline of notes and meetings (with what came over from the deal) and links, invoices (line items, GST 10%, print, PDF), **billing plans**, **contracts**, monthly **usage** with credits imported from each platform's export, and access. Plans raise invoices *Awaiting approval* (and an **Approve invoices** to-do); admins **Approve and send**, which emails the PDF tax invoice from their own Gmail to the billing contacts (or approve, send the PDF yourself and **Mark as sent**). New clients get a **Prepare contract** to-do; **Create contract** fills the Google Doc template into the contracts folder, signed with Google eSignature. Admins upload the weekly bank screenshot and **Mark paid**, log expenses with receipts and track software costs |
| **Timesheet** | At 16:30 on weekdays (each person's own time zone) staff are asked to fill eight hourly blocks, pre-filled from what they did that day. Admins review everyone's week in Settings |
| **World clocks** | At the top of every page: the time and day in Sydney, Tbilisi and Manila, with a sun or moon for day or night there |
| **Task emails** | A task's owner gets an email when someone else hands them the task or posts an update on it, with a link to the task; sent from the Google account of the admin who turns them on in **Settings** → **Business** |
| **Team chat** | Slack-style dock at the bottom of every page: groups, create group, add members, @mentions with autocomplete and highlight, unread and mention counts |
| **Settings** (admins) | **Team** (roles, active flags and staff module access; SuperAdmin only), **Routines**, **Timesheets**, **Business** details for invoices, **Outreach** (the agent's sheet link, the mailboxes with their addresses, and **Connect Gmail** per mailbox), CSV **Import** from the old platform |

### Roles and access

| | SuperAdmin / Admin | Staff (default) |
|---|---|---|
| Projects | Edit | Edit (team boards and their own notes) |
| Marketing | Edit | Edit |
| Outreach | Edit; mailboxes and the sheet link (Settings) | None (View: the dashboard, emails and notes, **Sync now**, and Outreach's boards read-only; Edit: also write notes and edit those boards' groups and tasks) |
| Pipeline | Edit | View |
| Clients | Edit | View: no money in, expenses or software costs; can't approve, send or mark paid; Clients' boards (Demos, Previews …) read-only until given Edit |
| Dashboard, Team, team chat, timesheet | Yes | Yes (Team: tasks on the boards they can see) |
| Calendar | Yes | Yes: what each module lets them see; add events (edit and delete their own) |
| Settings | Yes (Team read-only for Admins) | No |

The SuperAdmin changes roles, active flags and each staff member's access (None / View / Edit per module) in
**Settings** → **Team**. The same rules run in the database (row-level security) and in the screens, which hide
modules at None and turn read-only at View. The demo team is David (SuperAdmin), Josh (Admin) and Hello (Staff).

Invoice and other business dates follow Sydney time; each person's own day (the Dashboard, follow-ups, the timesheet
prompt) follows their own time zone, which **Settings** → **Team** shows next to their local time.

## Demo and live mode

The mode is picked at build time from two environment variables (full design: [`docs/BACKEND.md`](docs/BACKEND.md)).

| Mode | When | Data | Sign-in |
|---|---|---|---|
| **Demo** | `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` not set (CI, local by default) | The browser's `localStorage`, seeded from `src/data/seed.js` | None. The avatar menu switches who you are viewing as; *Reset demo data* restores the seed |
| **Live** | Both set (Cloudflare Pages) | Supabase Postgres with realtime, so staff see each other's changes | Google, `@assetstackai.com` accounts only |

Screens only ever call `useStore()` from `src/data/store.jsx`, with the same state shape in both modes. In live
mode a sync engine (`src/data/backend/`) turns each change into row writes and applies other people's changes
as they arrive; the dot on the Cortex logo shows saved / saving / error / offline. Access is enforced by
row-level security in Postgres (`supabase/migrations/`); the screens apply the same rules, but the database is
what protects the data.

## Running it

```bash
git clone https://github.com/asset-stack/cortex.git && cd cortex
npm install
npm run dev       # demo mode on http://localhost:5173
npm test          # sync-engine and database checks, no network needed
npm run build     # static output in dist/
npm run preview   # serves dist/ on http://localhost:4322
```

### Live mode locally

```bash
cp .env.example .env.local   # git ignores it
```

Fill in the project URL and the anon (publishable) key from the Supabase dashboard, then `npm run dev`.
`http://localhost:5173` must be in the project's Auth redirect URLs (see [`DEPLOY.md`](DEPLOY.md)). Delete
`.env.local`, or empty both values, to go back to demo mode. Never put the `service_role` / secret key in it.

### Tests

`npm test` runs four scripts. CI runs it, then a demo-mode build, on pull requests and pushes to `main`:

- `scripts/test-sync.mjs` checks the state ⇄ row mapping round trip for every table, the diff for common
  edits, the sync queue (coalescing, ordering, retry) against a fake Supabase client, the access helpers, the
  timesheet suggestions and the demo-mode automations.
- `scripts/test-db.mjs` runs the migrations in order (`0001_cortex.sql` onwards) in PGlite (Postgres in WASM),
  as on the live database, and checks the sign-up domain gate, roles and module access, the board merge, the
  automations, invoice generation, time zones, client contacts and contracts, Google token privacy, finance privacy,
  boards, Outreach and row-level security as different users.
- `scripts/test-invoice.mjs` checks the tax invoice model, the PDF and the contract helpers;
  `scripts/test-google.mjs` checks the `google` Edge Function (connect, callback, send, contract, the Outreach sheet
  sync) with Google and Supabase mocked.

## Deploying

[`DEPLOY.md`](DEPLOY.md) has the click-by-click setup: Supabase (Sydney), Google sign-in, Cloudflare Pages,
the custom domain, inviting staff, importing old data, and a security checklist. A database set up before the
team workflow needs one upgrade step (`0002_team_workflow.sql`, see *Upgrading an existing project*), then each
newer migration in order (`0003_…` to `0018_…`). Invoice email and contracts need the Google setup in DEPLOY.md
section 11; Outreach also needs section 12 (the agent's sheet and the mailboxes), and section 14 to count mailboxes
from Gmail; the Calendar's Google meetings section 13; task emails section 15. Security headers for Cloudflare
Pages are in `public/_headers`.

## Not done yet

- **Calendar on a timer.** Google meetings sync when someone opens the Calendar (or clicks **Sync now**) and only for
  people who have connected their Google Calendar. A sync on a schedule, or reading everyone's calendar without each
  person connecting (Google Workspace domain-wide delegation), would need more setup; `docs/PHASE2.md` §15 says what.
- **Outreach on a timer, and reply sorting.** Gmail is read when someone opens Outreach (or clicks **Sync now**), and
  replies are counted, not yet sorted into interested or not. Mailboxes on `@assetstack.org` and
  `@assetstackai.com.au` need their own Google client in that Workspace first. `docs/PHASE2.md` §16 says what each
  would take.
- **Outreach opens.** Outreach shows *Not tracked*: the agent's emails carry no tracking image (deliverability on new
  sending domains, and Apple Mail makes opens unreliable). [`docs/PHASE2.md`](docs/PHASE2.md) §12 says what turning
  them on would take. Cortex itself never sends outreach email; the outreach agent does, outside Cortex.

## Design

Smoked "liquid glass" panels over the chrome-glass backdrop (`public/media/bg-liquid.webp`), using Inter Tight and AssetStack indigo `#2337EE` from the marketing site. Design tokens (`.glass`, `.glass-rim`, `.glass-solid`, `.chip`, `.pill`, `.btn-primary`) are in `src/styles/index.css`.

**Export**: Settings → Export downloads everything Cortex holds that you can see as one spreadsheet (a sheet per table, plus Outreach emails, Gmail threads and Google meetings).
