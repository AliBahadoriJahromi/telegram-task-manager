# Telegram Task Manager — Project Handoff

**Snapshot date:** 2026-12-29 (Asia/Tehran)
**Repository path:** `D:\personal\projects\task manager bot`
**Purpose:** Give a new engineer or AI agent enough verified context to continue work without repeating discovery or treating an unverified production fix as complete.

> **Current state in one sentence:** the local application is a feature-rich Cloudflare Worker + D1 Telegram task manager and its current checks pass, but the Mini App authentication failure reported by the owner is **not confirmed fixed in production**. The latest Cloudflare deployment observed during this handoff is `f30f41dd-7eb9-448a-af0c-f129b3eb1f6c`; the owner-reported deployment `040a2a27-1f63-47ee-99ec-38f40418969d` is older.

## 1. Executive state and immediate next steps

### Known state

- The Worker and React Mini App are built from this workspace. The Worker serves API routes, Telegram webhook updates, scheduled work, and the built Mini App assets.
- D1 schema is represented by nine ordered SQL migrations (`0001` through `0009`). Current source expects all of them. The repository documentation says migrations `0008` and `0009` were not yet applied to a remote database at the time those docs were written. Current remote migration state was **not queried** during this handoff.
- Cloudflare deployment history was queried read-only. The latest listed deployment at handoff time is `f30f41dd-7eb9-448a-af0c-f129b3eb1f6c` (2026-12-28 21:58:24.805 UTC). `040a2a27-1f63-47ee-99ec-38f40418969d` appears earlier (21:41:53.794 UTC). This establishes deployment ordering, not which local commit/source is deployed.
- Cloudflare secret **names** observed: `BOT_TOKEN`, `TELEGRAM_FILES_CHAT_ID`, `TELEGRAM_WEBHOOK_SECRET`. Secret values were not read or printed. It is not possible from that names-only check to prove that `BOT_TOKEN` matches the bot that launches the Mini App.
- The user still reports that Mini App writes show “دسترسی مجاز نیست” (Unauthorized). There is no captured real Mini App request proving a successful auth after the local launch change. Treat the incident as open.
- Current local code sends the exact raw `Telegram.WebApp.initData` in `X-Telegram-Init-Data`, validates it in the Worker, and has safe auth rejection reason logs. The bot source locally changed its full-manager launch to an inline `web_app` button. Verify which version is live before relying on any of these local changes.
- Git status/log could not be obtained: this workspace is not a Git repository (`fatal: not a git repository`). Do not infer commits or invent commit dates. This handoff reconstructs order from migration names, docs, and deployment metadata only.

### Immediate continuation checklist

1. Compare deployed Worker source/configuration with the local files, especially `src/bot.ts`, `src/index.ts`, `src/telegram.ts`, and `mini-app/src/api.ts`. Deployment IDs alone cannot prove content identity.
2. Observe one owner-initiated test from Telegram using Cloudflare live tail for the current deployment. Do not ask the owner to send initData, a token, hash, or private task data. Correlate only request time/path/status and the safe `miniapp_auth_rejected.reason` value.
3. If the event is `missing_init_data`, verify the user launched from the inline `web_app` button or Telegram’s configured menu button. The legacy reply-keyboard Web App launch is unsuitable: Telegram documents that `WebAppInitData` is empty for this launch surface.
4. If it is `invalid_expired_or_bot_token_mismatch`, check the configured bot identity without exposing the token, then check whether the live Worker version has the current HMAC implementation. Do not rotate secrets speculatively.
5. If authentication passes but saving fails, inspect the specific route response and D1 error/migration state. Current safe logs only cover auth rejection, so deeper DB diagnostics may need a narrowly scoped, non-sensitive log change; do not log initData, hashes, tokens, file contents, or task text.
6. Deploy only after the owner asks for deployment or the session explicitly authorizes it. After deployment, test `/api/me`, project create, task create/edit/delete, and settings save/reload from the real Mini App. A passing unit test is not a live end-to-end proof.

## 2. Product and current user capabilities

The bot is a personal, multi-user task manager. Each Telegram identity maps to a user-scoped account in D1. The Telegram bot offers a more limited guided task workflow; the Mini App is the full interface.

Current source/docs describe these capabilities:

