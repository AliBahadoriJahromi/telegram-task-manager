import { useEffect, useMemo, useState } from "react";
import { NotesPanel } from "./NotesPanel";
import { FilesPanel } from "./FilesPanel";
import { DependenciesPanel } from "./DependenciesPanel";
import { ReportsPanel } from "./ReportsPanel";
import { addDays } from "date-fns";
import { format as formatJalali } from "date-fns-jalali";
import { localizeText, normalizeLocale, t, type Locale } from "../../src/i18n";
import { CalendarDateTimeInput } from "./CalendarDateTimeInput";
import {
  calendarDateKey,
  dateAtTimezone,
  dateKeyInTimezone,
  formatDate,
  localDateTimeToUtc,
  monthGrid,
  shiftMonth,
  utcToLocalDateTime,
  type CalendarSystem,
  type SupportedTimezone,
} from "../../src/calendar";
import {
  api,
  createTask,
  currentUser,
  listCategories,
  listProjects,
  listTasks,
  removeTask,
  saveCategory,
  saveProject,
  updateTask,
  listReminders,
  createReminder,
  toggleReminder,
  snoozeReminder,
  type Reminder,
  type Group,
  type Profile,
  type Task,
} from "./api";

type Page = "home" | "tasks" | "calendar" | "projects" | "settings";
const displayLocale = (locale: Locale, calendar: CalendarSystem) =>
  locale === "fa"
    ? `fa-IR-u-ca-${calendar === "jalali" ? "persian" : "gregory"}-nu-arabext`
    : `en-US-u-ca-${calendar === "jalali" ? "persian" : "gregory"}`;
const dateLabel = (
  value: string | null,
  locale: Locale,
  calendar: CalendarSystem,
  timezone: SupportedTimezone,
) =>
  value
    ? new Intl.DateTimeFormat(displayLocale(locale, calendar), {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: timezone,
      }).format(new Date(value))
    : t(locale, "No deadline");
const todayLabel = (
  locale: Locale,
  calendar: CalendarSystem,
  timezone: SupportedTimezone,
) =>
  new Intl.DateTimeFormat(displayLocale(locale, calendar), {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: timezone,
  }).format(new Date());
const numberLabel = (locale: Locale, value: number) =>
  new Intl.NumberFormat(locale === "fa" ? "fa-IR" : "en-US").format(value);
