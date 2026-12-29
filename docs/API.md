# API

JSON requests and responses are used. Protected routes require `X-Telegram-Init-Data`; the Worker validates its HMAC and derives the user from verified Telegram identity. Errors use `{ "error": "message" }`.

| Method             | Path                                                      | Purpose                                                        |
| ------------------ | --------------------------------------------------------- | -------------------------------------------------------------- |
| GET                | `/api/health`                                             | Liveness                                                       |
| POST               | `/api/auth/session`                                       | Validate Mini App identity and register user                   |
| GET                | `/api/me`                                                 | Profile and notification/calendar settings                     |
| PATCH              | `/api/settings`                                           | Update locale, timezone, calendar, and summary preferences     |
| GET, POST          | `/api/tasks`                                              | List (filters and cursor) or create a task                     |
| GET, PATCH, DELETE | `/api/tasks/:id`                                          | Read, update, or soft-delete a task                            |
| GET, POST          | `/api/categories`                                         | List or create categories                                      |
| GET, PATCH, DELETE | `/api/categories/:id`                                     | Read, rename/color-edit, or soft-delete and detach references  |
| GET, POST          | `/api/projects`                                           | List or create projects                                        |
| GET, PATCH, DELETE | `/api/projects/:id`                                       | Read with progress, edit, or soft-delete and detach references |
| GET, POST          | `/api/attachments?taskId=...` or `?projectId=...`         | List or upload private task/project files                      |
| GET, DELETE        | `/api/attachments/:id`                                    | Download or delete a user-owned attachment                     |
| GET                | `/api/reports`                                            | Task totals, project/category progress, and upcoming deadlines |
| GET                | `/api/export/tasks.csv`                                   | Download task details as CSV                                   |
| GET                | `/api/diagram.svg?kind=hierarchy\|dependencies\|timeline` | Download a task diagram as SVG                                 |
| POST               | `/api/telegram/webhook`                                   | Secret-protected Telegram update endpoint                      |

Task list query parameters: `limit` (1–100), `cursor`, `status`, `priority`, `projectId`, `categoryId`, `q`, and `overdue=true`. Response: `{ "tasks": [...], "nextCursor": "..." | null }`. Create accepts `title`, optional `description`, `status`, `priority`, `categoryId`, `projectId`, `parentTaskId`, `startsAt`, and `deadlineAt`. All data access is scoped to the authenticated user; foreign user IDs in request data are never used as authority. Deleting a category or project soft-deletes the container and detaches associated active tasks, preserving them.

Settings accept `locale` (`fa` or `en`), `timezone` (`Asia/Tehran`, `Europe/Berlin`, `UTC`), `calendarSystem` (`jalali`, `gregorian`), `dailySummaryEnabled`/`dailySummaryTime`, Monday `weeklySummaryEnabled`/`weeklySummaryTime`, and Friday `weeklyFridayEnabled`/`weeklyFridayTime`. Locale is stored on the authenticated user’s `user_settings` row; client-supplied user IDs are rejected. All times are local to the configured timezone. The UI can use the browser print dialog to save the formatted report as PDF.
| GET, POST | `/api/tasks/:taskId/reminders` | List or add independent reminders |
| PATCH, DELETE | `/api/tasks/:taskId/reminders/:reminderId` | Enable/disable or deactivate a reminder |
| POST | `/api/reminders/:reminderId/snooze` | Create a separate snoozed occurrence |
| GET | `/api/calendar?start=&end=` | List scheduled tasks for a date range |
| GET, POST | `/api/recurrence` | List/create recurrence series |
| DELETE | `/api/recurrence/:id` | Stop future recurrence generation |