- Tasks: create, list/filter/search, edit, complete, soft-delete, priorities, statuses, deadlines, categories, projects, and up to three levels of subtasks.
- Projects and categories: create, list, rename/update, and soft-delete; project/category deletion detaches active task references instead of deleting the tasks.
- Calendar and date/time: Jalali (default for existing/new settings) and Gregorian display/calendar selection; supported time zones are `Asia/Tehran`, `Europe/Berlin`, and `UTC`. UTC ISO instants are stored. DST gaps are rejected and overlap selects the first occurrence in `src/calendar.ts`.
- Reminders and recurrence: relative, exact, recurring, and snoozed reminders; recurring task series; one-minute scheduled processing with deduplication, bounded batches, leases/retries, and Telegram delivery.
- Summaries: daily, Monday weekly, and Friday weekly summaries with per-user enable/time settings and timezone-aware selection/delivery.
- Notes, task dependencies, reports, CSV export, browser print-to-PDF, and SVG hierarchy/dependency/timeline exports.
- Attachments: browser-side encryption and encrypted Telegram private-channel storage, with D1 metadata. The current allowlist and 10 MiB plaintext cap are detailed below.
- Account JSON export and delayed account deletion workflow.
- Persian and English per-user UI/bot locale; Persian is the default. Locale and calendar are separate preferences.

Feature checkboxes in `docs/IMPLEMENTATION_PROGRESS.md` indicate implementation; they are not live service acceptance tests. See limitations below.

## 3. Architecture and request paths

```mermaid
flowchart LR
  U[Telegram user] --> T[Telegram client]
  T -->|Mini App HTTPS assets| W[Cloudflare Worker]
  T -->|Bot updates, webhook secret| W
  M[React Mini App] -->|API + raw initData header| W
  W -->|HMAC validation, user scoping| D[(Cloudflare D1)]
  C[Cloudflare Cron, every minute] --> W
  W -->|Bot API messages / encrypted file proxy| TG[Telegram Bot API]
  TG --> CH[Private Telegram files channel]
```

### Mini App authentication and writes

1. `mini-app/src/main.tsx` mounts `App`.
2. `mini-app/src/api.ts` reads `window.Telegram?.WebApp?.initData` (raw string, not `initDataUnsafe`) and sends it unchanged as `X-Telegram-Init-Data`. Direct account fetches in `mini-app/src/App.tsx` also use `WebApp.initData`.
3. The Worker fetch router in `src/index.ts` calls `authenticate()` for protected `/api/*` requests before dispatching to route handlers.
4. `authenticate()` verifies non-empty data and configured `BOT_TOKEN`, calls `verifyTelegramInitData()` in `src/telegram.ts`, upserts/loads the Telegram user and ensures `user_settings` exists, then returns the application user ID.
5. Only after authentication do routes such as `namedResourceRoute()` (projects/categories), `tasksRoute()`, and the settings update block validate request JSON and execute parameterized D1 statements scoped to `userId`.
6. Auth failure returns HTTP 401 `{ "error": "Unauthorized" }`; the Mini App API helper throws the response error. UI catches errors and displays them.

The verifier follows Telegram’s documented Web App HMAC procedure: parse URL query parameters, remove `hash`, sort remaining key/value pairs, join `key=value` lines with LF, derive the secret using HMAC-SHA256 with `bot_token` as key and `WebAppData` as message, then HMAC the data-check string using that secret and compare the lowercase hex hash. It also checks `auth_date` (up to 30 seconds in the future; no older than 24 hours) and validates a positive safe integer user ID. See `src/telegram.ts` and `src/telegram.test.ts`.

Current safe Worker auth logs (`src/index.ts`) include only a rejection category: `missing_init_data`, `bot_token_missing`, `invalid_expired_or_bot_token_mismatch`, or `user_not_active`. They do not distinguish bad HMAC from stale auth date or wrong bot token. No credential/hash/initData is logged.

### Mini App incident history (do not mark resolved)

1. The owner reported that the UI loaded, but project/task/settings writes returned Unauthorized. A prior HMAC implementation was corrected locally to the Telegram derivation above. Earlier tests generated their expected signatures using the same implementation family, so an independent static test vector was added to `src/telegram.test.ts`; it is generated separately with Node `node:crypto` and passes.
2. The owner reported the error still present after deployment `040a2a27-1f63-47ee-99ec-38f40418969d`.
3. Source inspection found `menuMarkup()` previously put a `KeyboardButton.web_app` in a reply keyboard. Telegram’s official Web Apps docs say `initData` is empty when a Web App is launched from a keyboard button. This gives a concrete source-level explanation for a missing-auth-header / 401 path, but no real request from the affected user was captured, so it remains a strong diagnosis rather than a verified production root cause.
4. Local `src/bot.ts` now puts plain text in the reply keyboard and offers `managerMarkup()` as an inline `web_app` button after `/app` or “Open Full Manager”. Bot tests verify the markup and flow. Local `src/index.ts` has safe auth rejection logs. These are local files; the latest deployment ID seen from Cloudflare does not prove they were deployed.
5. A prior live tail observation did not capture an owner’s actual authenticated Mini App request; an intentionally unauthenticated direct `/api/me` request returned 401, as expected. Thus it supplied no evidence about the user’s Telegram launch/auth payload.

