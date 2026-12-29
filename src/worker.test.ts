import { describe, expect, it } from "vitest";
import worker from "./index";
import { afterEach, vi } from "vitest";

const env = {
  DB: {} as D1Database,
  APP_ENV: "test",
  BOT_TOKEN: "token",
  TELEGRAM_WEBHOOK_SECRET: "hook-secret",
  TELEGRAM_FILES_CHAT_ID: "",
  MINI_APP_URL: "",
};
const call = (
  path: string,
  method = "GET",
  headers: Record<string, string> = {},
  body?: string,
) =>
  worker.fetch(
    new Request(`https://app.test${path}`, { method, headers, body }),
    env,
  );

describe("Worker public routes", () => {
  afterEach(() => vi.restoreAllMocks());

  it("returns health without needing Telegram auth", async () => {
    const response = await call("/api/health");
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ status: "ok" });
  });
  it("rejects protected routes without verified initData", async () => {
    expect((await call("/api/tasks")).status).toBe(401);
  });
  it("logs a reason code without logging initData when it is missing", async () => {
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await call("/api/me")).status).toBe(401);
    expect(warning).toHaveBeenCalledWith("miniapp_auth_rejected", {
      reason: "missing_init_data",
    });
    expect(JSON.stringify(warning.mock.calls)).not.toContain(
      "X-Telegram-Init-Data",
    );
  });
  it("rejects invalid webhook secrets and malformed update payloads", async () => {
    expect(
      (
        await call(
          "/api/telegram/webhook",
          "POST",
          {
            "X-Telegram-Bot-Api-Secret-Token": "wrong",
            "Content-Type": "application/json",
          },
          '{"update_id":1}',
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await call(
          "/api/telegram/webhook",
          "POST",
          {
            "X-Telegram-Bot-Api-Secret-Token": "hook-secret",
            "Content-Type": "application/json",
          },
          '{"message":{}}',
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await call("/api/telegram/webhook", "GET", {
          "X-Telegram-Bot-Api-Secret-Token": "hook-secret",
        })
      ).status,
    ).toBe(405);
  });
});
