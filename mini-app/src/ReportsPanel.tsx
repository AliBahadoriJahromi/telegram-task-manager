import { useEffect, useState } from "react";
import { api } from "./api";
import { localizeText, t, type Locale } from "../../src/i18n";
import type { CalendarSystem, SupportedTimezone } from "../../src/calendar";
type Stats = {
  completed_this_week?: number | null;
  active?: number | null;
  overdue?: number | null;
};
type Summary = {
  summary: Stats;
  projects?: { name: string; total: number; completed: number | null }[];
  categories?: { name: string; total: number; completed: number | null }[];
  upcoming?: { title: string; deadline_at: string; priority: string }[];
};
type Project = { id: string; name: string };
export function ReportsPanel({
  locale = "fa",
  timezone = "Asia/Tehran",
  calendarSystem = "jalali",
}: {
  locale?: Locale;
  timezone?: SupportedTimezone;
  calendarSystem?: CalendarSystem;
}) {
  const number = (value: number) =>
    new Intl.NumberFormat(locale === "fa" ? "fa-IR" : "en-US").format(value);
  const [data, setData] = useState<Summary | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    void api<{ projects: Project[] }>("/api/projects")
      .then((result) => setProjects(result.projects))
      .catch((e) => setError(localizeText(locale, String(e))));
  }, []);
  const refresh = async () => {
    try {
      setData(
        await api<Summary>(
          `/api/reports${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ""}`,
        ),
      );
      setError("");
    } catch (e) {
      setError(localizeText(locale, String(e)));
    }
  };
  const downloadCsv = async () => {
    try {
      const headers: Record<string, string> = {};
      const initData = window.Telegram?.WebApp?.initData;
      if (initData) headers["X-Telegram-Init-Data"] = initData;
      const r = await fetch(
        `/api/export/tasks.csv${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ""}`,
        { headers },
      );
      if (!r.ok) throw new Error(t(locale, "CSV export failed"));
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "daymark-tasks.csv";
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(localizeText(locale, String(e)));
    }
  };
  const downloadDiagram = async (kind: string) => {
    try {
      const headers: Record<string, string> = {};
      const initData = window.Telegram?.WebApp?.initData;
      if (initData) headers["X-Telegram-Init-Data"] = initData;
      const r = await fetch(`/api/diagram.svg?kind=${kind}`, { headers });
      if (!r.ok) throw new Error(t(locale, "Diagram export failed"));
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `daymark-${kind}.svg`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(localizeText(locale, String(e)));
    }
  };
  return (
    <section className="settings-card report-print">
      <div className="section-head">
        <strong>{t(locale, "Reports")}</strong>
        <div>
          <button className="text-button" onClick={() => void refresh()}>
            {t(locale, "Refresh")}
          </button>
          <button className="text-button" onClick={() => void downloadCsv()}>
            {t(locale, "Export CSV")}
          </button>
          <button className="text-button" onClick={() => window.print()}>
            {t(locale, "Print / Save PDF")}
          </button>
        </div>
      </div>
      <label className="report-filter">
        {t(locale, "Project filter")}{" "}
        <select
          value={projectId}
          onChange={(event) => setProjectId(event.target.value)}
        >
          <option value="">{t(locale, "All projects")}</option>
          {projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </select>
      </label>
      <div className="diagram-actions">
        {(["hierarchy", "dependencies", "timeline"] as const).map((kind) => (
          <button
            className="text-button"
            key={kind}
            onClick={() => void downloadDiagram(kind)}
          >
            {t(locale, kind)} SVG
          </button>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
      {data && (
        <div className="report-data">
          <div className="report-metrics">
            <article>
              <strong>{number(data.summary?.completed_this_week ?? 0)}</strong>
              <span>{t(locale, "Completed in 7 days")}</span>
            </article>
            <article>
              <strong>{number(data.summary?.active ?? 0)}</strong>
              <span>{t(locale, "Active tasks")}</span>
            </article>
            <article>
              <strong>{number(data.summary?.overdue ?? 0)}</strong>
              <span>{t(locale, "Overdue tasks")}</span>
            </article>
          </div>
          <div
            className="report-bar"
            aria-label={t(locale, "Active and overdue task counts")}
          >
            <span
              style={{
                width: `${Math.min(100, Number(data.summary?.active ?? 0) * 5)}%`,
              }}
            />
            <i
              style={{
                width: `${Math.min(100, Number(data.summary?.overdue ?? 0) * 5)}%`,
              }}
            />
          </div>
          <h4>{t(locale, "Project progress")}</h4>
          {data.projects?.map((p) => (
            <div className="report-group" key={p.name}>
              <span>
                {p.name} · {number(p.completed ?? 0)}/{number(p.total)}
              </span>
              <div className="report-bar">
                <span
                  style={{
                    width: `${p.total ? Math.round(((p.completed ?? 0) * 100) / p.total) : 0}%`,
                  }}
                />
              </div>
            </div>
          ))}
          <h4>{t(locale, "Category progress")}</h4>
          {data.categories?.map((c) => (
            <p key={c.name}>
              {c.name} · {number(c.completed ?? 0)}/{number(c.total)}{" "}
              {t(locale, "completed")}
            </p>
          ))}
          <h4>{t(locale, "Upcoming deadlines")}</h4>
          {data.upcoming?.length ? (
            data.upcoming.map((item) => (
              <p key={item.title}>
                {item.title} ·{" "}
                {new Date(item.deadline_at).toLocaleString(
                  locale === "fa"
                    ? `fa-IR-u-ca-${calendarSystem === "jalali" ? "persian" : "gregory"}-nu-arabext`
                    : `en-US-u-ca-${calendarSystem === "jalali" ? "persian" : "gregory"}`,
                  { timeZone: timezone },
                )}{" "}
                · {t(locale, item.priority)}
              </p>
            ))
          ) : (
            <p>{t(locale, "No upcoming deadlines.")}</p>
          )}
        </div>
      )}
      {!data && (
        <p className="muted">
          {t(
            locale,
            "Refresh to load task totals. CSV includes task details; Print / Save PDF opens your device’s print dialog.",
          )}
        </p>
      )}
    </section>
  );
}
