# Final Production Readiness

## What the repository can do

The app has a Cloudflare Worker entry point, D1 migrations, Telegram Mini App identity validation, bot webhook, task/category/project APIs, recurrence scheduler, reminder delivery queue, overdue digest, notes, dependencies, client-encrypted file upload/download through a private Telegram channel, account export, and delayed account deletion. `npm run deploy` builds assets and deploys Worker + assets + configured bindings/Cron.

## What must be configured by the account owner

No Cloudflare account credentials, Telegram bot token, or deployed Worker URL are stored in the repository. Follow `docs/DEPLOYMENT.md` to create D1, set the D1 ID, configure secrets and private channel, deploy, and register the Telegram webhook. Live deployment and end-to-end Telegram delivery are not verified until these steps are completed.

## Product gaps

Legacy R2 attachment bytes are not automatically migrated by migration 0008; download and re-upload them before removing access to the prior R2 deployment. Telegram message deletion is subject to Telegram restrictions and delayed account deletion cannot guarantee that channel copies are removed. Live D1/Telegram integration and quota behavior still need verification against the owner’s resources.
