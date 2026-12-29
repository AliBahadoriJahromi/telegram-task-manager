const baseUrl = process.env.WORKER_URL;
const token = process.env.BOT_TOKEN;
const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
if (!baseUrl || !token || !secret) {
  console.error(
    "Set WORKER_URL, BOT_TOKEN, and TELEGRAM_WEBHOOK_SECRET in your local shell first.",
  );
  process.exit(1);
}
const response = await fetch(
  `https://api.telegram.org/bot${token}/setWebhook`,
  {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      url: `${baseUrl.replace(/\/$/, "")}/api/telegram/webhook`,
      secret_token: secret,
      allowed_updates: ["message", "callback_query"],
    }),
  },
);
const result = await response.json();
if (!response.ok || !result.ok) {
  console.error(
    "Telegram webhook setup failed:",
    result.description ?? response.status,
  );
  process.exit(1);
}
console.log("Telegram webhook configured.");
