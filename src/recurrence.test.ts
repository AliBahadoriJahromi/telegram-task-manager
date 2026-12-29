import { describe, expect, it } from "vitest";
import { processDueRecurrences } from "./recurrence";

type Series = {
  id: string;
  user_id: string;
  title: string;
  description: null;
  priority: string;
  category_id: null;
  project_id: null;
  frequency: string;
  interval_value: number;
  weekdays_json: null;
  timezone: "UTC";
  local_time: string;
  starts_on: string;
  ends_on: null;
  next_occurrence_on: string;
  active?: number;
};
function fakeDb(series: Series[]) {
  const inserted: string[] = [];
  const fake = {
    inserted,
    DB: undefined,
    prepare(query: string) {
      let bound: unknown[] = [];
      return {
        bind(...values: unknown[]) {
          bound = values;
          return this;
        },
        async all<T>() {
          return {
            results: (query.includes("SELECT * FROM task_series")
              ? series
                  .filter(
                    (s) =>
                      s.active !== 0 &&
                      s.next_occurrence_on <= String(bound[0]),
                  )
                  .slice(0, 100)
              : []) as T[],
          };
        },
        async run() {
          if (query.startsWith("INSERT OR IGNORE INTO tasks")) {
            inserted.push(String(bound[11]));
            return { meta: { changes: 1 } };
          }
          if (query.startsWith("UPDATE task_series SET next_occurrence_on")) {
            const found = series.find((s) => s.id === bound[1]);
            if (found) found.next_occurrence_on = String(bound[0]);
          }
          return { meta: { changes: 1 } };
        },
      };
    },
  };
  return { db: fake as unknown as D1Database, inserted };
}
const base = (frequency: string): Series => ({
  id: "s1",
  user_id: "u1",
  title: "Study",
  description: null,
  priority: "medium",
  category_id: null,
  project_id: null,
  frequency,
  interval_value: 1,
  weekdays_json: null,
  timezone: "UTC",
  local_time: "09:00",
  starts_on: "2026-01-01",
  ends_on: null,
  next_occurrence_on: "2026-01-01",
});
describe("recurrence processing", () => {
  it("catches up daily occurrences with a bounded series pass", async () => {
    const series = base("daily");
    const { db, inserted } = fakeDb([series]);
    expect(
      await processDueRecurrences(db, new Date("2026-01-03T12:00:00Z")),
    ).toBe(3);
    expect(inserted).toEqual(["2026-01-01", "2026-01-02", "2026-01-03"]);
    expect(series.next_occurrence_on).toBe("2026-01-04");
  });
  it("creates a monthly occurrence and advances without rewriting history", async () => {
    const series = base("monthly");
    series.next_occurrence_on = "2026-01-31";
    const { db, inserted } = fakeDb([series]);
    await processDueRecurrences(db, new Date("2026-01-31T12:00:00Z"));
    expect(inserted).toEqual(["2026-01-31"]);
    expect(series.next_occurrence_on).toBe("2026-02-28");
  });
});
