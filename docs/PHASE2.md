# Cortex phase 2: team workflow (contract)

Builds on `docs/BACKEND.md` (phase 1, migration `0001` is **already applied in production**). Everything
here is additive: new migration `supabase/migrations/0002_team_workflow.sql`, never edits to `0001`.
Same rules as phase 1: one state shape for demo and live modes, all data through `useStore()`,
RLS on every table, repo is public (no real people/client data, keys or bank details in files).

## 0. Decisions from the owner
- Team: **SuperAdmin** (David), **Admin** (Josh), **Staff** (the ops role, mailbox `hello@`). Real names/emails
  live only in the database (`admin_emails` / profiles), never in the repo. Demo seed uses
  `David` (superadmin), `Josh` (admin), `Hello` (staff) with `@example.com` emails.
- **My Work** is each person's own daily to-do list: work assigned by admins, board items they are on,
  daily marketing routines generated automatically, and automation items. Admins can view and add to
  anyone's schedule.
- **Projects** and **Admin** boards merge into one **Projects** board; work was assigned by tagging people
  (multi-person column, and an `@Name` in a task update added that person) until each task got one **Owner** (§17).
  Staff edited it until `0003`, viewed it
  under `0003` (§8), and edit it again since `0006`, when Projects became several team boards plus each person's own
  page (§11).
- **Marketing** board: shared, everyone edits ("marketing machine" detail comes later). Since `0006` it is split
  into boards: Daily Automation, Posting schedule, Campaigns, Events (§11).
- **Outreach**: admins only by default; the SuperAdmin can switch it on (view/edit) per staff member. Since `0007` it
  shows the cold email a separate Claude agent sends from each outreach mailbox, read from the agent's Google Sheet
  (§12); its Contacts list stays, for the Pipeline automation below.
- **Pipeline**: everyone views, admins edit. **Automation**: a contact moving to *Replied* or
  *Meeting booked* creates (or advances) a deal in Pipeline, plus a follow-up to-do for its owner.
- **Clients** (third stage): staff **view** clients, invoices and client usage, but cannot approve, mark
  paid, or see money-in (bank screenshots, payments), expenses or software costs.
  Billing plans generate invoices **Awaiting approval**; **Approve** sends via Gmail once connected,
  otherwise marks it *Approved* and the PDF is sent manually ("Mark as sent").
  Weekly bank-statement screenshot upload → mark invoices paid. Expenses with receipts.
  Usage = client platform usage per month **and** our software subscriptions.
- **Timesheet**: at **16:30 in each user's own time zone** on weekdays, staff (non-admin) are prompted to
  fill hourly blocks, pre-filled from what they did that day. Admins can review everyone's.

## 1. Roles and module access

Roles: `'superadmin' | 'admin' | 'staff'` (`member` from phase 1 becomes `staff`).
`isAdminRole(role)` = superadmin or admin.

Modules with access levels `'none' | 'view' | 'edit'`:

| module | superadmin / admin | staff default |
|---|---|---|
| `projects` | edit | **edit** (0006; view in 0003, edit before) |
| `marketing` | edit | edit |
| `outreach` | edit | **none** |
| `pipeline` | edit | **view** |
| `clients` | edit | **view** (never money-in, expenses, software costs; never approve / mark paid / send) |

My Work, team chat and the timesheet are always available. Settings is admins only; inside it,
**roles, active flag and module access can be changed by the SuperAdmin only**.
Admins (superadmin/admin) always have edit; overrides only apply to staff.

Effective level for a user = admin role → `'edit'`; else the `module_access` override if present, else the
staff default above. One implementation per side:
- SQL: `public.module_level(p_module text) returns text` for `auth.uid()`; `public.can_view(m)`, `public.can_edit(m)`.
- JS: `src/lib/access.js` → `roleOf(state, userId)`, `isAdminRole(role)`, `isSuperadmin(state, userId?)`,
  `moduleLevel(state, module, userId = state.me)`, `canView(state, module, userId?)`, `canEdit(...)`,
  and React hook `useAccess()` → `{ role, isAdmin, isSuper, level(module), canView(module), canEdit(module) }`
  (0006 adds `seesPerson(userId)`, `canViewBoard(board)`, `canEditBoard(board)`: §11).
  `MODULES` and `STAFF_DEFAULTS` exported from there.

Since 0006 (Projects, Marketing, §11) and 0007 (Outreach, Clients, §13) boards each have a level: a team board has its
module's level (so Outreach and Clients access also reads or edits their boards); a person's own Projects page is edit
for whoever may open it.

Outreach since 0007 (§12): `view` sees the dashboard, the emails and the notes and may **Sync now**; `edit` also writes
notes (changing or removing one: its author or an admin). The same level reads or edits Outreach's boards (§13). The mailboxes and the sheet's link are admins only
(**Settings → Outreach**).

UI rules: nav hides modules at `none`; a hidden route falls back to My Work. At `view`, pages render
read-only (no add buttons, pickers disabled, no drag, inputs readOnly). Store actions also refuse edits
the user can't make (defence in depth); RLS is the real enforcement.

## 2. State shape additions (both modes)

```js
users: [{ ..., role: 'superadmin'|'admin'|'staff' }],
moduleAccess: [{ userId, module, level }],            // overrides only (staff)
boards: [{ id, module, name, owner, groups }],          // 0006 (§11); was { projects, marketing } ('admin' merged
                                                        // into projects in 0002)
//   item.values.people: [userId]   replaces values.owner (string)
//   item.values.also: [userId]      the other people on a task (Also on, §20); never the owner
//   item.values.department: ''|module  a task's department where it isn't its board's (§20; '' = the board's)
//   item.values.startedAt: iso      when its status first left Not started (§24; only nextValues() sets it)
todos: [{ id, assignee, createdBy, title, notes, day /* 'YYYY-MM-DD' */, start /* 'HH:MM'|'' */,
          minutes, category, source /* 'manual'|'routine'|'automation' */, routineId /* ''|id */,
          ref /* e.g. 'contact:<id>' | 'meeting:<id>' (0017) | 'deal:<id>' | 'item:<id>' | 'bank:<YYYY-MM-DD>' | 'approve:<YYYY-MM-DD>' | '' */,
          done, doneAt /* iso | '' */ }],
routines: [{ id, title, category, minutes, assignee, weekdays /* [1..7], 1 = Monday */, start, active }],
routineRuns: ['<day>|<routineId>|<userId>'],            // demo only: ensureTodosLocal's run log (live: routine_runs)
seededBoards: ['projects', 'marketing', 'outreach', 'clients'], // demo only (0007, §13): modules whose starting boards
                                                        // this demo has had; migrate() adds a new module's once
contacts: [{ ..., owner /* userId | '' */ }],          // statuses: New, Sent, Opened, Replied, Meeting booked, No reply
deals:    [{ ..., contactId /* '' | id */ }],
clients:  [{ ..., plans: [{ id, description, amount, frequency /* 'monthly'|'quarterly'|'annually' */, nextDate,
                         anchorDay /* 1..31 billing day, 0 = nextDate's day */, active }],
             usage: [{ id, month /* 'YYYY-MM-01' */, assets, sites, seats, notes }] }],
//   invoice: { ..., status: 'Draft'|'Awaiting approval'|'Approved'|'Sent'|'Paid'|'Overdue'|'Void',
//              planId: ''|id, sentAt: ''|iso, paidOn: ''|'YYYY-MM-DD' }
payments:       [{ id, invoiceId, clientId, amount, receivedOn, reference, statementId }],
bankStatements: [{ id, weekStart, filePath, note, uploadedBy, createdAt }],
expenses:       [{ id, date, vendor, category, amount /* inc GST */, gst, clientId, receiptPath, notes, createdBy }],
subscriptions:  [{ id, name, vendor, category, amount, cycle /* 'monthly'|'annually' */, renewsOn, active, notes }],
timeEntries:    [{ id, user, day, start /* 'HH:MM' */, minutes, category, note, source /* 'manual'|'suggested' */ }],
// 0007 (§12): Outreach. The agent's emails are not in state: useStore().outreach reads them on demand.
mailboxes:      [{ id, name, addresses /* [lower-case address] */, owner /* userId | '' */, active }],   // in order
outreachNotes:  [{ id, mailbox /* '' = all mailboxes */, pinned, body, author, createdAt }],         // newest first
outreachSheet:  '<the sheet link>',                     // undefined in live mode without Outreach access
outreachEmails: [{ id, mailbox, sender, sentOn, … }],   // demo only (emailFromRow() shape, §12)
// 0012 (§19): a deal's or client's CRM profile. Newest first.
crmEntries:     [{ id, dealId, clientId, kind /* 'note'|'meeting'|'link' */, title, body, url, label, happenedOn,
                   attendees, user, createdAt }],
// 0017 (§27): each person's My list, at the top of their Dashboard. Private: live mode holds only your own lines (RLS).
myList:         [{ id, user, text, done, position, createdAt }],   // by position, then createdAt
```
Empty strings, never `null`, for absent text/ids/dates in state (as phase 1). Money and counts are numbers.
Lists that live views read newest-first are stored with the same position convention as phase 1.

Work categories (`src/data/boards.js` → `CATEGORIES`, label → colour): `Email marketing`, `LinkedIn`,
`Demos`, `Meetings`, `Outreach`, `Projects`, `Marketing`, `Clients`, `Admin`, `Other`.

## 3. Database (`supabase/migrations/0002_team_workflow.sql`)

Additive and safe to run once on the live database (which may already hold rows). Wrap in a transaction.
- `profiles.role`: drop old check, `update profiles set role='staff' where role='member'`, new check
  `('superadmin','admin','staff')`, default `'staff'`. `admin_emails` gains `role text not null default 'admin'
  check in ('superadmin','admin')`; `handle_new_user` uses it (else `'staff'`).
- `is_admin()` → role in (superadmin, admin). New `is_superadmin()`. `protect_profile`: only a superadmin
  may change `role`, `active`, `email` (admins can still edit names/colours of anyone; staff their own).
  Prevent removing the last active superadmin (raise).
- `module_access (user_id uuid → profiles cascade, module text check in ('projects','marketing','outreach','pipeline','clients'), level text check in ('none','view','edit'), pk (user_id, module))`. RLS: select own rows or `is_admin()`; insert/update/delete `is_superadmin()`.
- `module_level/can_view/can_edit` (security definer, stable, fixed search_path).
- **Re-scope existing policies** (drop + recreate):
  - outreach: `contacts, emails, sequences, approvals` → select `can_view('outreach')`, write `can_edit('outreach')`.
  - pipeline: `deals` → select `can_view('pipeline')`, write `can_edit('pipeline')`.
  - clients: `clients, client_notes, client_tasks, invoices, invoice_lines, client_access, billing_plans, client_usage`
    → select `can_view('clients')`, write `can_edit('clients')`; `client_notes` keeps own-row update/delete rules.
  - boards: `board_groups, items` → by `board_key` (`projects`/`marketing` module); `item_updates, subtasks` →
    via their item's board (helper `item_board(item uuid)` security definer). An item's `board_key` is its group's
    (foreign key `(group_id, board_key)` → `board_groups (id, board_key)`, on update/delete cascade). 0006 scopes
    all four by board instead (§11).
- Board merge: `board_groups`/`items` with `board_key='admin'` move to `projects` (group renamed `Admin` when it
  was the seeded `To do`); new check `board_key in ('projects','marketing')`.
  `items.values`: `owner` (string) → `people` (json array of user ids; empty array when no owner).
- `contacts.owner_id uuid null → profiles on delete set null`; `deals.contact_id uuid null → contacts on delete set null`.
- `invoices`: add `plan_id uuid null → billing_plans on delete set null`, `sent_at timestamptz null`, `paid_on date null`.
  Function `protect_invoice_status`: only admins may set status to `Approved`, `Sent`, `Paid` or `Void`, or change `paid_on`;
  trigger `protect_invoice_status` before update, `protect_invoice_insert` after insert (only rows really inserted).
- New tables (all with `id uuid pk default gen_random_uuid()`, `updated_at/updated_by` + `touch()`, `position int` where listed):
  `todos (assignee_id → profiles cascade, created_by uuid default auth.uid(), title, notes text default '', day date not null, start_time time null, minutes int default 30, category text default 'Other', source text check in ('manual','routine','automation') default 'manual', routine_id uuid null → routines on delete set null, ref text default '', done bool default false, done_at timestamptz null, position int)` +
  unique index on `(routine_id, assignee_id, day) where routine_id is not null` and on `(assignee_id, ref, day) where source='automation'`.
  RLS: select/update own (`assignee_id = auth.uid()`) or `is_admin()`; insert own or `is_admin()`; delete creator or `is_admin()`.
  `routines (title, category, minutes int, assignee_id → profiles cascade, weekdays int[] not null default '{1,2,3,4,5}', start_time time null, active bool default true, position int)`; select `is_staff()`, write `is_admin()`.
  `billing_plans (client_id → clients cascade, description, amount numeric, frequency check in ('monthly','quarterly','annually'), next_date date, anchor_day int default 0 check 0..31, billed_periods date[] default '{}' (generate_due_invoices only; never synced), active bool, position int)`; clients module.
  `routine_runs (routine_id → routines cascade, assignee_id → profiles cascade, day date, pk (routine_id, assignee_id, day))`: `ensure_todos`' run log; RLS on, no policies or grants, not synced.
  `client_usage (client_id → clients cascade, month date, assets int, sites int, seats int, notes text, unique(client_id, month))`; clients module.
  `bank_statements (week_start date, file_path text, note text, uploaded_by uuid default auth.uid(), created_at timestamptz default now())`; **admins only**.
  `payments (invoice_id uuid null → invoices on delete set null, client_id → clients cascade, amount numeric, received_on date, reference text, statement_id uuid null → bank_statements on delete set null)`; **admins only**.
  `expenses (date date, vendor, category text, amount numeric, gst numeric, client_id uuid null → clients on delete set null, receipt_path text, notes text, created_by uuid default auth.uid(), position int)`; **admins only**.
  `subscriptions (name, vendor, category text, amount numeric, cycle check in ('monthly','annually'), renews_on date null, active bool, notes text, position int)`; **admins only**.
  `time_entries (user_id → profiles cascade, day date, start_time time, minutes int, category text, note text, source text check in ('manual','suggested'), position int)`; all ops own rows; admins select all.
- RPCs (security definer, `set search_path = public`, granted to `authenticated`):
  - `ensure_todos(p_day date) returns int`: for the caller's active routines whose `weekdays` contain `isodow(p_day)` and that haven't run for the caller that day (`routine_runs`, so a deleted or moved to-do doesn't come back), record the run and insert a `routine` to-do (title/category/minutes/start from the routine) `on conflict do nothing`. If the caller is an admin, `p_day` is a Monday and no `bank_statements.week_start = p_day` exists, insert automation to-do *Upload this week's bank screenshot* (`ref 'bank:<p_day>'`, category `Admin`). Returns rows inserted (since 0017 also moved: undone automation to-dos from earlier days move to `p_day`, §27).
  - `generate_due_invoices() returns int` (admins only, raises otherwise): locks `invoices`; for each active plan with `next_date <= team_today()` and no more than two years behind (further back is a mistyped date, left alone), repeatedly create an invoice (status `Awaiting approval`, number = org prefix + next number for that prefix, min 1001, one line `description`, qty `'1'`, rate = amount as text, `plan_id`) for each period not already in `billed_periods`, and advance `next_date` by 1/3/12 months on the plan's billing day (`anchor_day`, else `next_date`'s; the month's last day when shorter) until it is in the future.
  - `team_today()`: the team's calendar day for the automations; sessions run in UTC. `Australia/Perth` in 0002,
    `Australia/Sydney` since 0003 (§8).
- Trigger `contact_pipeline` (after insert or update of `status` on `contacts`, security definer): when status becomes
  `Replied` or `Meeting booked`: if no deal has `contact_id = new.id`, insert one (`name` = org if set else name,
  stage `Opportunities` for Replied / `First meetings` for Meeting booked, `owner_id` = contact owner or `auth.uid()`,
  `priority 'P2'`, `next_step` 'Reply to <name>' / 'Prepare meeting with <name>', position at the end);
  if one exists and the new status is `Meeting booked` while the deal is in `Opportunities` (or, since 0008, `Contacted`:
  §14), move it to `First meetings`.
  Then insert an automation to-do for that owner for `team_today()` (`user_today(owner)` since 0003) (`ref 'contact:<id>'`, category `Outreach`,
  title 'Follow up: <name> replied' / 'Prepare: meeting with <name>') `on conflict do nothing`.
- Storage: private bucket `finance` (`insert into storage.buckets … on conflict do nothing`); `storage.objects`
  policies for `bucket_id = 'finance'`: select/insert/update/delete only `is_admin()`. Paths: `statements/<uuid>-<file>`,
  `receipts/<uuid>-<file>`. Guard the storage section so it is skipped when the `storage` schema doesn't exist
  (PGlite tests stub it instead).
- Realtime publication: add every new synced table. Seed: none beyond the board merge.

## 4. Sync mapping (`src/data/backend/schema.js`)
Add tables to `TABLES` in FK-safe order and to `flatten`/`assemble` with the same rules as phase 1:
`module_access` (key `user_id:module`, onConflict `user_id,module`), `routines`, `todos`, `billing_plans`,
`client_usage`, `bank_statements`, `payments`, `expenses`, `subscriptions`, `time_entries`, plus the new columns
(`contacts.owner_id`, `deals.contact_id`, `invoices.plan_id/sent_at/paid_on`). `time` columns ⇄ `'HH:MM'` / `''`.
The round-trip property must hold for every table. Rows the user can't read simply never arrive.

## 5. Store actions (`src/data/store.jsx`) — both modes unless noted
- Access: `setModuleAccess(userId, module, level)` (superadmin only; `level === default` deletes the override).
  `updateProfile` keeps working; role/active only for superadmin.
- Boards: `updateItem` accepts `values.people` (and `values.owner`: one owner, §17); `addUpdate` used to add every
  `@Name` mentioned to the item's `people` (since §17 it doesn't: the mention shows in My Work → Mentions).
  `addItem(boardId, groupId, name)` defaults `people: [me]`. Board actions take a board id since 0006 (§11; was the
  module key).
- My Work: `addTodo({ assignee, title, day, start, minutes, category, notes })` (staff: own only),
  `updateTodo(id, patch)`, `toggleTodo(id)` (sets `doneAt`), `deleteTodo(id)`, `moveTodo(id, day)`;
  `addRoutine`, `updateRoutine`, `deleteRoutine` (admins); `ensureTodos(day)` → live: `rpc('ensure_todos')`;
  demo: same rules in JS (`src/lib/automations.js` → `ensureTodosLocal(state, day)`).
- Outreach: `updateContact(id, patch)`; demo mode applies `contactPipelineLocal` (same rules as the trigger) from
  `src/lib/automations.js`; live mode relies on the trigger (never create the deal client-side in live). 0007 adds
  the mailbox, sheet, note and sync actions (§12).
- Clients: `addPlan(clientId, plan)`, `updatePlan`, `deletePlan`; `generateDueInvoices()` → live `rpc`, demo
  `generateDueInvoicesLocal`; `approveInvoice(clientId, invId)` → status `Approved`, issued today, due = today + terms,
  then if Gmail is connected `sendInvoice` (stub returns `{ sent: false }` today) → `Sent` + `sentAt`;
  `markInvoiceSent(clientId, invId)`; `recordPayment({ invoiceId, clientId, amount, receivedOn, reference, statementId })`
  → when payments for the invoice reach its total (inc GST) the invoice becomes `Paid` with `paidOn`;
  `upsertUsage(clientId, month, patch)`.
- Money: `addBankStatement({ weekStart, file, note })`, `addExpense(expense, file?)`, `updateExpense`, `deleteExpense`,
  `addSubscription`, `updateSubscription`, `deleteSubscription`, `fileUrl(path) → Promise<string>`.
  Files: live → `supabase.storage.from('finance').upload(path, file)` and `createSignedUrl(path, 300)`;
  demo → data URL kept in memory only (not persisted; warn above 2 MB).
- Timesheet: `saveTimesheet(day, blocks)` replaces the caller's entries for that day.
- Every action refuses (returns `false`) when `useAccess` rules say the user can't do it.

## 6. Screens
- **Sidebar**: nav = My Work, Projects, Marketing, Outreach (if visible), Pipeline (if visible), Clients (if visible),
  Settings (admins). `#/admin` redirects to Projects. Role chip shows SuperAdmin / Admin / Staff. Since 0006 Projects
  and Marketing, and since 0007 Outreach and Clients (after their own page, §13), list their boards as sub-menus
  (§11).
