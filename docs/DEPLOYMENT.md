# Cloudflare and Telegram Deployment

## Required accounts and local tools

- Node.js 22.12 or newer and npm.
- A Cloudflare account with Workers and D1 access.
- A Telegram bot created through BotFather.
- A Telegram Mini App HTTPS URL (the Worker URL can be used after first deploy).

## First deployment

1. Run `npm ci` and `npx wrangler login`.
2. Create D1: `npm run cf:create-d1`.
3. Copy the D1 `database_id` from Wrangler output into `wrangler.toml`.
4. Set a provisional HTTPS `MINI_APP_URL` in `wrangler.toml` (the final `https://<worker>.<subdomain>.workers.dev` URL after first deployment).
5. Create a private Telegram channel and add the bot as administrator with permission to post and delete messages. Set `TELEGRAM_FILES_CHAT_ID` as a Worker secret (`npm run cf:secret:files-chat`). Keep the channel private: uploaded ciphertext is stored there.
6. Store `BOT_TOKEN` and `TELEGRAM_WEBHOOK_SECRET` with `npm run cf:secret:bot` and `npm run cf:secret:webhook`.
7. Apply migrations with `npm run db:migrate:remote`. Before upgrading a deployment with old attachments, export/download them from the old R2 deployment; migration 0008 preserves metadata but does not copy old objects.
8. Run `npm run deploy`. It builds the Mini App and deploys Worker, assets, D1, and the one-minute Cron Trigger.
9. Set `MINI_APP_URL` to the actual HTTPS Worker URL in `wrangler.toml` and redeploy.
10. In a local shell, set `WORKER_URL`, `BOT_TOKEN`, and `TELEGRAM_WEBHOOK_SECRET`, then run `npm run telegram:webhook`. The script only reports success/failure and does not print the token.
11. In BotFather, configure the Mini App URL and bot menu button to the same HTTPS Worker URL. Open the bot and send `/start` to refresh its keyboard. Launch through the configured bot menu button, or choose **Open Full Manager** and tap the inline launch button the bot sends. The reply-keyboard Web App button itself does not provide `initData` for API authentication.

## Ongoing updates

Run `npm ci`, checks, and `npm run deploy`. Wrangler updates the Worker and Cron configuration. D1 schema changes are applied with `npm run db:migrate:remote` before deploying code that needs the new schema.

## Local test with Telegram

Telegram Web Apps require HTTPS launch context. For a real end-to-end local test, use a temporary HTTPS tunnel to the local Worker and configure the bot webhook URL to the tunnel. Do not expose `.dev.vars` or print tokens in shell history/logs.

## Quotas and operations

Cron executes in UTC and scheduled invocations are bounded by Cloudflare runtime limits. D1/Workers quotas depend on account plan and can change. Check current [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) and [D1 limits](https://developers.cloudflare.com/d1/platform/limits/) before public launch. Telegram currently allows bot uploads up to 50 MB but Bot API downloads up to 20 MB, so the 10 MiB plaintext cap (plus AES-GCM tag) fits the documented download ceiling. `deleteMessage` only deletes messages younger than 48 hours; user initiated deletion reports a failure when Telegram refuses. Account deletion after its seven-day grace period removes D1 data and attempts message deletion, but older Telegram channel copies may remain. Monitor Worker logs and D1 usage in Cloudflare dashboard. [Telegram Bot API file and delete limits](https://core.telegram.org/bots/api)

## Rollback

Deploy the prior code revision with Wrangler. D1 migrations are forward-only in this project; take a D1 backup/export before production migrations and write a new corrective migration if needed.
