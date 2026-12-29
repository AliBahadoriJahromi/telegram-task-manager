# Daymark Telegram Task Manager

A Cloudflare Worker + D1 application with a Telegram bot and React Mini App. Attachments are encrypted in the browser and stored in a private Telegram channel.

## Local development

- Install Node.js 22.12+ and dependencies with `npm ci`.
- Build the Mini App with `npm run build`.
- Run tests and checks with `npm test`, `npm run typecheck`, `npm run lint`, and `npm run format:check`.
- Configure local Worker secrets in ignored `.dev.vars` (`BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`).
- Set a local `MINI_APP_URL` and create/apply local D1 migrations with Wrangler.
- Run `npm run worker:dev` to build assets and start the Worker locally.

## Production setup

See `docs/DEPLOYMENT.md`. In brief: create Cloudflare D1, set its ID in `wrangler.toml`, create a private Telegram file channel, set Worker secrets with Wrangler, update `MINI_APP_URL`, run `npm run db:migrate:remote`, then `npm run deploy`. Set Telegram webhook using `WORKER_URL`, `BOT_TOKEN`, and `TELEGRAM_WEBHOOK_SECRET` in a local shell and run `npm run telegram:webhook`. Do not commit credentials.

Feature behavior is documented in `docs/`; current stage is in `docs/IMPLEMENTATION_PROGRESS.md`.
