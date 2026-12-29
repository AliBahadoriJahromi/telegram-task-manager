import { describe, expect, it } from "vitest";
import {
  dateKeyInTimezone,
  formatDate,
  localDateTimeToUtc,
  monthGrid,
  utcToLocalDateTime,
} from "./calendar";

describe("calendar and timezone helpers", () => {
  it("formats a Gregorian instant in the user's timezone", () =>
    expect(
      formatDate(
        "2026-03-29T00:30:00Z",
        "Europe/Berlin",
        "gregorian",
        "yyyy-MM-dd HH:mm",
      ),
    ).toBe("2026-03-29 01:30"));
  it("formats an instant with the Jalali calendar", () =>
    expect(
      formatDate("2026-03-21T08:00:00Z", "UTC", "jalali", "yyyy-MM-dd"),
    ).toBe("1405-01-01"));
  it("converts Tehran local time to UTC", () =>
    expect(localDateTimeToUtc("2026-03-21T12:00", "Asia/Tehran")).toBe(
      "2026-03-21T08:30:00.000Z",
    ));
  it("converts an existing UTC deadline back to the selected timezone", () =>
    expect(utcToLocalDateTime("2026-03-21T08:30:00.000Z", "Asia/Tehran")).toBe(
      "2026-03-21T12:00",
    ));
  it("uses the selected timezone when deciding the local calendar day", () => {
    expect(dateKeyInTimezone("2026-03-21T00:30:00Z", "Asia/Tehran")).toBe(
      "2026-03-21",
    );
    expect(dateKeyInTimezone("2026-03-21T00:30:00Z", "Europe/Berlin")).toBe(
      "2026-03-21",
    );
  });
  it("rejects local wall times skipped by Berlin DST", () =>
    expect(() =>
      localDateTimeToUtc("2026-03-29T02:30", "Europe/Berlin"),
    ).toThrow("daylight saving time skips it"));
  it("rejects invalid Gregorian wall dates", () =>
    expect(() => localDateTimeToUtc("2026-02-31T12:00", "Asia/Tehran")).toThrow(
      "Invalid local date and time",
    ));
  it("chooses the first occurrence of an ambiguous Berlin DST wall time", () =>
    expect(localDateTimeToUtc("2026-10-25T02:30", "Europe/Berlin")).toBe(
      "2026-10-25T00:30:00.000Z",
    ));
  it("builds month grids for Gregorian and Jalali calendars", () => {
    expect(
      monthGrid(new Date("2026-03-10T12:00:00Z"), "gregorian").length,
    ).toBeGreaterThanOrEqual(35);
    expect(
      monthGrid(new Date("2026-03-21T12:00:00Z"), "jalali").length,
    ).toBeGreaterThanOrEqual(28);
  });
});
