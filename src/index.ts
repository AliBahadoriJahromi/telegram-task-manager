import { verifyTelegramInitData } from "./telegram";
import { processDueRecurrences } from "./recurrence";
import { processNotifications } from "./notifications";
import { handleTelegramUpdate, type TelegramUpdate } from "./bot";
import {
  formatDate,
  localDateTimeToUtc,
  type SupportedTimezone,
} from "./calendar";

export interface Env {
  DB: D1Database;
  APP_ENV: string;
  BOT_TOKEN: string;
  TELEGRAM_WEBHOOK_SECRET: string;
  TELEGRAM_FILES_CHAT_ID: string;
  MINI_APP_URL: string;
}
type TaskStatus = "inbox" | "todo" | "in_progress" | "completed" | "deleted";
type Priority = "low" | "medium" | "high" | "urgent";
const json = (body: unknown, status = 200): Response =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const fail = (message: string, status: number): Response =>
  json({ error: message }, status);
const id = (): string => crypto.randomUUID();
const validStatus = (v: unknown): v is TaskStatus =>
  ["inbox", "todo", "in_progress", "completed", "deleted"].includes(String(v));
const validPriority = (v: unknown): v is Priority =>
  ["low", "medium", "high", "urgent"].includes(String(v));

async function authenticate(
  request: Request,
  env: Env,
): Promise<{ id: string } | null> {
  const initData = request.headers.get("X-Telegram-Init-Data");
  if (!initData) {
    console.warn("miniapp_auth_rejected", { reason: "missing_init_data" });
    return null;
  }
  if (!env.BOT_TOKEN) {
    console.warn("miniapp_auth_rejected", { reason: "bot_token_missing" });
    return null;
  }
  const telegram = await verifyTelegramInitData(initData, env.BOT_TOKEN);
  if (!telegram) {
    console.warn("miniapp_auth_rejected", {
      reason: "invalid_expired_or_bot_token_mismatch",
    });
    return null;
  }
  const userId = `tg_${telegram.id}`;
  const displayName =
    [telegram.first_name, telegram.last_name].filter(Boolean).join(" ") ||
    "Telegram user";
  await env.DB.prepare(
    `INSERT INTO users (id,telegram_user_id,telegram_chat_id,display_name) VALUES (?,?,?,?)
    ON CONFLICT(telegram_user_id) DO UPDATE SET display_name=excluded.display_name, telegram_chat_id=COALESCE(excluded.telegram_chat_id,users.telegram_chat_id), updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
  )
    .bind(userId, String(telegram.id), String(telegram.id), displayName)
    .run();
  const row = await env.DB.prepare(
    "SELECT id FROM users WHERE telegram_user_id=? AND deleted_at IS NULL",
  )
    .bind(String(telegram.id))
    .first<{ id: string }>();
  if (!row) {
    console.warn("miniapp_auth_rejected", { reason: "user_not_active" });
    return null;
  }
  await env.DB.prepare(
    "INSERT OR IGNORE INTO user_settings(user_id) VALUES (?)",
  )
    .bind(row.id)
    .run();
  return { id: row.id };
}
async function readJson(
  request: Request,
): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await request.json();
    return body && typeof body === "object" && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
function validOptionalText(
  value: unknown,
  max: number,
): value is string | null | undefined {
  return (
    value === undefined ||
    value === null ||
    (typeof value === "string" && value.length <= max)
  );
}

async function tasksRoute(
  request: Request,
  env: Env,
  userId: string,
  url: URL,
  taskId?: string,
): Promise<Response> {
  if (request.method === "GET" && taskId) {
    const task = await env.DB.prepare(
      "SELECT * FROM tasks WHERE id=? AND user_id=? AND deleted_at IS NULL",
    )
      .bind(taskId, userId)
      .first();
    return task ? json({ task }) : fail("Task not found", 404);
  }
  if (request.method === "GET") {
    const limit = Math.min(
      100,
      Math.max(1, Number(url.searchParams.get("limit") ?? 30) || 30),
    );
    const cursor = url.searchParams.get("cursor");
    const status = url.searchParams.get("status");
    const priority = url.searchParams.get("priority");
    const project = url.searchParams.get("projectId");
    const category = url.searchParams.get("categoryId");
    const search = url.searchParams.get("q")?.trim();
    const overdue = url.searchParams.get("overdue") === "true";
    const clauses = [
      "t.user_id=?",
      "t.deleted_at IS NULL",
      "t.status<>'deleted'",
    ];
    const values: unknown[] = [userId];
    if (status && validStatus(status)) {
      clauses.push("t.status=?");
      values.push(status);
    }
    if (priority && validPriority(priority)) {
      clauses.push("t.priority=?");
      values.push(priority);
    }
    if (project) {
      clauses.push("t.project_id=?");
      values.push(project);
    }
    if (category) {
      clauses.push("t.category_id=?");
      values.push(category);
    }
    if (search) {
      clauses.push("(t.title LIKE ? OR t.description LIKE ?)");
      values.push(`%${search}%`, `%${search}%`);
    }
    if (overdue) {
      clauses.push("t.deadline_at < ? AND t.status<>'completed'");
      values.push(new Date().toISOString());
    }
    if (cursor) {
      clauses.push("t.created_at < ?");
      values.push(cursor);
    }
    values.push(limit + 1);
    const result = await env.DB.prepare(
      `SELECT t.*, p.name AS project_name, c.name AS category_name FROM tasks t LEFT JOIN projects p ON p.id=t.project_id AND p.user_id=t.user_id LEFT JOIN categories c ON c.id=t.category_id AND c.user_id=t.user_id WHERE ${clauses.join(" AND ")} ORDER BY t.deadline_at IS NULL, t.deadline_at, t.created_at DESC LIMIT ?`,
    )
      .bind(...values)
      .all<Record<string, unknown>>();
    const rows = result.results ?? [];
    const hasMore = rows.length > limit;
    const items = rows.slice(0, limit);
    return json({
      tasks: items,
      nextCursor: hasMore ? (items.at(-1)?.created_at ?? null) : null,
    });
  }
  if (request.method === "POST" && !taskId) {
    const body = await readJson(request);
    if (
      !body ||
      typeof body.title !== "string" ||
      !body.title.trim() ||
      body.title.trim().length > 300
    )
      return fail("A title up to 300 characters is required", 400);
    const status = body.status ?? "inbox";
    const priority = body.priority ?? "medium";
    if (
      !validStatus(status) ||
      status === "deleted" ||
      !validPriority(priority)
    )
      return fail("Invalid status or priority", 400);
    if (
      !validOptionalText(body.description, 10000) ||
      !validOptionalText(body.startsAt, 40) ||
      !validOptionalText(body.deadlineAt, 40)
    )
      return fail("Invalid task fields", 400);
    const taskIdNew = id();
    const parentId =
      typeof body.parentTaskId === "string" ? body.parentTaskId : null;
    if (parentId) {
      const parent = await env.DB.prepare(
        "SELECT id,parent_task_id FROM tasks WHERE id=? AND user_id=? AND deleted_at IS NULL",
      )
        .bind(parentId, userId)
        .first<{ id: string; parent_task_id: string | null }>();
      if (!parent) return fail("Parent task not found", 404);
      if (parent.parent_task_id) {
        const grandparent = await env.DB.prepare(
          "SELECT parent_task_id FROM tasks WHERE id=? AND user_id=?",
        )
          .bind(parent.parent_task_id, userId)
          .first<{ parent_task_id: string | null }>();
        if (grandparent?.parent_task_id)
          return fail("Subtasks are limited to three levels", 400);
      }
    }
    const categoryId =
      typeof body.categoryId === "string" ? body.categoryId : null;
    const projectId =
      typeof body.projectId === "string" ? body.projectId : null;
    for (const [table, resourceId, label] of [
      ["categories", categoryId, "Category"],
      ["projects", projectId, "Project"],
    ] as const) {
      if (
        resourceId &&
        !(await env.DB.prepare(
          `SELECT id FROM ${table} WHERE id=? AND user_id=? AND deleted_at IS NULL`,
        )
          .bind(resourceId, userId)
          .first())
      )
        return fail(`${label} not found`, 400);
    }
    const now = new Date().toISOString();
    await env.DB.prepare(
      "INSERT INTO tasks(id,user_id,category_id,project_id,parent_task_id,title,description,status,priority,starts_at,deadline_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
      .bind(
        taskIdNew,
        userId,
        categoryId,
        projectId,
        parentId,
        body.title.trim(),
        body.description ?? null,
        status,
        priority,
        body.startsAt ?? null,
        body.deadlineAt ?? null,
        now,
        now,
      )
      .run();
    return json(
      {
        task: await env.DB.prepare(
          "SELECT * FROM tasks WHERE id=? AND user_id=?",
        )
          .bind(taskIdNew, userId)
          .first(),
      },
      201,
    );
  }
  if (taskId && request.method === "PATCH") {
    const exists = await env.DB.prepare(
      "SELECT id FROM tasks WHERE id=? AND user_id=? AND deleted_at IS NULL",
    )
      .bind(taskId, userId)
      .first();
    if (!exists) return fail("Task not found", 404);
    const body = await readJson(request);
    if (!body) return fail("Invalid JSON body", 400);
    const allowed = [
      "title",
      "description",
      "status",
      "priority",
      "startsAt",
      "deadlineAt",
      "categoryId",
      "projectId",
      "sortOrder",
    ];
    if (Object.keys(body).some((key) => !allowed.includes(key)))
      return fail("Unsupported task field", 400);
    if (
      body.title !== undefined &&
      (typeof body.title !== "string" ||
        !body.title.trim() ||
        body.title.length > 300)
    )
      return fail("Invalid title", 400);
    if (body.status !== undefined && !validStatus(body.status))
      return fail("Invalid status", 400);
    if (body.priority !== undefined && !validPriority(body.priority))
      return fail("Invalid priority", 400);
    const map: Record<string, string> = {
      title: "title",
      description: "description",
      status: "status",
      priority: "priority",
      startsAt: "starts_at",
      deadlineAt: "deadline_at",
      categoryId: "category_id",
      projectId: "project_id",
      sortOrder: "sort_order",
    };
    const entries = Object.entries(body);
    if (!entries.length) return fail("No fields to update", 400);
    const sets = entries.map(([key]) => `${map[key]}=?`);
    const values = entries.map(([key, value]) =>
      key === "title" && typeof value === "string"
        ? value.trim()
        : (value ?? null),
    );
    if (body.status === "completed") {
      sets.push("completed_at=?");
      values.push(new Date().toISOString());
    } else if (body.status) {
      sets.push("completed_at=NULL");
    }
    sets.push("updated_at=?");
    values.push(new Date().toISOString(), taskId, userId);
    await env.DB.prepare(
      `UPDATE tasks SET ${sets.join(",")} WHERE id=? AND user_id=?`,
    )
      .bind(...values)
      .run();
    return json({
      task: await env.DB.prepare("SELECT * FROM tasks WHERE id=? AND user_id=?")
        .bind(taskId, userId)
        .first(),
    });
  }
  if (taskId && request.method === "DELETE") {
    const now = new Date().toISOString();
    const result = await env.DB.prepare(
      "UPDATE tasks SET status='deleted',deleted_at=?,updated_at=? WHERE id=? AND user_id=? AND deleted_at IS NULL",
    )
      .bind(now, now, taskId, userId)
      .run();
    return result.meta.changes
      ? json({ deleted: true })
      : fail("Task not found", 404);
  }
  return fail("Method not allowed", 405);
}

async function namedResourceRoute(
  request: Request,
  env: Env,
  userId: string,
  url: URL,
  kind: "categories" | "projects",
  resourceId?: string,
): Promise<Response> {
  const table = kind;
  if (request.method === "GET" && resourceId) {
    const row = await env.DB.prepare(
      `SELECT * FROM ${table} WHERE id=? AND user_id=? AND deleted_at IS NULL`,
    )
      .bind(resourceId, userId)
      .first<Record<string, unknown>>();
    if (!row) return fail("Resource not found", 404);
    if (kind === "projects") {
      const progress = await env.DB.prepare(
        "SELECT COUNT(*) AS total, SUM(CASE WHEN status='completed' THEN 1 ELSE 0 END) AS completed FROM tasks WHERE user_id=? AND project_id=? AND deleted_at IS NULL AND status<>'deleted'",
      )
        .bind(userId, resourceId)
        .first();
      return json({ project: { ...row, progress } });
    }
    return json({ category: row });
  }
  if (request.method === "GET") {
    const categoryId = url.searchParams.get("categoryId");
    const result =
      kind === "categories"
        ? await env.DB.prepare(
            "SELECT * FROM categories WHERE user_id=? AND deleted_at IS NULL ORDER BY name COLLATE NOCASE",
          )
            .bind(userId)
            .all()
        : await env.DB.prepare(
            `SELECT p.*,COUNT(t.id) AS task_count,SUM(CASE WHEN t.status='completed' THEN 1 ELSE 0 END) AS completed_count FROM projects p LEFT JOIN tasks t ON t.project_id=p.id AND t.user_id=p.user_id AND t.deleted_at IS NULL AND t.status<>'deleted' WHERE p.user_id=? AND p.deleted_at IS NULL ${categoryId ? "AND p.category_id=?" : ""} GROUP BY p.id ORDER BY p.name COLLATE NOCASE`,
          )
            .bind(...(categoryId ? [userId, categoryId] : [userId]))
            .all();
    return json({ [kind]: result.results ?? [] });
  }
  if (request.method === "POST" && !resourceId) {
    const body = await readJson(request);
    if (
      !body ||
      typeof body.name !== "string" ||
      !body.name.trim() ||
      body.name.trim().length > 100
    )
      return fail("A name up to 100 characters is required", 400);
    const resourceIdNew = id();
    try {
      if (kind === "categories") {
        const color =
          typeof body.color === "string" && /^#[0-9a-fA-F]{6}$/.test(body.color)
            ? body.color
            : "#5d68d8";
        await env.DB.prepare(
          "INSERT INTO categories(id,user_id,name,color) VALUES(?,?,?,?)",
        )
          .bind(resourceIdNew, userId, body.name.trim(), color)
          .run();
      } else {
        const categoryId =
          typeof body.categoryId === "string" ? body.categoryId : null;
        if (
          categoryId &&
          !(await env.DB.prepare(
            "SELECT id FROM categories WHERE id=? AND user_id=? AND deleted_at IS NULL",
          )
            .bind(categoryId, userId)
            .first())
        )
          return fail("Category not found", 400);
        const description =
          typeof body.description === "string"
            ? body.description.slice(0, 5000)
            : null;
        await env.DB.prepare(
          "INSERT INTO projects(id,user_id,category_id,name,description) VALUES(?,?,?,?,?)",
        )
          .bind(
            resourceIdNew,
            userId,
            categoryId,
            body.name.trim(),
            description,
          )
          .run();
      }
    } catch {
      return fail("A resource with this name may already exist", 409);
    }
    return json(
      {
        [kind === "categories" ? "category" : "project"]: await env.DB.prepare(
          `SELECT * FROM ${table} WHERE id=? AND user_id=?`,
        )
          .bind(resourceIdNew, userId)
          .first(),
      },
      201,
    );
  }
  if (resourceId && request.method === "PATCH") {
    const body = await readJson(request);
    if (!body) return fail("Invalid JSON body", 400);
    const allowed =
      kind === "categories"
        ? ["name", "color"]
        : ["name", "description", "categoryId"];
    if (
      !Object.keys(body).length ||
      Object.keys(body).some((k) => !allowed.includes(k))
    )
      return fail("Invalid update fields", 400);
    const sets: string[] = [];
    const values: unknown[] = [];
    if (body.name !== undefined) {
      if (
        typeof body.name !== "string" ||
        !body.name.trim() ||
        body.name.trim().length > 100
      )
        return fail("Invalid name", 400);
      sets.push("name=?");
      values.push(body.name.trim());
    }
    if (kind === "categories" && body.color !== undefined) {
      if (
        typeof body.color !== "string" ||
        !/^#[0-9a-fA-F]{6}$/.test(body.color)
      )
        return fail("Invalid color", 400);
      sets.push("color=?");
      values.push(body.color);
    }
    if (kind === "projects" && body.description !== undefined) {
      if (typeof body.description !== "string")
        return fail("Invalid description", 400);
      sets.push("description=?");
      values.push(body.description.slice(0, 5000));
    }
    if (kind === "projects" && body.categoryId !== undefined) {
      const categoryId =
        body.categoryId === null
          ? null
          : typeof body.categoryId === "string"
            ? body.categoryId
            : undefined;
      if (categoryId === undefined) return fail("Invalid category", 400);
      if (
        categoryId &&
        !(await env.DB.prepare(
          "SELECT id FROM categories WHERE id=? AND user_id=? AND deleted_at IS NULL",
        )
          .bind(categoryId, userId)
          .first())
      )
        return fail("Category not found", 400);
      sets.push("category_id=?");
      values.push(categoryId);
    }
    if (!sets.length) return fail("No fields to update", 400);
    values.push(resourceId, userId);
    try {
      const result = await env.DB.prepare(
        `UPDATE ${table} SET ${sets.join(",")} WHERE id=? AND user_id=? AND deleted_at IS NULL`,
      )
        .bind(...values)
        .run();
      if (!result.meta.changes) return fail("Resource not found", 404);
    } catch {
      return fail("A resource with this name may already exist", 409);
    }
    return json({
      [kind === "categories" ? "category" : "project"]: await env.DB.prepare(
        `SELECT * FROM ${table} WHERE id=? AND user_id=?`,
      )
        .bind(resourceId, userId)
        .first(),
    });
  }
  if (resourceId && request.method === "DELETE") {
    const now = new Date().toISOString();
    const result = await env.DB.prepare(
      `UPDATE ${table} SET deleted_at=? WHERE id=? AND user_id=? AND deleted_at IS NULL`,
    )
      .bind(now, resourceId, userId)
      .run();
    if (!result.meta.changes) return fail("Resource not found", 404);
    if (kind === "categories") {
      await env.DB.prepare(
        "UPDATE projects SET category_id=NULL WHERE user_id=? AND category_id=?",
      )
        .bind(userId, resourceId)
        .run();
      await env.DB.prepare(
        "UPDATE tasks SET category_id=NULL,updated_at=? WHERE user_id=? AND category_id=? AND deleted_at IS NULL",
      )
        .bind(now, userId, resourceId)
        .run();
    } else
      await env.DB.prepare(
        "UPDATE tasks SET project_id=NULL,updated_at=? WHERE user_id=? AND project_id=? AND deleted_at IS NULL",
      )
        .bind(now, userId, resourceId)
        .run();
    return json({ deleted: true, reassignedTasks: true });
  }
  return fail("Method not allowed", 405);
}
export function validSettingsPatch(
  body: Record<string, unknown>,
): { values: Record<string, unknown> } | { error: string } {
  const allowed = [
    "timezone",
    "calendarSystem",
    "dailySummaryEnabled",
    "dailySummaryTime",
    "weeklySummaryEnabled",
    "weeklySummaryDay",
    "weeklySummaryTime",
    "weeklyFridayEnabled",
    "weeklyFridayTime",
    "locale",
  ];
  if (Object.keys(body).some((k) => !allowed.includes(k)))
    return { error: "Unsupported settings field" };
  const values: Record<string, unknown> = {};
  if (body.locale !== undefined) {
    if (body.locale !== "fa" && body.locale !== "en")
      return { error: "Invalid locale" };
    values.locale = body.locale;
  }
  if (body.timezone !== undefined) {
    if (
      !["Asia/Tehran", "Europe/Berlin", "UTC"].includes(String(body.timezone))
    )
      return { error: "Invalid timezone" };
    values.timezone = body.timezone;
  }
  if (body.calendarSystem !== undefined) {
    if (!["jalali", "gregorian"].includes(String(body.calendarSystem)))
      return { error: "Invalid calendar system" };
    values.calendar_system = body.calendarSystem;
  }
  for (const [key, column] of [
    ["dailySummaryEnabled", "daily_summary_enabled"],
    ["weeklySummaryEnabled", "weekly_summary_enabled"],
    ["weeklyFridayEnabled", "weekly_friday_enabled"],
  ])
    if (body[key] !== undefined) {
      if (typeof body[key] !== "boolean")
        return { error: `${key} must be a boolean` };
      values[column] = body[key] ? 1 : 0;
    }
  for (const [key, column] of [
    ["dailySummaryTime", "daily_summary_time"],
    ["weeklySummaryTime", "weekly_summary_time"],
    ["weeklyFridayTime", "weekly_friday_time"],
  ])
    if (body[key] !== undefined) {
      if (
        typeof body[key] !== "string" ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(body[key])
      )
        return { error: `${key} must be HH:mm` };
      values[column] = body[key];
    }
  if (body.weeklySummaryDay !== undefined) {
    if (
      !Number.isInteger(body.weeklySummaryDay) ||
      Number(body.weeklySummaryDay) < 1 ||
      Number(body.weeklySummaryDay) > 7
    )
      return { error: "weeklySummaryDay must be 1 through 7" };
    values.weekly_summary_day = body.weeklySummaryDay;
  }
  return Object.keys(values).length
    ? { values }
    : { error: "No settings to update" };
}
async function calendarRoute(
  request: Request,
  env: Env,
  userId: string,
  url: URL,
): Promise<Response> {
  if (request.method !== "GET") return fail("Method not allowed", 405);
  const start = url.searchParams.get("start"),
    end = url.searchParams.get("end");
  if (
    !start ||
    !end ||
    !/^\d{4}-\d{2}-\d{2}$/.test(start) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(end) ||
    start > end
  )
    return fail("Valid start and end dates are required", 400);
  const startDate = new Date(`${start}T12:00:00Z`);
  const endDate = new Date(`${end}T12:00:00Z`);
  if (
    startDate.toISOString().slice(0, 10) !== start ||
    endDate.toISOString().slice(0, 10) !== end
  )
    return fail("Valid start and end dates are required", 400);
  const settings = await env.DB.prepare(
    "SELECT timezone FROM user_settings WHERE user_id=?",
  )
    .bind(userId)
    .first<{ timezone: SupportedTimezone }>();
  const timezone = settings?.timezone ?? "Asia/Tehran";
  const startAt = localDateTimeToUtc(`${start}T00:00`, timezone);
  endDate.setUTCDate(endDate.getUTCDate() + 1);
  const endAt = localDateTimeToUtc(
    `${endDate.toISOString().slice(0, 10)}T00:00`,
    timezone,
  );
  const result = await env.DB.prepare(
    "SELECT id,title,status,priority,starts_at,deadline_at,category_id,project_id FROM tasks WHERE user_id=? AND deleted_at IS NULL AND status<>'deleted' AND ((starts_at IS NOT NULL AND starts_at>=? AND starts_at<?) OR (deadline_at IS NOT NULL AND deadline_at>=? AND deadline_at<?)) ORDER BY COALESCE(deadline_at,starts_at)",
  )
    .bind(userId, startAt, endAt, startAt, endAt)
    .all();
  return json({ tasks: result.results ?? [] });
}
async function recurrenceRoute(
  request: Request,
  env: Env,
  userId: string,
  seriesId?: string,
): Promise<Response> {
  if (request.method === "GET" && !seriesId) {
    const rows = await env.DB.prepare(
      "SELECT * FROM task_series WHERE user_id=? AND active=1 ORDER BY next_occurrence_on",
    )
      .bind(userId)
      .all();
    return json({ series: rows.results ?? [] });
  }
  if (request.method === "POST" && !seriesId) {
    const b = await readJson(request);
    if (!b || typeof b.title !== "string" || !b.title.trim())
      return fail("Title is required", 400);
    if (!["daily", "weekly", "monthly", "custom"].includes(String(b.frequency)))
      return fail("Invalid recurrence frequency", 400);
    const tz = b.timezone ?? "Asia/Tehran";
    if (!["Asia/Tehran", "Europe/Berlin", "UTC"].includes(String(tz)))
      return fail("Invalid timezone", 400);
    const start =
      typeof b.startsOn === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.startsOn)
        ? b.startsOn
        : new Date().toISOString().slice(0, 10);
    const interval = Number.isInteger(b.interval) ? Number(b.interval) : 1;
    if (interval < 1 || interval > 365)
      return fail("Interval must be 1 through 365", 400);
    const weekdays =
      Array.isArray(b.weekdays) &&
      b.weekdays.every(
        (x) => Number.isInteger(x) && Number(x) >= 0 && Number(x) <= 6,
      )
        ? JSON.stringify(b.weekdays)
        : null;
    const newId = id();
    await env.DB.prepare(
      "INSERT INTO task_series(id,user_id,title,description,priority,category_id,project_id,frequency,interval_value,weekdays_json,timezone,local_time,starts_on,ends_on,next_occurrence_on) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
      .bind(
        newId,
        userId,
        b.title.trim(),
        typeof b.description === "string" ? b.description : null,
        validPriority(b.priority) ? b.priority : "medium",
        typeof b.categoryId === "string" ? b.categoryId : null,
        typeof b.projectId === "string" ? b.projectId : null,
        b.frequency,
        interval,
        weekdays,
        tz,
        typeof b.localTime === "string" &&
          /^([01]\d|2[0-3]):[0-5]\d$/.test(b.localTime)
          ? b.localTime
          : "09:00",
        start,
        typeof b.endsOn === "string" ? b.endsOn : null,
        start,
      )
      .run();
    return json(
      {
        series: await env.DB.prepare(
          "SELECT * FROM task_series WHERE id=? AND user_id=?",
        )
          .bind(newId, userId)
          .first(),
      },
      201,
    );
  }
  if (seriesId && request.method === "DELETE") {
    const r = await env.DB.prepare(
      "UPDATE task_series SET active=0 WHERE id=? AND user_id=? AND active=1",
    )
      .bind(seriesId, userId)
      .run();
    return r.meta.changes
      ? json({ deleted: true })
      : fail("Series not found", 404);
  }
  return fail("Method not allowed", 405);
}
async function remindersRoute(
  request: Request,
  env: Env,
  userId: string,
  taskId: string,
  reminderId?: string,
): Promise<Response> {
  const task = await env.DB.prepare(
    "SELECT id,deadline_at,status,deleted_at FROM tasks WHERE id=? AND user_id=?",
  )
    .bind(taskId, userId)
    .first<{
      id: string;
      deadline_at: string | null;
      status: string;
      deleted_at: string | null;
    }>();
  if (!task || task.deleted_at || task.status === "deleted")
    return fail("Task not found", 404);
  if (request.method === "GET" && !reminderId) {
    const rows = await env.DB.prepare(
      "SELECT * FROM reminders WHERE task_id=? AND user_id=? ORDER BY created_at",
    )
      .bind(taskId, userId)
      .all();
    return json({ reminders: rows.results ?? [] });
  }
  if (request.method === "POST" && !reminderId) {
    const b = await readJson(request);
    if (!b || !["relative", "exact", "recurring"].includes(String(b.kind)))
      return fail("Invalid reminder kind", 400);
    const kind = String(b.kind);
    let fireAt: string | null = null;
    let offset: number | null = null;
    let nextFire: string | null = null;
    let interval: number | null = null;
    let weekdays: string | null = null;
    if (kind === "relative") {
      if (
        !task.deadline_at ||
        !Number.isInteger(b.offsetSeconds) ||
        Number(b.offsetSeconds) < 0 ||
        Number(b.offsetSeconds) > 31536000
      )
        return fail(
          "Relative reminder requires deadline and valid offsetSeconds",
          400,
        );
      offset = Number(b.offsetSeconds);
      fireAt = new Date(
        new Date(task.deadline_at).getTime() - offset * 1000,
      ).toISOString();
      nextFire = fireAt;
    } else if (kind === "exact") {
      if (
        typeof b.fireAt !== "string" ||
        !Number.isFinite(Date.parse(b.fireAt))
      )
        return fail("Exact reminder requires fireAt ISO timestamp", 400);
      fireAt = new Date(b.fireAt).toISOString();
      nextFire = fireAt;
    } else {
      if (
        typeof b.fireAt !== "string" ||
        !Number.isFinite(Date.parse(b.fireAt))
      )
        return fail(
          "Recurring reminder requires initial fireAt ISO timestamp",
          400,
        );
      interval = Number.isInteger(b.intervalSeconds)
        ? Number(b.intervalSeconds)
        : 86400;
      if (interval < 60 || interval > 31536000)
        return fail(
          "Recurring interval must be between 60 seconds and one year",
          400,
        );
      if (Array.isArray(b.weekdays)) {
        if (
          !b.weekdays.every(
            (x) => Number.isInteger(x) && Number(x) >= 0 && Number(x) <= 6,
          )
        )
          return fail("Invalid weekdays", 400);
        weekdays = JSON.stringify([...new Set(b.weekdays)]);
      }
      nextFire = new Date(b.fireAt).toISOString();
      fireAt = nextFire;
    }
    const newId = id();
    await env.DB.prepare(
      "INSERT INTO reminders(id,user_id,task_id,kind,offset_seconds,fire_at,recurrence_rule,enabled,recurrence_interval,weekdays_json,next_fire_at) VALUES(?,?,?,?,?,?,?,1,?,?,?)",
    )
      .bind(
        newId,
        userId,
        taskId,
        kind,
        offset,
        fireAt,
        weekdays,
        interval,
        weekdays,
        nextFire,
      )
      .run();
    return json(
      {
        reminder: await env.DB.prepare(
          "SELECT * FROM reminders WHERE id=? AND user_id=?",
        )
          .bind(newId, userId)
          .first(),
      },
      201,
    );
  }
  if (
    reminderId &&
    (request.method === "PATCH" || request.method === "DELETE")
  ) {
    const found = await env.DB.prepare(
      "SELECT * FROM reminders WHERE id=? AND task_id=? AND user_id=?",
    )
      .bind(reminderId, taskId, userId)
      .first();
    if (!found) return fail("Reminder not found", 404);
    if (request.method === "DELETE") {
      await env.DB.prepare(
        "UPDATE reminders SET enabled=0 WHERE id=? AND user_id=?",
      )
        .bind(reminderId, userId)
        .run();
      return json({ deleted: true });
    }
    const b = await readJson(request);
    if (!b || typeof b.enabled !== "boolean")
      return fail("enabled boolean is required", 400);
    await env.DB.prepare(
      "UPDATE reminders SET enabled=? WHERE id=? AND user_id=?",
    )
      .bind(b.enabled ? 1 : 0, reminderId, userId)
      .run();
    return json({
      reminder: await env.DB.prepare(
        "SELECT * FROM reminders WHERE id=? AND user_id=?",
      )
        .bind(reminderId, userId)
        .first(),
    });
  }
  return fail("Method not allowed", 405);
}
async function snoozeReminder(
  request: Request,
  env: Env,
  userId: string,
  reminderId: string,
): Promise<Response> {
  if (request.method !== "POST") return fail("Method not allowed", 405);
  const b = await readJson(request);
  if (!b) return fail("Invalid JSON", 400);
  let fireAt: string;
  if (
    Number.isInteger(b.minutes) &&
    Number(b.minutes) >= 1 &&
    Number(b.minutes) <= 10080
  )
    fireAt = new Date(Date.now() + Number(b.minutes) * 60000).toISOString();
  else if (
    typeof b.fireAt === "string" &&
    Number.isFinite(Date.parse(b.fireAt)) &&
    Date.parse(b.fireAt) > Date.now()
  )
    fireAt = new Date(b.fireAt).toISOString();
  else return fail("Provide minutes or a future fireAt", 400);
  const base = await env.DB.prepare(
    "SELECT task_id FROM reminders WHERE id=? AND user_id=? AND enabled=1",
  )
    .bind(reminderId, userId)
    .first<{ task_id: string }>();
  if (!base) return fail("Reminder not found", 404);
  const newId = id();
  await env.DB.prepare(
    "INSERT INTO reminders(id,user_id,task_id,kind,fire_at,enabled,next_fire_at) VALUES(?,?,?,'snoozed',?,1,?)",
  )
    .bind(newId, userId, base.task_id, fireAt, fireAt)
    .run();
  return json(
    {
      reminder: await env.DB.prepare(
        "SELECT * FROM reminders WHERE id=? AND user_id=?",
      )
        .bind(newId, userId)
        .first(),
    },
    201,
  );
}
async function notesRoute(
  request: Request,
  env: Env,
  userId: string,
  noteId?: string,
): Promise<Response> {
  if (request.method === "GET" && !noteId) {
    const r = await env.DB.prepare(
      "SELECT * FROM notes WHERE user_id=? AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 100",
    )
      .bind(userId)
      .all();
    return json({ notes: r.results ?? [] });
  }
  if (request.method === "POST" && !noteId) {
    const b = await readJson(request);
    if (
      !b ||
      typeof b.title !== "string" ||
      !b.title.trim() ||
      typeof b.content !== "string"
    )
      return fail("Title and content required", 400);
    const taskId = typeof b.taskId === "string" ? b.taskId : null;
    if (
      taskId &&
      !(await env.DB.prepare(
        "SELECT id FROM tasks WHERE id=? AND user_id=? AND deleted_at IS NULL",
      )
        .bind(taskId, userId)
        .first())
    )
      return fail("Task not found", 404);
    const newId = id();
    await env.DB.prepare(
      "INSERT INTO notes(id,user_id,task_id,title,content) VALUES(?,?,?,?,?)",
    )
      .bind(
        newId,
        userId,
        taskId,
        b.title.trim().slice(0, 200),
        b.content.slice(0, 50000),
      )
      .run();
    return json(
      {
        note: await env.DB.prepare(
          "SELECT * FROM notes WHERE id=? AND user_id=?",
        )
          .bind(newId, userId)
          .first(),
      },
      201,
    );
  }
  if (noteId && request.method === "PATCH") {
    const b = await readJson(request);
    if (!b) return fail("Invalid JSON", 400);
    const sets: string[] = [],
      v: unknown[] = [];
    if (b.title !== undefined) {
      if (typeof b.title !== "string" || !b.title.trim())
        return fail("Invalid title", 400);
      sets.push("title=?");
      v.push(b.title.trim().slice(0, 200));
    }
    if (b.content !== undefined) {
      if (typeof b.content !== "string") return fail("Invalid content", 400);
      sets.push("content=?");
      v.push(b.content.slice(0, 50000));
    }
    if (!sets.length) return fail("No changes", 400);
    sets.push("updated_at=?");
    v.push(new Date().toISOString(), noteId, userId);
    const r = await env.DB.prepare(
      `UPDATE notes SET ${sets.join(",")} WHERE id=? AND user_id=? AND deleted_at IS NULL`,
    )
      .bind(...v)
      .run();
    return r.meta.changes
      ? json({
          note: await env.DB.prepare(
            "SELECT * FROM notes WHERE id=? AND user_id=?",
          )
            .bind(noteId, userId)
            .first(),
        })
      : fail("Note not found", 404);
  }
  if (noteId && request.method === "DELETE") {
    const now = new Date().toISOString(),
      r = await env.DB.prepare(
        "UPDATE notes SET deleted_at=?,updated_at=? WHERE id=? AND user_id=? AND deleted_at IS NULL",
      )
        .bind(now, now, noteId, userId)
        .run();
    return r.meta.changes
      ? json({ deleted: true })
      : fail("Note not found", 404);
  }
  return fail("Method not allowed", 405);
}
async function dependenciesRoute(
  request: Request,
  env: Env,
  userId: string,
  taskId: string,
  prerequisiteId?: string,
): Promise<Response> {
  if (request.method === "GET" && !prerequisiteId) {
    const ok = await env.DB.prepare(
      "SELECT id FROM tasks WHERE id=? AND user_id=? AND deleted_at IS NULL",
    )
      .bind(taskId, userId)
      .first();
    if (!ok) return fail("Task not found", 404);
    const r = await env.DB.prepare(
      "SELECT d.prerequisite_task_id,t.title,t.status FROM task_dependencies d JOIN tasks t ON t.id=d.prerequisite_task_id AND t.user_id=d.user_id WHERE d.task_id=? AND d.user_id=?",
    )
      .bind(taskId, userId)
      .all();
    return json({ dependencies: r.results ?? [] });
  }
  if (request.method === "POST" && !prerequisiteId) {
    const b = await readJson(request),
      dep =
        typeof b?.prerequisiteTaskId === "string" ? b.prerequisiteTaskId : "";
    if (!dep || dep === taskId) return fail("Invalid prerequisiteTaskId", 400);
    for (const resource of [taskId, dep])
      if (
        !(await env.DB.prepare(
          "SELECT id FROM tasks WHERE id=? AND user_id=? AND deleted_at IS NULL",
        )
          .bind(resource, userId)
          .first())
      )
        return fail("Task not found", 404);
    const cycle = await env.DB.prepare(
      "WITH RECURSIVE chain(id) AS (SELECT prerequisite_task_id FROM task_dependencies WHERE task_id=? AND user_id=? UNION SELECT d.prerequisite_task_id FROM task_dependencies d JOIN chain c ON d.task_id=c.id WHERE d.user_id=?) SELECT id FROM chain WHERE id=? LIMIT 1",
    )
      .bind(dep, userId, userId, taskId)
      .first();
    if (cycle) return fail("Dependency cycle", 409);
    await env.DB.prepare(
      "INSERT OR IGNORE INTO task_dependencies(user_id,task_id,prerequisite_task_id) VALUES(?,?,?)",
    )
      .bind(userId, taskId, dep)
      .run();
    return json({ dependency: { taskId, prerequisiteTaskId: dep } }, 201);
  }
  if (request.method === "DELETE" && prerequisiteId) {
    await env.DB.prepare(
      "DELETE FROM task_dependencies WHERE user_id=? AND task_id=? AND prerequisite_task_id=?",
    )
      .bind(userId, taskId, prerequisiteId)
      .run();
    return json({ deleted: true });
  }
  return fail("Method not allowed", 405);
}
async function reportsRoute(
  env: Env,
  userId: string,
  url: URL,
): Promise<Response> {
  const projectId = url.searchParams.get("projectId");
  if (
    projectId &&
    !(await env.DB.prepare(
      "SELECT id FROM projects WHERE id=? AND user_id=? AND deleted_at IS NULL",
    )
      .bind(projectId, userId)
      .first())
  )
    return fail("Project not found", 404);
  const now = new Date(),
    start = new Date(now.getTime() - 7 * 86400000).toISOString();
  const summary = await env.DB.prepare(
    "SELECT SUM(CASE WHEN status='completed' AND completed_at>=? THEN 1 ELSE 0 END) AS completed_this_week,SUM(CASE WHEN status NOT IN ('completed','deleted') THEN 1 ELSE 0 END) AS active,SUM(CASE WHEN status NOT IN ('completed','deleted') AND deadline_at<? THEN 1 ELSE 0 END) AS overdue FROM tasks WHERE user_id=? AND deleted_at IS NULL AND (? IS NULL OR project_id=?)",
  )
    .bind(start, now.toISOString(), userId, projectId, projectId)
    .first();
  const [projects, categories, upcoming] = await Promise.all([
    env.DB.prepare(
      "SELECT p.id,p.name,COUNT(t.id) AS total,SUM(CASE WHEN t.status='completed' THEN 1 ELSE 0 END) AS completed FROM projects p LEFT JOIN tasks t ON t.project_id=p.id AND t.user_id=p.user_id AND t.deleted_at IS NULL WHERE p.user_id=? AND p.deleted_at IS NULL AND (? IS NULL OR p.id=?) GROUP BY p.id ORDER BY p.name",
    )
      .bind(userId, projectId, projectId)
      .all(),
    env.DB.prepare(
      "SELECT c.id,c.name,COUNT(t.id) AS total,SUM(CASE WHEN t.status='completed' THEN 1 ELSE 0 END) AS completed FROM categories c LEFT JOIN tasks t ON t.category_id=c.id AND t.user_id=c.user_id AND t.deleted_at IS NULL AND (? IS NULL OR t.project_id=?) WHERE c.user_id=? AND c.deleted_at IS NULL GROUP BY c.id ORDER BY c.name",
    )
      .bind(projectId, projectId, userId)
      .all(),
    env.DB.prepare(
      "SELECT id,title,deadline_at,priority FROM tasks WHERE user_id=? AND deleted_at IS NULL AND status NOT IN ('completed','deleted') AND deadline_at>=? AND (? IS NULL OR project_id=?) ORDER BY deadline_at LIMIT 12",
    )
      .bind(userId, now.toISOString(), projectId, projectId)
      .all(),
  ]);
  return json({
    summary,
    projects: projects.results,
    categories: categories.results,
    upcoming: upcoming.results,
  });
}
async function diagramRoute(
  env: Env,
  userId: string,
  url: URL,
): Promise<Response> {
  const kind = url.searchParams.get("kind") ?? "timeline";
  if (!["hierarchy", "dependencies", "timeline"].includes(kind))
    return fail("Invalid diagram kind", 400);
  const settings = await env.DB.prepare(
    "SELECT locale,timezone,calendar_system FROM user_settings WHERE user_id=?",
  )
    .bind(userId)
    .first<{
      locale: string;
      timezone: SupportedTimezone;
      calendar_system: "jalali" | "gregorian";
    }>();
  const locale = settings?.locale === "en" ? "en" : "fa";
  const timezone = settings?.timezone ?? "Asia/Tehran";
  const calendar = settings?.calendar_system ?? "jalali";
  const rows = await env.DB.prepare(
    "SELECT id,title,status,deadline_at,parent_task_id FROM tasks WHERE user_id=? AND deleted_at IS NULL AND status<>'deleted' ORDER BY deadline_at,created_at LIMIT 40",
  )
    .bind(userId)
    .all<{
      id: string;
      title: string;
      status: string;
      deadline_at: string | null;
      parent_task_id: string | null;
    }>();
  const tasks = rows.results ?? [];
  const ids = new Map(tasks.map((t, i) => [t.id, i]));
  const edges =
    kind === "dependencies"
      ? await env.DB.prepare(
          "SELECT task_id,prerequisite_task_id AS source FROM task_dependencies WHERE user_id=?",
        )
          .bind(userId)
          .all<{ task_id: string; source: string }>()
      : null;
  const links =
    kind === "hierarchy"
      ? tasks.flatMap((t) =>
          t.parent_task_id && ids.has(t.parent_task_id)
            ? [[ids.get(t.parent_task_id)!, ids.get(t.id)!] as const]
            : [],
        )
      : kind === "dependencies"
        ? (edges?.results ?? []).flatMap((e) =>
            ids.has(e.source) && ids.has(e.task_id)
              ? [[ids.get(e.source)!, ids.get(e.task_id)!] as const]
              : [],
          )
        : [];
  const width = 760,
    rowH = 58,
    height = Math.max(150, tasks.length * rowH + 60),
    esc = (s: string) =>
      s.replace(
        /[&<>"']/g,
        (c) =>
          ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&apos;",
          })[c]!,
      );
  const lines = links
    .map(
      ([a, b]) =>
        `<path d="M 90 ${50 + a * rowH + 20} C 180 ${50 + a * rowH + 20}, 180 ${50 + b * rowH + 20}, 270 ${50 + b * rowH + 20}" fill="none" stroke="#98a0bd" stroke-width="2"/>`,
    )
    .join("");
  const nodes = tasks
    .map((t, i) => {
      const x =
        kind === "timeline"
          ? Math.min(
              300,
              Math.max(
                270,
                270 +
                  (t.deadline_at
                    ? Math.floor(
                        (Date.parse(t.deadline_at) - Date.now()) / 86400000,
                      ) * 2
                    : 0),
              ),
            )
          : 270;
      return `<g><rect x="${x}" y="${50 + i * rowH}" width="430" height="42" rx="8" fill="${t.status === "completed" ? "#e5f5ec" : "#f0f1fa"}" stroke="#d5d8e5"/><text x="${x + 12}" y="${68 + i * rowH}" font-size="13" font-family="sans-serif">${esc(t.title.slice(0, 55))}</text><text x="${x + 12}" y="${84 + i * rowH}" font-size="10" fill="#687086" font-family="sans-serif">${esc(t.status)} · ${t.deadline_at ? esc(formatDate(t.deadline_at, timezone, calendar, "yyyy-MM-dd HH:mm", locale)) : "No deadline"}</text></g>`;
    })
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="white"/><text x="24" y="30" font-size="18" font-family="sans-serif">${kind} task diagram</text>${lines}${nodes}</svg>`;
  return new Response(svg, {
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Content-Disposition": `attachment; filename=daymark-${kind}.svg`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
async function attachmentsRoute(
  request: Request,
  env: Env,
  userId: string,
  attachmentId?: string,
): Promise<Response> {
  if (request.method === "GET" && !attachmentId) {
    const taskId = new URL(request.url).searchParams.get("taskId");
    const projectId = new URL(request.url).searchParams.get("projectId");
    const noteId = new URL(request.url).searchParams.get("noteId");
    const parentKey = taskId
      ? "task_id"
      : projectId
        ? "project_id"
        : noteId
          ? "note_id"
          : null;
    const parentId = taskId ?? projectId ?? noteId;
    if (!parentKey || !parentId)
      return fail("Provide taskId, projectId, or noteId", 400);
    const rows = await env.DB.prepare(
      `SELECT id,${parentKey} AS parent_id,file_name,content_type,size_bytes,created_at,storage_provider FROM attachments WHERE user_id=? AND ${parentKey}=? ORDER BY created_at DESC`,
    )
      .bind(userId, parentId)
      .all();
    return json({ attachments: rows.results });
  }
  if (request.method === "POST" && !attachmentId) {
    const form = await request.formData().catch(() => null),
      file = form?.get("file"),
      taskId = form?.get("taskId"),
      noteId = form?.get("noteId");
    const projectId = form?.get("projectId");
    const cryptoVersion = form?.get("cryptoVersion"),
      salt = form?.get("salt"),
      iv = form?.get("iv"),
      plainSize = Number(form?.get("plainSize")),
      originalName = form?.get("fileName"),
      originalType = form?.get("contentType");
    if (!(file instanceof File) || file.size < 17 || file.size > 10485776)
      return fail("Encrypted file must contain 1 byte to 10 MiB plus tag", 413);
    if (
      cryptoVersion !== "1" ||
      typeof salt !== "string" ||
      typeof iv !== "string" ||
      !Number.isInteger(plainSize) ||
      plainSize < 1 ||
      plainSize > 10485760 ||
      file.size !== plainSize + 16 ||
      typeof originalName !== "string" ||
      typeof originalType !== "string"
    )
      return fail("Invalid encrypted file metadata", 400);
    let saltBytes: Uint8Array, ivBytes: Uint8Array;
    try {
      saltBytes = Uint8Array.from(atob(salt), (c) => c.charCodeAt(0));
      ivBytes = Uint8Array.from(atob(iv), (c) => c.charCodeAt(0));
    } catch {
      return fail("Invalid encrypted file metadata", 400);
    }
    if (saltBytes.length !== 16 || ivBytes.length !== 12)
      return fail("Invalid encrypted file metadata", 400);
    const parents = [taskId, noteId, projectId].filter(
      (value) => typeof value === "string",
    );
    if (parents.length !== 1)
      return fail("Attach to one task, project, or note", 400);
    const name = originalName.replace(/[\\/\\\r\\\n]/g, "_").slice(0, 180),
      ext = name.split(".").pop()?.toLowerCase() ?? "",
      allowed: Record<string, string[]> = {
        pdf: ["application/pdf"],
        png: ["image/png"],
        jpg: ["image/jpeg"],
        jpeg: ["image/jpeg"],
        txt: ["text/plain"],
        csv: ["text/csv", "application/vnd.ms-excel"],
        doc: ["application/msword"],
        docx: [
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        ],
      };
    if (!allowed[ext]?.includes(originalType))
      return fail("File type is not allowed", 415);
    const parent =
      typeof taskId === "string"
        ? await env.DB.prepare(
            "SELECT id FROM tasks WHERE id=? AND user_id=? AND deleted_at IS NULL",
          )
            .bind(taskId, userId)
            .first()
        : typeof noteId === "string"
          ? await env.DB.prepare(
              "SELECT id FROM notes WHERE id=? AND user_id=? AND deleted_at IS NULL",
            )
              .bind(noteId, userId)
              .first()
          : await env.DB.prepare(
              "SELECT id FROM projects WHERE id=? AND user_id=? AND deleted_at IS NULL",
            )
              .bind(projectId, userId)
              .first();
    if (!parent) return fail("Attachment parent not found", 404);
    if (!env.TELEGRAM_FILES_CHAT_ID)
      return fail("Attachment storage is not configured", 503);
    const newId = id();
    const telegramForm = new FormData();
    telegramForm.set("chat_id", env.TELEGRAM_FILES_CHAT_ID);
    telegramForm.set(
      "document",
      new File([await file.arrayBuffer()], `${newId}.enc`, {
        type: "application/octet-stream",
      }),
    );
    let telegramResponse: Response;
    try {
      telegramResponse = await fetch(
        `https://api.telegram.org/bot${env.BOT_TOKEN}/sendDocument`,
        { method: "POST", body: telegramForm },
      );
    } catch {
      return fail("Telegram attachment upload failed; try again", 502);
    }
    const telegramResult = (await telegramResponse
      .json()
      .catch(() => null)) as {
      ok?: boolean;
      result?: {
        message_id?: number;
        chat?: { id?: number };
        document?: { file_id?: string };
      };
    } | null;
    const doc = telegramResult?.result?.document;
    const messageId = telegramResult?.result?.message_id;
    const chatId = telegramResult?.result?.chat?.id;
    if (
      !telegramResponse.ok ||
      !telegramResult?.ok ||
      !doc?.file_id ||
      !messageId ||
      chatId === undefined
    )
      return fail("Telegram attachment upload failed; try again", 502);
    try {
      await env.DB.prepare(
        "INSERT INTO attachments(id,user_id,task_id,note_id,project_id,storage_provider,telegram_file_id,telegram_message_id,telegram_chat_id,crypto_version,crypto_salt,crypto_iv,file_name,content_type,size_bytes) VALUES(?,?,?,?,?,'telegram',?,?,?,?,?,?,?,?,?)",
      )
        .bind(
          newId,
          userId,
          typeof taskId === "string" ? taskId : null,
          typeof noteId === "string" ? noteId : null,
          typeof projectId === "string" ? projectId : null,
          doc.file_id,
          messageId,
          String(chatId),
          1,
          salt,
          iv,
          name,
          originalType,
          plainSize,
        )
        .run();
    } catch {
      try {
        await fetch(
          `https://api.telegram.org/bot${env.BOT_TOKEN}/deleteMessage`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ chat_id: chatId, message_id: messageId }),
          },
        );
      } catch {
        /* orphan ciphertext can be removed by channel admin */
      }
      return fail("Could not save attachment metadata; upload again", 500);
    }
    return json(
      {
        attachment: {
          id: newId,
          file_name: name,
          content_type: originalType,
          size_bytes: plainSize,
          storage_provider: "telegram",
        },
      },
      201,
    );
  }
  if (attachmentId && request.method === "GET") {
    const r = await env.DB.prepare(
      "SELECT storage_provider,telegram_file_id,crypto_version,crypto_salt,crypto_iv,file_name,content_type FROM attachments WHERE id=? AND user_id=?",
    )
      .bind(attachmentId, userId)
      .first<{
        storage_provider: string;
        telegram_file_id: string | null;
        crypto_version: number | null;
        crypto_salt: string | null;
        crypto_iv: string | null;
        file_name: string;
        content_type: string;
      }>();
    if (!r) return fail("Attachment not found", 404);
    if (
      r.storage_provider !== "telegram" ||
      !r.telegram_file_id ||
      !r.crypto_salt ||
      !r.crypto_iv
    )
      return fail(
        "This legacy attachment must be downloaded from the previous storage and uploaded again",
        410,
      );
    try {
      const metaResponse = await fetch(
        `https://api.telegram.org/bot${env.BOT_TOKEN}/getFile?file_id=${encodeURIComponent(r.telegram_file_id)}`,
      );
      const meta = (await metaResponse.json()) as {
        ok?: boolean;
        result?: { file_path?: string };
      };
      if (!metaResponse.ok || !meta.ok || !meta.result?.file_path)
        return fail("Telegram file is unavailable", 502);
      const dataResponse = await fetch(
        `https://api.telegram.org/file/bot${env.BOT_TOKEN}/${meta.result.file_path}`,
      );
      if (!dataResponse.ok) return fail("Telegram file download failed", 502);
      return new Response(dataResponse.body, {
        headers: {
          "Content-Type": "application/octet-stream",
          "X-File-Crypto-Version": String(r.crypto_version),
          "X-File-Crypto-Salt": r.crypto_salt,
          "X-File-Crypto-IV": r.crypto_iv,
          "X-File-Name": encodeURIComponent(r.file_name),
          "X-File-Content-Type": r.content_type,
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    } catch {
      return fail("Telegram file download failed", 502);
    }
  }
  if (attachmentId && request.method === "DELETE") {
    const r = await env.DB.prepare(
      "SELECT storage_provider,telegram_chat_id,telegram_message_id FROM attachments WHERE id=? AND user_id=?",
    )
      .bind(attachmentId, userId)
      .first<{
        storage_provider: string;
        telegram_chat_id: string | null;
        telegram_message_id: number | null;
      }>();
    if (!r) return fail("Attachment not found", 404);
    if (r.storage_provider !== "telegram")
      return fail(
        "Legacy attachment data remains in the previous storage. Restore that storage before deleting it.",
        410,
      );
    if (
      r.storage_provider === "telegram" &&
      r.telegram_chat_id &&
      r.telegram_message_id
    ) {
      try {
        const deleted = await fetch(
          `https://api.telegram.org/bot${env.BOT_TOKEN}/deleteMessage`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              chat_id: r.telegram_chat_id,
              message_id: r.telegram_message_id,
            }),
          },
        );
        const body = (await deleted.json()) as { ok?: boolean };
        if (!deleted.ok || !body.ok)
          return fail(
            "Telegram could not delete this file message. Remove it in the private channel and retry.",
            502,
          );
      } catch {
        return fail("Telegram could not delete this file message", 502);
      }
    }
    await env.DB.prepare("DELETE FROM attachments WHERE id=? AND user_id=?")
      .bind(attachmentId, userId)
      .run();
    return json({ deleted: true });
  }
  return fail("Method not allowed", 405);
}
async function exportData(env: Env, userId: string): Promise<Response> {
  const [
    user,
    settings,
    categories,
    projects,
    tasks,
    reminders,
    notes,
    dependencies,
    attachments,
    series,
    taskEvents,
  ] = await Promise.all([
    env.DB.prepare(
      "SELECT id,telegram_user_id,display_name,created_at FROM users WHERE id=?",
    )
      .bind(userId)
      .first(),
    env.DB.prepare(
      "SELECT timezone,calendar_system,daily_summary_enabled,daily_summary_time,weekly_summary_enabled,weekly_summary_day,weekly_summary_time,weekly_friday_enabled,weekly_friday_time FROM user_settings WHERE user_id=?",
    )
      .bind(userId)
      .first(),
    env.DB.prepare("SELECT * FROM categories WHERE user_id=?")
      .bind(userId)
      .all(),
    env.DB.prepare("SELECT * FROM projects WHERE user_id=?").bind(userId).all(),
    env.DB.prepare("SELECT * FROM tasks WHERE user_id=?").bind(userId).all(),
    env.DB.prepare("SELECT * FROM reminders WHERE user_id=?")
      .bind(userId)
      .all(),
    env.DB.prepare("SELECT * FROM notes WHERE user_id=?").bind(userId).all(),
    env.DB.prepare("SELECT * FROM task_dependencies WHERE user_id=?")
      .bind(userId)
      .all(),
    env.DB.prepare(
      "SELECT id,task_id,note_id,project_id,file_name,content_type,size_bytes,created_at FROM attachments WHERE user_id=?",
    )
      .bind(userId)
      .all(),
    env.DB.prepare("SELECT * FROM task_series WHERE user_id=?")
      .bind(userId)
      .all(),
    env.DB.prepare(
      "SELECT * FROM task_events WHERE user_id=? ORDER BY created_at",
    )
      .bind(userId)
      .all(),
  ]);
  return new Response(
    JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        user,
        settings,
        categories: categories.results,
        projects: projects.results,
        tasks: tasks.results,
        reminders: reminders.results,
        notes: notes.results,
        dependencies: dependencies.results,
        attachments: attachments.results,
        series: series.results,
        taskEvents: taskEvents.results,
      },
      null,
      2,
    ),
    {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": "attachment; filename=daymark-export.json",
        "Cache-Control": "private, no-store",
      },
    },
  );
}
async function accountRoute(
  request: Request,
  env: Env,
  userId: string,
): Promise<Response> {
  if (request.method === "GET") return exportData(env, userId);
  if (request.method === "DELETE") {
    const now = new Date(),
      confirm = request.headers.get("X-Confirm-Account-Deletion");
    if (confirm !== "DELETE")
      return fail("Send X-Confirm-Account-Deletion: DELETE to confirm", 400);
    await env.DB.prepare(
      "INSERT INTO account_deletion_jobs(user_id,requested_at,delete_after) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET requested_at=excluded.requested_at,delete_after=excluded.delete_after,status='pending'",
    )
      .bind(
        userId,
        now.toISOString(),
        new Date(now.getTime() + 7 * 86400000).toISOString(),
      )
      .run();
    return json({
      deletionScheduled: true,
      deleteAfter: new Date(now.getTime() + 7 * 86400000).toISOString(),
    });
  }
  return fail("Method not allowed", 405);
}
async function processAccountDeletions(
  env: Env,
  now = new Date(),
): Promise<void> {
  const rows = await env.DB.prepare(
    "SELECT user_id FROM account_deletion_jobs WHERE status='pending' AND delete_after<=? LIMIT 50",
  )
    .bind(now.toISOString())
    .all<{ user_id: string }>();
  for (const row of rows.results ?? []) {
    const files = await env.DB.prepare(
      "SELECT storage_provider,telegram_chat_id,telegram_message_id FROM attachments WHERE user_id=?",
    )
      .bind(row.user_id)
      .all<{
        storage_provider: string;
        telegram_chat_id: string | null;
        telegram_message_id: number | null;
      }>();
    for (const item of files.results ?? []) {
      if (
        item.storage_provider !== "telegram" ||
        !item.telegram_chat_id ||
        !item.telegram_message_id
      )
        continue;
      try {
        await fetch(
          `https://api.telegram.org/bot${env.BOT_TOKEN}/deleteMessage`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              chat_id: item.telegram_chat_id,
              message_id: item.telegram_message_id,
            }),
          },
        );
      } catch {
        /* account metadata is still erased; Telegram copy may remain */
      }
    }
    await env.DB.prepare("DELETE FROM users WHERE id=?")
      .bind(row.user_id)
      .run();
  }
}
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (
      request.headers.get("Content-Length") &&
      Number(request.headers.get("Content-Length")) > 11 * 1024 * 1024
    )
      return fail("Request too large", 413);
    if (url.pathname === "/api/health" && request.method === "GET")
      return json({ status: "ok", service: "task-manager-api" });
    if (url.pathname === "/api/telegram/webhook") {
      if (request.method !== "POST") return fail("Method not allowed", 405);
      if (
        request.headers.get("X-Telegram-Bot-Api-Secret-Token") !==
        env.TELEGRAM_WEBHOOK_SECRET
      )
        return fail("Unauthorized", 401);
      const body = await readJson(request);
      if (!body || !Number.isInteger(body.update_id))
        return fail("Invalid update", 400);
      const updateId = Number(body.update_id);
      const prior = await env.DB.prepare(
        "SELECT update_id FROM telegram_updates WHERE update_id=?",
      )
        .bind(updateId)
        .first();
      if (prior) return json({ ok: true, duplicate: true });
      try {
        await handleTelegramUpdate(body as unknown as TelegramUpdate, env);
        await env.DB.prepare(
          "INSERT OR IGNORE INTO telegram_updates(update_id) VALUES(?)",
        )
          .bind(updateId)
          .run();
      } catch {
        return fail("Update processing failed", 500);
      }
      return json({ ok: true });
    }
    if (!url.pathname.startsWith("/api/")) return fail("Not found", 404);
    if (url.pathname === "/api/account") {
      const accountUser = await authenticate(request, env);
      if (!accountUser) return fail("Unauthorized", 401);
      return accountRoute(request, env, accountUser.id);
    }

    const user = await authenticate(request, env);
    if (!user) return fail("Unauthorized", 401);
    if (url.pathname === "/api/auth/session" && request.method === "POST")
      return json({ user });
    if (url.pathname === "/api/me" && request.method === "GET") {
      const row = await env.DB.prepare(
        `SELECT u.id,u.display_name,s.locale,s.timezone,s.calendar_system,s.daily_summary_enabled,s.daily_summary_time,s.weekly_summary_enabled,s.weekly_summary_day,s.weekly_summary_time,s.weekly_friday_enabled,s.weekly_friday_time FROM users u JOIN user_settings s ON s.user_id=u.id WHERE u.id=? AND u.deleted_at IS NULL`,
      )
        .bind(user.id)
        .first();
      return row ? json({ user: row }) : fail("Not found", 404);
    }
    if (url.pathname === "/api/export/tasks.csv" && request.method === "GET") {
      const projectId = url.searchParams.get("projectId");
      const rows = await env.DB.prepare(
        "SELECT t.title,t.description,t.status,t.priority,t.deadline_at,t.starts_at,t.completed_at,p.name AS project,c.name AS category,t.created_at,t.updated_at FROM tasks t LEFT JOIN projects p ON p.id=t.project_id AND p.user_id=t.user_id LEFT JOIN categories c ON c.id=t.category_id AND c.user_id=t.user_id WHERE t.user_id=? AND t.deleted_at IS NULL AND (? IS NULL OR t.project_id=?) ORDER BY t.deadline_at,t.created_at",
      )
        .bind(user.id, projectId, projectId)
        .all<Record<string, unknown>>();
      const columns = [
        "title",
        "description",
        "status",
        "priority",
        "deadline_at",
        "starts_at",
        "completed_at",
        "project",
        "category",
        "created_at",
        "updated_at",
      ];
      const cell = (value: unknown) =>
        `"${String(value ?? "").replace(/"/g, '""')}"`;
      const csv = [
        columns.join(","),
        ...(rows.results ?? []).map((row) =>
          columns.map((key) => cell(row[key])).join(","),
        ),
      ].join("\r\n");
      return new Response(`\uFEFF${csv}`, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": "attachment; filename=daymark-tasks.csv",
          "Cache-Control": "private, no-store",
        },
      });
    }
    if (url.pathname === "/api/diagram.svg" && request.method === "GET")
      return diagramRoute(env, user.id, url);
    for (const kind of ["categories", "projects"] as const) {
      if (
        url.pathname === `/api/${kind}` ||
        url.pathname.startsWith(`/api/${kind}/`)
      ) {
        const resourceId =
          url.pathname === `/api/${kind}`
            ? undefined
            : decodeURIComponent(url.pathname.slice(`/api/${kind}/`.length));
        return namedResourceRoute(request, env, user.id, url, kind, resourceId);
      }
    }
    const reminderMatch = url.pathname.match(
      /^\/api\/tasks\/([^/]+)\/reminders(?:\/([^/]+))?$/,
    );
    if (reminderMatch)
      return remindersRoute(
        request,
        env,
        user.id,
        decodeURIComponent(reminderMatch[1]!),
        reminderMatch[2] ? decodeURIComponent(reminderMatch[2]) : undefined,
      );
    const snoozeMatch = url.pathname.match(
      /^\/api\/reminders\/([^/]+)\/snooze$/,
    );
    if (snoozeMatch)
      return snoozeReminder(
        request,
        env,
        user.id,
        decodeURIComponent(snoozeMatch[1]!),
      );
    const attachmentMatch = url.pathname.match(
      /^\/api\/attachments(?:\/([^/]+))?$/,
    );
    if (attachmentMatch)
      return attachmentsRoute(
        request,
        env,
        user.id,
        attachmentMatch[1] ? decodeURIComponent(attachmentMatch[1]) : undefined,
      );
    const noteMatch = url.pathname.match(/^\/api\/notes(?:\/([^/]+))?$/);
    if (noteMatch)
      return notesRoute(
        request,
        env,
        user.id,
        noteMatch[1] ? decodeURIComponent(noteMatch[1]) : undefined,
      );
    const dependencyMatch = url.pathname.match(
      /^\/api\/tasks\/([^/]+)\/dependencies(?:\/([^/]+))?$/,
    );
    if (dependencyMatch)
      return dependenciesRoute(
        request,
        env,
        user.id,
        decodeURIComponent(dependencyMatch[1]!),
        dependencyMatch[2] ? decodeURIComponent(dependencyMatch[2]) : undefined,
      );
    if (url.pathname === "/api/reports" && request.method === "GET")
      return reportsRoute(env, user.id, url);
    if (url.pathname === "/api/calendar")
      return calendarRoute(request, env, user.id, url);
    if (
      url.pathname === "/api/recurrence" ||
      url.pathname.startsWith("/api/recurrence/")
    ) {
      const ruleId =
        url.pathname === "/api/recurrence"
          ? undefined
          : decodeURIComponent(url.pathname.slice("/api/recurrence/".length));
      return recurrenceRoute(request, env, user.id, ruleId);
    }
    if (url.pathname === "/api/settings" && request.method === "PATCH") {
      const body = await readJson(request);
      if (!body) return fail("Invalid JSON body", 400);
      const parsed = validSettingsPatch(body);
      if ("error" in parsed) return fail(parsed.error, 400);
      const entries = Object.entries(parsed.values);
      await env.DB.prepare(
        `UPDATE user_settings SET ${entries.map(([key]) => `${key}=?`).join(",")} WHERE user_id=?`,
      )
        .bind(...entries.map(([, value]) => value), user.id)
        .run();
      return json({
        settings: await env.DB.prepare(
          "SELECT locale,timezone,calendar_system,daily_summary_enabled,daily_summary_time,weekly_summary_enabled,weekly_summary_day,weekly_summary_time,weekly_friday_enabled,weekly_friday_time FROM user_settings WHERE user_id=?",
        )
          .bind(user.id)
          .first(),
      });
    }
    if (
      url.pathname === "/api/tasks" ||
      url.pathname.startsWith("/api/tasks/")
    ) {
      const taskId =
        url.pathname === "/api/tasks"
          ? undefined
          : decodeURIComponent(url.pathname.slice("/api/tasks/".length));
      return tasksRoute(request, env, user.id, url, taskId);
    }
    return fail("Not found", 404);
  },
  async scheduled(_controller: ScheduledController, env: Env): Promise<void> {
    await processDueRecurrences(env.DB);
    await processNotifications(env.DB, env.BOT_TOKEN);
    await processAccountDeletions(env);
  },
};
