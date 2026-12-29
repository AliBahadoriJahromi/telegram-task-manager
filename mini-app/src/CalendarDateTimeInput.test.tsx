import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CalendarDateTimeInput } from "./CalendarDateTimeInput";

describe("calendar date and time input", () => {
  it("renders a Jalali date while keeping the Gregorian wall time for conversion", () => {
    const markup = renderToStaticMarkup(
      <CalendarDateTimeInput
        name="deadline"
        label="مهلت"
        defaultValue="2026-03-21T12:00"
        locale="fa"
        calendar="jalali"
        timezone="Asia/Tehran"
      />,
    );
    expect(markup).toContain("۱ فروردین ۱۴۰۵");
    expect(markup).toContain('name="deadline"');
    expect(markup).toContain('value="2026-03-21T12:00"');
    expect(markup).not.toContain('type="datetime-local"');
  });
});
