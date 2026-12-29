# Architecture

## Runtime

A single Cloudflare Worker serves `/api/*`, handles the Telegram webhook, proxies encrypted attachment bytes to/from a private Telegram channel, and serves the built Vite Mini App as static assets. Cloudflare D1 stores relational application data and attachment metadata. A one-minute Cron Trigger runs bounded scheduled work.

## Boundaries

- `src/`: Worker entry point and, as phases progress, API, auth, bot, repositories, and domain services.
- `mini-app/`: React/Vite Telegram Mini App.
- `migrations/`: ordered D1 SQL migrations.
- `docs/`: operational and product documentation.

Route handlers validate requests and authentication, then call domain services. Services enforce ownership and business rules. Repositories use parameterized D1 statements and always scope user-owned access by authenticated `user_id`.

## Localization

`src/i18n.ts` contains the shared typed locale and translation lookup used by the Worker-side Telegram bot, scheduled notifications, and the Mini App. Persian (`fa`) is the default and safe fallback; English (`en`) is the alternative. `user_settings.locale` is loaded from the authenticated user record and never from a caller-supplied user ID. The Mini App sets document `lang` and `dir` and uses logical CSS positioning for RTL/LTR layout.

## Security model

Telegram Mini App requests must validate `initData` HMAC and freshness on the server. Webhook requests must validate Telegram's configured secret token. The frontend is never an identity authority. Attachment plaintext is encrypted in the browser with AES-256-GCM before upload; the Worker stores ciphertext in a private Telegram channel and D1 stores Telegram identifiers plus per-file salt and IV. The Worker proxies ciphertext only after ownership checks. Passphrases are never sent to or stored by the Worker.

## Scheduled work

Cron processing uses durable idempotency keys and notification logs. Work is bounded per invocation and retries temporary Telegram failures. Overdue digest state is stored per user so recovery sends one catch-up digest rather than replaying missed intervals.
