import { addDays, addMonths, format, getDay } from "date-fns";
import { localDateTimeToUtc } from "./calendar";
type Series = {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  priority: string;
  category_id: string | null;
  project_id: string | null;
  frequency: string;
  interval_value: number;
  weekdays_json: string | null;
  timezone: "Asia/Tehran" | "Europe/Berlin" | "UTC";
  local_time: string;
  starts_on: string;
  ends_on: string | null;
  next_occurrence_on: string;
};
function nextDate(series: Series, current: string): string {
  const date = new Date(`${current}T12:00:00Z`);
  if (series.frequency === "daily")
    return format(addDays(date, series.interval_value), "yyyy-MM-dd");
  if (series.frequency === "weekly") {
    const days = series.weekdays_json
      ? (JSON.parse(series.weekdays_json) as number[])
      : [getDay(date)];
    for (let offset = 1; offset <= series.interval_value * 7 + 7; offset++) {
      const candidate = addDays(date, offset);
      const weeks = Math.floor(
        (candidate.getTime() -
          new Date(`${series.starts_on}T12:00:00Z`).getTime()) /
          (7 * 86400000),
      );
      if (
        weeks % series.interval_value === 0 &&
        days.includes(getDay(candidate))
      )
        return format(candidate, "yyyy-MM-dd");
    }
  }
  if (series.frequency === "monthly") {
    const candidate = addMonths(date, series.interval_value);
    return format(candidate, "yyyy-MM-dd");
  }
  const days = series.weekdays_json
    ? (JSON.parse(series.weekdays_json) as number[])
    : [];
  for (let offset = 1; offset <= series.interval_value + 7; offset++) {
    const candidate = addDays(date, offset);
    if (days.includes(getDay(candidate)))
      return format(candidate, "yyyy-MM-dd");
  }
  return format(addDays(date, series.interval_value), "yyyy-MM-dd");
}
export async function processDueRecurrences(
  db: D1Database,
  now = new Date(),
): Promise<number> {
  const today = now.toISOString().slice(0, 10);
  const due = await db
    .prepare(
      "SELECT * FROM task_series WHERE active=1 AND next_occurrence_on<=? ORDER BY next_occurrence_on LIMIT 100",
    )
    .bind(today)
    .all<Series>();
  let created = 0;
  for (const series of due.results ?? []) {
    let occurrence = series.next_occurrence_on;
    let loops = 0;
    while (occurrence <= today && loops < 30) {
      if (series.ends_on && occurrence > series.ends_on) {
        await db
          .prepare("UPDATE task_series SET active=0 WHERE id=? AND user_id=?")
          .bind(series.id, series.user_id)
          .run();
        break;
      }
      const deadline = localDateTimeToUtc(
        `${occurrence}T${series.local_time}`,
        series.timezone,
      );
      const taskId = crypto.randomUUID();
      const result = await db
        .prepare(
          "INSERT OR IGNORE INTO tasks(id,user_id,category_id,project_id,title,description,status,priority,deadline_at,created_at,updated_at,series_id,occurrence_on) VALUES(?,?,?,?,?,?, 'todo', ?, ?, ?, ?, ?, ?)",
        )
        .bind(
          taskId,
          series.user_id,
          series.category_id,
          series.project_id,
          series.title,
          series.description,
          series.priority,
          deadline,
          now.toISOString(),
          now.toISOString(),
          series.id,
          occurrence,
        )
        .run();
      if (result.meta.changes) created++;
      occurrence = nextDate(series, occurrence);
      loops++;
    }
    if (loops > 0)
      await db
        .prepare(
          "UPDATE task_series SET next_occurrence_on=? WHERE id=? AND user_id=?",
        )
        .bind(occurrence, series.id, series.user_id)
        .run();
  }
  return created;
}