export function App() {
  const [page, setPage] = useState<Page>("home");
  const [tasks, setTasks] = useState<Task[]>([]);
  const [categories, setCategories] = useState<Group[]>([]);
  const [projects, setProjects] = useState<Group[]>([]);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [modal, setModal] = useState<"task" | "category" | "project" | null>(
    null,
  );
  const [editing, setEditing] = useState<Task | null>(null);
  const [calendarDate, setCalendarDate] = useState(() =>
    dateAtTimezone(new Date(), "Asia/Tehran"),
  );
  const [calendarTasks, setCalendarTasks] = useState<Task[]>([]);
  const [reminderTask, setReminderTask] = useState<Task | null>(null);
  const [dependencyTask, setDependencyTask] = useState<Task | null>(null);
  const [calendarView, setCalendarView] = useState<"month" | "week" | "day">(
    "month",
  );
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const calendarSystem = (profile?.calendar_system ??
    "jalali") as CalendarSystem;
  const timezone = (profile?.timezone ?? "Asia/Tehran") as SupportedTimezone;
  const locale = normalizeLocale(profile?.locale);
  useEffect(() => {
    setCalendarDate(dateAtTimezone(new Date(), timezone));
  }, [timezone]);
  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === "fa" ? "rtl" : "ltr";
  }, [locale]);
  useEffect(() => {
    if (page !== "calendar") return;
    const days = monthGrid(calendarDate, calendarSystem);
    const first = calendarDateKey(days[0]!);
    const last = calendarDateKey(days.at(-1)!);
    void api<{ tasks: Task[] }>(`/api/calendar?start=${first}&end=${last}`)
      .then((r) => setCalendarTasks(r.tasks))
      .catch((e) => setError(String(e)));
  }, [page, calendarDate, calendarSystem, timezone]);
  const load = async () => {
    setBusy(true);
    setError("");
    try {
      const [taskResult, categoryResult, projectResult, profileResult] =
        await Promise.all([
          listTasks({
            limit: "100",
            ...(search ? { q: search } : {}),
            ...(status ? { status } : {}),
          }),
          listCategories(),
          listProjects(),
          currentUser(),
        ]);
      setTasks(taskResult.tasks);
      setCategories(categoryResult.categories);
      setProjects(projectResult.projects);
      setProfile(profileResult.user);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not load your workspace",
      );
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    window.Telegram?.WebApp?.ready?.();
    window.Telegram?.WebApp?.expand?.();
    void load();
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => {
      if (page === "tasks") void load();
    }, 250);
    return () => clearTimeout(timer);
  }, [search, status, page]);
  useEffect(() => {
    if (!reminderTask) return;
    void listReminders(reminderTask.id)
      .then((r) => setReminders(r.reminders))
      .catch((e) => setError(String(e)));
  }, [reminderTask]);
  const active = useMemo(
    () => tasks.filter((t) => t.status !== "completed"),
    [tasks],
  );
  const saveNewTask = async (data: Record<string, unknown>) => {
    try {
      await createTask(data);
      setModal(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save task");
    }
  };
  const complete = async (task: Task) => {
    try {
      await updateTask(task.id, {
        status: task.status === "completed" ? "todo" : "completed",
      });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update task");
    }
  };
  const remove = async (task: Task) => {
    if (!window.confirm(localizeText(locale, `Delete “${task.title}”?`)))
      return;
    try {
      await removeTask(task.id);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete task");
    }
  };
  const createGroup = async (kind: "category" | "project", name: string) => {
    try {
      if (kind === "category") await saveCategory({ name });
      else await saveProject({ name });
      setModal(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
    }
  };
  const todayKey = dateKeyInTimezone(new Date(), timezone);
  const dueToday = active.filter(
    (task) =>
      task.deadline_at &&
      dateKeyInTimezone(task.deadline_at, timezone) === todayKey,
  );
  const overdue = active.filter(
    (t) => t.deadline_at && new Date(t.deadline_at) < new Date(),
  );
  return (
    <main
      className={`shell locale-${locale}`}
      lang={locale}
      dir={locale === "fa" ? "rtl" : "ltr"}
    >
      <header className="topbar">
        <div className="brand-mark">D</div>
        <div>
          <p className="eyebrow">{t(locale, "YOUR DAY, IN FOCUS")}</p>
          <h1>Daymark</h1>
        </div>
        <button
          className="avatar"
          onClick={() => setPage("settings")}
          aria-label={t(locale, "Account settings")}
        >
          {profile?.display_name?.[0] ?? "T"}
        </button>
      </header>
      {error && (
        <div className="error-banner" role="alert">
          {localizeText(locale, error)}
          <button onClick={() => setError("")}>×</button>
        </div>
      )}
      {page === "home" && (
        <>
          <section className="welcome">
            <p className="eyebrow">
              {todayLabel(locale, calendarSystem, timezone)}
            </p>
            <h2>
              {t(locale, "Make room for")}
              <br />
              <span>{t(locale, "what matters.")}</span>
            </h2>
            <p className="muted">
              {t(locale, "A calm place to plan your next steps.")}
            </p>
          </section>
          <div className="stat-grid">
            <article>
              <span>{t(locale, "Today")}</span>
              <strong>{numberLabel(locale, dueToday.length)}</strong>
              <small>{t(locale, "tasks due")}</small>
            </article>
            <article className={overdue.length ? "warning" : ""}>
              <span>{t(locale, "Overdue")}</span>
              <strong>{numberLabel(locale, overdue.length)}</strong>
              <small>{t(locale, "need attention")}</small>
            </article>
          </div>
          <section className="section-head">
            <div>
              <p className="eyebrow">{t(locale, "UP NEXT")}</p>
              <h2>{t(locale, "Today’s focus")}</h2>
            </div>
            <button className="text-button" onClick={() => setPage("tasks")}>
              {t(locale, "All tasks →")}
            </button>
          </section>
          {busy ? (
            <p className="muted">{t(locale, "Loading your workspace…")}</p>
          ) : dueToday.length ? (
            <TaskList
              tasks={dueToday.slice(0, 5)}
              onComplete={complete}
              onEdit={setEditing}
              onDelete={remove}
              onReminder={setReminderTask}
              locale={locale}
              calendarSystem={calendarSystem}
              timezone={timezone}
            />
          ) : (
            <div className="empty-card">
              <div className="empty-icon">✳</div>
              <h3>{t(locale, "Your day is open")}</h3>
              <p>
                {t(
                  locale,
                  "Create a task and it will appear here when it’s due.",
                )}
              </p>
            </div>
          )}
          <button className="fab" onClick={() => setModal("task")}>
            ＋ <span>{t(locale, "Add task")}</span>
          </button>
        </>
      )}
      {page === "tasks" && (
        <>
          <section className="page-heading">
            <p className="eyebrow">{t(locale, "YOUR WORKSPACE")}</p>
            <h2>{t(locale, "Tasks")}</h2>
            <p className="muted">
              {t(locale, "Capture it, organize it, move forward.")}
            </p>
          </section>
          <div className="toolbar">
            <input
              aria-label={t(locale, "Search tasks")}
              placeholder={t(locale, "Search tasks…")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select
              aria-label={t(locale, "Filter by status")}
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="">{t(locale, "All statuses")}</option>
              <option value="inbox">{t(locale, "Inbox")}</option>
              <option value="todo">{t(locale, "To do")}</option>
              <option value="in_progress">{t(locale, "In progress")}</option>
              <option value="completed">{t(locale, "Completed")}</option>
            </select>
          </div>
          <button
            className="primary-button create-row"
            onClick={() => setModal("task")}
          >
            ＋ {t(locale, "New task")}
          </button>
          {busy ? (
            <p className="muted">{t(locale, "Loading…")}</p>
          ) : (
            <TaskList
              tasks={tasks}
              onComplete={complete}
              onEdit={setEditing}
              onDelete={remove}
              onReminder={setReminderTask}
              locale={locale}
              calendarSystem={calendarSystem}
              timezone={timezone}
            />
          )}
        </>
      )}
      {page === "projects" && (
        <>
          <section className="page-heading">
            <p className="eyebrow">{t(locale, "ORGANIZE YOUR WORK")}</p>
            <h2>{t(locale, "Projects")}</h2>
            <p className="muted">{t(locale, "Keep related tasks together.")}</p>
          </section>
          <div className="section-head">
            <h3>{t(locale, "Categories")}</h3>
            <button
              className="text-button"
              onClick={() => setModal("category")}
            >
              ＋ {t(locale, "Add")}
            </button>
          </div>
          <div className="group-list">
            {categories.map((c) => (
              <article className="group-card" key={c.id}>
                <span className="color-dot" style={{ background: c.color }} />
                <strong>{c.name}</strong>
                <button
                  onClick={async () => {
                    const name = prompt(t(locale, "Rename category"), c.name);
                    if (name)
                      try {
                        await saveCategory({ name }, c.id);
                        await load();
                      } catch (e) {
                        setError(String(e));
                      }
                  }}
                >
                  {t(locale, "Edit")}
                </button>
              </article>
            ))}
            {!categories.length && (
              <p className="muted">{t(locale, "No categories yet.")}</p>
            )}
          </div>
          <div className="section-head project-heading">
            <h3>{t(locale, "Projects")}</h3>
            <button className="text-button" onClick={() => setModal("project")}>
              ＋ {t(locale, "Add")}
            </button>
          </div>
          <div className="group-list">
            {projects.map((p) => (
              <article className="project-card" key={p.id}>
                <div>
                  <strong>{p.name}</strong>
                  <small>
                    {numberLabel(locale, p.task_count ?? 0)}{" "}
                    {t(locale, "tasks")} ·{" "}
                    {numberLabel(locale, p.completed_count ?? 0)}{" "}
                    {t(locale, "completed")}
                  </small>
                </div>
                <div className="progress">
                  <span
                    style={{
                      width: `${p.task_count ? Math.round(((p.completed_count ?? 0) / p.task_count) * 100) : 0}%`,
                    }}
                  />
                </div>
                <button
                  onClick={async () => {
                    const name = prompt(t(locale, "Rename project"), p.name);
                    if (name)
                      try {
                        await saveProject({ name }, p.id);
                        await load();
                      } catch (e) {
                        setError(String(e));
                      }
                  }}
                >
                  {t(locale, "Edit")}
                </button>
                <FilesPanel projectId={p.id} locale={locale} />
              </article>
            ))}
            {!projects.length && (
              <p className="muted">{t(locale, "No projects yet.")}</p>
            )}
          </div>
        </>
      )}
      {page === "calendar" && (
        <>
          <section className="page-heading">
            <p className="eyebrow">{t(locale, "PLAN AHEAD")}</p>
            <h2>{t(locale, "Calendar")}</h2>
            <p className="muted">
              {t(locale, "Your scheduled tasks at a glance.")}
            </p>
          </section>
          <div className="calendar-switch">
            {(["day", "week", "month"] as const).map((v) => (
              <button
                key={v}
                className={calendarView === v ? "selected" : ""}
                onClick={() => setCalendarView(v)}
              >
                {t(locale, v)}
              </button>
            ))}
          </div>
          <div className="calendar-controls">
            <button
              onClick={() =>
                setCalendarDate(shiftMonth(calendarDate, calendarSystem, -1))
              }
            >
              {locale === "fa" ? "→" : "←"}
            </button>
            <strong>
              {new Intl.DateTimeFormat(displayLocale(locale, calendarSystem), {
                month: "long",
                year: "numeric",
                timeZone: "UTC",
              }).format(
                new Date(
                  Date.UTC(
                    calendarDate.getFullYear(),
                    calendarDate.getMonth(),
                    15,
                    12,
                  ),
                ),
              )}
            </strong>
            <button
              onClick={() =>
                setCalendarDate(shiftMonth(calendarDate, calendarSystem, 1))
              }
            >
              {locale === "fa" ? "←" : "→"}
            </button>
          </div>
          {calendarView === "month" && (
            <div className="calendar-grid">
              {monthGrid(calendarDate, calendarSystem).map((day, i) => {
                const formatted = calendarDateKey(day);
                const hits = calendarTasks.filter((task) => {
                  const taskDate = task.deadline_at ?? task.starts_at;
                  return (
                    taskDate &&
                    dateKeyInTimezone(taskDate, timezone) === formatted
                  );
                });
                const monthKey = (date: Date) =>
                  calendarSystem === "jalali"
                    ? formatJalali(date, "yyyy-MM")
                    : `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
                return (
                  <button
                    key={`${formatted}-${i}`}
                    className={`calendar-day ${monthKey(day) !== monthKey(calendarDate) ? "outside" : ""} ${hits.length ? "has-task" : ""}`}
                    onClick={() => hits[0] && setEditing(hits[0])}
                  >
                    <span>
                      {new Intl.DateTimeFormat(
                        displayLocale(locale, calendarSystem),
                        { day: "numeric", timeZone: "UTC" },
                      ).format(
                        new Date(
                          Date.UTC(
                            day.getFullYear(),
                            day.getMonth(),
                            day.getDate(),
                            12,
                          ),
                        ),
                      )}
                    </span>
                    {hits.length > 0 && (
                      <i>{numberLabel(locale, hits.length)}</i>
                    )}
                  </button>
                );
              })}
            </div>
          )}
          <TaskList
            tasks={(calendarView === "day"
              ? calendarTasks.filter((task) => {
                  const value = task.deadline_at ?? task.starts_at;
                  return (
                    value &&
                    dateKeyInTimezone(value, timezone) ===
                      calendarDateKey(calendarDate)
                  );
                })
              : calendarView === "week"
                ? (() => {
                    const weekdayOffset =
                      calendarSystem === "jalali"
                        ? (calendarDate.getDay() + 1) % 7
                        : calendarDate.getDay();
                    const first = addDays(calendarDate, -weekdayOffset);
                    const afterLast = addDays(first, 7);
                    const startKey = calendarDateKey(first);
                    const endKey = calendarDateKey(afterLast);
                    return calendarTasks.filter((task) => {
                      const value = task.deadline_at ?? task.starts_at;
                      if (!value) return false;
                      const key = dateKeyInTimezone(value, timezone);
                      return key >= startKey && key < endKey;
                    });
                  })()
                : [...calendarTasks]
            ).sort((a, b) =>
              (a.deadline_at ?? a.starts_at ?? "").localeCompare(
                b.deadline_at ?? b.starts_at ?? "",
              ),
            )}
            onComplete={complete}
            onEdit={setEditing}
            onDelete={remove}
            locale={locale}
            calendarSystem={calendarSystem}
            timezone={timezone}
          />
        </>
      )}
      {page === "settings" && (
        <>
          <section className="page-heading">
            <p className="eyebrow">{t(locale, "PREFERENCES")}</p>
            <h2>{t(locale, "Settings")}</h2>
          </section>
          <div className="settings-card">
            <strong>
              {profile?.display_name ?? t(locale, "Telegram account")}
            </strong>
            <p className="muted">
              {t(locale, "Choose your timezone and calendar.")}
            </p>
            <label>
              {t(locale, "Language")}
              <select
                value={locale}
                aria-label={t(locale, "Language")}
                onChange={async (event) => {
                  const next = normalizeLocale(event.target.value);
                  const previous = locale;
                  setProfile((current) =>
                    current ? { ...current, locale: next } : current,
                  );
                  try {
                    await api("/api/settings", {
                      method: "PATCH",
                      body: JSON.stringify({ locale: next }),
                    });
                  } catch (err) {
                    setProfile((current) =>
                      current ? { ...current, locale: previous } : current,
                    );
                    setError(localizeText(previous, String(err)));
                  }
                }}
              >
                <option value="fa">فارسی</option>
                <option value="en">English</option>
              </select>
            </label>
            <label>
              {t(locale, "Timezone")}
              <select
                value={profile?.timezone ?? "Asia/Tehran"}
                onChange={async (e) => {
                  try {
                    await api("/api/settings", {
                      method: "PATCH",
                      body: JSON.stringify({ timezone: e.target.value }),
                    });
                    await load();
                  } catch (err) {
                    setError(String(err));
                  }
                }}
              >
                <option>Asia/Tehran</option>
                <option>Europe/Berlin</option>
                <option>UTC</option>
              </select>
            </label>
            <label>
              {t(locale, "Calendar")}
              <select
                value={profile?.calendar_system ?? "jalali"}
                onChange={async (e) => {
                  try {
                    await api("/api/settings", {
                      method: "PATCH",
                      body: JSON.stringify({ calendarSystem: e.target.value }),
                    });
                    await load();
                  } catch (err) {
                    setError(String(err));
                  }
                }}
              >
                <option value="jalali">{t(locale, "Jalali")}</option>
                <option value="gregorian">{t(locale, "Gregorian")}</option>
              </select>
            </label>
            <p className="muted">
              {t(locale, "Telegram summaries use your selected timezone.")}
            </p>
            {(
              [
                [
                  "Daily summary",
                  "dailySummaryEnabled",
                  "dailySummaryTime",
                  "daily_summary_enabled",
                  "daily_summary_time",
                ],
                [
                  "Monday weekly summary",
                  "weeklySummaryEnabled",
                  "weeklySummaryTime",
                  "weekly_summary_enabled",
                  "weekly_summary_time",
                ],
                [
                  "Friday weekly summary",
                  "weeklyFridayEnabled",
                  "weeklyFridayTime",
                  "weekly_friday_enabled",
                  "weekly_friday_time",
                ],
              ] as const
            ).map(([label, enabledKey, timeKey, enabledField, timeField]) => (
              <div className="summary-setting" key={enabledKey}>
                <label>
                  <input
                    type="checkbox"
                    checked={Number(profile?.[enabledField] ?? 1) === 1}
                    onChange={async (event) => {
                      try {
                        await api("/api/settings", {
                          method: "PATCH",
                          body: JSON.stringify({
                            [enabledKey]: event.target.checked,
                          }),
                        });
                        await load();
                      } catch (err) {
                        setError(String(err));
                      }
                    }}
                  />{" "}
                  {t(locale, label)}
                </label>
                <input
                  aria-label={`${t(locale, label)} ${t(locale, "time")}`}
                  type="time"
                  value={String(profile?.[timeField] ?? "08:00")}
                  onChange={async (event) => {
                    try {
                      await api("/api/settings", {
                        method: "PATCH",
                        body: JSON.stringify({ [timeKey]: event.target.value }),
                      });
                      await load();
                    } catch (err) {
                      setError(String(err));
                    }
                  }}
                />
              </div>
            ))}
          </div>
          <NotesPanel locale={locale} />
          <ReportsPanel
            locale={locale}
            timezone={timezone}
            calendarSystem={calendarSystem}
          />
          <button
            className="secondary-button"
            onClick={async () => {
              try {
                const response = await fetch("/api/account", {
                  headers: window.Telegram?.WebApp?.initData
                    ? {
                        "X-Telegram-Init-Data": window.Telegram.WebApp.initData,
                      }
                    : {},
                });
                if (!response.ok) throw new Error(t(locale, "Export failed"));
                const blob = await response.blob();
                const link = document.createElement("a");
                link.href = URL.createObjectURL(blob);
                link.download = "daymark-export.json";
                link.click();
                URL.revokeObjectURL(link.href);
              } catch (e) {
                setError(String(e));
              }
            }}
          >
            {t(locale, "Export my data")}
          </button>
          <button
            className="danger-button"
            onClick={async () => {
              if (
                prompt(
                  t(
                    locale,
                    "Type DELETE to schedule account removal after a 7-day grace period",
                  ),
                ) !== "DELETE"
              )
                return;
              try {
                const response = await fetch("/api/account", {
                  method: "DELETE",
                  headers: {
                    "X-Telegram-Init-Data":
                      window.Telegram?.WebApp?.initData ?? "",
                    "X-Confirm-Account-Deletion": "DELETE",
                  },
                });
                if (!response.ok)
                  throw new Error(t(locale, "Deletion request failed"));
                setError(
                  t(
                    locale,
                    "Account deletion scheduled. Contact support if this was a mistake.",
                  ),
                );
              } catch (e) {
                setError(String(e));
              }
            }}
          >
            {t(locale, "Schedule account deletion")}
          </button>
          {tasks[0] && (
            <DependenciesPanel task={tasks[0]} tasks={tasks} locale={locale} />
          )}
          <p className="muted tiny">
            {t(
              locale,
              "Telegram identity is verified by the backend on every request.",
            )}
          </p>
        </>
      )}
      <nav className="bottom-nav" aria-label={t(locale, "Main navigation")}>
        {(
          [
            ["home", "⌂", "Home"],
            ["tasks", "☷", "Tasks"],
            ["calendar", "▦", "Calendar"],
            ["projects", "◉", "Projects"],
            ["settings", "⚙", "Settings"],
          ] as [Page, string, string][]
        ).map(([key, icon, label]) => (
          <button
            key={key}
            className={`nav-item ${page === key ? "active" : ""}`}
            aria-current={page === key ? "page" : undefined}
            onClick={() => setPage(key)}
          >
            <span>{icon}</span>
            {t(locale, label)}
          </button>
        ))}
      </nav>
      {dependencyTask && (
        <Dialog
          title={`${t(locale, "Dependencies")} · ${dependencyTask.title}`}
          locale={locale}
          onClose={() => setDependencyTask(null)}
        >
          <DependenciesPanel
            task={dependencyTask}
            tasks={tasks}
            locale={locale}
          />
          <FilesPanel taskId={dependencyTask.id} locale={locale} />
        </Dialog>
      )}
      {reminderTask && (
        <Dialog
          title={`${t(locale, "Reminders")} · ${reminderTask.title}`}
          locale={locale}
          onClose={() => setReminderTask(null)}
        >
          <div className="reminder-list">
            {reminders.map((r) => (
              <article key={r.id}>
                <span>
                  {r.kind} ·{" "}
                  {r.next_fire_at
                    ? formatDate(
                        r.next_fire_at,
                        timezone,
                        calendarSystem,
                        "yyyy-MM-dd HH:mm",
                        locale,
                      )
                    : t(locale, "scheduled")}
                </span>
                <button
                  className="text-button"
                  onClick={async () => {
                    try {
                      await toggleReminder(reminderTask.id, r.id, !r.enabled);
                      setReminders(
                        (await listReminders(reminderTask.id)).reminders,
                      );
                    } catch (e) {
                      setError(String(e));
                    }
                  }}
                >
                  {r.enabled ? t(locale, "Disable") : t(locale, "Enable")}
                </button>
                {r.enabled === 1 && (
                  <button
                    className="text-button"
                    onClick={async () => {
                      try {
                        await snoozeReminder(r.id, 10);
                        setReminders(
                          (await listReminders(reminderTask.id)).reminders,
                        );
                      } catch (e) {
                        setError(String(e));
                      }
                    }}
                  >
                    {t(locale, "Snooze 10m")}
                  </button>
                )}
              </article>
            ))}
            <FilesPanel taskId={reminderTask.id} locale={locale} />
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                try {
                  const kind = String(f.get("kind"));
                  if (kind === "relative")
                    await createReminder(reminderTask.id, {
                      kind,
                      offsetSeconds: Number(f.get("offset")) * 60,
                    });
                  else
                    await createReminder(reminderTask.id, {
                      kind: "exact",
                      fireAt: localDateTimeToUtc(
                        String(f.get("fireAt")),
                        timezone,
                      ),
                    });
                  setReminders(
                    (await listReminders(reminderTask.id)).reminders,
                  );
                  e.currentTarget.reset();
                } catch (err) {
                  setError(String(err));
                }
              }}
            >
              <label>
                {t(locale, "Reminder type")}
                <select name="kind">
                  <option value="relative">
                    {t(locale, "Before deadline")}
                  </option>
                  <option value="exact">
                    {t(locale, "Exact date and time")}
                  </option>
                </select>
              </label>
              <label>
                {t(locale, "Minutes before / exact time")}
                <input name="offset" type="number" min="1" defaultValue="30" />
              </label>
              <CalendarDateTimeInput
                name="fireAt"
                label={t(locale, "Exact date and time")}
                locale={locale}
                calendar={calendarSystem}
                timezone={timezone}
              />
              <button className="primary-button">
                ＋ {t(locale, "Add reminder")}
              </button>
            </form>
          </div>
        </Dialog>
      )}
      {(modal || editing) && (
        <Dialog
          title={
            editing
              ? t(locale, "Edit task")
              : modal === "task"
                ? t(locale, "Create a task")
                : modal === "category"
                  ? t(locale, "New category")
                  : t(locale, "New project")
          }
          locale={locale}
          onClose={() => {
            setModal(null);
            setEditing(null);
          }}
        >
          {error && (
            <p className="form-error" role="alert">
              {localizeText(locale, error)}
            </p>
          )}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              if (editing) {
                try {
                  await updateTask(editing.id, {
                    title: String(f.get("title")),
                    description: String(f.get("description") || "") || null,
                    priority: String(f.get("priority")),
                    deadlineAt: String(f.get("deadline") || "")
                      ? localDateTimeToUtc(String(f.get("deadline")), timezone)
                      : null,
                  });
                  setEditing(null);
                  await load();
                } catch (err) {
                  setError(String(err));
                }
              } else if (modal === "task") {
                try {
                  await saveNewTask({
                    title: String(f.get("title")),
                    description: String(f.get("description") || "") || null,
                    priority: String(f.get("priority")),
                    deadlineAt: String(f.get("deadline") || "")
                      ? localDateTimeToUtc(String(f.get("deadline")), timezone)
                      : null,
                    categoryId: String(f.get("category") || "") || null,
                    projectId: String(f.get("project") || "") || null,
                  });
                } catch (err) {
                  setError(String(err));
                }
              } else await createGroup(modal!, String(f.get("name")));
            }}
          >
            <label>
              {t(locale, "Title")}
              <input
                name="title"
                required
                maxLength={300}
                defaultValue={editing?.title}
              />
            </label>
            {(modal === "task" || editing) && (
              <>
                <label>
                  {t(locale, "Description")}
                  <textarea
                    name="description"
                    defaultValue={editing?.description ?? ""}
                  />
                </label>
                <label>
                  {t(locale, "Priority")}
                  <select
                    name="priority"
                    defaultValue={editing?.priority ?? "medium"}
                  >
                    <option value="low">{t(locale, "Low")}</option>
                    <option value="medium">{t(locale, "Medium")}</option>
                    <option value="high">{t(locale, "High")}</option>
                    <option value="urgent">{t(locale, "Urgent")}</option>
                  </select>
                </label>
                <CalendarDateTimeInput
                  key={`${editing?.id ?? "new-task"}-${timezone}-${calendarSystem}`}
                  name="deadline"
                  label={t(locale, "Deadline")}
                  defaultValue={
                    editing?.deadline_at
                      ? utcToLocalDateTime(editing.deadline_at, timezone)
                      : ""
                  }
                  locale={locale}
                  calendar={calendarSystem}
                  timezone={timezone}
                />
                {modal === "task" && (
                  <>
                    <label>
                      {t(locale, "Category")}
                      <select name="category">
                        <option value="">{t(locale, "Quick inbox")}</option>
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      {t(locale, "Project")}
                      <select name="project">
                        <option value="">{t(locale, "No project")}</option>
                        {projects.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </>
                )}
              </>
            )}{" "}
            {(modal === "category" || modal === "project") && (
              <label>
                {t(locale, "Name")}
                <input name="name" required maxLength={100} />
              </label>
            )}
            <div className="dialog-actions">
              <button
                type="button"
                className="secondary-button"
                onClick={() => {
                  setModal(null);
                  setEditing(null);
                }}
              >
                {t(locale, "Cancel")}
              </button>
              <button className="primary-button">{t(locale, "Save")}</button>
            </div>
          </form>
        </Dialog>
      )}
    </main>
  );
}
function TaskList({
  tasks,
  onComplete,
  onEdit,
  onDelete,
  onReminder,
  locale,
  calendarSystem,
  timezone,
}: {
  tasks: Task[];
  onComplete: (t: Task) => void;
  onEdit: (t: Task) => void;
  onDelete: (t: Task) => void;
  onReminder?: (t: Task) => void;
  locale: Locale;
  calendarSystem: CalendarSystem;
  timezone: SupportedTimezone;
}) {
  if (!tasks.length)
    return (
      <div className="empty-card compact">
        <h3>{t(locale, "No matching tasks")}</h3>
        <p>{t(locale, "Try a different filter or add a new task.")}</p>
      </div>
    );
  return (
    <div className="task-list">
      {tasks.map((task) => (
        <article
          className={`task-row ${task.status === "completed" ? "is-done" : ""}`}
          key={task.id}
        >
          <button
            className="check"
            aria-label={
              task.status === "completed"
                ? t(locale, "Mark active")
                : t(locale, "Complete task")
            }
            onClick={() => onComplete(task)}
          >
            {task.status === "completed" ? "✓" : ""}
          </button>
          <div className="task-copy">
            <strong>{task.title}</strong>
            <small>
              {task.project_name ??
                task.category_name ??
                t(locale, task.status.replace("_", " "))}{" "}
              · {dateLabel(task.deadline_at, locale, calendarSystem, timezone)}
            </small>
          </div>
          <span className={`priority ${task.priority}`}>
            {t(locale, task.priority)}
          </span>
          <button
            className="icon-button"
            aria-label={`${t(locale, "Edit")} ${task.title}`}
            onClick={() => onEdit(task)}
          >
            ···
          </button>
          <button
            className="icon-button danger"
            aria-label={`${t(locale, "Delete")} ${task.title}`}
            onClick={() => onDelete(task)}
          >
            ×
          </button>
          {onReminder && (
            <button
              className="icon-button"
              aria-label={`${t(locale, "Manage")} ${task.title}`}
              onClick={() => onReminder(task)}
            >
              ⌁
            </button>
          )}
        </article>
      ))}
    </div>
  );
}
function Dialog({
  title,
  locale,
  onClose,
  children,
}: {
  title: string;
  locale: Locale;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      className="scrim"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="section-head">
          <h2>{title}</h2>
          <button
            className="icon-button"
            onClick={onClose}
            aria-label={t(locale, "Close")}
          >
            ×
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}
