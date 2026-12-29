import type { Env } from "./index";
import { localizeText, normalizeLocale, t, type Locale } from "./i18n";
export interface TelegramUpdate {
  update_id: number;
  message?: {
    text?: string;
    chat: { id: number };
    from?: { id: number; first_name?: string; last_name?: string };
  };
  callback_query?: {
    id: string;
    data?: string;
    from: { id: number };
    message?: { chat: { id: number } };
  };
}
type Conversation = { state: string; payload: Record<string, unknown> };
export const menuMarkup = (_miniAppUrl: string, locale: Locale = "fa") => ({
  keyboard: [
    [{ text: t(locale, "New Task") }, { text: t(locale, "Today") }],
    [{ text: t(locale, "Overdue") }, { text: t(locale, "Upcoming") }],
    [{ text: t(locale, "Projects") }, { text: t(locale, "Reports") }],
    [{ text: t(locale, "Language") }, { text: t(locale, "Open Full Manager") }],
  ],
  resize_keyboard: true,
});
export const managerMarkup = (miniAppUrl: string, locale: Locale = "fa") => ({
  inline_keyboard: [
    [
      {
        text: t(locale, "Open Full Manager"),
        web_app: { url: miniAppUrl },
      },
    ],
  ],
});
async function api(env: Env, method: string, payload: Record<string, unknown>) {
  const response = await fetch(
    `https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
  );
  if (!response.ok)
    throw new Error(`Telegram API ${method} failed (${response.status})`);
  return response.json() as Promise<{ result?: { message_id?: number } }>;
}
const sendTelegram = (
  env: Env,
  chatId: number | string,
  text: string,
  replyMarkup?: unknown,
) =>
  api(env, "sendMessage", {
    chat_id: chatId,
    text,
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
const answerTelegram = (env: Env, callbackId: string, text: string) =>
  api(env, "answerCallbackQuery", { callback_query_id: callbackId, text });
async function saveConversation(
  env: Env,
  telegramId: string,
  state: string,
  payload: Record<string, unknown> = {},
) {
  await env.DB.prepare(
    "INSERT INTO bot_conversations(telegram_user_id,state,payload_json,updated_at) VALUES(?,?,?,?) ON CONFLICT(telegram_user_id) DO UPDATE SET state=excluded.state,payload_json=excluded.payload_json,updated_at=excluded.updated_at",
  )
    .bind(telegramId, state, JSON.stringify(payload), new Date().toISOString())
    .run();
}
async function conversation(
  env: Env,
  telegramId: string,
): Promise<Conversation | null> {
  const row = await env.DB.prepare(
    "SELECT state,payload_json FROM bot_conversations WHERE telegram_user_id=?",
  )
    .bind(telegramId)
    .first<{ state: string; payload_json: string }>();
  if (!row) return null;
  try {
    return {
      state: row.state,
      payload: JSON.parse(row.payload_json) as Record<string, unknown>,
    };
  } catch {
    return null;
  }
}
async function clear(env: Env, telegramId: string) {
  await env.DB.prepare("DELETE FROM bot_conversations WHERE telegram_user_id=?")
    .bind(telegramId)
    .run();
}
async function ensureUser(
  env: Env,
  telegramId: string,
  first?: string,
  last?: string,
) {
  const id = `tg_${telegramId}`;
  const name = [first, last].filter(Boolean).join(" ") || "Telegram user";
  await env.DB.prepare(
    "INSERT INTO users(id,telegram_user_id,telegram_chat_id,display_name) VALUES(?,?,?,?) ON CONFLICT(telegram_user_id) DO UPDATE SET telegram_chat_id=excluded.telegram_chat_id,display_name=excluded.display_name,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')",
  )
    .bind(id, telegramId, telegramId, name)
    .run();
  await env.DB.prepare("INSERT OR IGNORE INTO user_settings(user_id) VALUES(?)")
    .bind(id)
    .run();
  return id;
}
async function getLocale(env: Env, userId: string): Promise<Locale> {
  const row = await env.DB.prepare(
    "SELECT locale FROM user_settings WHERE user_id=?",
  )
    .bind(userId)
    .first<{ locale?: string }>();
  return normalizeLocale(row?.locale);
}
const languageMarkup = () => ({
  inline_keyboard: [
    [
      { text: "فارسی", callback_data: "language:fa" },
      { text: "English", callback_data: "language:en" },
    ],
  ],
});
function localizedMarkup(value: unknown, locale: Locale): unknown {
  if (Array.isArray(value))
    return value.map((item) => localizedMarkup(item, locale));
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      key === "text" && typeof item === "string"
        ? localizeText(locale, item)
        : localizedMarkup(item, locale),
    ]),
  );
}
function inlineTask(taskId: string, miniAppUrl: string) {
  return {
    inline_keyboard: [
      [{ text: "✓ Complete", callback_data: `done:${taskId}` }],
      [{ text: "Open Manager", web_app: { url: miniAppUrl } }],
    ],
  };
}
export async function handleTelegramUpdate(
  update: TelegramUpdate,
  env: Env,
): Promise<void> {
  if (update.callback_query) {
    const callback = update.callback_query;
    const uid = await ensureUser(env, String(callback.from.id));
    let locale = await getLocale(env, uid);
    const answer = (_env: Env, callbackId: string, message: string) =>
      answerTelegram(env, callbackId, localizeText(locale, message));
    const data = callback.data ?? "";
    if (data === "language:menu") {
      await sendTelegram(
        env,
        callback.message?.chat.id ?? callback.from.id,
        t(locale, "Choose your language:"),
        languageMarkup(),
      );
      await answer(env, callback.id, "Choose your language:");
      return;
    }
    if (data === "language:fa" || data === "language:en") {
      locale = data.endsWith("fa") ? "fa" : "en";
      await env.DB.prepare("UPDATE user_settings SET locale=? WHERE user_id=?")
        .bind(locale, uid)
        .run();
      await answerTelegram(
        env,
        callback.id,
        t(
          locale,
          locale === "fa"
            ? "Language updated to فارسی."
            : "Language updated to English.",
        ),
      );
      if (callback.message?.chat.id)
        await sendTelegram(
          env,
          callback.message.chat.id,
          t(locale, "Language updated to فارسی."),
          menuMarkup(env.MINI_APP_URL, locale),
        );
      return;
    }
    if (data.startsWith("done:")) {
      const taskId = data.slice(5);
      const now = new Date().toISOString();
      const result = await env.DB.prepare(
        "UPDATE tasks SET status='completed',completed_at=?,updated_at=? WHERE id=? AND user_id=? AND status NOT IN ('completed','deleted') AND deleted_at IS NULL",
      )
        .bind(now, now, taskId, uid)
        .run();
      await answer(
        env,
        callback.id,
        result.meta.changes
          ? "Task completed"
          : "Task unavailable or already completed",
      );
      return;
    }
    if (data.startsWith("snooze:")) {
      const [, reminderId, minuteText] = data.split(":");
      const reminder = await env.DB.prepare(
        "SELECT task_id FROM reminders WHERE id=? AND user_id=? AND enabled=1",
      )
        .bind(reminderId, uid)
        .first<{ task_id: string }>();
      if (!reminder) {
        await answer(env, callback.id, "Reminder unavailable");
        return;
      }
      const fireAt = new Date(
        Date.now() +
          Math.min(10080, Math.max(1, Number(minuteText) || 10)) * 60000,
      ).toISOString();
      await env.DB.prepare(
        "INSERT INTO reminders(id,user_id,task_id,kind,fire_at,next_fire_at) VALUES(?,?,?,'snoozed',?,?)",
      )
        .bind(crypto.randomUUID(), uid, reminder.task_id, fireAt, fireAt)
        .run();
      await answer(env, callback.id, "Snoozed");
      return;
    }
    await answer(env, callback.id, "Unknown action");
    return;
  }
  const message = update.message;
  if (!message?.text || !message.from) return;
  const telegramId = String(message.from.id),
    chatId = message.chat.id,
    text = message.text.trim();
  const uid = await ensureUser(
    env,
    telegramId,
    message.from.first_name,
    message.from.last_name,
  );
  const locale = await getLocale(env, uid);
  const send = (
    _env: Env,
    target: number | string,
    message: string,
    markup?: unknown,
  ) =>
    sendTelegram(
      env,
      target,
      localizeText(locale, message),
      localizedMarkup(markup, locale),
    );
  if (text === "/language" || text === t(locale, "Language")) {
    await sendTelegram(
      env,
      chatId,
      t(locale, "Choose your language:"),
      languageMarkup(),
    );
    return;
  }
  if (text === "/app" || text === t(locale, "Open Full Manager")) {
    await sendTelegram(
      env,
      chatId,
      t(locale, "Open Full Manager"),
      managerMarkup(env.MINI_APP_URL, locale),
    );
    return;
  }
  if (text === "/start" || text === "/menu") {
    await clear(env, telegramId);
    await send(
      env,
      chatId,
      "Welcome to Daymark. What would you like to do?",
      menuMarkup(env.MINI_APP_URL, locale),
    );
    return;
  }
  if (text === "/cancel" || text === "Cancel" || text === t(locale, "Cancel")) {
    await clear(env, telegramId);
    await send(env, chatId, "Cancelled.", menuMarkup(env.MINI_APP_URL, locale));
    return;
  }
  const flow = await conversation(env, telegramId);
  if (flow) {
    const payload = flow.payload;
    if (
      text === "/back" ||
      text.toLowerCase() === "back" ||
      text === t(locale, "Back")
    ) {
      const previous: Record<string, string> = {
        description: "title",
        priority: "description",
        deadline: "priority",
        category: "deadline",
        project: "category",
        reminders: "project",
        confirm: "reminders",
      };
      const state = previous[flow.state];
      if (state) {
        await saveConversation(env, telegramId, state, payload);
        await send(env, chatId, `Back to ${state}. Send /cancel to stop.`);
        return;
      }
    }
    if (flow.state === "title") {
      if (text.length > 300) {
        await send(env, chatId, "Keep the title under 300 characters.");
        return;
      }
      await saveConversation(env, telegramId, "description", { title: text });
      await send(env, chatId, "Add a description or send - to skip.");
      return;
    }
    if (flow.state === "description") {
      await saveConversation(env, telegramId, "priority", {
        ...payload,
        description: text === "-" ? null : text.slice(0, 10000),
      });
      await send(env, chatId, "Choose priority: low, medium, high, or urgent.");
      return;
    }
    if (flow.state === "priority") {
      const priority = text.toLowerCase();
      if (!["low", "medium", "high", "urgent"].includes(priority)) {
        await send(env, chatId, "Send low, medium, high, or urgent.");
        return;
      }
      await saveConversation(env, telegramId, "deadline", {
        ...payload,
        priority,
      });
      await send(
        env,
        chatId,
        "Send deadline as YYYY-MM-DD HH:mm UTC, or - to skip.",
      );
      return;
    }
    if (flow.state === "deadline") {
      let deadline: string | null = null;
      if (text !== "-") {
        if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(text)) {
          await send(env, chatId, "Use YYYY-MM-DD HH:mm UTC, or - to skip.");
          return;
        }
        const parsed = new Date(`${text.replace(" ", "T")}:00Z`);
        if (!Number.isFinite(parsed.getTime())) {
          await send(env, chatId, "That date is invalid.");
          return;
        }
        deadline = parsed.toISOString();
      }
      await saveConversation(env, telegramId, "category", {
        ...payload,
        deadline,
      });
      const categories = await env.DB.prepare(
        "SELECT name FROM categories WHERE user_id=? AND deleted_at IS NULL ORDER BY name LIMIT 30",
      )
        .bind(uid)
        .all<{ name: string }>();
      await send(
        env,
        chatId,
        `Choose a category by name, type create:Name, or - to skip.\n${categories.results?.map((row) => row.name).join(" · ") || "No categories yet."}`,
      );
      return;
    }
    if (flow.state === "category") {
      let categoryId: string | null = null;
      if (text !== "-") {
        let row = await env.DB.prepare(
          "SELECT id FROM categories WHERE user_id=? AND name=? AND deleted_at IS NULL",
        )
          .bind(uid, text.startsWith("create:") ? text.slice(7).trim() : text)
          .first<{ id: string }>();
        if (!row && text.startsWith("create:") && text.slice(7).trim()) {
          const newId = crypto.randomUUID();
          await env.DB.prepare(
            "INSERT INTO categories(id,user_id,name) VALUES(?,?,?)",
          )
            .bind(newId, uid, text.slice(7).trim().slice(0, 80))
            .run();
          row = { id: newId };
        }
        if (!row) {
          await send(
            env,
            chatId,
            "Category not found. Choose a listed name, create:Name, or -.",
          );
          return;
        }
        categoryId = row.id;
      }
      await saveConversation(env, telegramId, "project", {
        ...payload,
        categoryId,
      });
      const projects = await env.DB.prepare(
        "SELECT name FROM projects WHERE user_id=? AND deleted_at IS NULL ORDER BY name LIMIT 30",
      )
        .bind(uid)
        .all<{ name: string }>();
      await send(
        env,
        chatId,
        `Choose a project by name, type create:Name, or - to skip.\n${projects.results?.map((row) => row.name).join(" · ") || "No projects yet."}`,
      );
      return;
    }
    if (flow.state === "project") {
      let projectId: string | null = null;
      if (text !== "-") {
        let row = await env.DB.prepare(
          "SELECT id FROM projects WHERE user_id=? AND name=? AND deleted_at IS NULL",
        )
          .bind(uid, text.startsWith("create:") ? text.slice(7).trim() : text)
          .first<{ id: string }>();
        if (!row && text.startsWith("create:") && text.slice(7).trim()) {
          const newId = crypto.randomUUID();
          await env.DB.prepare(
            "INSERT INTO projects(id,user_id,name,category_id) VALUES(?,?,?,?)",
          )
            .bind(
              newId,
              uid,
              text.slice(7).trim().slice(0, 100),
              payload.categoryId ?? null,
            )
            .run();
          row = { id: newId };
        }
        if (!row) {
          await send(
            env,
            chatId,
            "Project not found. Choose a listed name, create:Name, or -.",
          );
          return;
        }
        projectId = row.id;
      }
      await saveConversation(env, telegramId, "reminders", {
        ...payload,
        projectId,
      });
      await send(
        env,
        chatId,
        "Reminders: send one or more minutes before deadline, comma separated (example: 60,10), or - to skip.",
      );
      return;
    }
    if (flow.state === "reminders") {
      let reminderMinutes: number[] = [];
      if (text !== "-") {
        const parts = text.split(",").map((v) => Number(v.trim()));
        if (parts.some((v) => !Number.isInteger(v) || v < 1 || v > 10080)) {
          await send(
            env,
            chatId,
            "Use minutes from 1 to 10080, separated by commas, or -.",
          );
          return;
        }
        reminderMinutes = [...new Set(parts)];
      }
      const preview = `${String(payload.title)}\n${t(locale, "Priority")}: ${t(locale, String(payload.priority))}\n${t(locale, "Deadline")}: ${payload.deadline ?? t(locale, "None")}\n${t(locale, "Category")}: ${payload.categoryId ?? t(locale, "None")}\n${t(locale, "Project")}: ${payload.projectId ?? t(locale, "None")}\n${t(locale, "Reminders")}: ${reminderMinutes.join(", ") || t(locale, "None")}`;
      await saveConversation(env, telegramId, "confirm", {
        ...payload,
        reminderMinutes,
      });
      await send(
        env,
        chatId,
        t(
          locale,
          "Confirm task?\n{preview}\nSend yes to save, /back to revise, or /cancel.",
          { preview },
        ),
      );
      return;
    }
    if (flow.state === "confirm") {
      if (!/^(yes|y|بله|آره|تأیید)$/i.test(text)) {
        await send(
          env,
          chatId,
          "Send yes to save, /back to revise, or /cancel.",
        );
        return;
      }
      const taskId = crypto.randomUUID(),
        now = new Date().toISOString();
      await env.DB.prepare(
        "INSERT INTO tasks(id,user_id,title,description,status,priority,deadline_at,category_id,project_id,created_at,updated_at) VALUES(?,?,?,?,'inbox',?,?,?,?,?,?)",
      )
        .bind(
          taskId,
          uid,
          payload.title,
          payload.description ?? null,
          payload.priority,
          payload.deadline ?? null,
          payload.categoryId ?? null,
          payload.projectId ?? null,
          now,
          now,
        )
        .run();
      for (const minutes of (payload.reminderMinutes as number[]) ?? []) {
        if (!payload.deadline) break;
        const fireAt = new Date(
          Date.parse(String(payload.deadline)) - minutes * 60000,
        );
        if (fireAt.getTime() > Date.now()) {
          const rid = crypto.randomUUID();
          await env.DB.prepare(
            "INSERT INTO reminders(id,user_id,task_id,kind,fire_at,next_fire_at) VALUES(?,?,?,'exact',?,?)",
          )
            .bind(rid, uid, taskId, fireAt.toISOString(), fireAt.toISOString())
            .run();
        }
      }
      await clear(env, telegramId);
      await send(
        env,
        chatId,
        `Task saved: ${String(payload.title)}`,
        menuMarkup(env.MINI_APP_URL, locale),
      );
      return;
    }
  }
  if (text === "New Task" || text === t(locale, "New Task")) {
    await saveConversation(env, telegramId, "title");
    await send(
      env,
      chatId,
      "What is the task title? Use /back to return and /cancel any time.",
    );
    return;
  }
  const mode =
    text === "Today" || text === t(locale, "Today")
      ? "today"
      : text === "Overdue" || text === t(locale, "Overdue")
        ? "overdue"
        : text === "Upcoming" || text === t(locale, "Upcoming")
          ? "upcoming"
          : null;
  if (mode) {
    const clauses =
      mode === "today"
        ? "substr(deadline_at,1,10)=?"
        : mode === "overdue"
          ? "deadline_at<?"
          : "deadline_at>=?";
    const boundary =
      mode === "today"
        ? new Date().toISOString().slice(0, 10)
        : new Date().toISOString();
    const rows = await env.DB.prepare(
      `SELECT id,title,deadline_at FROM tasks WHERE user_id=? AND deleted_at IS NULL AND status NOT IN ('completed','deleted') AND ${clauses} ORDER BY deadline_at LIMIT 20`,
    )
      .bind(uid, boundary)
      .all<{ id: string; title: string; deadline_at: string | null }>();
    if (!rows.results?.length) {
      await send(
        env,
        chatId,
        "Nothing on this list right now.",
        menuMarkup(env.MINI_APP_URL, locale),
      );
      return;
    }
    for (const task of rows.results)
      await send(
        env,
        chatId,
        `• ${task.title}${task.deadline_at ? `\n${task.deadline_at}` : ""}`,
        inlineTask(task.id, env.MINI_APP_URL),
      );
    return;
  }
  if (text === "Projects" || text === t(locale, "Projects")) {
    const rows = await env.DB.prepare(
      "SELECT name FROM projects WHERE user_id=? AND deleted_at IS NULL ORDER BY name LIMIT 30",
    )
      .bind(uid)
      .all<{ name: string }>();
    await send(
      env,
      chatId,
      rows.results?.length
        ? `Projects:\n${rows.results.map((p) => `• ${p.name}`).join("\n")}`
        : "No projects yet.",
      menuMarkup(env.MINI_APP_URL, locale),
    );
    return;
  }
  if (text === "Reports" || text === t(locale, "Reports")) {
    const row = await env.DB.prepare(
      "SELECT SUM(CASE WHEN status='completed' AND completed_at>=? THEN 1 ELSE 0 END) AS completed_this_week,SUM(CASE WHEN status NOT IN ('completed','deleted') AND deadline_at<? THEN 1 ELSE 0 END) AS overdue FROM tasks WHERE user_id=? AND deleted_at IS NULL",
    )
      .bind(
        new Date(Date.now() - 7 * 86400000).toISOString(),
        new Date().toISOString(),
        uid,
      )
      .first<{ completed_this_week: number | null; overdue: number | null }>();
    await send(
      env,
      chatId,
      t(locale, "Last 7 days completed: {done}\nOverdue: {overdue}", {
        done: row?.completed_this_week ?? 0,
        overdue: row?.overdue ?? 0,
      }),
      menuMarkup(env.MINI_APP_URL, locale),
    );
    return;
  }
  await send(
    env,
    chatId,
    "Use the menu below or /menu to see options.",
    menuMarkup(env.MINI_APP_URL, locale),
  );
}
