# Cortex: notes for Claude

Cortex is AssetStack's internal ops platform (Vite + React 18 + Tailwind 3 + lucide-react, Supabase in live mode).
It is separate from the marketing site (`AssetLanding`) and from the signed-in product
(bunburycouncil.assetstack.site). The backend contract is `docs/BACKEND.md` (phase 1) plus `docs/PHASE2.md`
(team workflow: roles, module access, the Dashboard (was My Work), finance, timesheets, boards, Outreach, Calendar,
Outreach from Gmail, owners and priorities, Team);
setup steps are in `DEPLOY.md`.

## Rules
- All data access goes through `src/data/store.jsx` (`useStore()` → `{ state, actions }`), in both modes. Screens
  never call Supabase or touch localStorage; only the store, `src/data/backend/*` and the sign-in screen
  (`src/components/auth/AuthGate.jsx`) do, plus the timesheet prompt's snooze flag (helpers in
  `src/lib/timesheet.js`). Keep the state shape in `docs/BACKEND.md` §1 / `docs/PHASE2.md` §2 and update the
  mapping in `src/data/backend/schema.js` when it changes.
- Keep demo mode working. Without `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` the app runs on localStorage
  and seed data, and CI builds it that way (no env vars), so the build must never require them.
- Supabase schema changes go in a new numbered file in `supabase/migrations/` (`0003_….sql`, …). **Never edit a
  migration that has been applied** (`0001`–`0013` and `0015`–`0027` are live in production, `0028`–`0032` waiting to run; `0014` was skipped:
  0016 drops what it adds, so never run it there): fix forward in the next file (`0018_….sql`). A migration must never mention `module_level` unless it redefines it
  (`scripts/test-sync.mjs` reads the staff defaults from the newest file that does). Every table
  keeps row-level security on with policies that require `is_staff()` (directly or through `is_admin()` /
  `can_view()` / `can_edit()` / the board helpers), and is added to the `supabase_realtime` publication if it is synced. Extend
  `scripts/test-db.mjs` to cover it.
- **A release must not need its migration to open** (the 0012 outage: the app reached production before the file ran
  and every page failed to load). A new synced table gets `since: '<file>'` in `TABLES` (`schema.js`): until it exists
  the sync engine leaves it out (`probe()`), the app hides what needs it (`useStore().missing`) and admins see which file
  to run. A new column on an existing table needs the same care (the app must cope without it) or a release after the
  migration. From `0013`, a migration ends (after `commit;`) with `select 'Cortex 00NN applied' as done;`.
- **Before publishing a release that needs a migration, verify it ran**: ask the owner for the result of
  `select to_regclass('public.<new table>')` (or the `done` row, or a check that fits the change), never just "done".
- Roles are `superadmin | admin | staff`. Admins (superadmin or admin) always have edit; only the SuperAdmin
  changes roles, active flags and module access. Money in, expenses and software costs are admins only, and
  staff never approve, send or mark invoices paid.
- **Access levels are enforced twice, with the same rules**: in RLS through `public.can_view(module)` /
  `public.can_edit(module)` (the real enforcement), and in the UI through `useAccess()` from `src/lib/access.js`
  (nav hides modules at `none`, screens are read-only at `view`, and store actions refuse what the user can't
  do). A change to one side needs the same change to the other. Boards (0006) have their own pair:
  `board_level()` / `can_view_board()` / `can_edit_board()` ⇄ `boardLevel` / `canViewBoard` / `canEditBoard`, and
  `sees_person()` ⇄ `seesPerson` (whose personal Projects page you may open).
- **Boards are records**, not code: `state.boards` is an array of team boards and personal Projects pages
  (`docs/PHASE2.md` §11, §13), and board store actions take a board id. Board modules are Projects, Marketing, Outreach,
  Clients and Pipeline (`BOARD_MODULES`); Outreach's and Clients' menus start with their own page (`MODULE_HOMES`), and
  Pipeline's boards (Work in Progress) sit on its page under the deals, not in the menu (`PAGE_BOARD_MODULES`); Pipeline's
  menu is its page, then Pipeline › Demos (§26: the `DEAL_TASKS_BOARD`, a Projects board underneath). Admins add
  new team boards in the app; personal pages come and go with their person.
