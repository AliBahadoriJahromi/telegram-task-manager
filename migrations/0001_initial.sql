CREATE TABLE users (
  id TEXT PRIMARY KEY,
  telegram_user_id TEXT NOT NULL UNIQUE,
  telegram_chat_id TEXT,
  display_name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at TEXT
);

CREATE TABLE user_settings (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  timezone TEXT NOT NULL DEFAULT 'Asia/Tehran' CHECK(timezone IN ('Asia/Tehran','Europe/Berlin','UTC')),
  calendar_system TEXT NOT NULL DEFAULT 'jalali' CHECK(calendar_system IN ('jalali','gregorian')),
  daily_summary_enabled INTEGER NOT NULL DEFAULT 0 CHECK(daily_summary_enabled IN (0,1)),
  daily_summary_time TEXT NOT NULL DEFAULT '08:00',
  weekly_summary_enabled INTEGER NOT NULL DEFAULT 1 CHECK(weekly_summary_enabled IN (0,1)),
  weekly_summary_day INTEGER NOT NULL DEFAULT 1 CHECK(weekly_summary_day BETWEEN 1 AND 7),
  weekly_summary_time TEXT NOT NULL DEFAULT '08:00',
  last_overdue_digest_at TEXT
);

CREATE TABLE categories (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#5d68d8',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at TEXT,
  UNIQUE(user_id, id),
  UNIQUE(user_id, name)
);

CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category_id TEXT,
  name TEXT NOT NULL,
  description TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at TEXT,
  UNIQUE(user_id, id),
  FOREIGN KEY(user_id, category_id) REFERENCES categories(user_id, id)
);

CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category_id TEXT,
  project_id TEXT,
  parent_task_id TEXT,
  title TEXT NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 300),
  description TEXT,
  status TEXT NOT NULL DEFAULT 'inbox' CHECK(status IN ('inbox','todo','in_progress','completed','deleted')),
  priority TEXT NOT NULL DEFAULT 'medium' CHECK(priority IN ('low','medium','high','urgent')),
  starts_at TEXT,
  deadline_at TEXT,
  completed_at TEXT,
  sort_order REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at TEXT,
  recurrence_rule_id TEXT,
  UNIQUE(user_id, id),
  FOREIGN KEY(user_id, category_id) REFERENCES categories(user_id, id),
  FOREIGN KEY(user_id, project_id) REFERENCES projects(user_id, id),
  FOREIGN KEY(user_id, parent_task_id) REFERENCES tasks(user_id, id)
);

CREATE INDEX tasks_user_status_deadline ON tasks(user_id, status, deadline_at) WHERE deleted_at IS NULL;
CREATE INDEX tasks_user_project ON tasks(user_id, project_id, sort_order) WHERE deleted_at IS NULL;
CREATE INDEX tasks_user_parent ON tasks(user_id, parent_task_id, sort_order) WHERE deleted_at IS NULL;
CREATE INDEX tasks_user_updated ON tasks(user_id, updated_at DESC);
CREATE INDEX projects_user_category ON projects(user_id, category_id) WHERE deleted_at IS NULL;

CREATE TABLE recurrence_rules (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  frequency TEXT NOT NULL CHECK(frequency IN ('daily','weekly','monthly','custom')),
  interval_value INTEGER NOT NULL DEFAULT 1 CHECK(interval_value > 0),
  weekdays_json TEXT,
  local_time TEXT,
  timezone TEXT NOT NULL,
  starts_on TEXT NOT NULL,
  ends_on TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(user_id, id)
);

CREATE TABLE reminders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('relative','exact','recurring','snoozed')),
  offset_seconds INTEGER,
  fire_at TEXT,
  recurrence_rule TEXT,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(user_id, id),
  FOREIGN KEY(user_id, task_id) REFERENCES tasks(user_id, id) ON DELETE CASCADE
);

CREATE INDEX reminders_due ON reminders(enabled, fire_at) WHERE enabled = 1;
CREATE INDEX reminders_task ON reminders(user_id, task_id);

CREATE TABLE reminder_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reminder_id TEXT NOT NULL,
  occurrence_key TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending','sent','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  attempted_at TEXT,
  sent_at TEXT,
  UNIQUE(reminder_id, occurrence_key),
  FOREIGN KEY(user_id, reminder_id) REFERENCES reminders(user_id, id) ON DELETE CASCADE
);

CREATE TABLE task_dependencies (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task_id TEXT NOT NULL,
  prerequisite_task_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY(task_id, prerequisite_task_id),
  CHECK(task_id <> prerequisite_task_id),
  FOREIGN KEY(user_id, task_id) REFERENCES tasks(user_id, id) ON DELETE CASCADE,
  FOREIGN KEY(user_id, prerequisite_task_id) REFERENCES tasks(user_id, id) ON DELETE CASCADE
);

CREATE TABLE notes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task_id TEXT,
  title TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at TEXT,
  UNIQUE(user_id, id),
  FOREIGN KEY(user_id, task_id) REFERENCES tasks(user_id, id) ON DELETE CASCADE
);

CREATE TABLE attachments (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task_id TEXT,
  note_id TEXT,
  r2_key TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK(size_bytes BETWEEN 1 AND 10485760),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK((task_id IS NOT NULL) + (note_id IS NOT NULL) = 1),
  FOREIGN KEY(user_id, task_id) REFERENCES tasks(user_id, id) ON DELETE CASCADE,
  FOREIGN KEY(user_id, note_id) REFERENCES notes(user_id, id) ON DELETE CASCADE
);

CREATE TABLE notification_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind IN ('reminder','overdue_digest','daily_summary','weekly_summary')),
  idempotency_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK(status IN ('pending','sent','failed')),
  payload TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  attempted_at TEXT,
  sent_at TEXT
);

CREATE TABLE task_events (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  event_data TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY(user_id, task_id) REFERENCES tasks(user_id, id) ON DELETE CASCADE
);
