import {
  formatDate,
  localDateTimeToUtc,
  type SupportedTimezone,
} from "./calendar";
import { t, type Locale } from "./i18n";
type Job = {
  id: string;
  user_id: string;
  kind: "reminder" | "overdue_digest" | "daily_summary" | "weekly_summary";
  dedupe_key: string;
  task_id: string | null;
  reminder_id: string | null;
  due_at: string;
  status: string;
  attempts: number;
  next_attempt_at: string;
  chat_id: string;
  timezone: SupportedTimezone;
  calendar_system: "jalali" | "gregorian";
  locale: Locale;
  title?: string;
  deadline_at?: string | null;
  task_status?: string;
};
const telegram = async (
  token: string,
  chatId: string,
  text: string,
  replyMarkup?: unknown,
): Promise<{ ok: boolean; retryAfter?: number; error?: string }> => {
  try {
    const response = await fetch(
      `https://api.telegram.org/bot${token}/sendMessage`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text,
          disable_web_page_preview: true,
          ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
        }),
      },
    );
    const result = (await response.json()) as {
      ok?: boolean;
      description?: string;
      parameters?: { retry_after?: number };
    };
    return {
      ok: !!result.ok,
      retryAfter: result.parameters?.retry_after,
      error: result.description,
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "network error",
    };
  }
};
const backoff = (attempt: number, retryAfter?: number) =>
  Math.min(3600, retryAfter ?? Math.min(900, 15 * 2 ** Math.min(attempt, 6)));