Official reference: [Telegram Web Apps — Validating data received via the Mini App](https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app) (including launch-surface notes and HMAC procedure).

## 4. Repository map

```text
.
├── src/
│   ├── index.ts                 Worker fetch/scheduled handlers, auth, API routes
│   ├── telegram.ts              Telegram initData HMAC validation
│   ├── bot.ts                   Bot update handling, menus and task wizard
│   ├── notifications.ts         Reminder/digest/summary queue and delivery
│   ├── recurrence.ts            Recurrence processing
│   ├── calendar.ts              Jalali/Gregorian and timezone conversion
│   ├── i18n.ts                  Typed Persian/English strings
│   └── *.test.ts                Worker/domain/bot tests
├── mini-app/src/
│   ├── App.tsx                  Main UI and workflows
│   ├── api.ts                   Auth header and typed API helpers
│   ├── CalendarDateTimeInput.tsx Calendar/date-time picker
│   ├── fileCrypto.ts            Browser file encryption/decryption
│   ├── *Panel.tsx               Notes, files, reports, dependencies panels
│   └── *.css, *.test.ts(x)      Styling and UI/helper tests
├── migrations/                  Ordered D1 SQL migrations 0001–0009
├── scripts/
│   ├── set-webhook.mjs          Register Telegram webhook
│   └── build-user-guide-pdf.mjs User guide PDF generation
├── docs/                        Architecture, API, ops and user documentation
├── package.json                 Commands/dependencies
├── wrangler.toml                Worker, asset, D1 and Cron configuration
├── vitest.config.ts             Vitest setup
├── tsconfig.json                TypeScript configuration
└── eslint.config.js             Lint rules
```

`keys.rar` also exists at repository root. Its contents were intentionally not opened or reproduced in this report. A future engineer should inspect it locally before sharing the workspace or publishing repository contents; never copy any secret-looking value into docs, issues, or logs. `node_modules/`, `dist/`, and `.wrangler/` are local/generated directories and omitted from the source map.

## 5. Runtime, configuration, and deployment

### Stack

- Node.js/npm for local build and tooling (environment observed: Node `v24.19.0`, npm `11.17.0`).
- TypeScript Cloudflare Worker (`src/index.ts`), Wrangler `4.177.0` observed on this machine.
- React 19 + Vite 6 Mini App, emitted to `dist/` and served by Worker Assets.
- Cloudflare D1; Telegram Bot API for messages and encrypted attachment objects.
- `date-fns` + `date-fns-jalali`; Workers Web Crypto; browser Web Crypto.

### `wrangler.toml` observed values

- Worker name: `telegram-task-manager`; entry: `src/index.ts`; compatibility date: `2026-12-28`.
- Static assets: `./dist`, SPA fallback, Worker-first for `/api/*`.
- D1 binding: `DB`; database name `task-manager`; configured ID `c045bdb6-6f50-480d-8bf1-744c1915897d`; migrations directory `migrations`.
- Cron: `* * * * *` (every minute).
- Plain vars: `APP_ENV=production`; `MINI_APP_URL=https://telegram-task-manager.my-task-manager-app.workers.dev`.
- Secret bindings expected by `src/index.ts`: `BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_FILES_CHAT_ID`. Names exist in the observed Cloudflare secret list, but values were not inspected.

Other deployment-related local variables: `scripts/set-webhook.mjs` needs `WORKER_URL`, `BOT_TOKEN`, and `TELEGRAM_WEBHOOK_SECRET` in the operator’s local environment. It configures `/api/telegram/webhook` and allows message/callback updates. Do not put these in source control or command output.

### Useful package scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Vite Mini App dev server |
| `npm run build` | Build Mini App to `dist/` |
| `npm run worker:dev` | Build, then `wrangler dev` |
| `npm run deploy` | Build then deploy Worker/assets (actual deployment; do not run without authorization) |
| `npm test` | Vitest suite |
| `npm run typecheck` / `npm run lint` / `npm run format:check` | Static checks |
| `npm run db:migrate:local` | Apply D1 migrations locally |
| `npm run db:migrate:remote` | Apply D1 migrations remotely (changes DB; inspect state/backup first) |
| `npm run telegram:webhook` | Register webhook using env vars (external mutation) |

