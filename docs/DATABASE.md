# Database Design

The initial D1 schema is in `migrations/0001_initial.sql`. IDs are application-generated opaque text values. UTC timestamps use ISO 8601 strings. User-owned relations use composite `(user_id, id)` foreign keys to prevent cross-user references at the database layer.

## ERD

```mermaid
erDiagram
  USERS ||--|| USER_SETTINGS : configures
  USERS ||--o{ CATEGORIES : owns
  USERS ||--o{ PROJECTS : owns
  CATEGORIES ||--o{ PROJECTS : groups
  USERS ||--o{ TASKS : owns
  PROJECTS ||--o{ TASKS : contains
  CATEGORIES ||--o{ TASKS : labels
  TASKS ||--o{ TASKS : parent_of
  TASKS ||--o{ REMINDERS : schedules
  TASKS ||--o{ NOTES : documents
  TASKS ||--o{ TASK_DEPENDENCIES : depends
  TASKS ||--o{ ATTACHMENTS : has
  NOTES ||--o{ ATTACHMENTS : has
  USERS ||--o{ NOTIFICATION_LOGS : receives
  USERS ||--o{ RECURRENCE_RULES : defines
```

## Design notes

Tasks use soft deletion and retain completed records. Overdue is derived from deadline and status. Reminder log uniqueness on `(reminder_id, occurrence_key)` and notification idempotency keys prevent duplicate processing. Attachments are limited to 10 MiB in the initial schema. Migration 0009 adds `user_settings.locale`, constrained to `fa` or `en` with `fa` as the default for existing and new users. Application validation must also enforce the three-level subtask limit and dependency acyclicity.
