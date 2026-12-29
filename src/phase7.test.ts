import { describe, expect, it } from "vitest";
import { validSettingsPatch } from "./index";

describe("phase 7 input validation", () => {
  it("keeps account settings restricted to user preferences", () => {
    expect(validSettingsPatch({ timezone: "UTC" })).toMatchObject({
      values: { timezone: "UTC" },
    });
    expect(validSettingsPatch({ telegramUserId: "other" })).toMatchObject({
      error: "Unsupported settings field",
    });
  });
  it("preserves supported calendars and summary switches", () =>
    expect(
      validSettingsPatch({
        calendarSystem: "jalali",
        dailySummaryEnabled: true,
      }),
    ).toMatchObject({
      values: { calendar_system: "jalali", daily_summary_enabled: 1 },
    }));
});