### Safe operational sequence for future approved rollout

1. Inspect latest deployment, current live source/version, Worker logs, and remote D1 migration list read-only.
2. Confirm Telegram bot identity corresponds to the intended `BOT_TOKEN` without exposing the value.
3. Ensure the Mini App is launched from BotFather’s menu button or a supported inline `web_app` button, and verify deployed source serves the current authentication header and logs.
4. Back up/inspect D1, then apply only missing migrations (`0001`–`0009` are ordered; never rewrite applied migrations).
5. Run checks and dry-run if useful; deploy only with authorization.
6. Configure/verify webhook and perform end-to-end tests from Telegram, then inspect D1 records scoped to the test account and logs.
7. Record deployed Version ID and migration status in the handoff.

## 6. D1 history and data model

The sequence below is derived directly from migration filenames and SQL. It is not Git commit history.

| Migration | Schema purpose |
|---|---|
| `0001_initial.sql` | Users/settings; categories/projects/tasks; reminders and logs; dependencies/notes; initial R2 attachment metadata; notifications and task events; indexes and user-scoped foreign keys. Defaults include Tehran timezone and Jalali calendar. |
| `0002_calendar_recurrence.sql` | Recurring task series, task series occurrence fields, due index. |
| `0003_reminder_engine.sql` | Durable notification jobs and expanded reminder recurrence/next-fire/retry fields. |
| `0004_telegram_bot.sql` | Bot conversation state, Telegram update dedupe, account deletion jobs. |
| `0005_account_lifecycle.sql` | Broadens notification job kinds for daily/weekly summaries. |
| `0006_summaries.sql` | Friday summary enable/time settings. |
| `0007_summary_attachments.sql` | Adds project attachment support and rebuilds attachment metadata table. |
| `0008_telegram_encrypted_attachments.sql` | Adds Telegram-backed encrypted metadata and preserves old attachment rows as `legacy_r2`; does not copy old R2 bytes. |
| `0009_user_locale.sql` | Adds `user_settings.locale`, constrained to `fa`/`en`, Persian default. |

Important tables include `users`, `user_settings`, `tasks`, `projects`, `categories`, `task_series`, `reminders`, `notification_jobs`, `notes`, `task_dependencies`, `attachments`, `bot_conversations`, `telegram_updates`, and `account_deletion_jobs`. Timestamps/instants are stored as UTC ISO text; account IDs are application-generated text values. User-owned queries use authenticated `user_id` and composite foreign keys where defined.

## 7. API and Telegram bot behavior

All protected API routes require valid `X-Telegram-Init-Data`. `src/index.ts` authenticates before general API dispatch. Notable route families:

- `GET /api/health`
- `POST /api/auth/session`, `GET /api/me`, `PATCH /api/settings`
- `/api/tasks`, `/api/categories`, `/api/projects`
- `/api/tasks/:id/reminders`, `/api/reminders/:id/snooze`
- `/api/calendar`, `/api/recurrence`
- `/api/notes`, `/api/tasks/:id/dependencies`
- `/api/attachments`, `/api/reports`, `/api/export/tasks.csv`, `/api/diagram.svg`
- `POST /api/telegram/webhook` protected by `X-Telegram-Bot-Api-Secret-Token`.

See `docs/API.md` for payload details. API user identity is derived from validated Telegram data; client-provided user IDs are not authoritative.

Bot updates pass through the secret-protected webhook, dedupe by Telegram `update_id`, then `src/bot.ts`. Bot conversation state is persisted in D1. The bot supports localized menus, task creation wizard and callbacks, summaries/reminders, and the Mini App launch prompt. Keep the distinction clear: the bot is not the full project/task/settings UI.

## 8. Attachments, cryptography, and legacy storage

- `mini-app/src/fileCrypto.ts`: per-file random salt/IV, AES-256-GCM, key derived from a user passphrase using PBKDF2-HMAC-SHA-256 (600,000 iterations). The passphrase is not sent to or stored by the Worker.
- Browser uploads ciphertext. Worker validates ownership and metadata, posts encrypted bytes as a document to a configured private Telegram channel, and stores Telegram identifiers plus crypto metadata in D1. Downloads proxy ciphertext; browser decrypts it.
- Current code checks MIME/extension pairs for PDF, PNG, JPEG, TXT, CSV, DOC, and DOCX and caps plaintext at 10 MiB (stored ciphertext includes GCM overhead).
- Losing the passphrase makes ciphertext unrecoverable. Telegram channel administrators/platform can access stored ciphertext; they do not get plaintext from this application. Anyone who obtains both ciphertext and passphrase can decrypt it.
- Telegram deletion limits mean deletion of channel messages can fail for older messages (documented limit: only messages younger than 48 hours). Account deletion cannot guarantee old channel copies are removed.
- Migration `0008` retains metadata as `legacy_r2`, but current attachment download flow supports Telegram storage. Legacy object bytes are not migrated automatically; retrieve/re-upload them using the previous setup before removing old R2 access.
- R2 is not a current runtime binding in `wrangler.toml`; its legacy metadata remains in D1 for compatibility.

