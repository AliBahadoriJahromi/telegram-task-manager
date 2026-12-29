import { useState } from "react";
import { api, type Task } from "./api";
import { localizeText, t, type Locale } from "../../src/i18n";
export function DependenciesPanel({
  task,
  tasks,
  locale = "fa",
}: {
  task: Task;
  tasks: Task[];
  locale?: Locale;
}) {
  const [selected, setSelected] = useState("");
  const [rows, setRows] = useState<
    Array<{ prerequisite_task_id: string; title: string; status: string }>
  >([]);
  const [error, setError] = useState("");
  const load = async () => {
    try {
      setRows(
        (
          await api<{ dependencies: typeof rows }>(
            `/api/tasks/${task.id}/dependencies`,
          )
        ).dependencies,
      );
    } catch (e) {
      setError(localizeText(locale, String(e)));
    }
  };
  return (
    <section className="settings-card">
      <div className="section-head">
        <strong>{t(locale, "Prerequisites")}</strong>
        <button className="text-button" onClick={() => void load()}>
          {t(locale, "Load")}
        </button>
      </div>
      {rows.map((r) => (
        <article className="note-card" key={r.prerequisite_task_id}>
          <span>
            {r.title} · {t(locale, r.status)}
          </span>
          <button
            className="text-button"
            onClick={async () => {
              await api(
                `/api/tasks/${task.id}/dependencies/${r.prerequisite_task_id}`,
                { method: "DELETE" },
              );
              await load();
            }}
          >
            {t(locale, "Remove")}
          </button>
        </article>
      ))}
      <select value={selected} onChange={(e) => setSelected(e.target.value)}>
        <option value="">{t(locale, "Choose a prerequisite")}</option>
        {tasks
          .filter((t) => t.id !== task.id)
          .map((t) => (
            <option key={t.id} value={t.id}>
              {t.title}
            </option>
          ))}
      </select>
      <button
        className="primary-button"
        disabled={!selected}
        onClick={async () => {
          try {
            await api(`/api/tasks/${task.id}/dependencies`, {
              method: "POST",
              body: JSON.stringify({ prerequisiteTaskId: selected }),
            });
            setSelected("");
            await load();
          } catch (e) {
            setError(localizeText(locale, String(e)));
          }
        }}
      >
        {t(locale, "Add prerequisite")}
      </button>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
