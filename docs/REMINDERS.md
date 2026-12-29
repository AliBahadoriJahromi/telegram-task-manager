# Reminder Engine

Reminder endpoints are `GET/POST /api/tasks/:taskId/reminders`, `PATCH/DELETE /api/tasks/:taskId/reminders/:reminderId`, and `POST /api/reminders/:reminderId/snooze`. Relative reminder requests use `offsetSeconds` from the task deadline. Exact reminders use UTC ISO `fireAt`. Recurring reminders use a first `fireAt`, `intervalSeconds` (one minute through one year), and optional weekday values (0–6).

The one-minute scheduled Worker enqueues due reminders into `notification_jobs` with a stable unique dedupe key. A lease reduces concurrent duplicate delivery. Temporary errors use Telegram `retry_after` when present, otherwise exponential backoff, with at most eight attempts. Completed/deleted tasks are excluded. Snooze creates a separate reminder occurrence and never changes the task deadline.

Overdue digest jobs are keyed by user and four-hour UTC bucket; overdue task selection and display use the user's configured timezone and calendar. The scheduler records the last successful digest. Inline buttons carry task/reminder identifiers and will be handled in the Bot phase.

Telegram Bot API `sendMessage` errors and `retry_after` are handled from the official response shape. Cron invocation wall time is bounded by Cloudflare; each pass processes bounded batches (200 due reminders / 50 queued sends), leaving remaining work for the next minute. See Cloudflare's current [Worker limits](https://developers.cloudflare.com/workers/platform/limits/) and [Cron Trigger docs](https://developers.cloudflare.com/workers/configuration/cron-triggers/).