- **Board tasks have one home and one Owner** (`docs/PHASE2.md` §17, §18, §20): a task lives on one board (the Dashboard,
  Team pages and a client's page are views of it, never copies, and the Dashboard and Team › Name show it in its board's
  own `TableView` (`view` mode, `src/components/work/PersonTasks.jsx`, §22); its breadcrumb is `whereOf()`). The owner column keeps
  `values.people` as `[id]`, priority is `PRIORITY` (Urgent → Low, with `PRIORITY_HINTS`), and the rules for handing
  over and accepting, the Dashboard and Team lists, Needs attention, task mentions, a client's tasks and Do today live
  in `src/lib/work.js` (only `nextValues()` / `acceptedValues()` set `assignedBy` / `assignedAt` / `acceptedAt` /
  `startedAt`). An
  `@Name` in an update never changes the Owner; it puts that person on Also on (§57, `alsoAfterMention()`, where the author can
  edit the board). The Projects module is shown as **Projects** (`MODULE_LABELS`; it was Operations
  §18–§28, §29); its key is `projects`. **Also on** (`values.also`, §20) puts others on a task without making it theirs: it never
  counts in `workload()`, never waits on them, never lists the owner, and never puts a task in their lists or filters
  (§25: a person's Dashboard, Team page and person filters show what they own, `ownedBy()`); when the Owner changes from one person to another,
  the one who had it goes on it (`nextValues()`, §24; not when they give away their own task never started: `startedAt`). A task's **Department** is `departmentOf()` (a
  module key; '' = its board's). Both are `team` columns: render a board's columns from `schemaOf(board)`, never
  `BOARD_SCHEMAS[module]` (personal pages don't have them), and save values through `boardValues()`.
- **Pipeline (0008, §21)**: stages are `DEAL_STAGES` (Opportunities → Contacted → First meetings → Demos → Proposal sent);
  Make client is on the last. A deal's and a client's **Lead** is `source` (0013: `'' | 'lyco' | 'assetstack'`, LYCO
  co-pitched or AssetStack direct; `LEADS` / `leadOf()` in `src/data/boards.js`, the marks in `src/components/LeadIcon.jsx`),
  and Make client carries it. A deal's tasks (its profile's **Tasks**, **Add task**) have `values.deal` and live on
  **Pipeline › Demos** (§25, §26: one board with the fixed id `DEAL_TASKS_BOARD`, made by 0015, named Demos and given Clients
  › Demos' groups and tasks by 0016, in the demo by the seed and `migrate()`; a Projects board underneath, shown as
  Pipeline by `areaOf()`, listed under Pipeline in the sidebar, never a module's default; older ones stay on Projects or
  Outreach boards). Nothing is added by itself when a deal moves (0016 drops 0014's `deal_demo_row`). Real deals and clients never go in this repo: the live pipeline is loaded with SQL run in the SQL editor.
- **CRM profile (0012)**: a deal's or client's notes, meetings and links are `crm_entries` (`state.crmEntries`; rules in
  `src/lib/crm.js` ⇄ 0012's policies and triggers). An entry on a client follows Clients access, one on a deal that isn't
  a client yet Pipeline's; its author or an admin changes it. Make client gives a deal's entries its client in the
  database (`crm_carry_to_client`; `carryDealEntriesLocal()` in demo mode, never client-side in live mode). A meeting
  keeps a link to its notes and a summary: Cortex never reads the Doc. Next steps are board tasks (`values.deal` /
  `values.client`, `dealTasks()` / `clientTasks()`), never entries.
- **The CRM (0018, `docs/PHASE2.md` §31)**: Companies are `clients` with a `lifecycle` (`lead | opportunity` prospects,
  `customer | former`), Contacts are `client_contacts` (no company: `state.looseContacts`), and a deal links to its
  company (`companyId`, any lifecycle; `clientId` still means won and made that client) and contacts (`contactIds`). A
  prospect follows Pipeline access as well as Clients' (`companyLevel()` in `src/lib/companies.js` ⇄ 0018's policies and
  `crm_view_company()` / `crm_edit_company()`); only Clients edit makes a customer (Closed won is `convertDeal`). Clients'
  screens list customers only (`isCustomer`). Index pages use `IndexTable`, record pages `src/components/crm/Record.jsx`.
  New columns on existing tables go in `columnsSince` (`CRM_0018` in `schema.js`): writes leave them out until their
  migration has run, and the store's `crmReady()` refuses what needs them.
- **Stage times (0023, `docs/PHASE2.md` §43)**: a deal's `created_at` / `stage_at` / `closed_at` / `lost_from` are set only
  by the `deal_stage_times` trigger ⇄ `stampDeals()` (`src/lib/companies.js`, demo mode's `mutate`). They are the deals
  table's `serverColumns` (`schema.js`): read into state, never written, empty until 0023 has run (`serverSince`: admins
  see the file). Days in stage, stuck (`STUCK_DAYS`), closed by month and the funnel's lost deals come from them.
- **The schedule (0022, `docs/PHASE2.md` §36)**: pg_cron → pg_net → the google function's `cron` route every 10 minutes,
  authenticated by a database-made token (rpc `cron_check`), never a JWT or a typed secret. It reads connected inboxes and
  sends the weekday digests (from the admin connected for Gmail); the address is saved by an admin's Cortex
  (`cron_set_url`).
- **Automation rules (0021, `docs/PHASE2.md` §35)**: `automation_rules` / `state.rules` (everyone reads, admins write)
  run only inside the store action that sets them off, as the person making the change (`runRules`: boards they can edit,
  no repeat of an open task), never in the background and never from a task a rule made. Rule logic lives in
  `src/lib/rules.js`.
- **0024 (`docs/PHASE2.md` §46–§48)**: a record's **Emails** come from `crm_emails()` ⇄ `emailsForContacts()`
  (`src/lib/crmEmails.js`; headers of outreach threads only, whoever sees the contact's company), read through
  `useStore().crm`, never synced. **Saved views** (`list_views`) are private like My list (`user_id = auth.uid()` ⇄
  `addView` / `updateView` / `removeView` on `state.me`'s, `src/lib/listViews.js`); where a list was left and recent
  records are kept by the store's `readPref` / `writePref`. **Proposals** (`proposals`) follow Pipeline access; rules in
  `src/lib/proposals.js` (Mark sent moves an open deal to Proposal sent at the ex-GST subtotal). The printed proposal and its
  PDF (`src/lib/proposalPdf.js`, on demand) both come from `proposalModel()`; admins email it through the invoices' `send`
  route (§49). From 0027 (§61–§62) a proposal is a designed document: `cover` / `sections` (`columnsSince`, cleaned by
  `src/lib/proposalDoc.js`), drawn by `proposalPdf()` from `proposalModel().doc` (Preview is the PDF; there is no HTML print
  copy); `proposal_templates` follow Pipeline (view reads, edit writes). Client wording never goes in the repo: its
  templates are loaded with SQL in the SQL editor. The standard document is worded per industry (§63,
  `src/lib/industries.js`: `industryOf()` from the company's Industry, `standardDoc()`), generic wording only. Opens
  (0028, §64): `opened_at` / `last_opened_at` / `open_count` are `serverColumns` set only by `proposal_opened()` (the
  function's `open` route, the image in an emailed proposal's HTML copy); the token stays in `private.proposal_tracks`.
- **Task templates (0025, `docs/PHASE2.md` §51)**: `task_templates` / `state.templates` (everyone reads, admins write);
  From template adds each task through `applyTemplate` as the person using it, under the board's own rules. Ticking a
  Do-today to-do finishes its task (§50, `toggleTodo`), never the other way round. Rules in `src/lib/templates.js`.
- **Tags (§52, no migration)**: `values.tags` on team-board tasks, cleaned by `boardValues()` (`cleanTags()`); the Tags
  page (`#/tags/<tag>`) lists only tasks on boards the viewer can see (`allTags()` / `tasksWithTag()` in `src/lib/tags.js`).
- **Notifications (§53, no migration)**: the bell's list is `notificationsFor()` (`src/lib/notifications.js`), worked out
  from state on boards the person can see, never stored; read time per person on the device (`readPref` / `writePref`).
- **0026 (`docs/PHASE2.md` §55–§56)**: a personal task order (`task_orders`, private like My list: `user_id = auth.uid()` ⇄
  `setMyOrder`, `src/lib/taskOrder.js`) used only on your own Dashboard; tasks (not groups) move between team boards of any
  module (`same_audience()` ⇄ `canMoveTask()`), never onto or between personal pages.
- **No-migration rules (§58–§60)**: recurring tasks (`values.repeat`, `src/lib/repeat.js`: finishing one adds the next, once,
  in `updateItem`), Team › Workload (`weeklyLoad()`), deal follow-ups in the bell and brief (`followUps()`, snoozes per person
  on the device).
- **My list (0017, `docs/PHASE2.md` §27)**: `my_list` / `state.myList` is each person's own list at the top of their
  Dashboard, never linked to a task, day or deal. Private, enforced twice with the same rule: RLS lets only its owner
  read or write a line (`user_id = auth.uid()`, admins and the SuperAdmin too) ⇄ the store's `addListItem` /
  `updateListItem` / `removeListItem` act only on `state.me`'s lines (rules in `src/lib/myList.js`). Shown only on your
  own Dashboard.
- **A new module gets a module key**: add it to `MODULES` and `STAFF_DEFAULTS` in `src/lib/access.js`, to the
  `module_access.module` check and the defaults in `public.module_level()` (in a new migration), give its tables
  `can_view` / `can_edit` policies on that key, and set `module` on its `NAV` entry in `Sidebar.jsx`.
- **Outreach (0007)**: `outreach_emails` is written only by the `google` function's sheet sync (route `outreach-sync`,
  secret key); the app reads it through `useStore().outreach`, never in synced state, and never writes it. A row is a
  contact; its numbers count emails (rows grouped by Gmail message) and follow one rule set: `outreach_daily()` /
  `outreach_breakdown()` ⇄ `src/lib/outreach.js` ⇄ the function's Summary tab. The sync never writes the agent's tab
  and never deletes tabs (it writes Summary, Notes and one tab per mailbox). Mailbox addresses and the sheet link are
  data (Settings → Outreach), never code. Cortex never sends outreach email (the agent, or a person from Gmail, does).
- **First emails (0029, `docs/PHASE2.md` §66)**: Kimi writes (the google function's `outreach-write`: Kimi's search and page
  fetch, the quote checked on its page) only the fact sentence, the question and the subject; the voice's fixed lines go in
  word for word (`assembleBody()`, `src/lib/outreachDraft.js`). `lintDraft()` before Gmail; who can't be emailed is
  `outreach_check()` ⇄ `blocksFor()`. `outreach-draft` saves a DRAFT in the drafts mailbox's Gmail (`gmail.compose`) and
  only `outreach_draft_saved()` marks it; Cortex never sends outreach. The voice is the SuperAdmin's; real client lines live
  in Settings, never in the repo. **Daily drafts (0030, §67)**: the function's `outreach-engine` (5-minute pg_cron, the
  schedule's token) finds organisations with Apollo (`APOLLO_API_KEY`, a master key: search free, reveals cost credits;
  find, enrich and verify only, never Apollo's sequences or sends), and saved up to `outreach_engine.daily_target` drafts a
  day into Gmail (off from 0032, §69: drafts are made outside Cortex and the schedule tracks what is sent); its numbers are the function's (`outreach_engine_finish()`); `assembleEmail()` must stay identical to
  `assembleBody()`.
- **Outreach › Analysis (§70, no migration)**: `analyseOutreach()` (`src/lib/outreachAnalysis.js`) over the cold threads of
  the period read through `outreach.threads()`; findings are worked out from the numbers (`MIN_SAMPLE`), never by a model.
- **Outreach from Gmail (0010)**: admins connect each mailbox's Gmail in Settings → Outreach (connect purpose
  `mailbox`: `gmail.readonly` and, from 0029, `gmail.compose` for first-email drafts, `include_granted_scopes=false`, signed in as one of that mailbox's addresses). Only
  the `google` function's `outreach-gmail-sync` writes `outreach_threads` / `outreach_messages` (through
  `outreach_gmail_save()`); the app reads them through `useStore().outreach`, never in synced state. Store no message
  text: headers of cold threads only (who, when, our first subject), never bodies, snippets or reply subjects, and no
  addresses, subjects or tokens in function logs. A cold thread is one we start with a new outside contact (the cold
  rule in `docs/PHASE2.md` §16), decided once. One rule set for the numbers: `outreach_gmail_daily()` /
  `outreach_gmail_breakdown()` / `outreach_gmail_threads()` ⇄ `gmailDaily()` / `gmailBreakdown()` / `filterThreads()`,
  and `mergeDaily()` decides which mailboxes count from Gmail (first read done) and which from the sheet. Disconnecting,
  another account, losing the scope or the address forgets a mailbox's Gmail data (triggers in live mode, `forgetGmail`
  in the store's demo mode).
- **The AI inbox (0020, `docs/PHASE2.md` §33)**: each person's own Gmail (connect purpose `inbox`, gmail.readonly, any
  staff member) is read by the `google` function's `inbox-triage` for the caller only; message text is read in memory and
  sent to the AI model (Kimi, `KIMI_API_KEY`, §45; else Anthropic, `ANTHROPIC_API_KEY`; function secrets), never stored or logged: `inbox_suggestions` keeps
  sender, Claude's summary, the suggested task, matches and Gmail ids, private to its person (RLS `user_id = auth.uid()`).
  The app never creates suggestions; Accept (`acceptSuggestion`) makes a board task through the board's own rules.
  Draft reply (§44, route `inbox-draft`) returns a reply to the person's screen (copy or open in Gmail's compose window):
  read-only Gmail, never writes to Gmail, keeps nothing in Cortex or the logs. No new Google permission.
- **Calendar (0009)** has no module key: `collectEntries()` (`src/lib/calendar.js`) gathers what each source already
  lets the viewer see, with that source's rule (boards: `canViewBoard`; invoices and contracts: Clients view; team events
  and Google meetings: everyone). `calendar_events` is synced (anyone adds; the creator or an admin edits and deletes).
  `calendar_meetings` is written only by the `google` function's `calendar-sync` and read only through
  `useStore().calendar`; it keeps a meeting's title and times, never its description, place, guests or link, and a
  Private or Confidential one is Busy with no title. A board's calendar above its tasks (this month only, §27) is `boards.calendar`, never a name match.
  Sharing a calendar is an explicit flag (`private.google_accounts.calendar`, set only after a calendar connect, cleared
  by Stop sharing), never inferred from the stored Google scopes. Staff may use Google only to connect their calendar
  (connect with purpose `calendar`) and their own inbox (purpose `inbox`, §33); everything else stays admins only.
