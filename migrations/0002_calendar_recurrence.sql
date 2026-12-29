CREATE TABLE task_series (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  priority TEXT NOT NULL DEFAULT 'medium' CHECK(priority IN ('low','medium','high','urgent')),
  category_id TEXT,
  project_id TEXT,
  frequency TEXT NOT NULL CHECK(frequency IN ('daily','weekly','monthly','custom')),
  interval_value INTEGER NOT NULL DEFAULT 1 CHECK(interval_value BETWEEN 1 AND 365),
  weekdays_json TEXT,
  timezone TEXT NOT NULL CHECK(timezone IN ('Asia/Tehran','Europe/Berlin','UTC')),
  local_time TEXT NOT NULL DEFAULT '09:00',
  starts_on TEXT NOT NULL,
  ends_on TEXT,
  next_occurrence_on TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(user_id,id),
  FOREIGN KEY(user_id,category_id) REFERENCES categories(user_id,id),
  FOREIGN KEY(user_id,project_id) REFERENCES projects(user_id,id)
);
CREATE INDEX task_series_due ON task_series(active,next_occurrence_on);
ALTER TABLE tasks ADD COLUMN series_id TEXT;
ALTER TABLE tasks ADD COLUMN occurrence_on TEXT;
CREATE UNIQUE INDEX tasks_series_occurrence ON tasks(series_id,occurrence_on) WHERE series_id IS NOT NULL AND occurrence_on IS NOT NULL;