- **My Work** (`src/pages/MyWork.jsx` + `src/components/work/*`): day navigator (‹ Today ›); admins get a person
  picker (default me). Sections: *Carried over* (undone to-dos before today; gone from the Dashboard since §27), *Today* (to-dos sorted by start time
  then position: checkbox, title, category pill, minutes, source icon for routine/automation, delete), inline add
  (title, category, minutes, optional time; admins can add for the selected person), *On boards* (items on any board
  you can see whose `people` include the person and aren't done; *Priorities* since §17), *Mentions* (existing).
  KPI row: to-dos today, done,
  carried over, mentions. Calls `ensureTodos(today)` once per day per signed-in user.
- **Projects / Marketing** boards: people column = multi-avatar picker (`PeoplePicker` in `src/components/ui`; one
  Owner, `OwnerPicker`, since §17); read-only at `view` (per board since 0006, §11).
- **Outreach**: contact status select (New → Meeting booked …) and owner; read-only at `view`. Since 0007 the page is
  the agent's dashboard, with this contact list kept as its **Contacts** view (§12).
- **Pipeline**: read-only for `view` (no drag, no stage select, no Edit, no New deal, no Make client); deal card shows a
  small link icon when it came from a contact. Since 0008 the columns are Opportunities → Contacted → First meetings →
  Demos, each card has **Edit**, and Make client is on Demos (§14).
- **Clients**: top-level tabs **Clients · Invoices · Money in · Expenses · Usage** (Money in and Expenses admins only;
  Usage shows client usage to all who can view clients and *Software costs* to admins only).
  Invoices tab: all invoices across clients, *Awaiting approval* first, **Approve** / **Mark as sent** / **Print / PDF**
  (admins), filters by status; admins auto-run `generateDueInvoices()` on open (once per session) and have a button.
  Client drawer gains a **Billing** tab (plans) and **Usage** tab (monthly rows).
  Money in: weekly screenshots (upload image/PDF, list with view link), unpaid invoices with **Mark paid** form.
  Expenses: table + add form (date, vendor, category, amount inc GST, GST auto = amount/11 editable, client, receipt).
  Software costs: list + monthly total (annual ÷ 12).
- **Timesheet** (`src/components/timesheet/*`, `src/lib/timesheet.js`): `TimesheetPrompt` mounted in `App.jsx`
  shows for **staff** on weekdays at/after 16:30 local time when they have no entries today (snooze until tomorrow
  stored per user in localStorage — the one allowed exception, via a tiny helper in `src/lib/timesheet.js`).
  Modal: 8 hourly blocks 09:00–17:00, each with category select + note, pre-filled by
  `suggestBlocks({ todosDone, emailsSent, itemsTouched, messagesSent }, { start: '09:00', end: '17:00' })`
  (minutes per category from completed to-dos (their `minutes`), 10 min per email sent → Email marketing,
  board items edited → their module's category (Projects, Marketing, Outreach, Clients); scaled to whole hours by
  largest remainder, ordered by first activity,
  remaining hours `Other`). Save → `saveTimesheet`. My Work has a **Log time** button for anyone, any day.
  Settings gains a **Timesheets** tab (admins): week view, hours per person per category.
- **Settings → Team** (superadmin): role select (SuperAdmin/Admin/Staff), active toggle, and an access grid per staff
  member (module × none/view/edit). Admins see it read-only. **Settings → Routines** (admins): daily routines per
  person (title, category, minutes, weekdays, time, active).

## 7. Tests
- `scripts/test-db.mjs`: run `0001` then `0002` and check: role migration; staff can't see outreach until granted;
  pipeline view-only for staff; admin-only finance tables; staff can't approve/mark paid; `contact_pipeline` creates
  and advances deals and the follow-up to-do once; `ensure_todos` idempotent; `generate_due_invoices` catches up and
  numbers sequentially; todos/time_entries privacy; superadmin-only access/role changes; last superadmin protected;
  board merge and `owner`→`people`.
- `scripts/test-sync.mjs`: round trip for every new table; access helpers; `suggestBlocks`; demo automations.

## 8. 0003: time zones and Projects view-only

`supabase/migrations/0003_timezones_projects_view.sql` runs once on top of `0002` (one transaction, safe to re-run).

- **Owner's decisions**: the team's main time zone is **Sydney** (David); Josh works from Georgia
  (`Asia/Tbilisi`) and the ops staff member from the Philippines (`Asia/Manila`). Staff **view** Projects but
  don't change it. Invoices are unchanged.
- **Business dates** (invoice generation, plan due dates) use `team_today()` = Sydney's date.
  **Personal dates** use the person's own zone: `user_today(uid)` (from `profiles.timezone`, Sydney when unknown;
  internal, not granted to `authenticated`) dates `contact_pipeline`'s follow-up to-do; My Work, `ensure_todos`
  and the 16:30 timesheet prompt already use the browser's own day.
- `profiles.timezone text not null default 'Australia/Sydney'`; trigger `check_profile_timezone` refuses a name
  missing from `pg_timezone_names` (errcode 22023). Live mode sets your own from the browser once per sign-in
  (`LiveProvider` in `src/data/store.jsx`); everyone may update their own row (0001's policy), so nothing else changes.
  State: `users[].timezone` (IANA name; the demo seed gives David Sydney, Josh Tbilisi, Hello Manila).
- `module_level()`: staff default for `projects` is `view`; `module_access` overrides still win, so the
  SuperAdmin can give one person edit in **Settings → Team**. `STAFF_DEFAULTS` in `src/lib/access.js` matches
  (`scripts/test-sync.mjs` compares it with the newest migration that defines `module_level`).
- **Screens**: Settings → Team shows each person's city and local time; the admin person picker in My Work shows
  the selected person's local time.
- **Tests**: `scripts/test-db.mjs` applies 0003 after the 0002 checks and checks the default, the per-person and
  Sydney dates, the follow-up's date, the time-zone guard and that staff can read but not write Projects.

## 9. 0004: client contacts, contracts, credits and Google (invoice email, contract Docs)

`supabase/migrations/0004_clients_google.sql` runs once on top of `0003` (one transaction, safe to re-run), before the
app version that uses it.

- **Owner's decisions**: whoever approves sends **from their own Google account** (each admin connects their own in
  Settings → Business); each client has its **own platform address**; credits come from each platform's **CSV
  export** and are for reporting only (billing stays subscription plans); contracts are copies of the **Google Doc
  template** saved in **one Drive folder**, signed with Google Workspace **eSignature**, which has no API: the admin
  requests signatures in Google Docs and Cortex tracks Draft → Sent for signature → Signed / Cancelled.
- **Tables**: `client_contacts (client_id → clients cascade, position, name, role, email, phone, billing)` and
  `client_contracts (client_id → clients cascade, position (from the end, newest on top), status check, title, doc_id,
  doc_url, start_date, end_date, annual_fee, payment_terms, user_limit, platform, customisations, mobile_app,
  governing_law, created_by, sent_by, sent_at, signed_at)`: touch, realtime; contacts use the module `clients`
  policies, contracts are read with clients view and written by admins only (`is_admin()`, as in the store). Each
  client's `key_contact` / `email` moved into its first, billing contact; re-running adds a key contact an old tab
  changed after the client's existing contacts (not billing), never one it already has (same email, else same name).
  The old columns stay, blank and no longer synced. New columns: `clients.platform_url`, `client_usage.credits`,
  `invoices.sent_to`, `org_settings.contract_template / contract_folder` (Drive links).
- **Automations**: `ensure_todos` adds **Approve invoices** (admins, ref `approve:<day>`, category Clients) while any
  invoice is *Awaiting approval* (one undone reminder per admin at a time: an undone one carries over; since §27 it moves on to the day), and admins' first My Work load each day raises due invoices first
  (`generate_due_invoices`), so recurring billing needs no cron. Trigger `client_contract_todo` (after insert on
  `clients`): a new **Onboarding** client gives its owner if they're an admin, else the admin who added it,
  **Prepare contract: <name>** on their own day (ref `contract:<id>`). Approving the last waiting invoice ticks the
  approve to-dos; creating a contract ticks the client's contract to-do. Demo copies: `ensureTodosLocal`,
  `clientCreatedLocal` (`src/lib/automations.js`).
- **Google accounts**: `private.google_accounts (user_id pk → profiles cascade, email, refresh_token, scopes)` in a
  schema the Data API doesn't expose, RLS on, no policies, not published. RPCs: `google_me()` (staff: the caller's
  uid, name, email, admin flag, connected Google email and time; never the token), `google_disconnect()` (own row),
  `google_save()` / `google_token()` (service_role only).
