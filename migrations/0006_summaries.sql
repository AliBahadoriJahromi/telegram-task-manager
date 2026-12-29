CREATE TABLE notification_jobs_v6 (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind IN ('reminder','overdue_digest','daily_summary','weekly_summary')),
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
INSERT INTO notification_jobs_v6 SELECT * FROM notification_jobs;
DROP TABLE notification_jobs;
ALTER TABLE notification_jobs_v6 RENAME TO notification_jobs;
CREATE INDEX notification_jobs_due ON notification_jobs(status,next_attempt_at,due_at);
