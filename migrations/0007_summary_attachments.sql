ALTER TABLE user_settings ADD COLUMN weekly_friday_enabled INTEGER NOT NULL DEFAULT 1 CHECK(weekly_friday_enabled IN (0,1));
ALTER TABLE user_settings ADD COLUMN weekly_friday_time TEXT NOT NULL DEFAULT '08:00';
ALTER TABLE attachments RENAME TO attachments_old;
CREATE TABLE attachments (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task_id TEXT,
  note_id TEXT,
  project_id TEXT,
  r2_key TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK(size_bytes BETWEEN 1 AND 10485760),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK((task_id IS NOT NULL) + (note_id IS NOT NULL) + (project_id IS NOT NULL) = 1),
  FOREIGN KEY(user_id,task_id) REFERENCES tasks(user_id,id) ON DELETE CASCADE,
  FOREIGN KEY(user_id,note_id) REFERENCES notes(user_id,id) ON DELETE CASCADE,
  FOREIGN KEY(user_id,project_id) REFERENCES projects(user_id,id) ON DELETE CASCADE
);
INSERT INTO attachments(id,user_id,task_id,note_id,r2_key,file_name,content_type,size_bytes,created_at)
SELECT id,user_id,task_id,note_id,r2_key,file_name,content_type,size_bytes,created_at FROM attachments_old;
DROP TABLE attachments_old;
CREATE INDEX attachments_user_task ON attachments(user_id,task_id);
CREATE INDEX attachments_user_project ON attachments(user_id,project_id);
