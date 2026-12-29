import { useState } from "react";
import { api } from "./api";
import { localizeText, t, type Locale } from "../../src/i18n";
export type Note = {
  id: string;
  title: string;
  content: string;
  task_id: string | null;
  updated_at: string;
};
export function NotesPanel({ locale = "fa" }: { locale?: Locale }) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [error, setError] = useState("");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [loaded, setLoaded] = useState(false);
  const load = async () => {
    try {
      setNotes((await api<{ notes: Note[] }>("/api/notes")).notes);
      setLoaded(true);
    } catch (e) {
      setError(localizeText(locale, String(e)));
    }
  };
  return (
    <section className="settings-card">
      <div className="section-head">
        <strong>{t(locale, "Notes")}</strong>
        <button className="text-button" onClick={() => void load()}>
          {loaded ? t(locale, "Refresh") : t(locale, "Load notes")}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {notes.map((n) => (
        <article className="note-card" key={n.id}>
          <strong>{n.title}</strong>
          <p>{n.content}</p>
          <button
            className="text-button"
            onClick={async () => {
              if (!confirm(t(locale, "Delete this note?"))) return;
              await api(`/api/notes/${n.id}`, { method: "DELETE" });
              await load();
            }}
          >
            {t(locale, "Delete")}
          </button>
        </article>
      ))}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await api("/api/notes", {
              method: "POST",
              body: JSON.stringify({ title, content }),
            });
            setTitle("");
            setContent("");
            await load();
          } catch (err) {
            setError(localizeText(locale, String(err)));
          }
        }}
      >
        <label>
          {t(locale, "New note")}
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            maxLength={200}
          />
        </label>
        <textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          required
          maxLength={50000}
          placeholder={t(locale, "Write a note…")}
        />
        <button className="primary-button">{t(locale, "Save note")}</button>
      </form>
    </section>
  );
}