async function enqueueDue(db: D1Database, now: string): Promise<void> {
  const due = await db
    .prepare(
      "SELECT r.id,r.user_id,r.task_id,r.kind,r.next_fire_at,t.status,t.deleted_at FROM reminders r JOIN tasks t ON t.id=r.task_id AND t.user_id=r.user_id WHERE r.enabled=1 AND r.next_fire_at<=? AND t.status<>'completed' AND t.status<>'deleted' AND t.deleted_at IS NULL ORDER BY r.next_fire_at LIMIT 200",
    )
    .bind(now)
    .all<{
      id: string;
      user_id: string;
      task_id: string;
      kind: string;
      next_fire_at: string;
    }>();
  for (const row of due.results ?? []) {
    const key = `reminder:${row.id}:${row.next_fire_at}`;
    await db
      .prepare(
        "INSERT OR IGNORE INTO notification_jobs(id,user_id,kind,dedupe_key,task_id,reminder_id,due_at,next_attempt_at) VALUES(?,?,'reminder',?,?,?,?,?)",
      )
      .bind(
        crypto.randomUUID(),
        row.user_id,
        key,
        row.task_id,
        row.id,
        row.next_fire_at,
        now,
      )
      .run();
    if (row.kind === "recurring") {
      const r = await db
        .prepare(
          "SELECT recurrence_interval FROM reminders WHERE id=? AND user_id=?",
        )
        .bind(row.id, row.user_id)
        .first<{ recurrence_interval: number | null }>();
      const interval = Math.max(60, r?.recurrence_interval ?? 86400);
      await db
        .prepare(
          "UPDATE reminders SET next_fire_at=? WHERE id=? AND user_id=? AND next_fire_at=?",
        )
        .bind(
          new Date(
            Date.parse(row.next_fire_at) + interval * 1000,
          ).toISOString(),
          row.id,
          row.user_id,
          row.next_fire_at,
        )
        .run();
    } else
      await db
        .prepare(
          "UPDATE reminders SET enabled=0 WHERE id=? AND user_id=? AND next_fire_at=?",
        )
        .bind(row.id, row.user_id, row.next_fire_at)
        .run();
  }
}
async function enqueueOverdue(db: D1Database, now: Date): Promise<void> {
  const users = await db
    .prepare(
      "SELECT u.id,u.telegram_chat_id,s.locale,s.timezone,s.calendar_system,s.last_overdue_digest_at FROM users u JOIN user_settings s ON s.user_id=u.id WHERE u.deleted_at IS NULL AND u.telegram_chat_id IS NOT NULL LIMIT 100",
    )
    .all<{
      id: string;
      telegram_chat_id: string;
      locale: Locale;
      timezone: SupportedTimezone;
      calendar_system: "jalali" | "gregorian";
      last_overdue_digest_at: string | null;
    }>();
  for (const user of users.results ?? []) {
    if (
      user.last_overdue_digest_at &&
      Date.parse(user.last_overdue_digest_at) > now.getTime() - 4 * 3600000
    )
      continue;
    const tasks = await db
      .prepare(
        "SELECT id,title,deadline_at FROM tasks WHERE user_id=? AND deleted_at IS NULL AND status NOT IN ('completed','deleted') AND deadline_at<? ORDER BY deadline_at LIMIT 100",
      )
      .bind(user.id, now.toISOString())
      .all<{ id: string; title: string; deadline_at: string }>();
    if (!tasks.results?.length) continue;
    const bucket = Math.floor(now.getTime() / (4 * 3600000));
    const key = `overdue:${user.id}:${bucket}`;
    const exists = await db
      .prepare("SELECT id FROM notification_jobs WHERE dedupe_key=?")
      .bind(key)
      .first();
    if (exists) continue;
    await db
      .prepare(
        "INSERT OR IGNORE INTO notification_jobs(id,user_id,kind,dedupe_key,due_at,next_attempt_at) VALUES(?,?,'overdue_digest',?,?,?)",
      )
      .bind(
        crypto.randomUUID(),
        user.id,
        key,
        now.toISOString(),
        now.toISOString(),
      )
      .run();
  }
}
async function deliver(
  db: D1Database,
  job: Job,
  token: string,
  now: Date,
): Promise<boolean> {
  const result = await db
    .prepare(
      "UPDATE notification_jobs SET status='sending',lease_until=?,attempts=attempts+1 WHERE id=? AND (status IN ('pending','failed') OR (status='sending' AND lease_until<?))",
    )
    .bind(
      new Date(now.getTime() + 60000).toISOString(),
      job.id,
      now.toISOString(),
    )
    .run();
  if (!result.meta.changes) return false;
  let text: string;
  let buttons: unknown;
  if (job.kind === "reminder") {
    if (!job.task_id) return false;
    const task = await db
      .prepare(
        "SELECT t.title,t.deadline_at,t.status,u.telegram_chat_id,s.locale,s.timezone,s.calendar_system FROM tasks t JOIN users u ON u.id=t.user_id JOIN user_settings s ON s.user_id=u.id WHERE t.id=? AND t.user_id=? AND t.status NOT IN ('completed','deleted') AND t.deleted_at IS NULL",
      )
      .bind(job.task_id, job.user_id)
      .first<{
        title: string;
        deadline_at: string | null;
        telegram_chat_id: string;
        locale: Locale;
        timezone: SupportedTimezone;
        calendar_system: "jalali" | "gregorian";
      }>();
    if (!task) return false;
    text = `${t(task.locale, "Reminder")}: ${task.title}${task.deadline_at ? `\n${t(task.locale, "Deadline:")} ${formatDate(task.deadline_at, task.timezone, task.calendar_system, "yyyy-MM-dd HH:mm", task.locale)}` : ""}`;
    buttons = {
      inline_keyboard: [
        [
          {
            text: t(task.locale, "Done"),
            callback_data: `done:${job.task_id}`,
          },
          {
            text: t(task.locale, "Snooze 10m"),
            callback_data: `snooze:${job.reminder_id}:10`,
          },
        ],
      ],
    };
    job.chat_id = task.telegram_chat_id;
  } else if (job.kind === "daily_summary" || job.kind === "weekly_summary") {
    const user = await db
      .prepare(
        "SELECT telegram_chat_id,locale,timezone,calendar_system FROM users JOIN user_settings ON user_settings.user_id=users.id WHERE users.id=?",
      )
      .bind(job.user_id)
      .first<{
        telegram_chat_id: string;
        locale: Locale;
        timezone: SupportedTimezone;
        calendar_system: "jalali" | "gregorian";
      }>();
    if (!user) return false;
    const number = (value: number) =>
      new Intl.NumberFormat(user.locale === "fa" ? "fa-IR" : "en-US").format(
        value,
      );
    const local = localParts(now, user.timezone);
    const activeQuery =
      "SELECT title,priority,deadline_at,status,project_id FROM tasks WHERE user_id=? AND deleted_at IS NULL AND status NOT IN ('completed','deleted')";
    const list = (
      rows:
        | { title: string; deadline_at: string | null; priority?: string }[]
        | undefined,
      showTime = false,
    ) =>
      rows?.length
        ? rows
            .map(
              (row) =>
                `• ${row.title}${showTime && row.deadline_at ? ` — ${formatDate(row.deadline_at, user.timezone, user.calendar_system, "yyyy-MM-dd HH:mm", user.locale)}` : ""}`,
            )
            .join("\n")
        : `• ${t(user.locale, "None")}`;
    const startToday = localDateTimeToUtc(`${local.date}T00:00`, user.timezone);
    const tomorrowLocal = new Date(`${local.date}T12:00:00Z`);
    tomorrowLocal.setUTCDate(tomorrowLocal.getUTCDate() + 1);
    const tomorrowDate = tomorrowLocal.toISOString().slice(0, 10);
    const startTomorrow = localDateTimeToUtc(
      `${tomorrowDate}T00:00`,
      user.timezone,
    );
    const endToday = startTomorrow;
    const weekStartDate = new Date(`${local.date}T12:00:00Z`);
    weekStartDate.setUTCDate(weekStartDate.getUTCDate() - (local.weekday - 1));
    const monday = weekStartDate.toISOString().slice(0, 10);
    const fridayReport = job.dedupe_key.startsWith("weekly-friday:");
    const periodStartDate = new Date(`${monday}T12:00:00Z`);
    if (!fridayReport)
      periodStartDate.setUTCDate(periodStartDate.getUTCDate() - 7);
    const periodStart = periodStartDate.toISOString().slice(0, 10);
    const periodEndDate = new Date(
      `${fridayReport ? monday : periodStart}T12:00:00Z`,
    );
    periodEndDate.setUTCDate(
      periodEndDate.getUTCDate() + (fridayReport ? 5 : 7),
    );
    const periodEnd = periodEndDate.toISOString().slice(0, 10);
    if (job.kind === "daily_summary") {
      const today = await db
        .prepare(
          `${activeQuery} AND deadline_at>=? AND deadline_at<? ORDER BY deadline_at LIMIT 40`,
        )
        .bind(job.user_id, startToday, endToday)
        .all<{ title: string; deadline_at: string | null }>();
      const overdue = await db
        .prepare(
          `${activeQuery} AND deadline_at IS NOT NULL AND deadline_at<? ORDER BY deadline_at LIMIT 30`,
        )
        .bind(job.user_id, startToday)
        .all<{ title: string; deadline_at: string | null }>();
      const next = await db
        .prepare(
          `${activeQuery} AND deadline_at>=? AND deadline_at<? ORDER BY deadline_at LIMIT 30`,
        )
        .bind(
          job.user_id,
          now.toISOString(),
          new Date(now.getTime() + 86400000).toISOString(),
        )
        .all<{ title: string; deadline_at: string | null }>();
      const urgent = await db
        .prepare(
          `${activeQuery} AND priority IN ('high','urgent') ORDER BY CASE priority WHEN 'urgent' THEN 0 ELSE 1 END,deadline_at LIMIT 20`,
        )
        .bind(job.user_id)
        .all<{ title: string; deadline_at: string | null; priority: string }>();
      const yesterdayDate = new Date(`${local.date}T12:00:00Z`);
      yesterdayDate.setUTCDate(yesterdayDate.getUTCDate() - 1);
      const done = await db
        .prepare(
          "SELECT title FROM tasks WHERE user_id=? AND status='completed' AND completed_at>=? AND completed_at<? ORDER BY completed_at LIMIT 40",
        )
        .bind(
          job.user_id,
          localDateTimeToUtc(
            `${yesterdayDate.toISOString().slice(0, 10)}T00:00`,
            user.timezone,
          ),
          startToday,
        )
        .all<{ title: string }>();
      text = [
        `${t(user.locale, "daily summary")} · ${formatDate(now, user.timezone, user.calendar_system, "yyyy-MM-dd", user.locale)}`,
        `${t(user.locale, "Due today")} (${number(today.results?.length ?? 0)}):\n${list(today.results, true)}`,
        `${t(user.locale, "Overdue")} (${number(overdue.results?.length ?? 0)}):\n${list(overdue.results, true)}`,
        `${t(user.locale, "Due in next 24 hours")} (${number(next.results?.length ?? 0)}):\n${list(next.results, true)}`,
        `${t(user.locale, "High / urgent")} (${number(urgent.results?.length ?? 0)}):\n${list(urgent.results, true)}`,
        `${t(user.locale, "Completed yesterday")} (${number(done.results?.length ?? 0)}):\n${done.results?.length ? done.results.map((x) => `• ${x.title}`).join("\n") : `• ${t(user.locale, "None")}`}`,
      ].join("\n\n");
    } else {
      const begin = localDateTimeToUtc(`${periodStart}T00:00`, user.timezone),
        finish = localDateTimeToUtc(`${periodEnd}T00:00`, user.timezone);
      const completed = await db
        .prepare(
          "SELECT COUNT(*) AS n FROM tasks WHERE user_id=? AND status='completed' AND completed_at>=? AND completed_at<?",
        )
        .bind(job.user_id, begin, finish)
        .first<{ n: number }>();
      const incomplete = await db
        .prepare(
          `${activeQuery} AND created_at<? ORDER BY deadline_at LIMIT 100`,
        )
        .bind(job.user_id, finish)
        .all<{ title: string; deadline_at: string | null }>();
      const overdue = await db
        .prepare(
          `${activeQuery} AND deadline_at<? ORDER BY deadline_at LIMIT 50`,
        )
        .bind(job.user_id, now.toISOString())
        .all<{ title: string; deadline_at: string | null }>();
      const projects = await db
        .prepare(
          "SELECT p.name,COUNT(t.id) AS total,SUM(CASE WHEN t.status='completed' AND t.completed_at>=? AND t.completed_at<? THEN 1 ELSE 0 END) AS completed FROM projects p LEFT JOIN tasks t ON t.project_id=p.id AND t.user_id=p.user_id AND t.deleted_at IS NULL WHERE p.user_id=? AND p.deleted_at IS NULL GROUP BY p.id ORDER BY p.name LIMIT 20",
        )
        .bind(begin, finish, job.user_id)
        .all<{ name: string; total: number; completed: number }>();
      const deadlines = await db
        .prepare(
          `${activeQuery} AND deadline_at>=? AND deadline_at<? ORDER BY deadline_at LIMIT 30`,
        )
        .bind(
          job.user_id,
          now.toISOString(),
          localDateTimeToUtc(`${periodEnd}T00:00`, user.timezone),
        )
        .all<{ title: string; deadline_at: string | null }>();
      const nextWeekEndDate = new Date(`${periodEnd}T12:00:00Z`);
      nextWeekEndDate.setUTCDate(nextWeekEndDate.getUTCDate() + 7);
      const important = await db
        .prepare(
          `${activeQuery} AND priority IN ('high','urgent') AND deadline_at>=? AND deadline_at<? ORDER BY deadline_at LIMIT 20`,
        )
        .bind(
          job.user_id,
          localDateTimeToUtc(`${periodEnd}T00:00`, user.timezone),
          localDateTimeToUtc(
            `${nextWeekEndDate.toISOString().slice(0, 10)}T00:00`,
            user.timezone,
          ),
        )
        .all<{ title: string; deadline_at: string | null; priority: string }>();
      text = [
        `${t(user.locale, "weekly summary")} · ${t(user.locale, fridayReport ? "Friday" : "Monday")} · ${periodStart} – ${periodEnd}`,
        `${t(user.locale, "Completed")}: ${number(completed?.n ?? 0)}`,
        `${t(user.locale, "Still open")}: ${number(incomplete.results?.length ?? 0)}`,
        `${t(user.locale, "Overdue now")}: ${number(overdue.results?.length ?? 0)}`,
        `${t(user.locale, "Project progress")}:\n${projects.results?.length ? projects.results.map((p) => `• ${p.name}: ${p.completed ?? 0} ${t(user.locale, "completed")} / ${p.total} ${t(user.locale, "tasks")}`).join("\n") : `• ${t(user.locale, "No projects")}`}`,
        `${t(user.locale, "Deadlines remaining this week")}:\n${list(deadlines.results, true)}`,
        `${t(user.locale, "Important tasks next week")}:\n${list(important.results, true)}`,
      ].join("\n\n");
    }
    buttons = undefined;
    job.chat_id = user.telegram_chat_id;
  } else {
    const user = await db
      .prepare(
        "SELECT telegram_chat_id,locale,timezone,calendar_system FROM users JOIN user_settings ON user_settings.user_id=users.id WHERE users.id=?",
      )
      .bind(job.user_id)
      .first<{
        telegram_chat_id: string;
        locale: Locale;
        timezone: SupportedTimezone;
        calendar_system: "jalali" | "gregorian";
      }>();
    if (!user) return false;
    const rows = await db
      .prepare(
        "SELECT id,title,deadline_at FROM tasks WHERE user_id=? AND deleted_at IS NULL AND status NOT IN ('completed','deleted') AND deadline_at<? ORDER BY deadline_at LIMIT 100",
      )
      .bind(job.user_id, now.toISOString())
      .all<{ id: string; title: string; deadline_at: string }>();
    if (!rows.results?.length) {
      await db
        .prepare(
          "UPDATE user_settings SET last_overdue_digest_at=? WHERE user_id=?",
        )
        .bind(now.toISOString(), job.user_id)
        .run();
      await db
        .prepare(
          "UPDATE notification_jobs SET status='sent',sent_at=? WHERE id=?",
        )
        .bind(now.toISOString(), job.id)
        .run();
      return true;
    }
    text =
      `${t(user.locale, "Overdue tasks")} (${rows.results.length}):\n` +
      rows.results
        .map(
          (t, i) =>
            `${new Intl.NumberFormat(user.locale === "fa" ? "fa-IR" : "en-US").format(i + 1)}. ${t.title} — ${formatDate(t.deadline_at, user.timezone, user.calendar_system, "yyyy-MM-dd HH:mm", user.locale)}`,
        )
        .join("\n");
    buttons = {
      inline_keyboard: rows.results
        .slice(0, 8)
        .map((t) => [
          { text: `✓ ${t.title.slice(0, 36)}`, callback_data: `done:${t.id}` },
        ]),
    };
    job.chat_id = user.telegram_chat_id;
  }
  const sent = await telegram(token, job.chat_id, text, buttons);
  if (sent.ok) {
    await db
      .prepare(
        "UPDATE notification_jobs SET status='sent',sent_at=?,lease_until=NULL,last_error=NULL WHERE id=?",
      )
      .bind(now.toISOString(), job.id)
      .run();
    if (job.kind === "overdue_digest")
      await db
        .prepare(
          "UPDATE user_settings SET last_overdue_digest_at=? WHERE user_id=?",
        )
        .bind(now.toISOString(), job.user_id)
        .run();
    return true;
  }
  const attempt = job.attempts + 1;
  const next = new Date(
    now.getTime() + backoff(attempt, sent.retryAfter) * 1000,
  ).toISOString();
  await db
    .prepare(
      "UPDATE notification_jobs SET status=?,next_attempt_at=?,lease_until=NULL,last_error=? WHERE id=?",
    )
    .bind(
      attempt >= 8 ? "failed" : "pending",
      next,
      (sent.error ?? "Telegram error").slice(0, 500),
      job.id,
    )
    .run();
  return false;
}
function localParts(date: Date, timezone: SupportedTimezone) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const weekday =
    { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 }[
      get("weekday")
    ] ?? 1;
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    time: `${get("hour")}:${get("minute")}`,
    weekday,
  };
}
async function enqueueSummaries(db: D1Database, now: Date): Promise<void> {
  const users = await db
    .prepare(
      "SELECT u.id,s.timezone,s.daily_summary_enabled,s.daily_summary_time,s.weekly_summary_enabled,s.weekly_summary_day,s.weekly_summary_time,s.weekly_friday_enabled,s.weekly_friday_time FROM users u JOIN user_settings s ON s.user_id=u.id WHERE u.deleted_at IS NULL AND u.telegram_chat_id IS NOT NULL LIMIT 200",
    )
    .all<{
      id: string;
      timezone: SupportedTimezone;
      daily_summary_enabled: number;
      daily_summary_time: string;
      weekly_summary_enabled: number;
      weekly_summary_day: number;
      weekly_summary_time: string;
      weekly_friday_enabled: number;
      weekly_friday_time: string;
    }>();
  for (const user of users.results ?? []) {
    const local = localParts(now, user.timezone);
    const timeDue = (scheduled: string) => local.time >= scheduled;
    if (user.daily_summary_enabled && timeDue(user.daily_summary_time)) {
      const key = `daily:${user.id}:${local.date}`;
      await db
        .prepare(
          "INSERT OR IGNORE INTO notification_jobs(id,user_id,kind,dedupe_key,due_at,next_attempt_at) VALUES(?,?,'daily_summary',?,?,?)",
        )
        .bind(
          crypto.randomUUID(),
          user.id,
          key,
          now.toISOString(),
          now.toISOString(),
        )
        .run();
    }
    if (
      user.weekly_summary_enabled &&
      local.weekday === 1 &&
      timeDue(user.weekly_summary_time)
    ) {
      const key = `weekly:${user.id}:${local.date}`;
      await db
        .prepare(
          "INSERT OR IGNORE INTO notification_jobs(id,user_id,kind,dedupe_key,due_at,next_attempt_at) VALUES(?,?,'weekly_summary',?,?,?)",
        )
        .bind(
          crypto.randomUUID(),
          user.id,
          key,
          now.toISOString(),
          now.toISOString(),
        )
        .run();
    }
    if (
      user.weekly_friday_enabled &&
      local.weekday === 5 &&
      timeDue(user.weekly_friday_time)
    ) {
      const key = `weekly-friday:${user.id}:${local.date}`;
      await db
        .prepare(
          "INSERT OR IGNORE INTO notification_jobs(id,user_id,kind,dedupe_key,due_at,next_attempt_at) VALUES(?,?,'weekly_summary',?,?,?)",
        )
        .bind(
          crypto.randomUUID(),
          user.id,
          key,
          now.toISOString(),
          now.toISOString(),
        )
        .run();
    }
  }
}
export async function processNotifications(
  db: D1Database,
  token: string,
  now = new Date(),
): Promise<{ sent: number; queued: number }> {
  await enqueueDue(db, now.toISOString());
  await enqueueOverdue(db, now);
  await enqueueSummaries(db, now);
  const jobs = await db
    .prepare(
      "SELECT j.*,u.telegram_chat_id AS chat_id,s.locale,s.timezone,s.calendar_system FROM notification_jobs j JOIN users u ON u.id=j.user_id JOIN user_settings s ON s.user_id=j.user_id WHERE j.status IN ('pending','failed','sending') AND j.next_attempt_at<=? AND u.telegram_chat_id IS NOT NULL ORDER BY j.due_at LIMIT 50",
    )
    .bind(now.toISOString())
    .all<Job>();
  let sent = 0;
  for (const job of jobs.results ?? [])
    if (await deliver(db, job, token, now)) sent++;
  return { sent, queued: jobs.results?.length ?? 0 };
}