## 9. Calendar, locale, reminders, and time semantics

- `user_settings` controls `locale`, `timezone`, and `calendar_system` per user. Locale `fa` defaults to Jalali through the calendar setting; users can select Gregorian independently.
- `src/calendar.ts` uses `date-fns-jalali` for Jalali calendar operations and `Intl` timezone formatting/conversion. `mini-app/src/CalendarDateTimeInput.tsx` is the user date picker. The API/DB stores UTC instants, not Jalali strings.
- Exact reminders convert local user input to UTC before API save. Scheduled Cron runs each minute (not second-level exact timing); delivery can be delayed by scheduler/runtime/Telegram retries. Idempotency and job state mitigate duplicates but do not guarantee zero-delay delivery.
- `src/notifications.ts` processes bounded due work and retries transient errors; check `docs/REMINDERS.md` for current batch details. Cron and D1 quotas depend on Cloudflare’s current plan.

## 10. Verification performed and limits

The most recent local checks recorded before this handoff:

| Check | Result |
|---|---|
| `npm run typecheck` | Passed |
| `npm run lint` | Passed |
| `npm test` | Passed: 53 tests across 13 files |
| `npm run format:check` | Passed |
| `npm run build` | Passed; Vite built Mini App assets |
| `npx wrangler deploy --dry-run` | Passed; no deployment performed by that command |

These are local checks, not tests run by this handoff turn. They do not prove the Cloudflare deployed bundle matches local files, remote migrations are current, the live token is correct, Mini App initData reaches the Worker, or Telegram/D1 end-to-end writes succeed. Unit tests use mocks/fakes for external services. The HMAC test has an independently generated fixed fixture, but still does not validate the owner’s live Bot token/configuration.

## 11. Known gaps and operational risks

- Mini App Unauthorized report remains open pending one real request trace and a successful post-deployment write/read test.
- Latest deployment ID and local files are not tied by Git metadata because this directory has no `.git`; deploy/source correspondence is unknown.
- Remote D1 migration application state was not checked in this handoff. Existing docs explicitly said migrations 0008/0009 had not yet been applied when that document was authored; that historical statement is not current proof.
- Production secret values and token-to-bot identity were not inspected. Never put them into this file.
- No live proof of private channel permissions, upload/download/delete, reminder delivery, quota behavior, or multi-user isolation against production resources is included.
- Legacy R2 attachments need manual preservation/re-upload as described above.
- Cron is minute-granularity and has platform/runtime/Telegram delivery variability.
- `keys.rar` exists; its content has not been reviewed in this handoff. Check it privately for secret exposure before any repository publication.
- The deployment command and remote migration/webhook commands mutate live services; do not invoke them as a “test”.

## 12. Handoff instructions for the next AI/engineer

1. Read this file plus `docs/ARCHITECTURE.md`, `docs/API.md`, `docs/DATABASE.md`, `docs/DEPLOYMENT.md`, `docs/SECURITY.md`, and `docs/TESTING.md` before changing anything.
2. Preserve the existing Worker + D1 architecture unless a specific requirement demonstrates it cannot meet the need. Migrations are forward-only; add a new migration rather than editing applied ones.
3. For the auth incident, establish whether the user launched from a supported Telegram Mini App surface and capture the safe Worker rejection reason from the same test. Keep user identity, request data, tokens, initData and hashes out of logs/messages.
4. Do not tell the owner “fixed” until a real Mini App operation succeeds against the current deployed version and the created record is read back for that same Telegram user.
5. Run the existing check commands after code changes. Do not claim mock tests validate Cloudflare/Telegram production behavior.
6. Ask before deployment or any other live mutation unless the active conversation already authorizes it. Record exact Version ID, UTC time, migrations applied, and end-to-end result after an approved rollout.
7. Keep this handoff current when verified facts change; clearly date any operational snapshot and distinguish local, deployed, and owner-reported states.

---

**Status:** Prepared as a source-based handoff snapshot on 2026-12-29. It intentionally does not assert that the Mini App authentication issue is resolved.
