ALTER TABLE attachments RENAME TO attachments_legacy;
DROP INDEX IF EXISTS attachments_user_task;
DROP INDEX IF EXISTS attachments_user_project;
CREATE TABLE attachments (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task_id TEXT,
  note_id TEXT,
  project_id TEXT,
  storage_provider TEXT NOT NULL CHECK(storage_provider IN ('telegram','legacy_r2')),
  legacy_r2_key TEXT UNIQUE,
  telegram_file_id TEXT,
  telegram_message_id INTEGER,
  telegram_chat_id TEXT,
  crypto_version INTEGER,
  crypto_salt TEXT,
  crypto_iv TEXT,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK(size_bytes BETWEEN 1 AND 10485760),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK((task_id IS NOT NULL) + (note_id IS NOT NULL) + (project_id IS NOT NULL) = 1),
  CHECK(
    (storage_provider='telegram' AND telegram_file_id IS NOT NULL AND telegram_message_id IS NOT NULL AND telegram_chat_id IS NOT NULL AND crypto_version=1 AND crypto_salt IS NOT NULL AND crypto_iv IS NOT NULL AND legacy_r2_key IS NULL)
    OR (storage_provider='legacy_r2' AND legacy_r2_key IS NOT NULL AND telegram_file_id IS NULL)
  ),
  FOREIGN KEY(user_id,task_id) REFERENCES tasks(user_id,id) ON DELETE CASCADE,
  FOREIGN KEY(user_id,note_id) REFERENCES notes(user_id,id) ON DELETE CASCADE,
  FOREIGN KEY(user_id,project_id) REFERENCES projects(user_id,id) ON DELETE CASCADE
);
INSERT INTO attachments(id,user_id,task_id,note_id,project_id,storage_provider,legacy_r2_key,file_name,content_type,size_bytes,created_at)
SELECT id,user_id,task_id,note_id,project_id,'legacy_r2',r2_key,file_name,content_type,size_bytes,created_at FROM attachments_legacy;
DROP TABLE attachments_legacy;
CREATE INDEX attachments_user_task ON attachments(user_id,task_id);
CREATE INDEX attachments_user_project ON attachments(user_id,project_id);