- Automations run in the database in live mode (`contact_pipeline` trigger, `ensure_todos` and
  `generate_due_invoices` RPCs) and in `src/lib/automations.js` in demo mode. Change both together; live mode
  never creates those rows client-side. The Dashboard lists only the day's to-dos (no Carried over, §27), so
  `ensure_todos` (0017) ⇄ `ensureTodosLocal` move an undone automation to-do from an earlier day to the day (one per
  ref), and `contact_pipeline` (0017) ⇄ `contactPipelineLocal` give a booking its own to-do (`meeting:<id>`, the
  follow-up `contact:<id>`), never changing an existing one.
- Time zones: business dates (invoices, plan due dates) are Sydney's (`team_today()` / `TEAM_TIMEZONE` in
  `src/lib/format.js`); personal dates (My Work, follow-up to-dos, the 16:30 timesheet prompt) are the person's own
  (`profiles.timezone`, `user_today()`; the browser's day in the app). Josh is in `Asia/Tbilisi`, ops staff in
  `Asia/Manila`.
- Finance files (bank screenshots, receipts) live in the private `finance` storage bucket and are opened through
  the store's `fileUrl()` (short-lived signed links). Never make the bucket public.
- `npm test` must pass (sync mapping, database, invoice and Edge Function checks, no network).
- **This repo (asset-stack/cortex) is public; treat it as public even if it is made private.** Never commit real
  client names, emails, invoices, bank details or credentials. Seed people use `@example.com` placeholders (demo
  team: David superadmin, Josh admin, Hello staff), and real admin addresses only ever go into the Supabase SQL
  editor, not `supabase/setup-admins.sql`.
- Never commit `.env` / `.env.local` or any key. Only `.env.example` (empty values) is tracked. The anon /
  publishable key is the only Supabase key the frontend may use; the `service_role` / secret key never goes
  anywhere in this repo, CI or Cloudflare.
- No secrets in the frontend. Google (invoice email from the approver's own Gmail, contract Docs in Drive) goes
  through `src/integrations/google.js` → the store's `invoke()` → the `google` Edge Function
  (`supabase/functions/google/index.ts`: one self-contained, pasteable file with no imports, tested by
  `scripts/test-google.mjs`), as does the Outreach sheet sync (`syncOutreach()` → route `outreach-sync`). Admins'
  Google refresh tokens live only in `private.google_accounts`, read by the function with the secret key, which exists
  only inside the Supabase function runtime (injected by Supabase).
- The printed tax invoice and the emailed PDF both come from `taxInvoiceModel()` (`src/lib/taxInvoice.js`); change
  invoice content there, not in one renderer. pdf-lib loads only on demand (dynamic import).
- Domain is `assetstackai.com` (never `assetstack.ai`, which belongs to another company).
- Keep copy minimal: titles and actions only, no eyebrow or subtitle text (agreed with the user on the mockup).
- Images go in `public/media/` as WebP, max 1920px, q82.
- Routing is a hash router (`src/lib/router.js`). Add new pages to `ROUTES`, `NAV` in `Sidebar.jsx`, and `App.jsx`.
- `public/_headers` sets a strict CSP for Cloudflare Pages. A new external origin (fonts, images, APIs) has to be
  added there or it is blocked in production; inline scripts are not allowed.

## Workflow
1. Edit
2. `npm test` and `npm run build`, which must pass
3. `npm run preview` (port 4322) and check in a browser at desktop width and at 390px
4. Commit and push
