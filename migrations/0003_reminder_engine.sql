CREATE TABLE notification_jobs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind IN ('reminder','overdue_digest')),
  dedupe_key TEXT NOT NULL UNIQUE,
  task_id TEXT,
  reminder_id TEXT,
  due_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sending','sent','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TEXT NOT NULL,
  lease_until TEXT,
  last_error TEXT,
  sent_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY(user_id,task_id) REFERENCES tasks(user_id,id) ON DELETE CASCADE,
  FOREIGN KEY(user_id,reminder_id) REFERENCES reminders(user_id,id) ON DELETE CASCADE
);
CREATE INDEX notification_jobs_due ON notification_jobs(status,next_attempt_at,due_at);

ALTER TABLE reminders ADD COLUMN recurrence_interval INTEGER;
ALTER TABLE reminders ADD COLUMN weekdays_json TEXT;
ALTER TABLE reminders ADD COLUMN next_fire_at TEXT;
ALTER TABLE reminders ADD COLUMN max_attempts INTEGER NOT NULL DEFAULT 8;
CREATE INDEX reminders_next_fire ON reminders(enabled,next_fire_at) WHERE enabled=1;
