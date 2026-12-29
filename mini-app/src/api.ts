export type Task = {
  id: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  deadline_at: string | null;
  starts_at?: string | null;
  project_name?: string | null;
  category_name?: string | null;
  project_id: string | null;
  category_id: string | null;
};
export type Group = {
  id: string;
  name: string;
  color?: string;
  category_id?: string | null;
  task_count?: number;
  completed_count?: number;
};
export type Profile = {
  id: string;
  display_name: string;
  locale: "fa" | "en";
  timezone: string;
  calendar_system: string;
  daily_summary_enabled?: number;
  daily_summary_time?: string;
  weekly_summary_enabled?: number;
  weekly_summary_time?: string;
  weekly_friday_enabled?: number;
  weekly_friday_time?: string;
};

type TelegramWebApp = {
  initData?: string;
  ready?: () => void;
  expand?: () => void;
  colorScheme?: string;
};
declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp };
  }
}
const headers = (): HeadersInit => {
  const initData = window.Telegram?.WebApp?.initData;
  return initData ? { "X-Telegram-Init-Data": initData } : {};
};
export async function api<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(path, {
    ...options,
    headers: {
      ...headers(),
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });
  const raw: unknown = await response
    .json()
    .catch(() => ({ error: "Invalid server response" }));
  const payload =
    raw && typeof raw === "object"
      ? (raw as { error?: unknown })
      : { error: "Invalid server response" };
  if (!response.ok)
    throw new Error(
      typeof payload.error === "string"
        ? payload.error
        : `Request failed (${response.status})`,
    );
  return payload as T;
}
export const createTask = (data: Record<string, unknown>) =>
  api<{ task: Task }>("/api/tasks", {
    method: "POST",
    body: JSON.stringify(data),
  });
export const listTasks = (params: Record<string, string>) =>
  api<{ tasks: Task[]; nextCursor: string | null }>(
    `/api/tasks?${new URLSearchParams(params)}`,
  );
export const updateTask = (id: string, data: Record<string, unknown>) =>
  api<{ task: Task }>(`/api/tasks/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
export const removeTask = (id: string) =>
  api<{ deleted: boolean }>(`/api/tasks/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
export const listCategories = () =>
  api<{ categories: Group[] }>("/api/categories");
export const saveCategory = (data: Record<string, unknown>, id?: string) =>
  api<{ category: Group }>(
    id ? `/api/categories/${encodeURIComponent(id)}` : "/api/categories",
    { method: id ? "PATCH" : "POST", body: JSON.stringify(data) },
  );
export const listProjects = () => api<{ projects: Group[] }>("/api/projects");
export const saveProject = (data: Record<string, unknown>, id?: string) =>
  api<{ project: Group }>(
    id ? `/api/projects/${encodeURIComponent(id)}` : "/api/projects",
    { method: id ? "PATCH" : "POST", body: JSON.stringify(data) },
  );
export const currentUser = () => api<{ user: Profile }>("/api/me");
export type Reminder = {
  id: string;
  kind: "relative" | "exact" | "recurring" | "snoozed";
  enabled: number;
  fire_at: string | null;
  next_fire_at: string | null;
  offset_seconds: number | null;
  recurrence_interval: number | null;
};
export const listReminders = (taskId: string) =>
  api<{ reminders: Reminder[] }>(
    `/api/tasks/${encodeURIComponent(taskId)}/reminders`,
  );
export const createReminder = (taskId: string, data: Record<string, unknown>) =>
  api<{ reminder: Reminder }>(
    `/api/tasks/${encodeURIComponent(taskId)}/reminders`,
    { method: "POST", body: JSON.stringify(data) },
  );
export const toggleReminder = (
  taskId: string,
  reminderId: string,
  enabled: boolean,
) =>
  api<{ reminder: Reminder }>(
    `/api/tasks/${encodeURIComponent(taskId)}/reminders/${encodeURIComponent(reminderId)}`,
    { method: "PATCH", body: JSON.stringify({ enabled }) },
  );
export const snoozeReminder = (reminderId: string, minutes: number) =>
  api<{ reminder: Reminder }>(
    `/api/reminders/${encodeURIComponent(reminderId)}/snooze`,
    { method: "POST", body: JSON.stringify({ minutes }) },
  );
