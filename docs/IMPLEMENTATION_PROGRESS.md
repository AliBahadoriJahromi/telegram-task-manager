# Implementation Progress

## Phases 1–8 — Complete

The existing application foundation, authenticated user-scoped APIs, Mini App task workflows, calendar and recurrence, reminders, Telegram bot, notes, attachments, dependencies, reporting, and account lifecycle are in place.

## Phase 9 — Finish requested capabilities

- [x] Daily summary with today’s deadlines, overdue tasks, tasks due within 24 hours, high/urgent tasks, and yesterday’s completions.
- [x] Separate Monday and Friday weekly summaries; each has its own enable switch and local delivery time.
- [x] Bot task wizard supports category and project selection or creation, multiple minute-based reminders, skip/cancel/back, and final confirmation. Wizard state is stored in D1.
- [x] Authenticated attachment list, upload, download, image preview, and delete for tasks and projects. File checks enforce supported MIME/extension pairs and 10 MiB size.
- [x] Report totals and project/category progress, upcoming deadlines, task CSV, browser print-to-PDF, and SVG exports for hierarchy, dependency, and timeline views.
- [x] Extend JSON account export with recurring series, task events, and project attachment metadata.
- [x] Add migration 0008 for encrypted Telegram-backed attachments; preserve legacy R2 metadata.
- [x] Move attachment encryption to Mini App Web Crypto (AES-256-GCM, PBKDF2-SHA-256, 600,000 iterations) and store ciphertext in a private Telegram channel.
- [x] Make summary enqueue tolerate a missed scheduled minute and deduplicate by user/local date.

## Phase 10 — Persian and English localization

- [x] Add per-user `fa` / `en` preference with Persian default in migration 0009 and authenticated settings API.
- [x] Localize Telegram bot menus, task wizard, callbacks, reminders, and daily / Monday / Friday summaries per recipient.
- [x] Localize Mini App sections, dialogs, reports, attachments, notes, priorities, and status labels; set page `lang` and RTL / LTR direction from the saved preference.
- [x] Add locale fallback, preference persistence, bot isolation, and notification localization coverage.

## Verification

Unit tests and local D1 migration checks cover application behavior. They do not prove live Telegram channel permissions, file download behavior, deletion limits, Cloudflare quotas, or rendering in every Telegram client. Migrations 0008 and 0009 have not been applied to any remote database.

## Still required before live use

1. Create a Telegram bot and keep its bot token private.
2. Log in to Cloudflare and create D1; create a private Telegram channel and make the bot an administrator.
3. Replace the placeholder D1 ID and Mini App URL in `wrangler.toml`.
4. Add `BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, and `TELEGRAM_FILES_CHAT_ID` as Worker secrets, apply remote migrations, and deploy.
5. Set the Telegram webhook and Mini App URL to the deployed HTTPS Worker address.
6. Exercise the bot and attachment flows with the owner’s Telegram account and review Worker logs.

See [DEPLOYMENT.md](./DEPLOYMENT.md) for the commands. No live resources have been created and no credentials were added to this workspace.
