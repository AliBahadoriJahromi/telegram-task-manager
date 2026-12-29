import { describe, expect, it } from "vitest";
import { validSettingsPatch } from "./index";

describe("settings validation", () => {
  it("accepts supported timezone and calendar settings", () => {
    expect(
      validSettingsPatch({
        timezone: "Europe/Berlin",
        calendarSystem: "gregorian",
      }),
    ).toEqual({
      values: { timezone: "Europe/Berlin", calendar_system: "gregorian" },
    });
  });
  it("rejects unsupported timezone and client supplied identity fields", () => {
    expect(validSettingsPatch({ timezone: "America/New_York" })).toEqual({
      error: "Invalid timezone",
    });
    expect(validSettingsPatch({ userId: "someone-else" })).toEqual({
      error: "Unsupported settings field",
    });
  });
  it("checks summary time and weekday", () => {
    expect(validSettingsPatch({ dailySummaryTime: "25:90" })).toEqual({
      error: "dailySummaryTime must be HH:mm",
    });
    expect(validSettingsPatch({ weeklySummaryDay: 8 })).toEqual({
      error: "weeklySummaryDay must be 1 through 7",
    });
  });
  it("accepts independent Friday summary settings", () => {
    expect(
      validSettingsPatch({
        weeklyFridayEnabled: false,
        weeklyFridayTime: "09:15",
      }),
    ).toEqual({
      values: { weekly_friday_enabled: 0, weekly_friday_time: "09:15" },
    });
  });
  it("accepts only the two user locales", () => {
    expect(validSettingsPatch({ locale: "en" })).toEqual({
      values: { locale: "en" },
    });
    expect(validSettingsPatch({ locale: "fa" })).toEqual({
      values: { locale: "fa" },
    });
    expect(validSettingsPatch({ locale: "fr" })).toEqual({
      error: "Invalid locale",
    });
  });
});
