import { describe, expect, it, vi } from "vitest";
import { processNotifications } from "./notifications";

type Job = Record<string, unknown>;
function makeDb(
  includeSummaryUser = true,
  includeReminder = true,
  summaryLocale = "en",
) {
  const jobs: Job[] = [];
  const users = includeSummaryUser
    ? [
        {
          id: "u1",
          locale: summaryLocale,
          timezone: "UTC",
          daily_summary_enabled: 1,
          daily_summary_time: "08:00",
          weekly_summary_enabled: 1,
          weekly_summary_day: 1,
          weekly_summary_time: "09:00",
          weekly_friday_enabled: 1,
          weekly_friday_time: "10:00",
        },
      ]
    : [];
  const reminder = {
    id: "r1",
    user_id: "u1",
    task_id: "t1",
    kind: "exact",
    next_fire_at: "2026-01-01T10:00:00.000Z",
  };
  const db = {
    prepare(query: string) {
      let values: unknown[] = [];
      return {
        bind(...args: unknown[]) {
          values = args;
          return this;
        },
        async all<T>() {
          if (query.includes("SELECT u.id,s.timezone"))
            return { results: users as T[] };
          if (query.includes("SELECT r.id"))
            return {
              results: includeReminder ? ([reminder] as T[]) : ([] as T[]),
            };
          if (query.includes("SELECT j.*"))
            return {
              results: jobs.filter((j) =>
                ["pending", "failed", "sending"].includes(String(j.status)),
              ) as T[],
            };
          return { results: [] as T[] };
        },
        async first<T>() {
          if (query.includes("FROM users JOIN user_settings"))
            return {
              telegram_chat_id: "chat",
              locale: summaryLocale,
              timezone: "UTC",
              calendar_system: "gregorian",
            } as T;
          if (query.includes("FROM tasks t JOIN users"))
            return {
              title: "Write",
              deadline_at: null,
              telegram_chat_id: "chat",
              locale: summaryLocale,
              timezone: "UTC",
              calendar_system: "gregorian",
            } as T;
          return null;
        },
        async run() {
          if (query.startsWith("INSERT OR IGNORE INTO notification_jobs")) {
            if (!jobs.some((j) => j.dedupe_key === values[2]))
              jobs.push({
                id: values[0],
                user_id: values[1],
                kind: query.match(/VALUES\(\?,\?,'([^']+)'/)?.[1] ?? "reminder",
                dedupe_key: values[2],
                task_id: values[3],
                reminder_id: values[4],
                due_at: values[5],
                next_attempt_at: values[6],
                status: "pending",
                attempts: 0,
              });
          } else if (
            query.startsWith("UPDATE notification_jobs SET status='sending'")
          ) {
            const job = jobs.find((j) => j.id === values[1]);
            if (!job || job.status === "sent") return { meta: { changes: 0 } };
            job.status = "sending";
            job.attempts = Number(job.attempts) + 1;
          } else if (
            query.startsWith("UPDATE notification_jobs SET status='sent'")
          ) {
            const job = jobs.find((j) => j.id === values[1]);
            if (job) job.status = "sent";
          }
          return { meta: { changes: 1 } };
        },
      };
    },
  };
  return { db: db as unknown as D1Database, jobs };
}
describe("notification scheduler", () => {
  it("enqueues a due reminder idempotently and sends it once", async () => {
    const { db, jobs } = makeDb(false);
    const sent: Array<Record<string, unknown>> = [];
    const mocked = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (_input, init) => {
        sent.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      });
    const first = await processNotifications(
      db,
      "test-token",
      new Date("2026-01-01T10:00:00Z"),
    );
    const second = await processNotifications(
      db,
      "test-token",
      new Date("2026-01-01T10:00:00Z"),
    );
    expect(first.sent).toBe(1);
    expect(second.sent).toBe(0);
    expect(jobs.filter((j) => j.status === "sent")).toHaveLength(1);
    expect(mocked).toHaveBeenCalledTimes(1);
    expect(sent[0]?.text).toBe("Reminder: Write");
    expect(
      (
        sent[0]?.reply_markup as {
          inline_keyboard: Array<Array<{ text: string }>>;
        }
      ).inline_keyboard[0]?.[0]?.text,
    ).toBe("Done");
    mocked.mockRestore();
  });

  it("catches up summaries after their local schedule time and deduplicates", async () => {
    const { db, jobs } = makeDb(true, false, "en");
    const sent: Array<Record<string, unknown>> = [];
    const mocked = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (_input, init) => {
        sent.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      });
    await processNotifications(
      db,
      "test-token",
      new Date("2026-01-05T09:03:00Z"),
    );
    await processNotifications(
      db,
      "test-token",
      new Date("2026-01-05T09:04:00Z"),
    );
    expect(
      jobs.filter((j) => String(j.dedupe_key).startsWith("daily:u1:")).length,
    ).toBeLessThanOrEqual(1);
    expect(
      jobs.some((j) => String(j.dedupe_key).startsWith("daily:u1:2026-01-05")),
    ).toBe(true);
    expect(
      sent.some((body) => String(body.text).includes("weekly summary")),
    ).toBe(true);
    mocked.mockRestore();
  });
  it("keeps the Friday weekly schedule and renders it in the recipient language", async () => {
    const { db } = makeDb(true, false, "fa");
    const sent: Array<Record<string, unknown>> = [];
    const mocked = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (_input, init) => {
        sent.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      });
    await processNotifications(
      db,
      "test-token",
      new Date("2026-01-09T10:03:00Z"),
    );
    expect(
      sent.some(
        (body) =>
          String(body.text).includes("جمعه") &&
          String(body.text).includes("خلاصهٔ هفتگی"),
      ),
    ).toBe(true);
    mocked.mockRestore();
  });
});
