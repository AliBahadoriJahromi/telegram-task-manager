import { describe, expect, it, vi } from "vitest";
import { handleTelegramUpdate, managerMarkup, menuMarkup } from "./bot";
import type { Env } from "./index";

function fakeDatabase(locales: Record<string, string> = {}) {
  const calls: Array<{ sql: string; values: unknown[] }> = [];
  const db = {
    prepare(sql: string) {
      let values: unknown[] = [];
      return {
        bind(...args: unknown[]) {
          values = args;
          return this;
        },
        async first<T>() {
          if (sql.includes("SELECT locale FROM user_settings"))
            return { locale: locales[String(values[0])] ?? "fa" } as T;
          return null as T | null;
        },
        async all<T>() {
          return { results: [] as T[] };
        },
        async run() {
          calls.push({ sql, values });
          return { meta: { changes: 1 } };
        },
      };
    },
  };
  return { calls, db: db as unknown as D1Database };
}
const envFor = (db: D1Database) =>
  ({
    DB: db,
    BOT_TOKEN: "token",
    TELEGRAM_WEBHOOK_SECRET: "secret",
    TELEGRAM_FILES_CHAT_ID: "",
    MINI_APP_URL: "https://app.example",
    APP_ENV: "test",
  }) as Env;

describe("Telegram bot", () => {
  it("includes a Mini App button in the main menu", () => {
    expect(
      (
        managerMarkup("https://app.example", "en").inline_keyboard[0]?.[0]
          ?.web_app as { url?: string }
      )?.url,
    ).toBe("https://app.example");
    expect(menuMarkup("https://app.example", "en").keyboard[3]?.[1]).toEqual({
      text: "Open Full Manager",
    });
  });
  it("persists guided task creation state", async () => {
    const { db, calls } = fakeDatabase();
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(
        async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
      );
    const env = envFor(db);
    await handleTelegramUpdate(
      {
        update_id: 1,
        message: {
          text: "New Task",
          chat: { id: 99 },
          from: { id: 77, first_name: "Tester" },
        },
      },
      env,
    );
    await handleTelegramUpdate(
      {
        update_id: 2,
        message: { text: "Write report", chat: { id: 99 }, from: { id: 77 } },
      },
      env,
    );
    expect(
      calls.some((call) => call.sql.includes("INSERT INTO bot_conversations")),
    ).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    fetchMock.mockRestore();
  });
  it("uses independent locales for each Telegram user and localized keyboards", async () => {
    const { db } = fakeDatabase({ tg_77: "en", tg_88: "fa" });
    const bodies: Array<Record<string, unknown>> = [];
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (_input, init) => {
        bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      });
    for (const id of [77, 88])
      await handleTelegramUpdate(
        {
          update_id: id,
          message: { text: "/start", chat: { id }, from: { id } },
        },
        envFor(db),
      );
    expect(bodies[0]?.text).toBe(
      "Welcome to Daymark. What would you like to do?",
    );
    expect(bodies[1]?.text).toBe(
      "به دی‌مارک خوش آمدید. دوست دارید چه کاری انجام دهید؟",
    );
    expect(
      (bodies[0]?.reply_markup as { keyboard: Array<Array<{ text: string }>> })
        .keyboard[0]?.[0]?.text,
    ).toBe("New Task");
    expect(
      (bodies[1]?.reply_markup as { keyboard: Array<Array<{ text: string }>> })
        .keyboard[0]?.[0]?.text,
    ).toBe("کار جدید");
    fetchMock.mockRestore();
  });
  it("replies to the manager keyboard with an authenticated inline Mini App button", async () => {
    const { db } = fakeDatabase({ tg_77: "en" });
    const bodies: Array<Record<string, unknown>> = [];
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (_input, init) => {
        bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      });
    await handleTelegramUpdate(
      {
        update_id: 21,
        message: {
          text: "Open Full Manager",
          chat: { id: 77 },
          from: { id: 77 },
        },
      },
      envFor(db),
    );
    expect(
      (
        bodies[0]?.reply_markup as {
          inline_keyboard: Array<
            Array<{ web_app?: { url: string }; text: string }>
          >;
        }
      ).inline_keyboard[0]?.[0],
    ).toEqual({
      text: "Open Full Manager",
      web_app: { url: "https://app.example" },
    });
    fetchMock.mockRestore();
  });
  it("persists a Telegram language callback only for the authenticated sender", async () => {
    const { db, calls } = fakeDatabase();
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(JSON.stringify({ ok: true }), { status: 200 }),
      );
    await handleTelegramUpdate(
      {
        update_id: 9,
        callback_query: {
          id: "language",
          data: "language:en",
          from: { id: 77 },
        },
      },
      envFor(db),
    );
    const update = calls.find((call) =>
      call.sql.startsWith("UPDATE user_settings SET locale"),
    );
    expect(update?.values).toEqual(["en", "tg_77"]);
    fetchMock.mockRestore();
  });
  it("scopes callback completion to the Telegram user's task", async () => {
    const { db, calls } = fakeDatabase();
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(
        async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
      );
    await handleTelegramUpdate(
      {
        update_id: 3,
        callback_query: { id: "cb", data: "done:t1", from: { id: 77 } },
      },
      envFor(db),
    );
    const update = calls.find((call) =>
      call.sql.startsWith("UPDATE tasks SET status='completed'"),
    );
    expect(update?.values).toContain("tg_77");
    fetchMock.mockRestore();
  });
});
