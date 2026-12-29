# Cloudflare Setup

Install Wrangler through the project dependencies and authenticate with `npx wrangler login`. Create a D1 database, then replace the placeholder `database_id` in `wrangler.toml` with the created database ID. Create a private Telegram channel and set `BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, and `TELEGRAM_FILES_CHAT_ID` as Worker secrets. Keep local values in ignored `.dev.vars` only. Apply migrations with the provided npm scripts.

Confirm account-specific Workers, D1, and Cron limits in current Cloudflare documentation before production sizing; quotas vary by plan and can change.