- **Edge Function** `supabase/functions/google/index.ts` (one pasteable file, JWT verification off, checks callers
  itself through `google_me()` with the caller's JWT; admins only): `connect` (Google consent URL for the caller's
  own account: scopes `gmail.send` and `drive`, offline access, an HMAC-signed state), `callback` (code exchange; the
  Google account must be the caller's own Cortex email; token saved with the secret key; back to Settings),
  `send` (email from the caller's Gmail, optional PDF attachment), `contract` (Drive copy of the template into the
  folder, a .docx converted to a Google Doc, `{{Placeholder}}` replaceAllText). It never writes Cortex rows: the
  store records Sent / sentTo / contracts through normal sync.
- **App**: state `clients[].platformUrl`, `contacts[]`, `contracts[]`, `usage[].credits`, `invoices[].sentTo`,
  `org.contractTemplate / contractFolder`; the context's `google` value (`{ ready, demo, connected, email }` from
  `google_me()`, not synced). The tax invoice (print and PDF) comes from one model (`src/lib/taxInvoice.js`, with
  **Attn:** the billing contacts); the emailed PDF is built in the browser with pdf-lib (`src/lib/invoicePdf.js`,
  loaded on demand). Contract Key Details defaults and placeholders: `src/lib/contract.js`. Usage export parsing:
  `src/lib/usageImport.js` (credits summed per month, snapshots take the month's maximum; re-importing replaces).
  Invoice and contract dates use Sydney's business day.
- **Screens**: client Overview (Platform link, Contacts with a Billing switch), new **Contract** tab, Billing shows who
  invoices go to, Usage credits and **Import usage**, invoice **Approve** → send dialog (or Approve only), **Send** /
  **Resend**, **Download PDF**, *Sent to …*; Settings → Business: **Google account** (connect, test, disconnect) and
  **Contracts** (template and folder links).
- **Tests**: `scripts/test-db.mjs` phase 4 (move of the legacy contacts, RLS / realtime, module access, the two
  to-dos, Google RPC privileges; the sync write check now runs after the newest migration); `scripts/test-sync.mjs`
  (mapping, diffs, demo automations, migrate, usage import, importer); `scripts/test-invoice.mjs` (model, PDF,
  contract helpers, integration seam); `scripts/test-google.mjs` (the Edge Function with fetch mocked).

## 10. 0005: each person's Tools in My Work

`supabase/migrations/0005_work_tools.sql` runs once on top of `0004` (one transaction, safe to re-run), before the app
version that uses it.

- **Owner's decision**: each person has their own list of the tools they use (Gmail, Apollo, Claude, …), so a new
  starter opens My Work and finds their links and how to sign in. **No passwords** are stored: a tool has a name, a
  link, the username / login email and a short sign-in note (Google sign-in, an invite, the team password manager).
- **Table** `work_tools (user_id → profiles cascade, position (within the person's list), name, url, username, how,
  notes, created_by)`: RLS like `todos` (your own, or anyone's for admins), touch, realtime; trigger
  `protect_work_tool` pins `created_by` to whoever added it.
- **App**: state `tools: [{ id, user, name, url, username, how, notes, createdBy }]` (by person, then order); store
  `addTool(userId, fields)`, `updateTool`, `removeTool`, `moveTool(id, ±1)` (own or admin). **My Work → Tools** (right
  column) shows the person being viewed: letter tile, link (through `safeUrl`, so only http(s) links), username with
  copy, sign-in note; admins pick anyone in the person switcher and set up their list, starting from presets
  (`src/lib/tools.js`). The demo seed gives Hello Gmail, Google Drive, Apollo and Claude.
- **Tests**: `scripts/test-db.mjs` phase 5 (own / admin access, `created_by` pinned, inactive and anon see nothing,
  realtime); `scripts/test-sync.mjs` (mapping, per-person positions, diff, seed, migrate).

## 11. 0006: boards under Projects and Marketing

`supabase/migrations/0006_boards.sql` runs on top of `0005` (safe to re-run; it does not rely on running as one
transaction, since the SQL editor may run statements one by one and carry on after an error, as its first live run
did), before the app
version that uses it.

- **Owner's decisions**: Projects and Marketing get sub-menus in the sidebar. Marketing: Daily Automation, Posting
  schedule, Campaigns, Events. Projects: first each person's own page (*David’s Projects*), then the team boards
  (Landing Page, Tender Portal, …; team boards first since §17). The SuperAdmin sees everyone's page, an admin their own and staff's, staff only
  their own. Boards, groups, tasks, subtasks and updates can be renamed or edited and deleted by whoever may edit them.
  Staff edit the team Projects boards too (0003 had made Projects view-only for staff; 0006 redefines `module_level()`
  with the Projects default back to `edit`, and `STAFF_DEFAULTS` to match; per-person overrides still win). Tasks
  move between team boards, never onto, off or between personal pages (see *Moving a task*).
- **Table** `boards (module check in ('projects','marketing'); 0007 adds 'outreach','clients' (§13), name, owner_id uuid null → profiles cascade, position)`:
  touch, realtime. A **team board** has no owner. A **personal board** has `owner_id` set, one per person (unique
  index), Projects only (check), and a blank name (the app shows *<first name>’s Projects*, `boardTitle()`).
  `board_groups.board_id` and `items.board_id` (not null) say which board a group or task is on; `board_key` stays the
  module. Foreign keys `board_groups (board_id, board_key)` → `boards (id, module)` and `items (group_id, board_id)` →
  `board_groups (id, board_id)`, on update and delete cascade: a group is on a board of its own module, a task on its
  group's board, and deleting a board deletes its groups, tasks, subtasks and updates.
- **Starting boards**: Projects → Landing Page, Tender Portal, General; Marketing → Daily Automation, Posting schedule,
  Campaigns, Events (only for a module with no team boards yet, and only until a run has completed, so a re-run keeps
  admins' changes). The existing
  Projects groups go on **General** and the Marketing ones on **Posting schedule**, with their tasks. A board without
  groups gets one (Projects *Active*, Marketing *To do*), likewise only until a run has completed: the last statement
  labels `public.boards` *Cortex 0006 complete* once every group and task is on a board and every board has a group,
  and the seeding statements check for that label. A run that stopped part-way (the first live run, whose seeding
  failed, left every group and task unlinked and hidden) is finished by running the file again. `same_audience` lets
  that backfill place a row that has no board yet. Every profile gets its personal board, and trigger
  `add_personal_board` (after insert on `profiles`) gives each new person one with an *Active* group. The names are
  `STARTING_BOARDS` / `EXISTING_BOARD` / `FIRST_GROUP` in `src/lib/boards.js`.
- **Access**: `board_level(board)` → `'none' | 'view' | 'edit'`, with `can_view_board()` / `can_edit_board()`; JS
  `boardLevel` / `canViewBoard` / `canEditBoard` in `src/lib/access.js`, same rules. A team board has its module's
  level. A personal board is `edit` for whoever may open it (`sees_person(owner)`, JS `seesPerson`: yourself, staff's
  for an admin, everyone's for the SuperAdmin) while they can view Projects at all, else `none`.

  | board | SuperAdmin | Admin | Staff |
  |---|---|---|---|
  | team boards | edit | edit | the module's level (default edit for Projects and Marketing) |
  | your own page | edit | edit | edit |
  | a staff member's page | edit | edit | none |
  | an admin's or SuperAdmin's page | edit | none | none |

- **Who changes what** (RLS ⇄ store; each store action returns `false` and changes nothing when refused):
  - **Team boards**: only admins add, rename, reorder (within the module) and delete them (`boards` insert / update /
    delete need `owner_id is null and is_admin()`). `boards` select: `can_view(module)`, and for a personal board also
    `sees_person(owner_id)`.
  - **Personal pages**: their `boards` row is never written by the app (no policy allows it), so they can't be
    renamed or deleted; they come and go with their person's profile (`add_personal_board`, on delete cascade).
  - **Groups and tasks** (`board_groups`, `items`): read with `can_view_board(board_id)`, written with
    `can_edit_board(board_id)`: add, rename, reorder and delete groups (with their tasks); add, edit and delete tasks.
    **Subtasks** (add, rename, tick, delete) and **updates** follow their task's board through `item_board_id(item_id)`
    (0002's `item_board()` is no longer used). The write checks (`with check`) use `can_write_board()` /
    `can_write_item()`, which also pass when the board or task no longer exists: the foreign key then refuses the row
    with 23503, which the sync drops as "deleted elsewhere", instead of an RLS refusal it would retry and report.
  - **Updates**: posted as yourself; edited and deleted by their author or an admin, on a board they can edit. The
    sync saves an edit as an upsert, and Postgres checks the insert policies on an upsert too, so policy
    `admin_resave` (insert, `is_admin() and update_exists(id)`) lets an admin's edit of someone else's update through
    to `author_update`; a new update is always the signed-in user's own.
  - **Moving a task** to another group, on the same board or another **team** board of the same module, needs edit on
    both; it goes to the end of the group (the target board's first group when none is picked), with its subtasks and
    updates. In the database the task's `group_id` and `board_id` change together (the composite foreign key keeps
    them consistent); the update policy checks the old and the new board. Trigger `same_audience` (before update on
    `items` and `board_groups`, after `place_on_board`) refuses a `board_id` change between boards with a different
    owner or module — onto, off or between personal pages, or Projects ⇄ Marketing — with `check_violation`, as `sameAudience()` in
    `src/lib/boards.js` does in the app: a move never changes who can see a task, so everyone's realtime view stays
    right. On a personal page the drawer offers other groups only. Trigger `keep_board_links` keeps what the app never
    changes fixed for signed-in requests: a board's `module`, a subtask's or update's `item_id`, an update's `user_id`.
- **Old app tabs**: trigger `place_on_board` (before insert or update on `board_groups` and `items`) fills a missing
  `board_id`, as an app version from before 0006 writes rows without it: a new group lands on **General** / **Posting
  schedule** (else the module's first team board), a task on its group's board. Reloading the tab ends it. Until
  then an old tab groups rows by module only, so its Projects and Marketing pages also show the new boards' starting
  groups (several *Active* and *To do* groups), and a task added to one of them lands on that board, possibly
  someone's own page. So everyone closes Cortex before 0006 runs, and the new app is deployed straight after
  (`DEPLOY.md`).
- **App**: `state.boards` is an array (`docs/BACKEND.md` §1): Projects, Marketing, then (0007, §13) Outreach and
  Clients; personal boards first (by owner's name), then team boards in order. Sync: `boards` → `board_groups` → `items`; team board positions count
  within their module, personal boards are 0. Pure helpers in `src/lib/boards.js` (`findBoard`, `personalBoard`,
  `teamBoards`, `boardTitle`, `boardHref`, `resolveBoard`, `withItemPlaced`, `sortedItems`). Store actions take a
  **board id** (was the module key):
  `addBoard(module, name) → id` (with one group), `renameBoard`, `moveBoard(id, ±1)`, `removeBoard` (admins, team
  boards); `addItem(boardId, groupId, name) → id`, `updateItem`, `deleteItem`,
  `moveItem(boardId, itemId, { board, group })` (to the end of another group or board),
  `placeItem(boardId, itemId, groupId, beforeId)` (within the board, just before a task; null: the group's end),
  `sortItems(boardId, 'due' | 'priority')`; `addGroup → id`, `renameGroup`, `moveGroup(boardId, groupId, ±1)`,
  `removeGroup`; `addUpdate`, `editUpdate`, `removeUpdate`; `addSubtask`, `toggleSubtask`, `renameSubtask`,
  `removeSubtask`; `importRecords('tasks', records, { board: boardId, groupId, groupName })`. Demo `migrate()`
  converts a saved `{ projects: { groups }, marketing: { groups } }` the way 0006 does and gives every user missing one
  a personal page; the demo seed has David's, Josh's and Hello's pages and the starting team boards.
- **Routes**: `#/projects` opens your own page (else the first team board; since §17 the first team board you can see,
  else your own page), `#/marketing` the first Marketing board;
  `#/projects/<board id>` / `#/marketing/<board id>` a board, and `?item=<id>` opens a task on it (`boardHref()`).
  Old `#/projects?item=<id>` and `#/admin?item=<id>` links open the board that holds the task. A board you can't see
  falls back to the module's default (`resolveBoard()`). The address is then replaced with the board on screen, so
  boards reordered or added elsewhere never swap it under you.
- **Live updates**: an admin's engine reloads when someone else's role changes, because which personal pages an admin
  may read depends on whether their owners are staff.
- **Screens**: the sidebar lists each module's boards under it. Admins add team boards, and rename, move and delete
  them; on any board you can edit, groups, tasks, subtasks and updates (yours, or anyone's for admins) are renamed or
  edited and deleted in place, and a task moves to another group or board from its drawer. In the Table view (desktop)
  a task is dragged by its handle up or down its group or into another group of the board (onto a row: before or after
  it; the column headings: the group's top; the rest of a group, or a collapsed group's heading: its end), placed by
  "before this task" so search and filters don't upset the full order (a drop where the task already sits among the
  rows shown changes nothing). **Sort** in the top bar of the Table view (Due date: the soonest first, no date last,
  then by priority; Priority: Urgent first (§17), then by due date; tasks equal on both keep their order) rewrites every
  group's saved order for everyone, and dragging carries on from there. The Table view shows that saved order; Kanban's
  columns list each group's tasks one group after another. Both need edit on the board; the order syncs
  as `items.position` (no migration). Deleting a board, a group
  or a task asks first; a subtask or an update goes at once. A read-only board shows none of this. My Work → On boards
  (Priorities since §17) lists open tasks from every board you can see, with the board's name.
- **Tests**: `scripts/test-db.mjs` phase 6 (starting boards and where the groups went, personal boards for existing
  and new profiles, who sees and edits which board, team boards admins only, moving a task across boards,
  `place_on_board`, re-run, realtime); `scripts/test-sync.mjs` (mapping and positions, `boardLevel` against the SQL
  rules, store actions refused as in RLS, `migrate`, `resolveBoard`).

## 12. 0007: Outreach — cold email per mailbox, synced with the agent's sheet

`supabase/migrations/0007_outreach.sql` runs on top of `0006` (safe to re-run, also statement by statement as the SQL
editor may run it: no statement relies on another having run in the same transaction or session), before the app
version that uses it. The `google` Edge Function (§9) gains the route `outreach-sync`, so it is redeployed with it
(`DEPLOY.md` section 12).

- **Owner's decisions**: Outreach shows the cold email a separate Claude agent (outside Cortex) sends from three
  outreach mailboxes, one person each (today only David's sends). Each mailbox is its own data set; *All* adds them
  up. The top line is emails sent per day; then sent, replies, reply rate, opens (*Not tracked* for now, see *Opens*),
  bounces and meetings, and notes for what the team knows (the outreach strategy that works). Everything also stays in
  the agent's Google Sheet for hard reference, where Cortex keeps a **Summary** and a **Notes** tab and a tab per mailbox
  (David, Josh, Sarah: that mailbox's rows). The agents keep writing one shared tab, so they dedupe prospects across
  mailboxes. Cortex never sends outreach email and never changes the agent's rows.
- **Data flow**:
  1. The agent keeps its own sheet (*Email Outbound Tracker*): **one tab** shared by every mailbox (so the agent's
     checks dedupe prospects across mailboxes), one row per prospect, headers in row 1: `date_logged, vertical,
     organisation, domain, location, kdm_name, kdm_role, kdm_email, apollo_email_status, gmail_check,
     apollo_history_check, tracker_check, eligible, tier, signal, research_hook, subject, variant, email_id,
     draft_status, gmail_draft_id, sent_date, sent_message_id, thread_id, sequence_status, followup_stage,
     next_followup_date, ooo_until, bounced, suppress_until, reply_status, reply_date, reply_summary, note,
     meeting_booked_date`, plus **`sender`** (added for Cortex: the address the row's mailbox sends from, filled on
     every row). Dates are `YYYY-MM-DD`, `bounced` is `yes` or blank, `draft_status` is `sent`, `draft-saved`,
     `draft-lost` or `skipped-…` (colleague, unverified, held, crisis, warm), message and thread ids are Gmail's.
  2. Someone who can view Outreach opens it, or clicks **Sync now**: `actions.syncOutreach()` → the store's `invoke()`
     → `google/outreach-sync`. The function checks the caller with their own JWT (`outreach_access()`: view is
     enough), reads `outreach_settings` with the secret key, and reads the sheet **as the admin who set its link**
     (`sheet_by`: their token from `private.google_accounts` through `google_token()`, only while they are an active
     admin; otherwise the sync stops and asks another admin to click **Use my Google**), with the Sheets API (the
     `drive` scope of §9 covers it). It reads exactly the tab the link opens (`#gid=…`, `sheetFromUrl()`; Settings
     only takes a link with one), never a guess, so it can never mistake the agent's tab for one of its own: a link
     with no tab, a tab that's gone, or Summary / Notes is refused (saved as `sync_error`), with nothing written.
  3. Each sheet row becomes an `outreach_emails` row, upserted with the secret key in batches. Headers are matched by
     name in any case, so column order doesn't matter:

     | sheet | `outreach_emails` |
     |---|---|
     | `date_logged`, `vertical`, `organisation`, `domain`, `location`, `tier`, `signal`, `subject`, `variant`, `thread_id`, `sequence_status`, `followup_stage`, `reply_status`, `reply_summary`, `note` | same name |
     | `sender` (else `mailbox`, `from` or `sent_from`: the first with a value; `Name <address>` works) | `sender` (lower case) |
     | `kdm_name`, `kdm_role`, `kdm_email` | `contact_name`, `contact_role`, `contact_email` |
     | `draft_status` | `status` |
     | `sent_date`, `sent_message_id` | `sent_on`, `message_id` |
     | `next_followup_date`, `reply_date`, `meeting_booked_date` | `next_followup`, `reply_on`, `meeting_on` |
     | `bounced` (`yes`, `y`, `true`, `1`) | `bounced` (true) |
     | the whole row's non-blank cells (also the agent's checks, `research_hook`, `ooo_until`, `suppress_until`, …) | `raw` |

     Dates are read as `YYYY-MM-DD` (or `D/M/YYYY`); anything else is blank. The sheet has a row per **contact**: an
     email to two people at one organisation is two rows with the same `email_id` and `sent_message_id`. So
     `row_key` (lower case) is the contact and the day it was logged, `kdm_email|date_logged`, else
     `organisation|kdm_name|date_logged`, which stays the same as the row moves from logged to drafted to sent (the
     ids only appear along the way); a row with neither is skipped, and of two rows with the same key the later one
     wins. `mailbox_id` is the mailbox whose `addresses` include `sender` (`mailboxFor()`), else null: **Unassigned**.
     Every sync works it out again, so adding an address to a mailbox moves its rows at the next sync. A row this sync
     didn't write (gone from the sheet) keeps its data, with `in_sheet` false. A tab whose row 1 has none of these
     headers is refused.
  4. It writes its tabs back into the same spreadsheet, found by name (any case) and added when missing, each cleared
     and rewritten as plain values: **Summary** (`Date, Mailbox, Sent, Replies, Reply rate, Bounces, Meetings`, one row
     per day and mailbox, newest day first, by the rules under *Numbers*; then the all-time totals per mailbox and for
     all), **Notes** (`Created, Mailbox, Pinned, Author, Note`, times in Sydney; pinned first, then newest) and **one tab
     per mailbox**, titled with its name, in mailbox order: the agent's header row, then the rows Cortex saved for that
     mailbox (one per `row_key`), in the agent's order and exactly as the agent wrote them (a mailbox with none: the
     header only; Unassigned rows are in no mailbox tab). New tabs are made big enough, and a tab too small for what it
     holds is grown (never shrunk): the values API doesn't grow a grid. It never writes the agent's tab, and never
     deletes a tab: a
     mailbox named like the agent's tab, Summary or Notes, or like an earlier mailbox, gets no tab (listed in
     `sync_stats.noTab`; the app refuses such names anyway), and a renamed or removed mailbox's old tab stays until
     someone deletes it.
  5. It records `synced_at`, `sync_error` (cleared when it works) and `sync_stats` (`{ rows, contacts, sent, replies,
     bounced, meetings, unassigned, duplicates, skipped, missing, tab, tabs, noTab }`, all time; `tab` = the agent's tab,
     `tabs` = the mailbox tabs written, `noTab` = `[{ mailbox, why }]`; `contacts` = rows with a sent date,
     the rest counted as under *Numbers*) in `outreach_settings` and returns `{ ok, stats }`. A failure once a link and
     its admin are set (the link not to a tab, that admin no longer an active admin, their Google not connected or
     without access to the sheet, the Sheets API off, …) is saved as `sync_error`, which Outreach shows to everyone; the
     messages name the admin whose Google account is used. No link, or no admin for it, is only returned to the caller
     (Outreach then says so). Results and errors are saved only while the link and its admin are still the ones the
     sync read and no newer sync has saved its own, so a sync finishing or failing late never overwrites a newer
     sync's results, a new link's, or a takeover (Use my Google).
  6. There is no lock: two syncs can overlap (two people open Outreach at once). Each stamps the rows it writes, and
     the rows it flags as gone, with its start time, and 0007's `keep_newer_sync` trigger skips an older sync's update
     of a row a newer sync (one that started later) has stamped: an older sync landing late neither overwrites the
     newer one's rows nor brings back a row it flagged. (A row new to the database that the older sync adds after the
     newer one's flagging stays until the next sync.) If both add Cortex's tabs, the second finds them again and
     carries on.
- **When the sheet is read**: when someone opens Outreach and the last sync is more than 10 minutes old, and on **Sync
  now**. There is no cron: when nobody is looking nothing needs to be fresh, and the sheet stays the record in between
  (its Summary, Notes and mailbox tabs are as of the last sync).
- **Numbers** (one rule set: SQL `outreach_daily()` / `outreach_breakdown()` ⇄ JS `outreachDaily()` /
  `outreachBreakdown()` / `outreachTotals()` in `src/lib/outreach.js`, and the Summary tab's `summaryValues()` in the
  function; change them together). They count **emails, not people**: rows are grouped by their Gmail message
  (`message_id`, else the row's `row_key`; `emailKey()`) and mailbox, so an email to two contacts counts once. An
  email counts as **sent** on its first `sent_on`, and as a **bounce** on that same day if any of its addresses
  bounced; as a **reply** on its first `reply_on` among rows with a `reply_status`; and as a **meeting** on its first
  `meeting_on`. Rows no longer in the sheet (`in_sheet` false) count nowhere, so the numbers match the sheet's.
  Reply rate = replies ÷ sent in the period (a reply in the period may answer an email sent before it). The
  **breakdown** counts contacts logged in the period (`date_logged`, one per row) by status (sent, draft-saved,
  skipped-…) and the emails first replied to in the period by the kind of that first reply (negative, referral, …;
  on a same-day tie, the first alphabetically). The emails list shows a row per contact. Days are the sheet's dates
  as the agent wrote them; a period ends on the browser's today (`periodRange()`).
- **Tables** (`id uuid`, touch, RLS on):
  - `outreach_mailboxes (name, addresses text[] (every address it sends as, lower case: an old and a new domain are
    one mailbox), owner_id uuid null → profiles on delete set null (its person may have no Cortex account), active,
    position)`: realtime.
  - `outreach_emails (row_key text unique, mailbox_id uuid null → outreach_mailboxes on delete set null (null =
    Unassigned), sender, date_logged, vertical, organisation, domain, location, contact_name, contact_role,
    contact_email, tier, signal, subject, variant, status, sent_on, message_id, thread_id, sequence_status,
    followup_stage int, next_followup, bounced bool, reply_status, reply_on, reply_summary, note, meeting_on, in_sheet
    bool, raw jsonb, synced_at)`, indexed on `sent_on`, `reply_on`, `date_logged` and `mailbox_id`. **Server-written**:
    `authenticated` has select only, it is not in realtime and not synced.
  - `outreach_notes (mailbox_id uuid null → outreach_mailboxes cascade (null = all mailboxes), pinned, body,
    author_id → profiles on delete set null, created_at)`: realtime.
  - `outreach_settings`: one row (`id = 1`, seeded): `sheet_url`, `sheet_by → profiles on delete set null` (the admin
    who set the link), `synced_at`, `sync_error`, `sync_stats jsonb`: realtime.
- **Triggers**: `protect_outreach_note` pins a note's `author_id` and `created_at` to whoever wrote it, when.
  `protect_outreach_settings`: a signed-in request changes only `sheet_url`, and `sheet_by` becomes whoever saves it,
  the same link included (the sync then reads the sheet with that admin's Google account: **Use my Google** in
  Settings → Outreach saves the same link again); a save clears `sync_error`, and a new link also clears `synced_at`
  and `sync_stats` (not synced yet, so opening Outreach syncs it); otherwise `synced_at`, `sync_error` and
  `sync_stats` are the function's (the secret key has no `auth.uid()`). `keep_newer_sync` on `outreach_emails` skips
  an update whose `synced_at` is older than the row's (two syncs at once, above). `touch()` on all four.
- **RPCs** (granted to `authenticated` only): `outreach_daily(p_from, p_to)` → `(day, mailbox_id, sent, replies,
  bounces, meetings)` and `outreach_breakdown(p_from, p_to)` → `(mailbox_id, kind 'status' | 'reply', value, n)`, both
  `security invoker`, so RLS applies (no rows without Outreach); `outreach_access()` → `{ view, edit, admin }`
  (`security definer`), which the function asks with the caller's JWT before it syncs for them.
- **Who sees and writes what** (RLS ⇄ store; each refused action returns `false` and changes nothing):

  | | read | write |
  |---|---|---|
  | mailboxes | Outreach view | admins (**Settings → Outreach**) |
  | emails | Outreach view | nobody in the app: the sync, with the secret key (which bypasses RLS) |
  | notes | Outreach view | Outreach edit, as yourself; changed or removed by their author or an admin |
  | settings | Outreach view | admins, the sheet's link only |
  | **Sync now** | | Outreach view (the function checks `outreach_access()`) |

  `outreach` has been a module key since 0002, and staff still default to `none` (§1).
- **App**:
  - State (both modes, synced, realtime in live mode): `mailboxes`, `outreachNotes`, `outreachSheet` (§2). The sync
    mapping (`src/data/backend/schema.js`) has `outreach_settings` (only `sheet_url`, updated in place, and only sent
    when state holds it), `outreach_mailboxes` and `outreach_notes`.
  - **The emails are not in synced state**: they only grow (the agent logs dozens of prospects a day per mailbox),
    `loadAll()` would select every one on each load and resync, every sync's upserts would stream to every open tab,
    and nobody edits them in the app. The page needs totals and one page of the list at a time, so it asks for those.
    Demo mode keeps them in `state.outreachEmails`.
  - Read API `useStore().outreach` (both modes; every call resolves, never throws, to `{ ok, … }` or
    `{ ok: false, error }`): `live` (bool); `daily(from, to)` → `{ rows: [{ day, mailbox, sent, replies, bounces,
    meetings }] }`; `breakdown(from, to)` → `{ rows: [{ mailbox, kind, value, n }] }`; `emails({ mailbox /* null =
    all, '' = Unassigned */, from, to, search, only /* 'sent' | 'replies' | 'logged' */, limit, offset })` →
    `{ rows, more }` (newest first; `search` matches organisation, contact, role, email, subject and sender);
    `status()` → `{ sheetUrl, sheetBy, syncedAt, error, stats }`; `sync()` (as `syncOutreach`). Live: the two RPCs and paged
    selects on `outreach_emails` / `outreach_settings`; demo: the same helpers over `state.outreachEmails`, and
    `sync()` refuses (*Syncing the sheet works in live mode only.*). An email in the app: `emailFromRow()` →
    `{ id, mailbox ('' = Unassigned), sender, dateLogged, vertical, organisation, domain, location, contactName,
    contactRole, contactEmail, tier, signal, subject, variant, status, sentOn, messageId, threadId, sequenceStatus,
    followupStage, nextFollowup, bounced, replyStatus, replyOn, replySummary, note, meetingOn, inSheet }`.
  - Store actions: `addMailbox({ name, addresses, owner }) → id`, `updateMailbox(id, patch)`, `removeMailbox(id)`
    (with its notes; its emails become Unassigned), `moveMailbox(id, ±1)`, `setOutreachSheet(url)`,
    `takeOutreachSheet()` → `{ ok } | { ok: false, error }` (Use my Google; live mode) (admins);
    `addOutreachNote({ body, mailbox, pinned }) → id`, `updateOutreachNote(id, { body, pinned, mailbox })`,
    `removeOutreachNote(id)` (Outreach edit; author or admin to change or remove); `syncOutreach()` → `{ ok, stats }`
    or `{ ok: false, error }` (pending edits, such as a sheet link just saved, go first). Pure helpers in `src/lib/outreach.js` (also `parseAddresses`, `mailboxFor`,
    `gmailThreadUrl`, `sheetFromUrl`, `periodRange`, `daysBetween`, `filterEmails`).
  - Demo seed: mailboxes David, Josh and Sarah (`david@` / `josh@` / `sarah@example.com`; Sarah has no Cortex user),
    about 240 contact rows over the last 12 working days (some emails to two contacts; a contact at most once a day)
    and two notes (one pinned); `migrate()` adds them to older saved demo data.
- **Screens**: **Outreach** has two views, **Emails** and **Contacts**. Emails: a mailbox picker (All, each active
  mailbox, and Unassigned when there are such rows in the period), a period (7, 30 or 90 days) and the last sync with
  **Sync now** (`src/components/outreach/SyncStatus.jsx`, which also syncs on open); then Sent, Sent today, Replies,
  Reply rate, Bounces, Meetings and Opens (*Not tracked*); the emails sent per day (stacked by mailbox); with All, a
  card per mailbox (sent, replies, reply rate, last sent; a click picks it); the notes (pinned first; written at
  edit) beside the breakdown; and the emails, a row per contact (Sent, Replies, All logged; search; each opens with
  everything and a link to its Gmail thread in the sending mailbox, `gmailThreadUrl()`). **Contacts** stays: the contact list
  with owner and status, because a contact moving to *Replied* or *Meeting booked* drives the Pipeline automation
  (`contact_pipeline`, §3). The old demo composer, Gmail feed, sequences and approvals queue are gone from the UI;
  their tables (`emails`, `sequences`, `approvals`), state and sync are untouched. **Settings → Outreach** (admins):
  the sheet's link with the last sync, whose Google account reads it (*Reads as …*) and **Use my Google**, and the
  mailboxes (name, addresses, person, active, order).
- **Opens are not tracked yet.** An open is only visible through a tracking image: a tiny remote image, unique to each
  email, that the recipient's mail app loads. The agent's emails carry none, on purpose: tracking images (and tracked
  links) are a spam signal, and the outreach domains are new and still building their sending reputation; and Apple
  Mail (Mail Privacy Protection) loads every image when the email arrives, so many "opens" would be fake, while other
  apps block images and hide real ones. Outreach shows *Not tracked* rather than a misleading number. Turning opens on
  would take: the agent adding an image link per email (with its `email_id`); a public route that serves the image and
  records the open (an Edge Function, ideally behind a tracking subdomain of the sending domain), telling Apple's
  automatic loads apart from real ones; a new migration with the open columns on `outreach_emails` (written by that
  route with the secret key, like the sync); the same rule in `outreach_daily()` and `outreachDaily()`; and the KPI.
  Only worth it once the domains are warmed up.
- **Tests**: `scripts/test-db.mjs` phase 7 (who reads and writes each table, no client writes to `outreach_emails`,
  the two guards, the RPCs against the JS rules, re-run, realtime); `scripts/test-sync.mjs` (mapping, the store actions
  refused as in RLS, `src/lib/outreach.js`, seed and `migrate`); `scripts/test-google.mjs` (`outreach-sync` with
  Google and Supabase mocked).

## 13. 0007: boards under Outreach and Clients

- **Owner's ask**: Outreach and Clients get sub-menus like Marketing's, with the standard board layout (Table / Kanban /
  Calendar; groups; People, Status, Priority, Due). Outreach: the email dashboard, then **Sales Tasks**; Clients: the
  client list, then **Demos** and **Previews**. Admins add, rename, order and delete their team boards as on Marketing.
- **Owner's decisions**: each module's own page stays first in its menu (**Email dashboard**, **Clients**); the boards
  follow the module's access level in Settings → Team, with no setting of their own (Outreach: staff None by default;
  Clients: staff View, so they read Demos and Previews until given Edit).
- **Database** (in `0007_outreach.sql`, before it first ran): the three checks that list the board modules
  (`boards_module_check`, `board_groups_board_key_check`, `items_board_key_check`) gain `outreach` and `clients`, and
  the starting boards (Sales Tasks; Demos, Previews), each with a *To do* group, are made in the same statement, only
  while the boards check doesn't list them yet: a re-run never brings back a starting board someone renamed or deleted.
  Nothing else changes: 0006's `board_level()`, policies and triggers already work per module, so a team board has
  its module's level and a task or group stays within its module (`same_audience`).
- **App**: `BOARD_MODULES`, `STARTING_BOARDS`, `FIRST_GROUP` (`src/lib/boards.js`), `BOARD_SCHEMAS` (the standard
  columns, `src/data/boards.js`), `BOARD_KEYS` (`schema.js`) and the timesheet categories gain both modules.
  `MODULE_HOMES` names each module's own page: `#/outreach` is the email dashboard and `#/clients` the client list
  (with their tabs as before); `#/outreach/<board id>` and `#/clients/<board id>` are boards, and a board that's gone
  leads back to the module's page (`resolveBoard()` gives them no default board). The sidebar lists the page, then
  the boards, then **New board** (admins); the mobile bar shows the same chips.
- **Demo**: Sales Tasks, Demos and Previews with example tasks; `migrate()` adds a module's starting boards to older
  saved demo data once (`seededBoards` remembers it, so a deleted one stays deleted).
- **Tests**: `scripts/test-db.mjs` check 58 (the starting boards once, the widened checks, who reads and writes, tasks
  staying in their module, re-runs); `scripts/test-sync.mjs` (the starting boards against 0006 and 0007, no default
  board for Outreach and Clients, the seed and `migrate()`, access by module level).

## 14. 0008: Pipeline — Opportunities → Contacted → First meetings → Demos; editable deals; Work in Progress

(§21 adds **Proposal sent** after Demos, and Make client moves there.)

- **Owner's ask**: deals editable; Won replaced by **Contacted**, between Opportunities and First meetings.
- **Owner's decisions**: **Make client** is on the **Demos** column (the last); a deal made a client leaves the board (it
  lives in Clients) and counts in the **Made clients** KPI (was Won). Existing Won deals: those made clients stay off the
  board, the rest move to Demos. Editing a deal is Pipeline edit (admins, and staff given Edit), as moving one always was.
- **Stages**: `DEAL_STAGES = ['Opportunities', 'Contacted', 'First meetings', 'Demos']` (`src/data/boards.js`).
  `deals.stage` is free text (no check); `dealStage(deal)` shows a stage the board doesn't have in Demos for the old Won
  (an old browser tab may still write one) and in Opportunities otherwise, so no deal goes missing.
- **Database** (`0008_pipeline_stages.sql`): `update deals set stage = 'Demos' where stage = 'Won'`, and
  `contact_pipeline()` as 0003's with one change: a booking moves a deal to First meetings from Opportunities **or
  Contacted** (never back from later stages). Safe to re-run, also statement by statement.
- **App**: each card has **Edit** (Pipeline edit) opening **Edit deal**: organisation, sector, value, owner, priority,
  next step and stage, **Delete deal** (asks first) and, on Demos, **Make client**. Saving sends only the fields changed
  in the form, so a change made meanwhile (by a teammate or the booking automation) stays; the form closes if the deal is
  deleted or made a client meanwhile. **Make client** (on a Demos card, or in Edit deal once the stage is Demos) asks
  first (“Make <name> a client?”, closed if the deal is deleted or made a client meanwhile); in Edit deal it saves the
  form's changes first, so a corrected name is the client's name. `convertDeal` refuses a deal already made a client
  (a teammate's convert that has reached this browser). Keyboard focus returns to the deal's Edit button (or New deal
  when it's gone). Store actions `updateDeal(id, patch)`
  (cleaned by `cleanDealPatch()`: text trimmed, a value of 0 or more, a known priority and stage, an owner who is a user)
  and `removeDeal(id)`; `moveDeal` refuses an unknown stage. Demo mode's `contactPipelineLocal()` follows the same
  booking rule; imports map won / signed / quote / contract / client wording to Demos, contacted / emailed wording to
  Contacted, and negated wording (“Not signed”, “Uncontacted”) to Opportunities;
  `migrate()` moves saved demo deals at Won to Demos.
- **Work in Progress** (owner's ask: a projects-style list under the Pipeline, columns Client, Details, Status, Contact):
  a team board of a new board module, `pipeline`, shown on the Pipeline page under the deals (not in the sidebar:
  `PAGE_BOARD_MODULES`). Its schema (`BOARD_SCHEMAS.pipeline`) calls a row a **Client** (`item`), with **Details** (a
  new `text` column type, typed in place), **Status** and **Contact** (the `people` column, so a row shows in its
  contact's My Work). No dates, so no Calendar view or sort by due. It follows the Pipeline level like any team board
  (admins edit; staff read it at the default View); on the page its admin options are Rename only. 0008 widens the
  three board-module checks to `pipeline` and starts Work in Progress with an *Active* group, in one statement, only
  the first time (a re-run never brings back a deleted one). Imports to it map a Details column to `details` and a
  Client or Organisation column to the name; **New client** adds a row called “New client”. Details keeps line breaks
  (typed in the drawer; the table cell shows the first line); its time
  counts towards Clients in the suggested timesheet.
- **Tests**: `scripts/test-db.mjs` checks 59–63 (0008 re-runs, Won → Demos, the booking rule, who edits and deletes,
  Work in Progress); `scripts/test-sync.mjs` (stages and `dealStage()`, `cleanDealPatch()`, the booking rule, import
  mapping, Work in Progress's columns and import, seed and `migrate()`).

## 15. 0009: the team Calendar, Google Calendar meetings, and a board's 3-month calendar

- **Owner's ask**: a team calendar under My Work: client meetings, events, content posting, reminders and due dates
  (everything with a date on a task or an event), twelve months, each month a block that opens and closes like a
  board's group, each line a week from Monday; finished months go to an archive at the bottom; everyone's Google
  Calendar meetings pull through. And a running 3-month calendar on Posting schedule, above its tasks, of the posts by
  due date (they also feed the team calendar).
- **Owner's decisions**: on the Calendar go board tasks with a due date (whatever the viewer can see), Google meetings,
  events added on the Calendar, and invoice due and contract dates for people with Clients access; not My Work to-dos.
  Teammates see Google meetings' titles and times; Private or Confidential ones show as **Busy**; declined and
  cancelled ones are left out. The 3-month calendar is a board switch (on for Posting schedule to start; admins switch it
  on or off for any team board with dates), so a rename keeps it. Since §27 it shows only the current month. Calendar sits between My Work and Projects.
- **No module key**: the Calendar only gathers what each source already lets the viewer see, with that source's rule
  (`collectEntries()` in `src/lib/calendar.js`, which demo mode needs as its state holds everyone's data; RLS does it in
  live mode): board tasks on boards they can see (`canViewBoard`; tasks on a board with its calendar on are *posts*),
  the team's events and Google meetings for everyone, invoices (not Void) and contracts (not Cancelled) only with
  Clients access. Timed events and meetings sit on their start day in the viewer's own time zone.
- **Database** (`0009_calendar.sql`):
  - `calendar_events` (synced, realtime): `kind` meeting | event | reminder, `title` (≤ 200), `day`, `end_day` (an
    all-day event over several days), `starts_at` / `ends_at` (null for all day), `people uuid[]`, `created_by` (set by
    a trigger, kept on update). Any active teammate adds one; the one who added it or an admin edits and deletes it.
  - `calendar_meetings`: the Google meetings, written only by the `google` function (service role) and read by staff on
    demand, never in synced state. Title ('' when busy), busy, all day, start and end dates (inclusive) and instants;
    unique per person and Google event. Nothing else of a meeting is stored.
  - Sharing is an explicit choice: `private.google_accounts.calendar`, set only by `calendar_share()` (the function, after
    a **Connect Google Calendar**) and cleared by `calendar_stop()` (**Stop sharing**: the flag off, or a calendar-only
    connection removed). Someone shares only while that flag is on **and** their stored Google access has the calendar
    scope. Google returns every scope granted before (`include_granted_scopes`), so the scope alone would turn sharing
    back on when an admin reconnects Gmail and Drive in Settings.
  - `private.calendar_sync` (when each person last synced, their error, whether they must reconnect) behind
    `calendar_status()` for staff; `calendar_claim()` / `calendar_save()` for the function only (`calendar_save` locks
    the person's rows first, so a disconnect at the same moment can't leave meetings behind). A person's meetings go
    when they stop sharing, disconnect Google, their Google access loses the calendar, or they're deactivated
    (`calendar_forget()`).
  - `google_me()` also says `calendar` (they share their Google Calendar) and `business` (Gmail and Drive allowed).
  - `boards.calendar`: added and turned on for the Marketing team board *Posting schedule* in one statement, the first
    time only (a re-run never turns it back on). Admins change it (the boards update policy).
- **Google** (`supabase/functions/google`): **Connect Google Calendar** is for anyone (connect with purpose
  `calendar`: scopes `openid email …/calendar.readonly`, with the scopes already granted kept, so an admin keeps Gmail
  and Drive), comes back to the Calendar and then turns sharing on (`calendar_share()`); a plain connect never does.
  Send, contract and a plain connect stay admins only. `calendar-sync` (any
  staff caller) claims everyone whose last sync is over 10 minutes old (1 minute with **Sync now**), so two people
  opening the Calendar at once sync each person once; reads each one's primary calendar from the start of last month to
  the end of month +11 (Sydney), recurring events as their instances, at most 10 pages of 2,500; and saves their
  meetings, removing those gone from Google inside that window. One person's failure (Google refused: *Reconnect*)
  never stops the others.
- **App**: **Calendar** (`src/pages/Calendar.jsx`): New event (`EventModal`: kind, title, day, all day or start and end
  time, an end before the start being the next day, people; others' events read only), filters by person and kind, the
  Google menu (connect with a short warning of what teammates see, or **Reconnect** when Google refused yours; when it
  last synced, who shares theirs, Sync now, Stop sharing), twelve `MonthBlock`s from this
  month (this one and the next open; a row per week, Monday first, the week number; other months' days shaded and empty;
  meetings and events before tasks on a day, four entries, then *+N more*; on a phone a card per week) and the **Archive** (finished months back to the
  earliest dated thing, newest first; their meetings load when it opens). A task opens in its drawer (read only unless
  the viewer can edit its board), an event in its form, a meeting in a short summary, an invoice or contract on Clients.
  Opening the page syncs Google when the last sync is over 10 minutes old. Boards with `calendar` on show
  `BoardCalendar` above their tasks: this month and the next two (this month only since §27) (`MonthGrid`, which the board's Calendar view also
  uses), following the board's search and filters. Board options: **Show calendar** / **Hide calendar** (admins).
- **Tests**: `scripts/test-db.mjs` phase 9 (0009 re-runs, the board switch once, who adds, edits and deletes events,
  meetings read only, the claim and save rules, forgetting, function privileges); `scripts/test-sync.mjs` (the
  mapping, `src/lib/calendar.js`: weeks, months, the Archive, time zones, each source's access, multi-day events,
  `cleanCalendarEvent()`, seed and `migrate()`); `scripts/test-google.mjs` (calendar connect and callback, the sync's
  query, filtering and privacy, reconnect, the page cap).
- **Not in this build**: a sync on a timer (it would need `pg_cron` and `pg_net` calling the function) and reading
  everyone's calendar without each person connecting (Workspace domain-wide delegation, with a service-account key
  kept in Supabase secrets).

## 16. 0010: Outreach from Gmail — cold emails counted from each mailbox

- **Owner's ask**: measure every cold sales email going out to prospects from our email accounts, straight from the
  mailboxes. The agent's Google Sheet "is just a reference to save all the sent prospects".
- **Owner's decisions**: Gmail is the source of the numbers for a mailbox once it is connected; the sheet stays the
  agent's log (meetings, and the organisation, role and tier shown with a prospect). Mailboxes are @assetstackai.com
  accounts now (the Google client is **Internal** to that Workspace); @assetstack.org and @assetstackai.com.au come
  later, in a **separate** Workspace. Cortex may read full messages (`gmail.readonly`) but stores **no message text**
  for now; sorting replies (interested / not) is decided later, so it detects only a reply, an auto-reply or
  out-of-office, and a bounce. Cold = **new outside contacts**: a thread we start with someone outside AssetStack who
  isn't a client or known contact and has never written to that mailbox, plus our follow-ups in it. Admins connect each
  mailbox in **Settings → Outreach**.
- **What a cold thread is** (decided once, the first time the function sees the thread; a stored thread stays cold):
  its first message is ours (`SENT`), not a reply or forward (no `In-Reply-To`, no `Re:` / `Fw:` subject) and not a
  calendar invite; it goes to 1–5 outside people in To/Cc (colleagues copied in don't count: `assetstackai.com`,
  `assetstack.org`, `assetstackai.com.au`, the mailboxes' and profiles' domains; Bcc lists fall out); none of them is a
  known email (profiles, client contacts, client access, invoice recipients), at a client's domain (free-mail domains
  aside) or a no-reply address; and the prospect (the first outside To, else Cc) has never written to this mailbox before it
  (`from:<prospect> before:<first email>`). Outreach contacts (the prospects in Pipeline) are deliberately not excluded.
  In a cold thread each message of ours to someone outside is `sent` (the first email and each follow-up; one only to
  colleagues, like a forward to ops, counts as nothing) and each of theirs is `reply`,
  `auto` (Auto-Submitted, X-Autoreply / X-Autorespond, Precedence auto_reply / bulk / junk, an out-of-office subject)
  or `bounce` (mailer-daemon / postmaster, a delivery-status report, X-Failed-Recipients); colleagues, no-reply senders
  and calendar notifications count as nothing.
- **Database** (`0010_outreach_gmail.sql`):
  - `private.outreach_gmail` (a mailbox's Google connection: `client` key, `email`, refresh token, scopes, who connected
    it and when) and `private.outreach_gmail_sync` (claim, the run that holds it, last sync, `ready_at` once the first
    read is done, the Gmail `history_id`, `scan_from`, the threads still to read, error, reconnect). Unreadable from
    the app.
  - `outreach_threads` (one per mailbox and Gmail thread: sender, prospect's address and name, recipients, the subject
    of our first email, first email and day, last email, emails sent, the first reply / auto-reply / bounce and their
    days, `reply_kind` '' for the later reply sorting) and `outreach_messages` (each message's kind, instant and day).
    Read with `can_view('outreach')`, written only by `outreach_gmail_save()` (service role); not synced, not realtime.
    Days are Sydney days, worked out in SQL. Never stored: bodies, snippets, reply subjects, any thread that isn't cold.
  - For the function only: `outreach_gmail_connect()` (the Google account must be one of the mailbox's addresses and the
    caller an active admin), `outreach_gmail_known()` (the exclusion lists), `outreach_gmail_claim()` (10 minutes
    between reads, 1 with Sync now; three mailboxes a run), `outreach_gmail_job()` and `outreach_gmail_save()` (locks
    the mailbox and its connection first, the newer run wins, a run whose claim was forgotten by a disconnect or another
    account saves nothing, an error writes nothing; a mailbox switched off mid-run keeps its sync and just frees the
    claim).
  - For the app: `outreach_gmail_status()` (Outreach viewers: the mailbox's active flag, connected, address, synced,
    ready, threads left, error, reconnect; never a token), `outreach_gmail_disconnect()` (admins), and `outreach_gmail_daily()` /
    `outreach_gmail_breakdown()` / `outreach_gmail_threads()` (security invoker; the last adds the sheet's organisation,
    role, tier and reply status from the row with the thread's id, else the prospect's newest row). They equal
    `gmailDaily()` / `gmailBreakdown()` / `filterThreads()` in `src/lib/outreach.js` (demo mode), checked by
    `scripts/test-db.mjs`.
  - Forgetting: disconnecting, reconnecting as another account or without Gmail read, or taking the connected address
    off the mailbox deletes its threads and sync state; deleting the mailbox cascades. Switching it off keeps its
    numbers and stops reading.
- **Google** (`supabase/functions/google`): connect with purpose `mailbox` (admins; the mailbox active with an
  @assetstackai.com address) asks for `openid email …/gmail.readonly` only (`include_granted_scopes=false`, so the token
  carries nothing else), `prompt=consent select_account`, `hd` and `login_hint` the mailbox's address. The callback
  returns to `#/settings?tab=outreach&gmail=<result>&mailbox=<id>` (connected, denied, wrong_account, gmail_scope,
  no_refresh_token, or error with reason client / exchange / save). `outreach-gmail-sync` (Outreach view) claims up to
  three mailboxes and, within about a minute: on the first read lists 90 days of sent mail
  (`in:sent after:…`), after that follows Gmail's history from the stored point (sent mail, and answers in stored cold
  threads; when Google says the point is too old it scans again from the last sync); then reads the queued threads,
  newest first, as metadata only (named headers, never `snippet`, `full` or `raw`), up to 500 a run, saving every 100,
  and answers `{ claimed, synced, failed, more, pending }` so the page runs it again while `more` (also true when it
  claimed three, as more may be due). Mailboxes released by a run (a first read carrying on) are claimed before others;
  a forced chain sends its start (`since`, from its first answer) so it doesn't claim again, within its first 10
  minutes, what it already read. A Gmail rate limit or a 500/502/503/504 waits once and tries again. Still limited
  while reading threads, or after three server errors in a run, the run saves what it read, keeps its claim and answers
  more false (during a first read the page tries again a minute later; otherwise the next Sync now, or the next open
  after 10 minutes); at the profile, list or history step, it saves *Gmail is busy*. A thread that still answers 5xx
  goes to the back of the queue with a count of its failures (`outreach_gmail_sync.failures`: `{ n, at }`, counted at
  most once every 10 minutes), and is given up only at five, so after failing for at least 40 minutes; a shorter outage
  never drops a thread or marks a first read done early. One mailbox's failure never stops the
  others; Google refusing the mailbox asks for **Reconnect**. Logs carry counts only.
- **App**:
  - **Outreach** (`Emails.jsx`): the numbers are `mergeDaily()`: a mailbox whose first read is done counts Sent (each
    cold email, follow-ups too), **Prospects** (threads started), Replies, auto-replies and Bounces from Gmail and only
    Meetings from the sheet; others, and Unassigned, stay on the sheet (each email a prospect). Reply rate = replies ÷
    prospects. Mailbox cards counted from Gmail carry a mail mark. The Breakdown adds **Prospects** (replied, auto-reply,
    no reply yet, bounced; *Prospects (Gmail)* when some mailboxes shown are on the sheet) and **Emails per prospect**
    (1, 2, 3, 4 or more). The list (`EmailList.jsx`), for a Gmail mailbox (and for All once every active mailbox is
    one: every mailbox All shows, active or with numbers in the period, none part-way through a first read, and nothing
    Unassigned; until then All lists the sheet's emails): **Sent / Replies / Bounced**, a row per prospect thread (the sheet's
    organisation when it matches, the contact, subject, emails sent, the outcome; the drawer adds Open in Gmail), and
    the sheet's own list as **Sheet**.
  - `SyncStatus.jsx`: opening Outreach asks Gmail to sync (the function skips mailboxes read in the last 10 minutes);
    **Sync now** syncs the sheet and Gmail together (forced on every run, with the chain's `since`; the sheet's result
    shows without waiting for Gmail); runs chain while there's more (at most 30), each that read something refreshing
    the numbers. The sheet syncs on open once per visit. While an
    active mailbox's first read isn't done, it carries on a minute after it stops (at most 10 times a page), on
    Outreach and on Settings → Outreach. The line adds Gmail's state (reading, *N left*, synced, or a mailbox's error).
  - **Settings → Outreach**: each mailbox row has **Connect Gmail** (a confirm says what is read and kept), then
    *Gmail: address · synced …* or *Reading Gmail · N left* (*paused* while the mailbox is off), **Reconnect Gmail**
    after an error, **Disconnect Gmail** (confirm). The result of the trip to Google shows on that row (*connected* only
    while it still is), and a connect starts the first read at once.
  - Store: `outreach.gmailStatus()`, `gmailDaily()`, `gmailBreakdown()`, `threads()`, `syncGmail({ force })`; actions
    `connectMailboxGmail()`, `disconnectMailboxGmail()` (admins), `syncOutreachGmail({ force, since })`. Demo mode: David's and Josh's
    mailboxes are connected with seeded threads (from their sheet rows, with follow-ups, plus three sent by hand), Sarah's
    stays on the sheet; Connect says live mode only; Disconnect, removing the address or the mailbox forgets as live does.
- **Tests**: `scripts/test-db.mjs` phase 10 (re-runs, RLS and grants, connect, claim, save, Sydney days, sticky cold,
  every forget path, the known lists, daily / breakdown / threads against the JS); `scripts/test-google.mjs` (mailbox
  connect and callback, the gate, first read, history, the 404 rescan, caps and chaining, classification and the cold
  rule, privacy: metadata only, no tokens or addresses in logs); `scripts/test-sync.mjs` (the lib, the demo seed,
  `migrate()`).
- **Later, not built**: the separate Workspace (@assetstack.org, @assetstackai.com.au) needs a second **Internal**
  Google client in a Cloud project under that Workspace; each connection already stores its `client` key, so connect
  would pick the client by the mailbox's domain (a `GOOGLE_CLIENTS` secret). Making the one client External instead
  would need Google's verification and a yearly security assessment for Gmail access. Reply sorting fills
  `reply_kind`, which needs reading the reply's text at sync time.

## 17. Owners and priorities — one owner per task, Urgent → Low, My Work → Priorities

- **Owner's ask**: after two weeks of use it wasn't clear in Projects (BAU and client work: demos, design updates) and
  Marketing who owns a task, which jobs come first, or how to explain priority to staff; Outreach, Pipeline and Clients
  worked because each contact, deal and client has one owner. Research: a task had a *People* list (the creator, plus
  anyone `@named` in an update, added silently), priority was optional with no meaning (Marketing had none, and My
  Work sorted by due date only), client work was tied to the client only by the name typed in the task, and personal
  pages came first in the menu.
- **Owner's decisions**: anyone sets the owner and the priority (no gatekeeper; admins get a *Needs attention* list).
  Priority is **Urgent / High / Medium / Low**, each with a time meaning. Client work stays under **Clients** (Demos,
  Previews), linked to the client. Personal pages stay, for personal notes, after the team boards. No migration:
  everything here is in `items.values` (jsonb) and the app.
- **One Owner** (`src/data/boards.js`): Projects, Marketing, Outreach and Clients boards have an **Owner** column (type
  `owner`), kept in `values.people` as `[id]`, so the calendar, the person filter, imports and My Work read it as
  before. Work in Progress' *Contact* stays a people list. A task that still has several people shows the first and
  *+N* until someone picks one (`OwnerPicker` in `src/components/ui`; picking one makes them the only owner, and since
  §20 the others stay on it as Also on). New tasks
  start with their creator as owner. Handing a task to someone else records `values.assignedBy` / `assignedAt`
  (`nextValues()` in `src/lib/work.js`, called by `updateItem`; taking it yourself or clearing it removes them, and a
  patch can't set them). An `@Name` in a task update no longer adds that person: it shows in their My Work →
  Mentions.
- **Priority** (`PRIORITY`, `PRIORITY_HINTS`): **Urgent**: today, drop other work, one at a time. **High**: this week.
  **Medium**: this month. **Low**: when free. The label picker shows each meaning under the option and as the cell's
  tooltip. Marketing has a Priority column too. Sort → Priority puts Urgent first; Kanban cards show the priority.
  Deals' and clients' P1–P3 are separate and unchanged. The importer reads *urgent*, *critical*, *asap* and *P0* as
  Urgent.
- **My Work → Priorities** (`src/components/work/Priorities.jsx`, replaces *On boards*): the open tasks the person is on,
  on every board they see (limited to what the viewer sees: an admin looking at someone's My Work gets what that person
  sees), Urgent → High → Medium → Low → none, then the soonest due (none last), then board order
  (`prioritiesFor()`). Each row: the priority pill, the task (opens it), the board and client, the status, the due date
  (red when overdue, by the person's own day) and **New · from Josh** for a task someone else handed them in the last
  two days. An amber note when they have more than one Urgent task or more than two In progress (`workload()`;
  Work in Progress rows don't count): a team rule, not a block.
- **Needs attention** (admins, My Work, `NeedsAttention.jsx`): open tasks on the team boards with an owner column that
  are **Overdue**, **Stuck**, have **No owner** (nobody, or only people who can't edit the board: deactivated or
  without access) or **Several people**, or **No priority** (`needsAttention()`, by the board access rules), the most
  pressing first; six shown, then *Show all*. Each opens the task to fix it. The Owner picker offers only active people
  who can edit the board, so the owner can always update their task and it lands in their Priorities.
- **Mentions**: `mentionsOf()` adds task updates that `@name` the person (by name; `@here` names no one) on the boards
  they see (`taskMentions()`), newest first with the chat ones; each opens its task.
- **Client work**: Clients boards (Demos, Previews …) have a **Client** column first (type `client`, `values.client` = a
  client id; `ClientPicker`), and a client's drawer → Overview lists its open linked tasks under **Board tasks**
  (`clientTasks()`). Priorities and Needs attention show the client's name. A deleted client shows as none.
- **Team work first**: Projects' menu lists the team boards, then your own page, and `#/projects` opens the first team
  board you can see (your own page when there is none; `resolveBoard`).
- **Demo seed**: tasks have one owner (Insurance renewal keeps two, and three tasks have none, for Needs attention); David and
  Josh have Urgent client work (Josh has two, so his Priorities shows the note); Marketing has priorities (Bridge
  project spotlight has none); Demos and Previews tasks are linked to their clients; David handed *Council landing
  page* to Hello (New in her Priorities). Demo data saved before this keeps its people until someone picks an owner.
- **For the owner, in the app (no code)**: give staff **Edit** on Clients in Settings → Team so they can update client
  work (it also lets them edit client details and notes and draft invoices; money in, expenses, approving and sending
  stay admins only); rename *General* to *BAU*; merge *Campaigns* and *Events*; move the *Daily Automation* tasks into
  Settings → Routines and delete that board. The note to send staff is `docs/HOW-WE-WORK.md`.
- **Tests**: `scripts/test-sync.mjs` (the columns and scale, `nextValues`, Priorities order, New, the workload note,
  Needs attention's rules and access, task mentions, client tasks, the seed, `resolveBoard`'s new default).
- **Later, not built**: templates (demo prep, design update, onboarding), adding a task to My Work's day from the task,
  moving tasks between modules, and notifications beyond Mentions.

## 18. Dashboard, Team and Operations — one task, one home, many views

- **Owner's ask**: replace My Work with a **Dashboard** whose master task list combines the work allocated to you
  (waiting on you to act, so you're accountable to the team) and your daily to-dos, with your own task list below; a
  view of each person's priority work and load; a home for business work that isn't Marketing, Outreach or Clients; and
  client work (e.g. a new video from a client's preview) added from the client and pushed to the owner's list.
- **Principle**: every task lives in **one place**, the board where the work belongs (optionally linked to a client),
  with one owner, priority and due date. The Dashboard, Team pages and a client's page are views of that same task,
  never copies. A task's category is where it lives, shown as a breadcrumb (`Clients › Previews › Northside Diocese`,
  `Operations › BAU`; `whereOf()`); there is no separate Department field that could disagree with the board. (§20
  revises this at the owner's request: a Department label on every team board, the board's own unless set.)
- **Owner's decisions**: ship §17 first (done), then this. General business work lives in **Operations** (Projects
  renamed) with boards. **Everyone** opens the Team pages; personal notes stay off them. New work is **accepted** by its
  owner. Tasks and to-dos need no schema change (`items.values` is jsonb; `todos` as they are). One read rule changes:
  `0011_team_access_read.sql` lets every active teammate read everyone's `module_access` levels (it was each person's
  own, and admins all), because the Team pages, the Owner picker and New task work out what *another* person can see and
  edit (`canViewBoard` / `canEditBoard` for them); without it, to staff every other staff member looked like the staff
  defaults. Levels aren't secret; only the SuperAdmin still changes them. `scripts/test-db.mjs` phase 11.
- **Dashboard** (`#/dashboard`, `src/pages/Dashboard.jsx`; `#/work` redirects there): **Waiting on you** (tasks handed to
  you, not yet accepted: *From David · 2h*, **Accept**), **Today** (the day's to-dos, carried-over ones above; §27: no carried-over list), **My
  tasks** (`src/components/work/MyTasks.jsx`: every open task you're on, Urgent first, with its breadcrumb, status, due
  and **Do today**; the team-rule note), and **My notes** (your own page, embedded: `Board embedded title`). Beside them:
  Needs attention (admins), Mentions (counted in its heading), Tools. KPIs: Waiting on you, Urgent, Overdue, To-dos
  today. **New task** in the header. Admins still look at anyone's.
- **Accept** (`src/lib/work.js`): a task handed to someone (`assignedBy`, §17) waits on them (`isWaiting()`) until they
  accept it (`acceptItem` → `acceptedValues()`, `values.acceptedAt`) or change its status (`nextValues()`: starting it
  accepts it). A new owner waits again; taking it yourself or clearing it removes all three keys; a patch can't set
  them. Only the owner accepts, and only people who can edit the board can be picked as owner (§17); one who later
  loses edit shows as No owner in Needs attention. Only boards with an Owner column wait: a Work in Progress row (a
  Contact list) never does. Needs attention adds **Not accepted** (`ACCEPT_WITHIN`, a day after `assignedAt`). The New
  tag of §17 is gone.
- **Do today**: `addTodoForItem(boardId, itemId, { day, assignee })` makes a to-do with `source: 'manual'` and
  `ref: 'item:<id>'` (no migration: the `source` check allows manual, `ref` is free text), titled after the task and
  filed under its board's category (`BOARD_CATEGORY`; since §20 its department's, `categoryOf()`), once per task, person and day (`todoForItem()`, checked in the
  app; moving a to-do onto a day that already has one for its task is refused, as for routines). Yours, or an admin's for anyone, on a board both see. The to-do shows a link to its task (`itemOfTodo()`;
  none once the task is gone or out of sight). Ticking the to-do ticks only the to-do; the task is done on the task.
- **Team** (`#/team`, `#/team/<id>`, `src/pages/Team.jsx`; no module key, like the Calendar): a card per active person
  (Waiting, Urgent, In progress, Overdue, Open: `workload()`; their top three tasks) and each person's page (what waits
  on them, their tasks, **New task for …**). Team boards only (`prioritiesFor(…, { teamOnly })`), by the board rules for
  the viewer and the person, so notes never show. The sidebar lists the people under Team.
- **Operations**: the Projects module is shown as **Operations** (`MODULE_LABELS` in `src/lib/boards.js`: the menu,
  breadcrumbs, `BOARD_SCHEMAS.projects.title`, Settings → Team). Its key, the database, `STARTING_BOARDS` and the
  timesheet category `Projects` stay. Personal pages leave its menu (they're My notes; `boardTitle()` is *David’s
  notes*), and `#/projects` opens the first team board you can see.
- **New task** (`src/components/board/NewTaskModal.jsx`): name; **Where** (team boards you can edit, by department, and
  your notes; not Work in Progress); **Client** (boards with a Client column); **Owner** (`OwnerPicker` for that board);
  **Priority** (with its meanings); **Due**. `addItem(boardId, groupId, name, values)` runs the values through
  `newTaskValues()` in the same change, so a task made for someone else waits on them. From the Dashboard, Team › person
  (owner preset) and a client's drawer → **Add task** (Clients boards only, client preset; **Add next step** since §19). A board's own New task is
  unchanged.
- **Client page** (§19 renames Tasks to **Next steps**): Overview starts with **Tasks** (the client's open linked tasks, `clientTasks()`, which now counts only
  boards with a Client column; *Waiting to be accepted* where it applies) and **Add task**. The old simple checklist
  (`client_tasks`) stays, as **Checklist**.
- **Task lists by stage** (replaced by a card per board in §20; Team cards keep the stage order) (after use on real data: a long list where most tasks had no priority or due date read as one
  blend in board order): My tasks and a Team page's tasks come in sections, **Stuck**, **In progress**, **Up next**
  (Not started with a priority) and **No priority** (closed at first: the backlog to triage), each in the usual order
  (Urgent first, then the soonest due, then board order; `stageOf()` / `byStage()` in `src/lib/work.js`). Waiting on you
  stays one list. For anyone who can edit a task's board, its priority and status are pickers right in the list (focus
  follows the row when it moves to another section), so a backlog is triaged without opening each task. Team cards'
  top three come from Stuck, In progress and Up next. Repeating work (the Daily Automation tasks) belongs in Settings →
  Routines, which puts it on each day's Today, not in the task lists as permanently In progress.
- **Calendar**: opens this month only (the rest open on a click); this month's table has a ring and this week's row is
  tinted (`aria-current="date"`).
- **Demo seed**: Josh has *New video from the Northside preview* (Previews, Northside, High) waiting on him from David,
  and an accepted hand-over (Coastal Rail preview); Hello's *Council landing page* waits on her; David's Today has his
  Urgent Northside walkthrough via Do today.
- **For the owner**: run `0011_team_access_read.sql` in the SQL editor before this goes live (DEPLOY.md section 2).
  In the app: give staff **Edit** on Clients (so they can own and accept client work); rename
  General → **BAU**; add **Finance** and **Development** boards under Operations (move Landing Page and Tender Portal
  work into Development, or keep them as boards); merge Campaigns and Events; move Daily Automation into Routines. Send
  staff `docs/HOW-WE-WORK.md`.
- **Tests**: `scripts/test-sync.mjs` (accept and its rules, new-task values, breadcrumbs and `MODULE_LABELS`, Do today's
  helpers, the Dashboard and Team lists and counts, Not accepted, client tasks only on client boards, the seed,
  `boardTitle`, `boardHref`'s Dashboard).
- **Later, not built**: tags across departments (e.g. *Video*), templates, notifications beyond Mentions and Waiting,
  and ticking a Do-today to-do to finish its task.

## 19. 0012: a CRM profile for deals and clients — meetings, notes, links and next steps

- **Owner's ask**: after a meeting with a client, keep the meeting notes (a Google Doc today), the next steps, notes,
  links and demos on that client's record, so it becomes their CRM profile.
- **Owner's decisions**: a meeting is a **link to its Google Doc plus a short summary** (no new Google permission, so it
  works for everyone; Cortex never reads the Doc). **Next steps are board tasks**, with an owner, priority and due date,
  linked to the deal or client and on the owner's Dashboard like any other task. **Deals and clients both** have a
  profile, and **Make client carries it over**.
- **Data** (`supabase/migrations/0012_crm_profile.sql`): `crm_entries` (`deal_id → deals on delete set null`,
  `client_id → clients on delete cascade`, at least one of them; `kind` `note | meeting | link`; `title`, `body` (a
  note's text, a meeting's summary), `url` (the notes Doc, or the link), `label` (a link's kind: Meeting notes, Demo,
  Deck, Proposal, Recording, Other), `happened_on` (a meeting's date), `attendees`; `user_id` and `created_at`, set by
  the database). State: `crmEntries: [{ id, dealId, clientId, kind, title, body, url, label, happenedOn, attendees,
  user, createdAt }]`, newest first.
- **Who**: an entry on a client is the client's: Clients view reads it, Clients edit adds to it. One on a deal that
  isn't a client yet is Pipeline's (view / edit). Its author changes and removes their own, admins anyone's
  (`crm_select` / `crm_insert` / `crm_update` / `crm_delete` ⇄ `canReadEntry()` / `canAddEntry()` / `canChangeEntry()`
  in `src/lib/crm.js`; the store's `addEntry` / `updateEntry` / `removeEntry` refuse the same). A trigger
  (`protect_crm_entry`) keeps the author and date, and an entry's deal and client: an edit never moves it (only deleting
  the deal takes it off the deal). An entry added to a deal takes the deal's client, if it has one, whatever the writer
  sends: adding to a deal that is already a client adds to the client (with Clients edit), and nobody files a deal's
  entry under another client. The app saves an edit as an upsert, whose insert half keeps a stored entry's deal and
  client, so an edit is judged as the entry stands.
- **Make client** (`crm_carry_to_client`, after `deals.client_id` is set; `carryDealEntriesLocal()` in demo mode): the
  deal's entries become the client's too (they keep the deal), so the client's profile starts with the deal's history;
  from then on they follow the Clients rules. The database carries them only for someone with Clients edit (the app's
  Make client needs it; the REST API alone doesn't stop a Pipeline editor setting a deal's client). A second deal for the
  same organisation joins the same client, and its history and next steps show there too (the *From deal* line and the
  deals' next steps only for Pipeline viewers: deals are Pipeline's, and live mode reads none without it). Deleting a
  deal (`crm_drop_deal_entries`; `dropDealEntriesLocal()`) deletes the entries that never reached a client; the others
  stay with their client.
- **Next steps** (no schema change): Outreach boards get a **Deal** column (`values.deal`, `DealPicker`; open deals);
  `dealTasks()` is a deal's open linked tasks, and `clientTasks()` also counts the tasks linked to the deals a client
  came from. **Add next step** opens New task with the deal (Outreach boards) or the client (Clients boards) set. So a
  deal's next steps take Outreach access (staff have none by default): without a board to see, the section isn't shown.
- **Screens** (`src/components/crm/`): on **Pipeline** a deal's name opens its profile (`DealProfile.jsx`): stage,
  priority, value and owner, **Edit deal**, sector, next step and the contact it came from, then **Next steps**,
  **Timeline** and **Links** (`Profile.jsx`, shared with the client's drawer). Timeline: **Note**, and **Meeting** (date,
  title, who attended, the notes link and a summary; the entry shows **Open notes**, opening the Doc in a new tab). Each
  shows who added it and when, newest first by the day here (a meeting by the day it was held); its author or an admin
  edits or deletes it (deleting asks first). Links: **Add link** (a kind, a title, the address; http and https only, at
  most 2,000 characters once saved: a longer one is refused, never cut). Escape closes a form, not the profile; focus
  goes back to the button that opened it. A deal's profile closes when the deal is made a client or deleted. The **client's drawer** → Overview: a *From deal* line (value,
  sector, contact), **Next steps** (was Tasks), **Checklist**, **Timeline** (replaces Notes: older notes show in it,
  read-only, and new ones are entries) and **Links** (the client's Demo and Platform links first). The client card's
  note count counts the timeline.
- **Demo seed**: Northside (a deal in Demos) has a meeting with a notes link and summary, a note, a proposal link and
  Josh's *Send Northside the scope document* on Sales Tasks; Westbay (a client) has a pilot review meeting and a Demo link.
- **For the owner**: run `0012_crm_profile.sql` in the SQL editor before this goes live (DEPLOY.md section 2). Staff
  add meetings, notes and links to a deal's profile with **Pipeline Edit** and to a client's with **Clients Edit**
  (Settings → Team); with View they read them. A deal's next steps are Outreach tasks: staff see them with Outreach View
  and add them with Outreach Edit (the default is None).
- **Tests**: `scripts/test-db.mjs` phase 12 (re-runs, read and write by access, author or admin, the protect trigger,
  Make client, deleting a deal or a client, an entry added after Make client, a client id that isn't the deal's, Make
  client without Clients edit, edits saved as upserts after the deal's client changed, the sync write); `scripts/test-sync.mjs` (the mapping, the access rules, `cleanEntry()`
  and link lengths, `timelineOf()` / `linksOf()` with two deals and by the local day, the demo carry-over and delete,
  next steps through a deal or two, the seed).
- **Later, not built**: reading the Doc itself (a Drive permission for everyone), meeting recordings and transcripts,
  and email threads on the profile.

## 20. My tasks by board, a Department on every team board, and Also on (no migration)

- **Owner's ask** (after using §18's stage lists on real data): break the task list out by board, as the boards are, with
  a gap between them, quick editing and moving tasks up and down; a **Department** on tasks, so a mixed board (Operations
  › Team Tasks) says what each task is for (Clients, Marketing, Operations, Pipeline …); and, keeping one Owner
  responsible, **tag other people** on a task so it's on their list too.
- **Owner's decisions** (2026-10-27): a card per board; moving a task changes its board's order (for everyone; Urgent →
  Low stays a label); a Department column on **every team board**, the board's own unless changed; the tag is **Also
  on**, shown in the tagged person's board cards marked with whose it is, and it never counts in their numbers or waits
  on them (only the Owner accepts).
- **Data** (`items.values`, jsonb: no migration, nothing in the database reads these): `values.also` = [user ids]
  (`alsoOf()`: each once, never the owner); `values.department` = a board module (`projects`, `marketing`, `outreach`,
  `clients`, `pipeline`; shown as `MODULE_LABELS`), '' for the board's own (`departmentOf()` / `departmentValue()` in
  `src/lib/boards.js`). `boardValues()` (`src/lib/work.js`, used by `addItem` / `updateItem`) keeps each only where the
  board has its column. Columns: `{ key: 'also', type: 'also' }` after Owner on the boards with one, and `{ key:
  'department', type: 'department' }` last on all five; both are `team` columns, which a personal page doesn't have
  (`schemaOf(board)` in `src/data/boards.js`: use it, not `BOARD_SCHEMAS[module]`, wherever a board's columns show).
- **Also on**: picked in the table, the drawer or New task from active teammates who can see the board (`taggable()`),
  never the owner (`nextValues()` drops them, and the key when it's empty). Picking the owner of a task that still has
  several people puts the others on Also on (they used to drop off it). The store adds only people who can see the
  board, and keeps those already on a task when they lose access for a while (deactivated, or set to None): they're
  back on it when restored, and the lists hide it from them meanwhile. `prioritiesFor()` included the tasks someone is
  also on (`also: true`, `owner`; until §25: lists are what you own, `ownedBy()`), `workload()` and `topTasks()` (Team cards) leave them out, and Waiting on you is the
  owner's only. The board's person filter (`itemMatches()`) and the Calendar's people included Also on (superseded by §25: the owner only).
- **Department**: the board's own shows muted; picking another stores it, picking the board's own (or Clear) stores ''.
  The board's filter has a Department section. A Kanban card and a My tasks row show it when it isn't the board's. Do
  today's to-do and a timesheet's suggestions go under the task's department (`categoryOf()` in `src/lib/timesheet.js`:
  a marketing task on an Operations board counts as Marketing). New task shows the chosen board's and can change it.
- **My tasks** (superseded by §22's tables; was `src/components/work/MyTasks.jsx`; Dashboard and Team › person): a card per board (`byBoard()`:
  Operations, Marketing, Outreach, Clients, Pipeline, team boards first), titled by where it lives and linked to the
  board, its rows in the board's own order and under their group's name when a card spans several groups. Each row:
  priority, name (renamed in place), whose it is when you're Also on, its department when it isn't the board's, its
  client, status (every width), due (set in place), Do today, and ⋯ (Rename, Move up, Move down) for those who can edit
  the board; on desktop a handle drags it. Moves go through `stepPlace()` / `dropPlace()` (pure, `src/lib/boards.js`)
  and `placeItem`: past the next task shown (and any hidden between), into the next group across its edge; a drop next
  to where it is changes nothing; a drop on another board's card is refused (`useTaskDrag`, one drop scope per card;
  the board's Table view uses the same hook). The Dashboard leaves out your notes page (it's below, as My notes).
  Waiting on you stays one list.
- **For the owner**: nothing to run. Tell the team: My tasks is now by board (drag or ⋯ to set the order), Also on puts
  someone on a task without making it theirs, and a task on Team Tasks can say which department it's for.
- **Tests**: `scripts/test-sync.mjs` (§20: the columns and `schemaOf`, departments and `boardValues`, Also on in
  `nextValues` and the legacy move, `alsoOf` / `taggable`, Also on in the lists and not in the numbers, `byBoard`,
  `dropPlace` / `stepPlace`, `itemMatches`, `categoryOf` / timesheets / calendar / imports).
- **Later, not built**: Move up/down from the keyboard on the board page itself (it has drag and group moves), a
  personal order separate from the board's, and Also on from an `@Name`.

## 21. 0013: Proposal sent, and a Lead (LYCO or AssetStack) on deals and clients

- **Owner's decisions (2026-10-29)**: Pipeline's columns are Opportunities → Contacted → First meetings → Demos →
  **Proposal sent**. Every deal and client says whether the work came through **LYCO** (co-pitched) or is
  **AssetStack direct**, as a small icon (the owner's two marks) and a coloured edge on a deal's block. The live pipeline was
  then reloaded from the owner's list (a one-off SQL script run in the SQL editor, never in this repo).
- **Stages**: `DEAL_STAGES` gains `'Proposal sent'` (sentence case, like *First meetings* and the clients' *Proposal sent*
  status). `deals.stage` is free text, so the stage needs no SQL. **Make client** sits on the last column, now Proposal
  sent (card and Edit deal); `dealStage()` shows a stray Won there. The booking rule (0008's `contact_pipeline()`,
  `contactPipelineLocal()`) only moves Opportunities and Contacted, so it never touches Demos or Proposal sent. The
  Pipeline KPI *Demos* became *Proposals sent*. Imports: proposal, quote, tender or contract wording → Proposal sent; won,
  signed or client wording → the last column; demo, pilot or trial → Demos (`dealStage()` in `src/lib/importers.js`
  names its stages, so adding one can't shift them).
- **Lead** (`0013_lead.sql`): `deals.source` and `clients.source`, `text not null default ''`, checked to
  `'' | 'lyco' | 'assetstack'`; the existing module policies cover them (Pipeline edit sets a deal's, Clients edit a
  client's), and both tables were already in realtime. In the app: `LEADS`, `isLead()`, `leadOf()` (`src/data/boards.js`);
  `cleanDealPatch()` and `updateClient` take only a known Lead or none; `convertDeal` (Make client) gives a new client
  the deal's Lead, and an existing client without one the deal's. Deals made by the outreach automation start with none.
  Imports read a *Lead* / *Lead source* / *Source* / *Partner* column (LYCO, co-pitched or partner wording → LYCO;
  AssetStack or direct → AssetStack).
- **Screens**: the marks are `src/components/LeadIcon.jsx` (inline SVG, traced from the owner's icons; it names itself,
  e.g. "LYCO lead · co-pitched", unless the words are beside it). A deal's block shows the mark before its name and a
  4px left edge in the Lead's colour; Edit / New deal has a Lead select; the deal's profile shows it in its header.
  Clients show the mark by the name (cards and list) and a Lead select in the drawer (read-only at view). Pipeline and
  Clients each have an **All · LYCO · AssetStack** filter (component state): on Pipeline the columns and KPIs follow it;
  on Clients the clients and their counts do, while money (Owed, Invoices) stays the whole business.
- **Release order**: 0013 adds columns that the app sends with every deal and client save, so it **must run before the
  release is published** (no `since` fallback for a column): the owner runs it and the information_schema check in
  `DEPLOY.md` §2 returns two rows, then main is updated.
- **Tests**: `scripts/test-sync.mjs` (the stages and `dealStage()`, `LEADS` / `isLead` / `leadOf`, `cleanDealPatch`'s Lead,
  the import stage and Lead mapping, the deal and client round trip with `source`, a seed deal in every column and both
  Leads); `scripts/test-db.mjs` (0013: re-runs, the check, who may set it, and the sync writing it).

## 22. One task, one look: Team › Name and My tasks in the boards' own tables; AS Team; deal next steps on Operations

- **Why** (owner, 2026-10-31): the same job showed on the board (a table you edit), Team › Name (a compact list, editable
  only on your own page), the Dashboard (the same list) and My notes; it read as duplicates and confused the team.
- **Team › Name** (`src/pages/Team.jsx`) is "just a view of all the allocated work": every open task the person owns
  (since §24 not the ones they're only Also on; since §25 their Dashboard doesn't list those either), on the team boards both of you
  can see (`prioritiesFor(…, { teamOnly: true })`, which since §25 returns only what they own), as
  `src/components/work/PersonTasks.jsx`: a card per board (`byBoard()`), titled where it lives and linked to the board,
  holding that board's own `TableView` with just their tasks, in the board's groups and order. Same columns and cells as
  the board (Operations: Task, Updates, Owner, Also on, Status, Priority, Due, Department), edited by whoever can edit the
  board (`canEditBoard`), and a task opens in the same `ItemDrawer`. Waiting tasks are in the tables (the Owner's amber
  ring; starting one accepts it).
- **`TableView`'s `view` mode**: no group options, Add task, Add group, rename/delete or dragging (the board's own
  controls: order, groups and adding stay on the board); `rowAction(item)` fills the last cell (**Today**, i.e. Do
  today, for the person themself or an admin).
- **Dashboard**: Waiting on you (`src/components/work/WaitingTasks.jsx`, with Accept), Carried over and Today stay
  beside Needs attention, Mentions and Tools (§27: My list first, then Waiting on you, the day's meetings and Today;
  Carried over gone); **My tasks** (the same `PersonTasks`) and My notes go full width below.
  My tasks' Move up/down and drag went with the compact list (`stepPlace()` removed); order is set on the board.
- **Deal next steps on Operations**: Operations' team boards have a **Deal** column (`values.deal`, after Department,
  `sparse`: a table shows it only once a task on the board has one; the drawer always does). A deal's **Add next step**
  offers Operations boards first (Team Tasks), then Outreach's, only boards with a Deal column (`NewTaskModal`).
  `dealTasks()` / `clientTasks()` find them on either; they show in Team › Name for the Owner (since §24) and on the
  Dashboard for the Owner (and Also on, until §25). Older next steps on Sales Tasks stay there (tasks don't move across modules).
- **Data (SQL in the editor, not in this repo)**: the shared profile *Asset Stack* became **AS Team** (Edit on Operations,
  Marketing, Outreach and Clients, so it can own a task on any team board); Operations' *Clients* and *Projects* boards
  were folded into Team Tasks (their groups kept, prefixed with the old board's name) and deleted.
- **Also**: Pipeline's *Made clients* under the Lead filter goes by the client's Lead; imports map a *Lead Status* column
  to the stage and no longer read *Indirect* as AssetStack direct.
- **Tests**: `scripts/test-sync.mjs` (§22 deal next steps on Operations, the Operations columns, the import fixes);
  Playwright (Team › Name and Dashboard tables, view mode, the drawer, Do today, 390px).

## 23. 0014: one Clients › Demos row per Pipeline deal in Demos or Proposal sent (superseded by §26: no automatic row; Clients › Demos moved under Pipeline)

- **Why** (owner, 2026-10-31): Pipeline's Demos and Proposal sent deals and the rows on Clients › Demos were kept apart and
  doubled up. Every deal there (the CRM) should have exactly one row on Clients › Demos, linked to it.
- **The link**: Clients boards have a **Deal** column (`values.deal`, sparse like Operations': a table shows it once a
  task uses it), right after Client, so a row can point at a prospect before it's a client. `dealTasks()` /
  `clientTasks()` follow `hasDeal`, so the row shows on the deal's profile, and on the client's page once it's made one.
- **Automatic** (`0014_deal_demo_rows.sql`, trigger `deal_demo_row`; demo mode `dealDemoRowLocal()` in
  `src/lib/automations.js`, called by the store's `addDeal` / `moveDeal` / `updateDeal` / imports): a deal **entering**
  Demos or Proposal sent (added there, or moved there from another stage) with no linked row on any Clients team board
  gets one on the **first** Clients team board (by position: Demos), at the end of its first group: named after the
  deal, owned by its owner, Not started, `values.deal` (and `values.client` once it has one), not a hand-over. Moving
  between Demos and Proposal sent never makes one again, so a row someone deleted stays deleted. Only a `values.deal` link
  counts: a row added by hand earlier needs its Deal set, or the deal gets a second row. Security definer, like
  `contact_pipeline`: whoever moves the deal may have only Clients view. Deals already there when it ran got theirs
  from the one-off match below.
- **First match** (data; SQL in the editor, not in this repo): a read-only preview, then an apply with the same rules,
  linked each Demos / Proposal sent deal to its row when it was clear (already linked; the same name; or one name
  starting with the other, the shorter two words or more, or one word of five letters or more), added a row for each deal
  with none, and left the ambiguous ones (more than one possible row, or a row fitting more than one deal) and the "check
  by hand" ones (only the same first word) for the owner to link in the Deal column, so nothing doubled up.
- **Also in this release**: a task handed over and not yet accepted shows an **amber ring** on its Owner (boards, Team ›
  Name, My tasks, the drawer; "waiting to accept" for screen readers); the person tables keep focus on the card's heading
  when a task leaves them; the sparse Deal column ignores deleted deals.
- **Tests**: `scripts/test-sync.mjs` (§23: `dealDemoRowLocal`, the Clients columns, the seed's Demos rows);
  `scripts/test-db.mjs` checks 110–116 (0014: re-runs, entering only, no double-ups, the client, security definer, nowhere
  to put it).

## 24. Passing a task on: whoever had it stays on it, as Also on; Done takes two clicks (no migration)

- **Why** (owner, 2026-10-31): work goes back and forth. Shem does the designs and Transurban goes to David to review;
  Shem posts updates on Alltel, then it's with David to upload some info. The Owner is whoever has the next step, and
  changing it used to drop the person who had it off the task. (Since §25 Also on shows on the task only, not in
  anyone's lists: the one who had it stays on the task, and their lists show what they own.)
- **Team › Name lists only what the person owns** (owner, 2026-10-31: Team › David showed Josh's tasks David was Also on).
  `src/pages/Team.jsx` keeps the rows of `prioritiesFor()` they own (`owner`; not `also`, nor second on a task that still
  has several people; Work in Progress, which has no Owner, by its Contact), on the person page and their card. Until §25
  the Dashboard's My tasks kept them all (superseded: `prioritiesFor()` itself keeps only what the person owns, for the
  Dashboard too, and Team.jsx filters nothing).
- **The rule** (`nextValues()`, `src/lib/work.js`): when the Owner changes from one person to another, the one who had it
  goes on **Also on**. That's whether they hand it on themselves, the new owner takes it back, or an admin moves it.
  Handing it back swaps them (the new owner comes off Also on, as before). It still waits on the new owner to accept it
  when someone else made the change, as before. The exception: giving away your own task that has never been started
  only says who it's for, so you aren't kept on it. "Started" is `values.startedAt`, set by `nextValues()` the first time
  its status is anything but Not started (In progress, Stuck, Done) and kept for good, so a task ticked Done and unticked
  (Not started again) still counts as started; an older task without it counts as started unless it's Not started. The
  exception covers a new task too: its maker is its first owner, whether it's made with New task (`newTaskValues()`) or
  added on the board and given its owner after.
  Nothing goes on Also on when the Owner is cleared or was empty, on a people list (Work in Progress' Contact), or on a
  board without Also on (personal pages, Work in Progress: `boardValues()`).
- **AS Team** (removed in §25): while it was there, a task taken from AS Team kept AS Team on Also on.
- **Done takes two clicks** (owner, 2026-10-31: a single tick looked like it deleted the task, because Team › Name and
  My tasks list open tasks only). A table's Done box (`DoneBox` in `src/components/board/TableView.jsx`) turns into an
  amber "click again" check on the first click; the second marks the task Done (status Done). It settles back after 4
  seconds, on Escape (focus back on the box) or when focus moves away. Unticking takes one click. A Done task stays on its
  board, crossed out.
- **Data**: `values.also` only (jsonb), synced as before; nothing to run in Supabase.
- **Tests**: `scripts/test-sync.mjs` (§24, and the hand-over expectations in the owners, accept and §20 checks);
  Playwright (handing on and back, taking it back, a new task; the Done box at 1440 and 390px).

## 25. A person's lists are what they own; Pipeline › Deal tasks; AS Team removed (0015)

- **Why** (owner, 2026-11-01): Team › David showed tasks David was only Also on (Shem's G2 reviews, a supplier task),
  and a task added on the Oman deal for Josh showed in four places (Team Tasks, Clients › Demos, AS Team's page, Team ›
  David). It should be on the deal (the CRM) and in Josh's lists, and nowhere else that reads as a copy.
- **Lists are what you own** (`ownedBy()`, `src/lib/work.js`): a person's Dashboard (My tasks, Waiting on you), Team page
  and Team card, a board's person filter (`itemMatches()`) and the Calendar's people (`collectEntries()`) take the tasks
  they own: the owner (the first of `values.people`) on a board with an Owner column; on Work in Progress (no Owner) one
  of its Contacts. Also on, and being second on a task that still has several people, shows on the task only. Workload,
  Waiting and Needs attention were the owner's already.
- **Pipeline › Deal tasks** (`DEAL_TASKS_BOARD` in `src/data/boards.js`, made by `0015_deal_tasks_board.sql`; demo mode: the
  seed, and `migrate()` once for older demo data): the one board a deal's next steps live on.
  - Underneath it is an Operations ('projects') team board with a fixed id: Operations' access and policies (staff edit,
    as when next steps were on Team Tasks), and its tasks move to and from Operations' boards (the drawer's Board list).
  - On screen it is Pipeline's (`areaOf()`: breadcrumbs, card titles "Pipeline › Deal tasks", the New task list, card
    order with Pipeline's) and its department is Pipeline (`departmentOf()`). It is in no menu and never a module's
    default board (`resolveBoard()`); its own address opens it.
  - Its columns (`schemaOf()`): Owner, Also on, Status, Priority, Due, Deal. No Department.
  - A deal's **Add next step** puts the task there (`NewTaskModal`: with a deal preset, Deal tasks is the only place once it
    exists; before 0015, Operations' and Outreach's boards with a Deal column, as in §22). A plain New task never offers it.
  - Older next steps stay where they are (Team Tasks, Sales Tasks); one on an Operations board can be moved to Deal tasks in
    its drawer (Board). Tasks can't move between modules, so one on Outreach stays there.
- **A deal's Next steps are its tasks, not its Clients › Demos row** (`dealTasks()` leaves Clients boards out). The Demos
  row (§23) stays its owner's task (owner's choice, 2026-11-01).
- **AS Team removed** (data; SQL in the editor, not in this repo): the tasks AS Team owned were deleted, AS Team came off
  every Also on and people list, its deals and clients lost it as owner (to be reassigned in the app), its to-dos and
  routines went, and the profile was switched off. Work for the whole team: one main Owner, the others on Also on.
- **Release**: 0015 adds no table or column, so the app opens either way (without it, Add next step uses Operations'
  boards). Run it **after** the release is live: the app before it shows Deal tasks as an ordinary Operations board (in the
  menu and in New task). Board options (Move up/down, rename, delete) leave it out (`Board.jsx`, the store's `moveBoard`),
  and the nav marks Pipeline on its page. Check it with `select name from public.boards where id = 'dea15000-0000-4000-8000-000000000001';` (one row,
  `Deal tasks`).
- **Tests**: `scripts/test-sync.mjs` (§25: `ownedBy()`, the lists, filters and Calendar; Deal tasks' schema, area,
  department, breadcrumb, card order, `resolveBoard()`, the seed and `migrate()`; `dealTasks()` without the Demos row);
  `scripts/test-db.mjs` checks 117–118 (0015: re-runs, one board and group after Operations' team boards; Operations'
  access to it).

## 26. Pipeline › Demos: the deals' tasks; Add task on a deal; no automatic row (0016)

- **Why** (owner, 2026-11-01): Clients › Demos should sit under Pipeline and be the tasks for every deal in the pipeline.
  A deal's profile says **Add task** (not "next steps"), with every task field, and the task it makes is saved on the
  deal (the CRM) and lives on Pipeline › Demos as a task to do. Nothing is added by itself next to it (owner's choice).
- **The board**: 0015's fixed-id board (`DEAL_TASKS_BOARD`) is named **Demos** (0016; the seed, and `migrate()` for older
  demo data under `seededBoards` `'pipelineDemos'`). Still an Operations board underneath (Operations' access, staff edit).
  Its columns: Owner, Also on, Status, Priority, Due, **Department** (its own is Pipeline: `departmentOf()` /
  `departmentValue()` go by `areaOf()`), Deal.
- **Where**: Pipeline has a sidebar sub-menu (and a chip row on a phone), like Clients: **Pipeline** (the deals:
  `#/pipeline`), then **Demos** (`#/projects/<id>`, marked as Pipeline's). No New board there; Work in Progress stays on the
  Pipeline page under the deals.
- **Clients › Demos moves** (0016 in the database, `migrate()` in the demo): Clients' team board(s) named Demos give their
  groups, in order, with their tasks (owners, updates, subtasks, status, Deal), to Pipeline › Demos after its own group,
  then go. Those tasks now follow Operations' access, not Clients'. Clients boards lose their Deal column.
- **A deal's Tasks** (`Profile.jsx`, was Next steps): its open tasks on Pipeline › Demos (the ones that came from Clients ›
  Demos included) and older ones on Operations or Outreach (`dealTasks()`); **Add task** opens New task with the deal
  preset and Pipeline › Demos the only place, and every field: name, Deal, Owner, Priority, Due, Also on, **Status**,
  Department and a first **Update** (posted as the task's first update). New task has Status and Update everywhere. A
  client's profile says Tasks / Add task too.
- **No automatic row**: 0016 drops 0014's `deal_demo_row` trigger and function (if 0014 ever ran); demo mode no longer
  adds one (`dealDemoRowLocal()` removed from `src/lib/automations.js` and the store). Production never ran 0014, and
  skips it.
- **Release**: 0016 adds no table or column; the app opens without it (the board shows as Deal tasks until it runs, and
  Clients › Demos stays). Run it after the release is live. Check: `select name from public.boards where id =
  'dea15000-0000-4000-8000-000000000001';` gives `Demos`, and `select count(*) from public.boards where module =
  'clients' and name = 'Demos';` gives 0.
- **Tests**: `scripts/test-sync.mjs` (§25/§26: the board's columns, department, breadcrumb, `dealTasks()`, the seed and
  `migrate()` moving Clients › Demos; no automatic row); `scripts/test-db.mjs` checks 119–120 (0016: re-runs, the trigger
  gone, the move with updates and subtasks, same_audience back on; no row after; Operations' access; cross-module moves
  refused again).


## 27. 0017: My list at the top of the Dashboard; the day's meetings; no Carried over; a board's calendar shows this month

- **Why** (owner, 2026-11-15): the Dashboard should open with a plain list the person types into, not linked to anything,
  then Waiting on you, then the day's meetings; Carried over goes. The Posting schedule's calendar should show only the
  current month.
- **Owner's choices**: My list is a new personal list (its own lines: add, tick, edit, delete; kept until deleted, not tied
  to a day; private). The meetings are everyone's. Today's to-dos, My tasks and My notes stay below; Needs attention,
  Mentions and Tools stay in the side column.
- **My list** (`src/components/work/MyList.jsx`, rules in `src/lib/myList.js`): a card titled My list with the number of
  lines not done. A line has a checkbox (done lines are struck through and stay until deleted), its text (click to change
  it; Enter or leaving saves, Escape cancels, saving it empty deletes it) and Delete. **Add a line** at the bottom: Enter
  adds it at the end and keeps the box ready for the next. After a delete, focus goes to the next line (else the one
  before, else the add box). Text is one line, spaces collapsed, at most 500 characters (`cleanListText()`). Only on your
  own Dashboard (an admin looking at someone else's sees none).
- **Moving lines** (owner, 2026-12-02): Move up / Move down on each line (focus stays on the arrow; the ends are off),
  and on a computer drag a line by its grip, dropping it before or after another (its own drag type, so board drags
  don't land there). The store's `moveListItem(id, beforeId)` numbers your lines 0, 1, 2… in the new order
  (`placeLine()` in `src/lib/myList.js`); `my_list.position` already existed, so no migration.
- **State and table** (0017): `myList: [{ id, user, text, done, position, createdAt }]` ⇄ `public.my_list` (`id`,
  `user_id → profiles on delete cascade`, default `auth.uid()`; `text` ≤ 500; `done`; `position`; `created_at`). Synced,
  with `since: '0017_my_list.sql'`: until 0017 runs Cortex opens, My list is hidden and admins see which file to run.
- **Private, enforced twice**: RLS lets a person select, insert, update and delete only rows where `user_id = auth.uid()`
  (and `is_staff()`): admins and the SuperAdmin see only their own too. `protect_my_list` keeps `user_id` and
  `created_at` on update. The store's `addListItem(text)` / `updateListItem(id, { text?, done? })` /
  `removeListItem(id)` act only on `state.me`'s lines, refuse empty text and do nothing until 0017 has run.
- **The day's meetings** (`src/components/work/DayMeetings.jsx`): for the Dashboard's day (Today's meetings, Yesterday's,
  Tomorrow's, or the date), everyone's Google meetings (read on demand, as the Calendar page does) and the team's
  meetings, events and reminders (`calendar_events`), from `collectEntries()` filtered by `meetingsOn()`: all-day first,
  then by time; a Private or Confidential Google meeting stays Busy. A Google meeting several teammates share (a
  `calendar_meetings` row each, same `google_id`, now read with the meetings) is one row with all of them; Busy copies
  are never merged (nobody sees who shares a Private meeting), and a copy at another time stays apart. Each row: colour, time (or All day), title, who's on it. The title links to the
  Calendar. Empty: No meetings. Opening the Dashboard syncs Google when the last sync is over 10 minutes old and someone
  is connected, as opening the Calendar does (`syncDue()`, `SYNC_STALE`), then reads the day again (live mode). A sync
  already running in the tab is shared (`liveCalendar().sync`) and waited for (`pending()`): the Dashboard or the
  Calendar opened during it reads again after it, whatever the status says (it looks fresh once its first person is
  saved).
- **Dashboard order** (left column): My list, Waiting on you (when there is any), the day's meetings, Today (to-dos and
  Add). Carried over is gone (undone to-dos from earlier days are no longer listed on the Dashboard; the day navigator
  still shows them on their day), and with it `TodoList`'s move button and day column. The KPIs, side column, My tasks
  and My notes are unchanged.
- **Reminders follow the day** (0017 redefines `ensure_todos`, as 0004 plus one step; `ensureTodosLocal` in the demo):
  "Approve invoices" is made only while no undone one exists, and counted on Carried over to stay in sight, so without
  it the reminder would vanish after its first day and never come back. Now, when the day's to-dos are made, an undone
  automation to-do from an earlier day (Approve invoices, the bank screenshot, Prepare contract, a follow-up) moves to
  that day, after its to-dos, oldest first, keeping its ref. One per ref (the newest: a contact can have follow-ups on
  several days, and a person has one to-do per ref and day), none when that ref already has a to-do on that day or
  later, never back to an earlier day. Routine (made again each day), manual and Do today to-dos stay on their day.
  `ensure_todos` returns the rows added or moved. A bank screenshot reminder moved on from an earlier week shows that
  week after its title ("week of 9 Nov", `bankWeekOf()`), so it isn't taken for this week's.
- **A booking gets its own to-do** (0017 redefines `contact_pipeline`, as 0008 but for the ref; `contactPipelineLocal`):
  a person has one automation to-do per ref and day, so a follow-up already on the day (moved on to it, or made and
  ticked earlier that day) used to stop "Prepare: meeting with …". Now the follow-up keeps `contact:<id>` and the
  booking's to-do is `meeting:<id>`. An existing to-do is never changed or reopened, whichever way the status goes.
- **A board's calendar** (`BoardCalendar.jsx`, `boards.calendar`, §15): one full-width month, the current one, titled
  with its name; the count is that month's posts. The months around are on the team Calendar. `MonthGrid` lost its
  compact mode.
- **Release**: run 0017 **before** publishing, and publish straight after its check. The app live now copes with it (it
  syncs only the tables it knows, and the moved reminders show in its Today; in the minutes before the release, an older
  week's bank reminder there has no week label), while the new app without it would keep 0004's `ensure_todos`, so an
  unticked "Approve invoices" would stay out of sight on its first day. `my_list` still has `since`, so the new app opens
  either way. Check: `select to_regclass('public.my_list');` gives `my_list`.
- **Tests**: `scripts/test-sync.mjs` (the `my_list` mapping and `since`, `cleanListText()`, `listOf()`, `meetingsOn()` with
  shared and Busy meetings, `syncDue()`, reminders following the day in `ensureTodosLocal()`, `bankWeekOf()`,
  `contactPipelineLocal()` after a move, the seed and `migrate()`);
  `scripts/test-db.mjs` checks 121–124 (0017 whole, again and statement by statement, its done row, RLS, four policies,
  realtime; own lines only for staff, admins and the SuperAdmin; no inserting for someone else; `protect_my_list` keeps
  `user_id` and `created_at`; a deactivated person gets nothing, not even their own lines; `ensure_todos` moving
  reminders: one per ref, after the day's to-dos, never back, again nothing, with its routine, bank and Approve invoices
  steps as 0004; `contact_pipeline`: the booking's own to-do beside a moved follow-up, nothing ticked reopened).

## 28. Posting types: Features, Industry, Internal, Clients, Other (no migration)

- **Why** (owner, 2026-11-15): the Posting schedule's **Type** options become Features, Industry, Internal, Clients and
  Other (were Industry, Sponsorship, Projects, Staff internal).
- **Where**: `BOARD_SCHEMAS.marketing`'s `type` label column (`src/data/boards.js`), so every Marketing board has the same
  list. Colours: Features purple, Industry gold (as before), Internal pink (Staff internal's), Clients teal, Other grey.
- **Existing posts**: types are words stored on each task (`values.type`). The one live post with a type is set to Clients
  in the app (owner, after the release); an old word anywhere else shows as an uncoloured pill until someone picks a new
  type. The demo seed uses only the new types.
- **Tests**: `scripts/test-sync.mjs` §28 (the five options in order, each coloured; the seed uses only them).

## 29. Operations is called Projects again (no migration)

- **Why** (owner, 2026-11-15): the module shown as Operations since §18 is called **Projects**.
- **What**: `MODULE_LABELS.projects` (`src/lib/boards.js`) and `BOARD_SCHEMAS.projects.title` (`src/data/boards.js`) say
  Projects, so the sidebar, breadcrumbs (`whereOf()`), the Department options and filters and Settings → Team do. The key
  (`projects`), Department values and access rows never changed, so no data moves. Sections §18–§28 say Operations.

## 30. Settings → Export: everything as one spreadsheet (no migration)

- **Owner's ask** (2026-11-30): "all data in the entire app", out of Cortex.
- **App**: Settings → **Export** (admins, as all of Settings): **Export all data** downloads `cortex-export-<day>.xlsx`, a
  Contents sheet (each sheet and its row count) then a sheet per synced table in `TABLES` order, as the database holds
  the rows (`flatten()`; a table whose migration hasn't run is left out), then the data read on demand in full: Outreach's
  sheet rows (every logged email), the Gmail cold threads and the Google Calendar meetings (each listed as not read when
  its read fails). People's ids show as their names everywhere but People; a task's values are JSON. It exports what the
  admin can see (RLS decides: someone else's My list lines are never in it). Rules in `src/lib/exportData.js`; the file is
  written by `write-excel-file`, loaded only when exporting.

## 30. Events: Location, Industry and Rating (no migration)

- **Why** (owner, 2026-12-02): the 2027 industry events (a Google Doc of 18: date, event, location, industry, rating) go on
  Marketing › Events with their own columns, owned by Josh, due on their start day (a month-only date on the 1st; TBC
  and Various undated), grouped by month plus Date TBC.
- **Columns**: `location` (text), `industry` (text) and `rating` (label: Essential, High, Medium) in
  `BOARD_SCHEMAS.marketing`, after Due and before Department. They are `sparse: 'board'`: `usedColumns()`
  (`src/lib/boards.js`, used by `TableView` and `ItemDrawer`) shows one in a board's table and drawer only once a task
  on that board has a value in it, so the other Marketing boards look as before. The Deal column stays `sparse: true`
  (hidden in tables until used, always in the drawer so the first can be set). Where Location shows (its `lead`), the
  date and Location come first, before Status (owner, 2026-12-02), in the table and the drawer; elsewhere Due stays
  after Approval.
- **Data**: the events are loaded with SQL run in the SQL editor (not in this repo): one transaction, re-runnable (groups
  and tasks reused by name), owner Josh, Type Industry, each event's website as its first update.
- **Tests**: `scripts/test-sync.mjs` §30 (the columns and where they show; the Deal column in the drawer; the demo's
  Events board shows them, its Posting schedule doesn't).

## 31. 0018: a HubSpot-style CRM — Companies, Contacts and Deals

- **Why** (owner, 2026-12-03): Pipeline, contacts and clients should work like HubSpot, in Cortex's own look: one
  Companies object for prospects and customers (Customer is a lifecycle stage; a customer's invoices, contracts and usage
  are tabs of its record), Contacts that belong to a company, Deals linked to a company and its contacts, index tables
  with search, filters and columns, three-panel record pages, and Closed won / Closed lost after Proposal sent.
- **Companies are `clients`**: `lifecycle` (`lead | opportunity | customer | former`; every row before 0018 is a
  customer), `domain`, `phone`, `city`. Invoices, contracts, usage and billing keep their `client_id`.
- **Contacts are `client_contacts`**: `client_id` may be empty (no company yet); new `owner_id`, `lead_status`,
  `created_at`. Billing contacts are still the ones marked Billing.
- **Deals**: `company_id` (the deal's company, any lifecycle), `contact_ids` (its contacts), `close_date`, `lost_reason`.
  `client_id` keeps its meaning (won and made that client), so 0012's Make client triggers are unchanged.
- **Access** (RLS ⇄ `companyLevel()` in `src/lib/crm.js`): customers follow Clients access; a prospect follows Clients
  access or Pipeline's (Pipeline view reads it, Pipeline edit adds, changes and deletes it, its contacts and its notes),
  and only Clients edit makes one a customer. A contact follows its company's; one with no company, either module's.
  `public.crm_prospect()`, `crm_view_company()`, `crm_edit_company()`.
- **Screens**: **Contacts** (`#/contacts`, `src/pages/Contacts.jsx`) and **Companies** (`#/companies`,
  `src/pages/Companies.jsx`) in the menu for whoever sees Pipeline or Clients; **Pipeline** (`src/pages/Pipeline.jsx`)
  keeps its place. Each is an index (`src/components/crm/IndexTable.jsx`: view tabs such as All / My / Unassigned,
  search, filters, Edit columns, sortable headers, bulk owner / lead status / delete, pages of 50) and a record page
  (`#/contacts/<id>`, `#/companies/<id>`, `#/pipeline/<deal id>`; `src/components/crm/Record.jsx`): the record and its
  properties on the left (edited in place), activity in the middle (Tasks, Timeline, Links from §19; a customer's
  Invoices, Billing, Contract, Usage and Access as tabs, `ClientSection`), associations on the right (company, contacts,
  deals, each with Add / Remove). Pipeline is a board (a column per stage with count, total and weighted amount; Closed won
  and Closed lost last) or a table; Create deal / contact / company (`src/components/crm/CreateForms.jsx`) can make a new
  prospect on the way. The deal drawer (`DealProfile`) is gone.
- **Closed won** (`convertDeal`, Pipeline and Clients edit, as Make client): the deal's company becomes a customer in
  Onboarding and the deal its client's (`client_id`); a deal with no company makes one as Make client did. **Closed lost**
  asks for a reason. A won deal's stage doesn't change. Clients (its list, Usage, Expenses, Import usage) lists customers
  only (`isCustomer`).
- **0019** (`0019_crm_backfill.sql`), run **after** the release is live: every existing deal gets its company (a deal
  made a client: that client, Closed won; others the company of the same name, else one new prospect per organisation, a
  lead in Opportunities, else an opportunity) and the outreach contact it came from as its contact; Closed won on a
  prospect gets the contract to-do (`client_contract_todo_won`, mirrored by `clientCreatedLocal` in demo mode). The demo
  does the same once (`crmObjectsDemo` in `src/data/seed.js`).
- **Order**: the release went out before 0018 ran (owner, 2026-12-03), so it copes without it: `columnsSince` in `TABLES`
  (`CRM_0018` in `schema.js`) has the sync engine's `probe()` look for the new columns, leave them out of every write
  (`<table>#columns` in `missing`) and the store refuse what needs them (`crmReady()`: prospects, contacts at no
  company, a deal's company, contacts, close date and lost reason); admins see the notice naming 0018. Run 0018, reload,
  then run 0019.
- **The backfill runs in the app** (owner, 2026-12-03: "do everything automatically"): once 0018's columns are there, the
  SuperAdmin's Cortex links every deal with no company (`linkDealsToCompanies()` in `src/lib/companies.js`, the store's
  `linkCrm`, run by `CrmLinker` in `App.jsx`, live mode only), the same rules as 0019's SQL, and does it again for deals
  added since (Outreach's automation adds them with no company). 0019 is then only needed for its trigger (Closed won on a
  prospect gets the contract to-do); running it does no harm.
- **Import, export, last activity** (2026-12-03): Settings → Import has **CRM contacts** (`people` in
  `src/lib/importers.js`: HubSpot / Apollo export headers, first and last name joined; the store's `importPeople`: each
  at its company by name, a company not in Cortex yet added as a lead, a person already here by email or by name at the
  same company skipped), opened from Contacts' **Import** (admins). Every index has **Export** (the rows and columns as
  shown, `toCsv()` in `src/lib/csv.js`, formula-looking cells defused). Companies and Contacts show **Last activity**
  (`lastActivity()`: the latest note, meeting or link on the company or its deals). A list keeps its tab, search,
  filters, sort and columns while Cortex stays open (`memory`; not across reloads).
- **Tests**: `scripts/test-db.mjs` §130–133; `scripts/test-sync.mjs` *crm (0018, §31)*, *crm: CRM contacts import*,
  *crm: linkDealsToCompanies*.

## 32. Speed and a calmer look: the ⌘K bar, quick add, keys, Needs attention (no migration)

- **Why** (owner, 2026-12-03): "the best internal tool in the world: efficient, reads our emails, creates tasks, a modern
  design". This section is the speed and design part; §33 is the email part.
- **⌘K bar** (`src/components/CommandBar.jsx`, mounted in `App.jsx`; the sidebar's **Search** and the phone header's
  search button open it): searches pages, boards, tasks, companies, contacts, deals and invoice numbers the viewer may
  see (each with its own rule: `canViewBoard`, `canViewCompany`, Pipeline / Clients view), newest-first nothing, done
  tasks last; Enter opens. Typing a task offers **New task**, first when the words read as a task (a date, priority,
  @owner or #board) or nothing matches, else after the matches.
- **Quick add** (`parseQuickAdd()` in `src/lib/quickAdd.js`): a date (today, tomorrow, a weekday: the next one, next
  fri, next week, in N days / weeks, 15 Dec, Dec 15th, 2/1 day first, ISO), `!urgent` / `!high` / `!medium` / `!low`
  or p1–p4, `@name` (first name, or @me), `#board` (the start of a board's name, spaces left out); the last date in the
  words wins, and "by / on / due / before" goes with it. The task goes on the #board, else the typist's own page, else
  their first editable Projects board, first group, owned by the @name or them, through `addItem` (so `boardValues` and
  the board's rules apply).
- **Keys**: ⌘K / Ctrl+K anywhere; when not typing, `/` or `c` opens the bar, `?` lists the keys, `g` then a letter
  goes to a page (d Dashboard, k Calendar, t Team, c Contacts, o Companies, p Pipeline, l Clients, e Outreach, s Settings),
  only pages the viewer has.
- **Needs attention** ranks by its worst reason (`ATTENTION`), then priority, then the longest overdue; chips filter by
  reason with counts; **Move N overdue to <date>** moves every overdue task on boards the viewer edits (`updateItem`).
- **Design**: `src/styles/index.css` restyles the existing classes: a quiet dark canvas with a faint accent glow (the
  photograph is retired), solid surfaces (`--surface`, `--line`), one accent (`--accent` #5b63f6), muted status pills (a
  dark veil over the status colour, 8px radius), quieter chips, fields with an accent focus ring, page titles 26/30px,
  KPI tiles as plain cards with a coloured dot. `.surface-pop`, `.kbd` and `.chip-xs` are new.

## 33. 0020: the AI inbox — your own email turned into suggested tasks

- **Why** (owner, 2026-12-03): "read our emails, create tasks if need be … do all now", which signs off reading message
  bodies for this, in memory only.
- **Connect**: anyone connects their own Gmail from the Dashboard's **Inbox** (google `connect` purpose `inbox`:
  `openid email gmail.readonly`, include_granted_scopes, back to `#/dashboard?inbox=…`; the callback needs
  gmail.readonly, else `inbox_scope` and nothing saved, then rpc `inbox_share` sets `private.google_accounts.inbox`).
  **Disconnect Gmail** (rpc `inbox_stop`) deletes their suggestions and the flag; a connection kept for something else
  stays, one only for this is removed.
- **Read** (google `inbox-triage`, the caller's own mail only): while their Dashboard is open, on opening and every 10
  minutes, and on **Check now**. New mail since the read mark (`inbox_checked_at`; the first time the last two days), at
  most 15 messages, Inbox only, not Promotions / Social / Forums. Each message's text (plain, else HTML stripped, quoted
  history cut, 4,000 characters) goes to the AI model (§45: Kimi with `KIMI_API_KEY`, else Claude with `ANTHROPIC_API_KEY`) with
  today's date and the team; Claude answers action / fyi / ignore and, for an action, the task, a one-line summary, due,
  priority and owner. Own mail is never sent. Only actions are saved (rpc `inbox_save`), with the sender matched to a
  contact (email) or company (domain, never webmail) and that company's one open deal from what the caller sees
  (`context` from the app). Then the read mark moves to the newest message read; a failure leaves it, so the mail is read
  again next time.
- **Kept**: sender name and address, Claude's summary, the suggested task, matches, Gmail ids (for **Open in Gmail**), when
  it arrived. Never the subject, body, snippet or attachments, and no message text in the function's logs.
- **Use** (`src/components/work/Inbox.jsx`, top of your own Dashboard): Accept puts the task on the owner's own page (or
  yours, or your first Projects board; Edit picks another board, owner, due, priority), its first update says who wrote
  and what they want, and a Clients / Deal column gets the company / deal (store `acceptSuggestion`, `boardValues`);
  Dismiss hides it.
- **Private**: `inbox_suggestions` RLS lets only its person read and write their rows (admins included); `inbox_protect`
  keeps what Claude wrote; `inbox_share` / `inbox_job` / `inbox_save` are the function's (secret key).
- **Order**: the release works before 0020 (`since: '0020_inbox.sql'`: the Inbox stays hidden); after 0020 without
  AI key (§45) it says what to add. The demo shows sample suggestions (`inboxDemo` in the seed).
- **Tests**: `scripts/test-db.mjs` §134; `scripts/test-google.mjs` *inbox-…*; `scripts/test-sync.mjs` fixture.

## 34. The morning brief and the installable app (no migration)

- **Brief** (`morningBrief()` in `src/lib/brief.js`, `src/components/work/Brief.jsx` on your own Dashboard, today only):
  up to six lines, most pressing first: your overdue tasks, what is due today, inbox suggestions waiting, invoices
  awaiting approval (admins), your open deals past their close date, and deals quiet for 14+ days (no note, meeting or
  link on the deal or its company, nor a last contact). Each opens where to act. Nothing stored, no AI.
- **App**: `public/manifest.webmanifest` (standalone, dark, starts on the Dashboard), icons `icon-192.png`,
  `icon-512.png`, `apple-touch-icon.png`, and the meta tags in `index.html`: Add to Home Screen on a phone, Install on
  desktop Chrome or Edge. No service worker (Cortex needs the network anyway).

## 35. 0021: automation rules — "when this happens, create that task"

- **Why** (owner, 2026-12-03): routine follow-ups should make themselves.
- **Rules** (`automation_rules`, `state.rules`; `src/lib/rules.js`; Settings → **Automations**, admins): when a deal is
  created, a deal reaches a stage (Closed won and Closed lost included), a task reaches a status (on any board or one
  board), or a company becomes a lifecycle stage, create a task: its name with `{deal}`, `{company}`, `{task}` and
  `{stage}` filled in, on a chosen board, owned by the record's owner, whoever made the change, or a teammate (someone
  inactive → whoever made the change), due in N days, with a priority. The task's first update says which rule made it,
  and it gets the deal / company in the board's Deal / Client column.
- **How they run**: never in the background. The store runs an event's rules inside the action that sets it off
  (`addDeal`, `moveDeal`, `convertDeal`, `updateItem` on a status change, `updateCompany` on a lifecycle change), as the
  person making the change (`runRules`): a board they can't edit is passed over, and an open task with the same name for
  the same deal or company isn't made twice. A task a rule makes doesn't set off other rules.
- **Access**: everyone reads rules (they run in everyone's actions); only admins write them (RLS ⇄ the store's `admin`).
- **Order**: the release works before 0021 (`since: '0021_rules.sql'`: no rule runs, Automations says what to run). The
  demo has three rules (`rulesDemo`).
- **Tests**: `scripts/test-db.mjs` §135; `scripts/test-sync.mjs` *automation rules*.

## 36. 0022: the schedule — the inbox overnight and a daily digest

- **Why** (owner, 2026-12-03): the AI inbox should read mail without Cortex open, and each person should get their day by
  email.
- **The schedule** (0022): pg_cron runs `private.cron_tick()` every 10 minutes (job `cortex-tick`), which posts
  `{ token }` to the google function's `cron` route with pg_net. The address is saved by the first admin who opens
  Cortex after 0022 (`ScheduleRegister` in `App.jsx` → store `registerSchedule` → rpc `cron_set_url`, only an
  `https://<ref>.supabase.co` address); the token is random, made by 0022 in `private.cron_settings`, and the function
  checks it with rpc `cron_check` (secret key). Nothing to type in.
- **`cron` route** (no JWT; the token instead): with an AI key (§45), everyone whose inbox is connected
  (rpc `inbox_people`, least recently read first, up to 20 a run, within 50 s) is read exactly as `inbox-triage` reads
  the caller's, with what the database knows to match senders (rpc `cron_context`). Then the digests due
  (rpc `digest_due`: active people with an email, weekdays from 07:30 their time, once a day): their overdue tasks and
  today's (they own; a `due` or `date` value) and waiting suggestions, sent from the Gmail of the admin connected for
  sending (rpc `digest_sender`, the SuperAdmin first; `digestEmail()`), marked with rpc `digest_mark`. A day with nothing
  sends nothing; a failed send isn't marked, so the next run tries again.
- **Tests**: `scripts/test-db.mjs` §136 (with stand-ins for pg_cron and pg_net); `scripts/test-google.mjs` *cron…*,
  *digestEmail*.

## 37. Forecast, duplicate companies and quick peek (no migration)

- **Forecast** (Pipeline › Forecast): open deals by close month (`forecast()` in `src/lib/companies.js`): Late, the next
  six months, Later and No close date. Each bar is the total; the solid part is weighted by the stage's probability.
  Click a bar to list its deals.
- **Duplicates** (Companies, admins): `duplicateGroups()` groups companies by name key (lower case, without Pty, Ltd, Inc, Group-style
  words or punctuation) or domain. Merge keeps one and folds a **prospect** into it
  (`mergeCompanies(keepId, dropId)`): contacts (deduped by email), deals, notes and board tasks move, empty fields are
  filled, then the prospect is removed. A customer is never the one removed.
- **Quick peek**: Contacts, Companies and the Pipeline's table have a Preview button on each row (`peek` on
  `IndexTable`, `src/components/crm/Peek.jsx`): the record's key properties, associations, open tasks and latest notes in
  a side panel, read-only, with Open to go to the record. ↑ / ↓ (or k / j) step through the list as filtered and sorted.

## 38. Edit in place from the lists (no migration)

Contacts (owner, lead status), Companies (owner, lifecycle) and the Pipeline's table (stage, owner) change right in the
row: the pill or owner is a native select (`InlineSelect` in `src/components/crm/Record.jsx`), saved through the same
store actions as the record page, so the same rules hold. A row you can't edit shows as before. Only Clients edit makes or
unmakes a customer; a deal's stage goes through the board's own move, so Closed won and Closed lost still ask first, and a
won deal stays won.

## 39. Deals in bulk and recent records (no migration)

- **Deals in bulk** (Pipeline › Table): select rows to assign an owner, set a priority, move to an open stage or delete.
  A won deal keeps its stage and is never deleted here; Closed won and Closed lost are set one deal at a time, since
  they ask first. Pipeline edit, as for one deal.
- **Recent** (the ⌘K bar, nothing typed): the last five contacts, companies and deals you opened, newest first, that
  still exist and you still see. Kept in memory while Cortex is open, never in storage.

## 40. Lists on phones and from the keyboard (no migration)

- **Phones**: below `md`, `IndexTable` shows each row as a card (the name, then the next four shown columns, still
  editable in place) instead of a table that only had room for names.
- **Keys** (desktop, nothing typed, no dialog open): j / k move a highlighted row, Enter opens it, Space or p previews it,
  x selects it. Listed under ? in the ⌘K bar.

## 41. Pipeline reports (no migration)

Pipeline › Reports (`pipelineReport()` in `src/lib/companies.js`), for the deals the Lead and Owner filters leave: win
rate (won ÷ closed), average won deal, open and weighted pipeline; the funnel (deals that reached each open stage, won
included, lost left out since where a deal was lost isn't kept, and the share that went on from the stage before); and
open, weighted, won and win rate by owner and by lead. From deals as they are now: no history by month until deals keep
when they changed stage.

## 42. Deals import with company and close date (no migration)

Settings → Import → Deals reads a deal's **Company** (HubSpot's "Associated Company", "Company name", "Account name") and
**Close date** (0018's columns). The company is matched by name; one not in Cortex yet comes in as an opportunity when
the importer may add one (not for a row that's already a deal here). Before 0018 has run, both are left out. The Name
is required, so when another field took the only header it matches (a file whose one "Company" column is the deal's
name), `autoMap` gives it back to the name.

## 43. 0023: deal stage times

- **Why** (owner, 2026-12-04, "continue with everything"): Reports by month, days in stage and where lost deals dropped
  out need the time a deal changed stage, which nothing kept (§41).
- **The columns** (`deals`): `created_at` (added), `stage_at` (entered its stage), `closed_at` (reached Closed won / Closed
  lost or was made a client; cleared on reopening), `lost_from` (the stage it was lost from). Only the `deal_stage_times`
  trigger sets them, on every insert and update, whoever writes (the app, Make client, SQL loads); a write can't set them.
  Existing deals take their last change (`updated_at`, which the backfill leaves alone) for all three.
- **In the app**: the deals table's `serverColumns` in `schema.js`, read into state like any column and never sent, so the
  release reads them before 0023 has run (they're empty, and what needs them hides); `serverSince` makes `probe()` put
  `deals#server` in missing, and admins see the file to run. The echo of a write leaves them out (`sigOf`), so a trigger
  changing them doesn't look like someone else's edit. Demo mode runs the same rules in `mutate` (`stampDeals()`).
- **What shows**: days in stage on board cards, the table (Days in stage; Create date and Closed on to add), the record and
  the preview; **stuck** (`STUCK_DAYS`, 30 days in one open stage) in amber, in Reports' Stuck list and in the morning
  brief; Reports' **Closed by month** (won amount, won and lost, average days from added to won) and the average days to
  win; the funnel counts a lost deal up to the stage it was lost from.

## 44. Draft reply (no migration; the google function, no new Google permission)

- **What**: on an AI inbox suggestion (§33), the reply button opens a box for what the reply should say (optional) and
  **Draft reply**. The google function's `inbox-draft` reads that one message from the person's own Gmail with the
  read-only access they already gave (their own token, so nobody else's) and has the AI model (§45) write the reply
  (`draftPrompt()`: plain text, short, no invented facts, `[placeholders]` for what only the writer knows; the email and
  the steer are data). The reply comes back to the screen in an editable box with **Copy** and **Open in Gmail** (Gmail's
  compose window filled in: to the Reply-To else the sender, `replySubject()` "Re:" once). Cortex never writes to Gmail
  and never sends.
- **Privacy**: as §33, the message and the reply are only in memory and on the person's screen; nothing goes into
  Cortex's database or the logs.
- **Why not a Gmail draft**: that needs `gmail.compose`, a change to the Google OAuth setup the owner chose not to make
  (2026-12-04). `INBOX_SCOPES` stays `gmail.readonly`.
- **Before the function is redeployed** the route doesn't exist ("Not found."): the store says an admin needs to
  redeploy it. Demo mode: "Google works in live mode only."

## 45. Kimi as the AI model (no migration; function secrets)

- **Why** (owner, 2026-12-04): use a Kimi API key rather than Anthropic's.
- The google function's AI calls (`claude()`: triage §33, draft reply §44, the schedule §36) use **Kimi** (Moonshot AI's
  OpenAI-compatible Chat Completions, `https://api.moonshot.ai/v1/chat/completions`, Bearer key, model `kimi-k3`) when
  `KIMI_API_KEY` (or `MOONSHOT_API_KEY`) is set; else Anthropic's Messages with `ANTHROPIC_API_KEY`; else the inbox says
  what to add. Optional: `KIMI_MODEL`; `KIMI_BASE_URL` (https only, e.g. the China endpoint `https://api.moonshot.cn/v1`).
- The prompts are the same for both; only the status and the provider's error type are logged, never a prompt or reply.
- Email text sent for triage and drafts goes to Moonshot AI's API under Kimi's terms instead of Anthropic's.


## 46. 0024: emails on records

- **What**: a deal's and a company's **Timeline** has its emails in among its notes and meetings by day (All / Notes /
  Meetings / Emails, `timelineWithEmails()`); a contact's page lists its own as **Emails**. They are the outreach threads (0010, the team's connected
  mailboxes) with its contacts, matched by the contact's address (a deal: its own contacts and its company's). Each shows
  our subject, who sent it and to whom, how many emails we sent, the last date and Replied / Bounced / Auto-reply /
  No reply yet. As 0010: headers only, never message text. No change to the google function or Google permissions.
- **Rule** (one rule set): `crm_emails(p_contacts uuid[])` in 0024 (security definer: staff, and only contacts whose
  company the caller sees, `crm_view_company()`; at most 200, newest first) ⇄ `emailsForContacts()` in
  `src/lib/crmEmails.js` (demo mode). So a Pipeline viewer sees a deal's emails without Outreach access; Outreach's own
  tables keep their policies. Read on demand (`useStore().crm.emails(ids)`), never in synced state.
- **Before 0024** the function is missing and the section is hidden.

## 47. 0024: saved list views and remembered lists

- **Saved views**: on Contacts, Companies and the Pipeline's table, **Save view** keeps the shown tab, search, filters,
  sort and columns under a name; it becomes a tab after the built-in ones. Changing a saved view shows **Update view**
  and **Save as new**; the bin deletes it. At most 20 per list. `list_views` (0024) is private to its person, enforced
  twice: RLS `user_id = auth.uid()` (admins too) ⇄ the store's `addView` / `updateView` / `removeView` act only on
  `state.me`'s (`src/lib/listViews.js`). Hidden before 0024.
- **Remembered on this device** (no migration): where each list was left and the ⌘K bar's recent records now survive a
  reload, through the store's `readPref()` / `writePref()` (localStorage `cortex:pref:…`; screens never touch it).

## 48. 0024: proposals

- **What**: a deal's page has **Proposals**. **New proposal** makes a draft (`newProposal()`: P-YYYY-NNN, today, valid
  30 days, standard terms, one line at the deal's amount). The editor has title, number, dates, introduction, line
  items (ex GST), GST on/off and terms; **Print / PDF** prints it on the invoice's A4 sheet (Prepared for, items,
  totals, terms, an acceptance block).
- **Status**: Mark sent / Accepted / Declined / Back to draft (`statusChange()`). Mark sent moves an open deal to
  Proposal sent and makes its amount the proposal's ex-GST subtotal. Accepted offers **Won** (Closed won → Make client
  as usual); nothing else happens by itself.
- **Duplicate** makes a new draft from a proposal (`duplicateProposal()`: new number, today, valid 30 days). A company's
  page lists the proposals of all its deals (`proposalsOfCompany()`), each opening its deal.
- **Access**: `proposals` (0024) follows Pipeline: view reads, edit writes (`can_view('pipeline')` /
  `can_edit('pipeline')` ⇄ the store's `editing('pipeline')`). Deleting a deal keeps its proposals (deal link cleared).
  Hidden before 0024.

## 49. Proposal PDF and email (no migration)

- **PDF**: a proposal's **PDF** downloads it (`src/lib/proposalPdf.js`, pdf-lib, loaded on demand). The PDF and the
  printed copy both come from `proposalModel()` (`src/lib/proposals.js`); change proposal content there.
- **Email** (admins): sends the proposal with its PDF from your own Gmail, through the `google` function's `send` route
  that invoices use (gmail.send, already granted: no function change, no new Google permission). To is the deal's
  contacts with an address (else its company's, `proposalContacts()`), the draft from `proposalEmail()`. Sending a draft
  marks it Sent (the deal moves as Mark sent does), and the deal's timeline gets a note of who it went to. Staff never
  send, as with invoices.

## 50. Ticking a Do-today to-do finishes its task (no migration)

- A to-do made by **Do today** (`ref` `item:<id>`) finishes its task when you tick it: the task goes to Done through
  `updateItem` (so Done's automation rules run), where you can edit its board. Unticking never reopens the task.
  (`toggleTodo` in the store; §17 and §18, "Later, not built".)

## 51. 0025: task templates

- **What**: a template is a named set of tasks (name, priority, due N days after the start). Admins add, change and
  delete them in **Settings → Templates**. A deal's or client's **Tasks** has **From template**: pick a template, the
  owner and the start day, see the tasks and their due dates, and add them all (a deal's on Pipeline › Demos, a
  client's on a Clients board). The demo has Demo prep, Onboarding and Design update.
- **Rules**: `task_templates` (0025): everyone on the team reads, admins write (`is_admin()` ⇄ the store's `admin()`);
  items an array of at most 40. Each task is added by the store's `applyTemplate`, as the person using it, through the
  board's own rules (the owner must be able to edit the board, as with New task). Rules in `src/lib/templates.js`.
- **Before 0025** Settings → Templates says which file to run and From template is hidden.

## 52. Tags across departments (no migration)

- **What**: a task on a team board can carry **tags** (free labels such as *Video* or *Case study*, at most 8, 30
  characters each). A board shows its **Tags** column (before Department) once one of its tasks has a tag; the task's
  drawer always has it. Adding a tag suggests the ones already in use. **Tags** in the menu lists every tag with its
  open count, and a tag's tasks across boards (open first, by due date), each opening on its own board.
- **Rules** (`src/lib/tags.js`): `values.tags` (task values are JSON, so no migration), cleaned by `boardValues()`
  (`cleanTags()`: no '#', no repeats whatever the case) and kept only on boards with a Tags column (team boards: not
  personal pages or Work in Progress). The Tags page lists only tasks on boards you can see (`canViewBoard`), so a tag
  never shows a board's tasks to someone who can't open it.

## 53. Notifications (no migration)

- **What**: a **bell** on every page (next to the clocks; in the phone header) with how many are new. Its list, newest
  first: @mentions (chat and task updates), tasks handed to you that wait on you, tasks you handed over that were
  accepted, updates on tasks you own (by others, last 14 days), and your tasks due today or overdue (more than three
  overdue are one line, "12 tasks overdue", to the Dashboard). Each opens its task (or the chat). Opening the list
  marks them read.
- **Rules** (`src/lib/notifications.js`, `notificationsFor()`): worked out from state, nothing stored, only from boards
  the person can see; mentions are Mentions' own `mentionsOf()`. Due and overdue count as new at the start of your day,
  so they come back once a day while they last. "Read" is when you last opened the list, kept on this device by the
  store's `readPref` / `writePref` (`notif-seen:<user id>`).

## 54. Move a task from the keyboard (no migration)

- On a board's table, with a task's name focused, **Alt+↑ / Alt+↓** moves it one place up or down its group; off the
  top of a group it goes to the end of the group above, off the bottom to the top of the group below (a collapsed
  group opens). Focus stays on the task. Only for editors, and only while the table shows the board's own order (not
  sorted). The move is the same `placeItem` as dragging (`keyMovePlace()` in `src/lib/boards.js`).

## 55. 0026: a personal task order

- **What**: on your own Dashboard, **Alt+↑ / Alt+↓** on a task's name moves it in *your* order, inside its board's card
  and group; the board itself keeps its order for everyone. A card you've reordered has **Board order**, which puts it
  back. Tasks your order doesn't name yet (new ones) come first, in the board's order. Follows you across devices.
- **Rules**: `task_orders` (0026), one row per person: `items` (task ids, at most 2000). Private like My list: RLS
  `user_id = auth.uid()` (admins too only their own) ⇄ the store's `setMyOrder`, which writes only `state.me`'s
  (`src/lib/taskOrder.js`: `personalSorted()`, `movedOrder()`). Before 0026 the Dashboard keeps the boards' order.

## 56. 0026: tasks move between modules

- **What**: a task's **Board** menu (in its drawer) lists the team boards of every module you can edit, grouped by
  module, so a task can go from Projects to Marketing and so on. It keeps its values (a column the new board doesn't
  have just isn't shown there). Still never between a team board and someone's page, nor from one page to another, and
  groups still move only within a module.
- **Rules**: `same_audience()` (0026) ⇄ `canMoveTask()` (`src/lib/boards.js`); `board_update`'s checks are unchanged
  (edit where it is, write where it lands), and a moved task's `board_key` becomes its new board's module. Before 0026
  the menu offers only the task's own module (`crossModule`, from `useStore().missing`).

## 57. Also on from an @Name (no migration)

- An update that **@names** someone puts them on the task's **Also on** (§20): only people who can be put on it
  (active, can see the board, not the owner), never the author, never as Owner, and only when the author can edit the
  board (else the update is still posted). Replaces §17's "an @Name never changes who is on a task" for Also on; the
  Owner still never changes. (`alsoAfterMention()` in `src/lib/work.js`, run by the store's `addUpdate`.)

## 58. Recurring tasks (no migration)

- **What**: a task's drawer has **Repeats** (every day, week, 2 weeks, month, 3 or 6 months, year); a repeating task shows
  a small repeat mark by its name. Finishing it (however: the done box, Status, a Do-today to-do) adds the next one right
  after it, due one period after this one's due date (or after today if it had none): same name, owner, priority,
  department, tags, Also on, deal and client, subtasks unticked, no updates, Not started. Only once per task
  (`values.repeatedTo`), so reopening and finishing again adds no second.
- **Rules** (`src/lib/repeat.js`): `values.repeat` (`{ every, n }`), run by the store's `updateItem` as the person
  finishing it, through `boardValues()`; the next task keeps its owner without a hand-over to accept.

## 59. Workload (no migration)

- **Team → Workload**: each active person's open team-board tasks by when they're due: overdue, this week (from
  Monday), next week, the two weeks after, later, no date, with the open and urgent counts. Shading follows the count
  (overdue in red); a name opens that person's page. The chosen view (People or Workload) is kept on the device.
- **Rules**: `weeklyLoad()` (`src/lib/work.js`) over `prioritiesFor(…, { teamOnly: true })`, so each task keeps its board's
  access for the viewer.

## 60. Deal follow-ups (no migration)

- **What**: an open deal you own (admins: also deals with no owner) with no activity for 14 days shows in the bell
  ("No activity on … for N days", opening the deal) and in the morning brief. The bell's **snooze** hides it for 7 days.
- **Rules** (`src/lib/followUps.js`, `followUps()`): activity is the latest note, meeting or link on the deal or its company,
  the company's last contact, the deal's last stage change (0023) or its start. Snoozes are the person's, kept on the
  device (`readPref` / `writePref`, `deal-snooze:<user id>`), and both the bell and the brief leave snoozed deals out.

## 61. 0027: proposals as designed documents

- **What**: a proposal is laid out like AssetStack's designed client proposals: a blue
  **cover** (date line, headline, "Prepared for", a paragraph, up to four figures) and **sections**, each from a new page:
  an eyebrow, a heading, a lead and text, a band of figures (at the top or the end), cards as a **list**, **grid**,
  **boxes** or rollout **stages** (labels, tags, one highlighted), a table (✓ draws a tick), a callout and small print;
  a section can be a blue page. One section carries the **pricing** (the line items, totals and terms; else it gets a page
  of its own). The footer reads "AssetStack · partner · client" with the page number; the last page closes with the
  contact line. The proposal's drawer has **Details**, **Cover** and **Sections** (move, remove, add); **Preview** opens the
  PDF in a new tab, **PDF** downloads it, **Email** attaches it (§49).
- **Rules**: `proposals.cover` (object) and `proposals.sections` (array, at most 20) from 0027, cleaned by
  `src/lib/proposalDoc.js`; `proposalModel().doc` is what the PDF (`src/lib/proposalPdf.js`) draws. Before 0027 they're
  `columnsSince` (left out of writes) and the drawer shows the details only. A proposal made before has its title and
  introduction with the pricing. The printed HTML copy is gone: Preview is the PDF.
- **New proposal** starts from AssetStack's standard document (`STANDARD_DOC`, generic, with [brackets]) or a template.

## 62. 0027: proposal templates

- **What**: **Save as template** (in a proposal's drawer) keeps its title, introduction, line items, GST, terms, cover and
  sections under a name; **New proposal** then offers **Standard** and each template (with a bin to delete it). `[client]`
  anywhere in a template becomes the deal's company name.
- **Rules**: `proposal_templates` (0027): Pipeline view reads, edit writes (`can_view` / `can_edit('pipeline')` ⇄ the
  store's `editing('pipeline')`), keeps who made it. Client wording never goes in this repo: a client's template is loaded
  with SQL in the SQL editor, or saved from a proposal in the app.

## 63. Industry profiles for the standard proposal (no migration)

- **What**: the standard document fits the industry and application it's for. **New proposal** has an **Industry** select
  (local government, community housing, water and utilities, energy, transport and rail, healthcare and aged care,
  education, mining and resources, property and construction, defence and government estate, general), set from the
  company's (else the deal's) Industry and changeable; the Sections tab's **Start from the standard document** uses it too.
  Each profile words the cover, needs, questions, "what every asset gets", rollout stages and the default line item for
  that application (assets, portfolio, systems, plan names). Templates keep their own wording; only `[client]` is filled.
- **Rules**: `INDUSTRIES` / `industryByKey()` / `industryOf(sector)` / `standardDoc(industry)` in `src/lib/industries.js`;
  `newProposal({ …, industry })` and `docFrom(template, makeId, industry)`; the store's `addProposal(dealId, templateId,
  industry)`. Generic wording only, never a client's: a client's own document is a template loaded with SQL (§62).

## 64. Proposal tracking: opened, and no answer yet (0028 for opens)

- **What**: a proposal emailed from Cortex says when its reader opens it: its row and drawer read "Opened 5 Dec" or
  "Opened 3 times, last 5 Dec", and the bell says "Coastline opened proposal P-2026-004". A proposal **sent** five days ago
  or more with no answer (not accepted or declined, its deal still open) is in the bell ("No answer to P-2026-004 for …
  after 7 days", snooze for a week) and the morning brief. Both go to the deal's owner (admins: deals with no owner; a
  proposal with no deal: who made it).
- **Rules** (opens): `proposals.opened_at` / `last_opened_at` / `open_count` (0028) are the table's `serverColumns`, set
  only by `proposal_opened(token)` (the secret key; a person's write never changes them, a new proposal starts unopened).
  Email asks for the proposal's token (`proposal_track_token()`, Pipeline edit; the token lives in
  `private.proposal_tracks`, out of the app's reach) and the `google` function's `send` adds an HTML copy of the text with a
  1×1 image from its `open` route, which counts the open and always answers with the image. Nothing about the reader is
  kept, only when; opens within 10 minutes count once. Mail apps that load images on their own (Apple Mail's privacy
  protection) or block them can make it early or never: it's a hint, not proof. Before 0028 the email goes without it.
- **Rules** (no answer): `proposalFollowUps()` / `proposalOpens()` / `looksAfter()` in `src/lib/followUps.js`, the bell's
  `waiting` and `opened` kinds (`notificationsFor()`), the brief's `proposals` line; snoozes share the deals' (`p:<id>`).

## 65. Phone and bell polish (no migration)

- **Phone menu**: the page and board rows fade at the edge that has more (`useEdgeFade()`, `.edge-fade`), and the current
  page's chip scrolls into view.
- **Deal record**: on a phone the stages are one **Stage** picker (desktop keeps the stage bar); **Delete deal** moved to
  the record card's **More** menu. Empty Tasks, Proposals, Timeline and Links show only their heading and buttons (the
  "none yet" line is for people who can't add).
- **Proposals**: titles and section headings wrap to two lines instead of being cut off.
- **Bell**: tabs (All, Mentions, Tasks, Sales) once there are two kinds, **Mark all read**, and a snooze says
  "Snoozed … until …" with **Undo**.

## 66. First emails: Kimi writes, Gmail keeps the draft (0029)

- **What**: on a prospect company's record, **Email** picks one or two of its contacts, says whether the organisation can be
  emailed (not on the never-email list, not a customer, never replied, never emailed, no other first email), and **Write
  with Kimi** researches and writes the email. It opens in **Outreach → First emails**: edit the subject and text, see the
  fact it rests on (the quoted sentence, its page, its date, where it was checked), then **Save to Gmail drafts** puts it in
  the drafts mailbox's Gmail Drafts. Send it from Gmail by hand, in their business hours, 2 to 3 minutes apart, then **Mark
  sent**. **Drop** frees the organisation for another one. Cortex never sends outreach email.
- **The email** (the playbook's Style A): "Hey Brett and Mitch,", the fact and a question about one job it brings, the client
  line and "I'd love the chance to show you how that could work for [company].", one capability sentence, the opt-out line
  (outside the home market), the ask, a soft close (home market only), the sign-off. Kimi writes only the fact sentence, the
  question and the subject, and picks the capability from the list; every fixed line is put in word for word
  (`assembleBody()`).
- **Research** (`outreach-write`): three differently worded Kimi searches (`/v1/tools/search_pro`) from `hook_months` ago;
  Kimi picks up to three facts, each with one sentence quoted from a result; the first whose quote is on its page (Kimi's
  `/v1/tools/fetch`), or else in the result itself, is used (`hook.verified` page | search). A dated fact older than the
  window becomes a standing one (no date words). One retry when Kimi's parts break the rules. Nothing is stored by the
  function.
- **Checks** (`lintDraft()`, before Gmail; the function refuses the hard ones again): no dashes of any kind, square brackets,
  placeholders, links or exclamation marks; subject 2 to 6 words without brackets; the playbook's banned phrases and the
  voice's own; the client line and (outside the home market) the opt-out line word for word; one or two recipients.
  Warnings: words outside 70 to 100, an opening line another draft uses.
- **Who can't be emailed**: `outreach_check()` (0029) ⇄ `blocksFor()` (demo): the never-email list (an address or domain,
  until a date or for good), a customer or former customer with the domain, a reply from anyone there (subdomains too:
  warm), a first email already sent (contacted), another draft not dropped (also a unique index). Domains group through
  **Same organisation** (alias → organisation's domain). Free mail never stands for an organisation.
- **Data**: `outreach_voice` (one row; Outreach view reads, the SuperAdmin writes: written as, drafts mailbox, client lines,
  show-you line, opt-out, asks and closes taken in turn, sign-off, capabilities tagged by industry, banned phrases, home
  market domain ending, oldest fact in months), `outreach_drafts` (Outreach edit; `gmail_draft_id` / `saved_at` only by
  `outreach_draft_saved()`; a person never changes the words of one that isn't a draft), `outreach_suppress`,
  `outreach_aliases`. The mailbox connect asks for `gmail.compose` too (drafts only); `outreach_draft_mailboxes()` says which
  connections have it.
- **Not yet**: follow-ups, reply drafts, the learning loop and Apollo lookups (the playbook's routines keep those for now).

## 67. Daily drafts: 200 first emails a day into Gmail (0030)

- **What**: once **Daily drafts** is on (Settings → Outreach, the SuperAdmin), Cortex writes up to the day's number (200 by
  default, weekdays only, Sydney's day) of first emails on its own and saves each as a DRAFT in the drafts mailbox's Gmail.
  Nothing is sent: they wait in Gmail Drafts for a person (no cap on how many wait). Each shows in Outreach → First emails
  (In Gmail), made by nobody (the run); one that fails the checks waits under To save instead.
- **How a run goes** (`outreach-engine`, every 5 minutes, the schedule's token; one run at a time, up to 4 drafts and about 90
  seconds each): the next of the searches (every location with every industry keyword) gives the next page of Apollo people
  (`mixed_people/api_search`: free, job titles best first, verified emails only, company sizes); organisations Cortex already
  knows (any company, any first email not dropped) are passed over before anything is paid for; two people each are revealed
  (`people/bulk_match`, credits) and only `verified` addresses kept; `outreach_engine_check()` skips blocked ones (0029's
  rules); Kimi researches and writes as §66 (an organisation with no fact that checks out is skipped, never guessed); the
  email is built (`assembleEmail()` = the app's `assembleBody()`) and checked (`engineProblems()`); kept
  (`outreach_engine_add()`, which checks again and keeps one per organisation) and saved to Gmail. A search that runs out is
  left out from then on (`cursor`).
- **Numbers**: the day, drafts made, credits used, last run and error are the function's (`outreach_engine_finish()`), shown
  on Settings and First emails.

## 68. Daily drafts on by itself (0031)

- 0031 sets the run on with no switch to press: 200 drafts a day, two people per organisation, every day (not weekdays
  only), and makes `active` / `weekdays_only` default to on / every day. The Daily drafts section still lets the SuperAdmin
  change or stop it. The run still needs the function's `APOLLO_API_KEY` and `KIMI_API_KEY` and the drafts mailbox connected
  with Gmail compose; until then it stops and says why (`last_error`).
- It ends by refreshing PostgREST's table list (`notify pgrst, 'reload schema'`): tables made in the SQL editor can be
  missing from it, and the app then hides what needs them.

## 69. Daily drafts off; Cortex tracks what is sent (0032)

- **Owner's ask** (2026-12-10): turn the email outreach program off and track outbound activity instead. Drafts are now made
  outside Cortex (another Claude account puts them in the mailbox's Gmail drafts through the API); Cortex counts what is sent.
- 0032 sets `outreach_engine.active` off, makes off the default and removes the `cortex-outreach` pg_cron job. The engine's
  table, functions and the function's `outreach-engine` route stay (nothing dropped); with the job gone it never runs. The
  Daily drafts section is shown only while the run is on, so it is hidden from 0032.
- The schedule's `cron` route (§36) now also runs the Gmail sync of §16 each tick (`gmailSync`, the normal 10-minute claim,
  at most `CRON_LIMITS.outbound` ms), so each connected mailbox's sent cold threads, replies, auto-replies and bounces are
  counted without Cortex open. A draft counts once it is sent, by the same cold rule; drafts themselves are never read. A
  failure there is logged and the inbox and digests still run. Needs the google function redeployed; nothing else to set.

## 70. Outreach › Analysis (no migration)

- **Owner's ask** (2026-12-12): Cortex analyses the outreach campaigns. The emails are written and sent outside Cortex;
  Cortex reads what each connected mailbox sent (§16, §69) and analyses it.
- **Analysis** is a view on the Outreach page beside Emails. For the period (30, 90 or 180 days) it reads every cold
  thread started in it through `outreach.threads()` (pages of 1000, at most 20,000; the same rows and rules as the Emails
  list, Outreach view) and works out, in `src/lib/outreachAnalysis.js` (`analyseOutreach()`): prospects, replied, reply
  rate (replies ÷ prospects, as on Emails), bounce rate, the median time from first email to reply, and who is due a
  follow-up (one email, no answer, `FOLLOW_UP_DAYS` = 7). The same numbers by week sent (the campaigns), sector (from the
  address's domain, `sectorOf()`), mailbox, emails per prospect, weekday and time sent (the viewer's time zone), subject
  length and the sheet's tier.
- **Findings** are worked out, never written by a model: a group with at least `MIN_SAMPLE` (15) prospects and 3 replies
  replying at 1.5× the average or more (or one with twice the sample at half or less), strongest first, at most five;
  bounces above 5%; follow-ups due; the share of replies in threads with a follow-up; the median reply time. Under 15
  prospects it says there are too few to compare.
- Headers only, as stored: nothing new is read from Gmail or kept. Sheet-only mailboxes (not counted from Gmail) are not
  in it.

