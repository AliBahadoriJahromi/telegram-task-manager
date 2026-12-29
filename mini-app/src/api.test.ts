import { afterEach, describe, expect, it, vi } from "vitest";
import { api, createTask, saveProject } from "./api";

describe("Mini App API requests", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(globalThis, "window");
  });

  it("sends Telegram initData and matching project/task JSON payloads", async () => {
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: { Telegram: { WebApp: { initData: "signed-init-data" } } },
    });
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(JSON.stringify({ project: {} }), { status: 201 }),
      );

    await saveProject({ name: "Home plan" });
    await createTask({
      title: "Call the contractor",
      priority: "high",
      deadlineAt: "2026-03-21T08:30:00.000Z",
    });

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/projects",
      expect.objectContaining({
        method: "POST",
        headers: {
          "X-Telegram-Init-Data": "signed-init-data",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ name: "Home plan" }),
      }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/tasks",
      expect.objectContaining({
        method: "POST",
        headers: {
          "X-Telegram-Init-Data": "signed-init-data",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: "Call the contractor",
          priority: "high",
          deadlineAt: "2026-03-21T08:30:00.000Z",
        }),
      }),
    );
  });

  it("surfaces an API authentication error to the Mini App caller", async () => {
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: { Telegram: { WebApp: { initData: "stale-init-data" } } },
    });
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
    );

    await expect(api("/api/me")).rejects.toThrow("Unauthorized");
  });
});
