import { describe, expect, it } from "vitest";
import worker from "./index";
import type { Env } from "./index";
function makeEnv(initialSettings: Record<string, unknown> = {}) {
  const calls: Array<{ sql: string; values: unknown[] }> = [];
  const storedSettings: Record<string, unknown> = {
    locale: "fa",
    timezone: "Asia/Tehran",
    calendar_system: "jalali",
    ...initialSettings,
  };
  const db = {
    prepare(sql: string) {
      let values: unknown[] = [];
      return {
        bind(...v: unknown[]) {
          values = v;
          return this;
        },
        async first<T>() {
          if (sql.includes("SELECT update_id FROM")) return null;
          if (sql.includes("SELECT id FROM tasks WHERE"))
            return { id: "task-1" } as T;
          if (sql.includes("SELECT id FROM users WHERE telegram_user_id"))
            return { id: "tg_77" } as T;
          if (sql.includes("SELECT id,telegram_user_id,display_name"))
            return {
              id: "tg_77",
              telegram_user_id: "77",
              display_name: "Test",
            } as T;
          if (sql.includes("SELECT u.id,u.display_name,s.locale"))
            return {
              id: "tg_77",
              display_name: "Test",
              ...storedSettings,
            } as T;
          if (sql === "SELECT timezone FROM user_settings WHERE user_id=?")
            return { timezone: storedSettings.timezone } as T;
          return null;
        },
        async all<T>() {
          calls.push({ sql, values });
          return { results: [] as T[] };
        },
        async run() {
          calls.push({ sql, values });
          if (sql.startsWith("UPDATE user_settings SET ")) {
            const columns = sql.match(/SET (.+) WHERE user_id=\?/)?.[1];
            columns?.split(",").forEach((assignment, index) => {
              const column = assignment.split("=")[0];
              storedSettings[column!] = values[index];
            });
          }
          return { meta: { changes: 1 } };
        },
      };
    },
  };
  return {
    calls,
    env: {
      DB: db as unknown as D1Database,
      BOT_TOKEN: "token",
      TELEGRAM_WEBHOOK_SECRET: "secret",
      TELEGRAM_FILES_CHAT_ID: "",
      MINI_APP_URL: "https://app.example",
      APP_ENV: "test",
    } as Env,
  };
}
const signed = async () => {
  const p = new URLSearchParams({
    auth_date: String(Math.floor(Date.now() / 1000)),
    user: JSON.stringify({ id: 77, first_name: "Test" }),
  });
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode("token"),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const secret = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode("WebAppData"),
  );
  const k = await crypto.subtle.importKey(
    "raw",
    secret,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const data = [...p.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([a, b]) => `${a}=${b}`)
    .join("\n");
  const hash = Array.from(
    new Uint8Array(
      await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(data)),
    ),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
  return `${p}&hash=${hash}`;
};
describe("protected account endpoints", () => {
  it("rejects cross-user attachment reads before accessing Telegram", async () => {
    const { env } = makeEnv();
    const init = await signed();
    const r = await worker.fetch(
      new Request("https://app.test/api/attachments/foreign", {
        headers: { "X-Telegram-Init-Data": init },
      }),
      env,
    );
    expect(r.status).toBe(404);
  });
  it("requires valid Mini App identity", async () => {
    const { env } = makeEnv();
    const r = await worker.fetch(
      new Request("https://app.test/api/account"),
      env,
    );
    expect(r.status).toBe(401);
  });
  it("exports account data only after Telegram validation", async () => {
    const { env } = makeEnv();
    const init = await signed();
    const r = await worker.fetch(
      new Request("https://app.test/api/account", {
        headers: { "X-Telegram-Init-Data": init },
      }),
      env,
    );
    expect(r.status).toBe(200);
    expect(r.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await r.json()).toMatchObject({ user: { id: "tg_77" }, tasks: [] });
  });
  it("requires explicit confirmation to schedule deletion", async () => {
    const { env } = makeEnv();
    const r = await worker.fetch(
      new Request("https://app.test/api/account", {
        method: "DELETE",
        headers: { "X-Telegram-Init-Data": await signed() },
      }),
      env,
    );
    expect(r.status).toBe(400);
  });
  it("updates only the locale belonging to the authenticated Telegram user", async () => {
    const { env, calls } = makeEnv();
    const response = await worker.fetch(
      new Request("https://app.test/api/settings", {
        method: "PATCH",
        headers: {
          "X-Telegram-Init-Data": await signed(),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ locale: "en" }),
      }),
      env,
    );
    expect(response.status).toBe(200);
    const update = calls.find((call) =>
      call.sql.startsWith("UPDATE user_settings SET locale"),
    );
    expect(update?.values).toEqual(["en", "tg_77"]);
    const reopened = await worker.fetch(
      new Request("https://app.test/api/me", {
        headers: { "X-Telegram-Init-Data": await signed() },
      }),
      env,
    );
    expect(await reopened.json()).toMatchObject({ user: { locale: "en" } });
  });
  it("routes project and task writes to D1 under the authenticated user", async () => {
    const { env, calls } = makeEnv();
    const init = await signed();
    const projectResponse = await worker.fetch(
      new Request("https://app.test/api/projects", {
        method: "POST",
        headers: {
          "X-Telegram-Init-Data": init,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ name: "Home plan" }),
      }),
      env,
    );
    const taskResponse = await worker.fetch(
      new Request("https://app.test/api/tasks", {
        method: "POST",
        headers: {
          "X-Telegram-Init-Data": init,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: "Call the contractor",
          priority: "high",
          deadlineAt: "2026-03-21T08:30:00.000Z",
        }),
      }),
      env,
    );
    expect(projectResponse.status).toBe(201);
    expect(taskResponse.status).toBe(201);
    expect(
      calls.find((call) => call.sql.startsWith("INSERT INTO projects"))?.values,
    ).toEqual([expect.any(String), "tg_77", null, "Home plan", null]);
    expect(
      calls.find((call) => call.sql.startsWith("INSERT INTO tasks"))?.values,
    ).toContain("tg_77");
  });
  it("persists timezone and calendar settings and returns them on reopen", async () => {
    const { env, calls } = makeEnv();
    const init = await signed();
    const response = await worker.fetch(
      new Request("https://app.test/api/settings", {
        method: "PATCH",
        headers: {
          "X-Telegram-Init-Data": init,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          timezone: "Europe/Berlin",
          calendarSystem: "gregorian",
        }),
      }),
      env,
    );
    expect(response.status).toBe(200);
    expect(
      calls.find((call) =>
        call.sql.startsWith("UPDATE user_settings SET timezone"),
      )?.values,
    ).toEqual(["Europe/Berlin", "gregorian", "tg_77"]);
    const reopened = await worker.fetch(
      new Request("https://app.test/api/me", {
        headers: { "X-Telegram-Init-Data": init },
      }),
      env,
    );
    expect(await reopened.json()).toMatchObject({
      user: { timezone: "Europe/Berlin", calendar_system: "gregorian" },
    });
  });
  it("updates and deletes a task with the same per-user scope", async () => {
    const { env, calls } = makeEnv();
    const init = await signed();
    const headers = {
      "X-Telegram-Init-Data": init,
      "Content-Type": "application/json",
    };
    expect(
      (
        await worker.fetch(
          new Request("https://app.test/api/tasks/task-1", {
            method: "PATCH",
            headers,
            body: JSON.stringify({ title: "Updated title" }),
          }),
          env,
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await worker.fetch(
          new Request("https://app.test/api/tasks/task-1", {
            method: "DELETE",
            headers,
          }),
          env,
        )
      ).status,
    ).toBe(200);
    const scopedWrites = calls.filter((call) =>
      call.sql.startsWith("UPDATE tasks SET"),
    );
    expect(scopedWrites).toHaveLength(2);
    expect(scopedWrites.every((call) => call.values.includes("tg_77"))).toBe(
      true,
    );
  });
  it("queries calendar dates as local days in the user's timezone", async () => {
    const { env, calls } = makeEnv({ timezone: "Europe/Berlin" });
    const response = await worker.fetch(
      new Request(
        "https://app.test/api/calendar?start=2026-03-21&end=2026-03-21",
        { headers: { "X-Telegram-Init-Data": await signed() } },
      ),
      env,
    );
    expect(response.status).toBe(200);
    const query = calls.find((call) =>
      call.sql.startsWith("SELECT id,title,status,priority,starts_at"),
    );
    expect(query?.values).toEqual([
      "tg_77",
      "2026-03-20T23:00:00.000Z",
      "2026-03-21T23:00:00.000Z",
      "2026-03-20T23:00:00.000Z",
      "2026-03-21T23:00:00.000Z",
    ]);
  });
});
