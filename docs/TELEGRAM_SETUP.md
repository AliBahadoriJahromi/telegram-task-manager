# Telegram Setup and Bot UX

Set `BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, and `MINI_APP_URL` as Worker secrets/variables. Register `/api/telegram/webhook` using Telegram's `setWebhook` with the same secret token. The webhook validates its secret and update ID; `telegram_updates` suppresses replays after successful handling. Guided conversation state is persisted in D1.

The bot supports `/start`, `/menu`, `/cancel`, task creation (title, description, priority, optional UTC deadline), today/overdue/upcoming lists, projects, a simple seven-day completion/overdue report, complete callbacks, and reminder snooze callbacks. The menu exposes a Mini App button.

Telegram uses an HTTPS origin for Web Apps. Configure `MINI_APP_URL` to the final deployed HTTPS address. Do not send bot tokens to the browser. Until a real token and public Worker URL are configured, outbound Bot API calls cannot be exercised end-to-end.
