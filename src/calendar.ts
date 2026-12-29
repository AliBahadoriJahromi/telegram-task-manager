import {
  addDays,
  format as formatGregorian,
  startOfMonth as gregorianStart,
  endOfMonth as gregorianEnd,
  eachDayOfInterval as gregorianDays,
  addMonths as addMonthsGregorian,
} from "date-fns";
import {
  addMonths as addJalaliMonths,
  format as formatJalali,
  startOfMonth as jalaliStart,
  endOfMonth as jalaliEnd,
  eachDayOfInterval as jalaliDays,
} from "date-fns-jalali";
export type CalendarSystem = "jalali" | "gregorian";
export type SupportedTimezone = "Asia/Tehran" | "Europe/Berlin" | "UTC";
export const timezones: SupportedTimezone[] = [
  "Asia/Tehran",
  "Europe/Berlin",
  "UTC",
];
const formatterParts = (value: Date, timezone: SupportedTimezone) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(value);
const partNumber = (parts: Intl.DateTimeFormatPart[], type: string) =>
  Number(parts.find((part) => part.type === type)?.value);
const pad2 = (value: number) => String(value).padStart(2, "0");

/** Return the Gregorian wall-clock value for an instant in a user's timezone. */
export function utcToLocalDateTime(
  value: string | Date,
  timezone: SupportedTimezone,
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error("Invalid date");
  const parts = formatterParts(date, timezone);
  return `${partNumber(parts, "year")}-${pad2(partNumber(parts, "month"))}-${pad2(partNumber(parts, "day"))}T${pad2(partNumber(parts, "hour"))}:${pad2(partNumber(parts, "minute"))}`;
}

/** Make a Date carrier whose local calendar fields match today's date in timezone. */
export function dateAtTimezone(value: Date, timezone: SupportedTimezone): Date {
  const parts = formatterParts(value, timezone);
  return new Date(
    partNumber(parts, "year"),
    partNumber(parts, "month") - 1,
    partNumber(parts, "day"),
    12,
  );
}

/** Gregorian civil date key for an instant in a user's timezone. */
export function dateKeyInTimezone(
  value: string | Date,
  timezone: SupportedTimezone,
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error("Invalid date");
  const parts = formatterParts(date, timezone);
  return `${partNumber(parts, "year")}-${pad2(partNumber(parts, "month"))}-${pad2(partNumber(parts, "day"))}`;
}

/** Civil date key for Date values used as local calendar carriers in the UI. */
export function calendarDateKey(value: Date): string {
  return `${value.getFullYear()}-${pad2(value.getMonth() + 1)}-${pad2(value.getDate())}`;
}

export function formatDate(
  value: string | Date,
  timezone: SupportedTimezone,
  calendar: CalendarSystem,
  pattern = "yyyy-MM-dd HH:mm",
  locale: "fa" | "en" = "en",
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error("Invalid date");
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) => partNumber(parts, type);
  const local = new Date(
    Date.UTC(
      get("year"),
      get("month") - 1,
      get("day"),
      get("hour"),
      get("minute"),
      get("second"),
    ),
  );
  const pad = pad2;
  const year = local.getUTCFullYear(),
    month = local.getUTCMonth() + 1,
    day = local.getUTCDate(),
    hour = local.getUTCHours(),
    minute = local.getUTCMinutes(),
    second = local.getUTCSeconds();
  const formatted =
    calendar === "jalali"
      ? formatJalali(new Date(Date.UTC(year, month - 1, day, 12)), "yyyy-MM-dd")
      : formatGregorian(
          new Date(Date.UTC(year, month - 1, day, 12)),
          "yyyy-MM-dd",
        );
  const [calendarYear, calendarMonth, calendarDay] = formatted.split("-");
  const result = pattern.replace(
    /yyyy|MM|dd|HH|mm|ss/g,
    (token) =>
      ({
        yyyy: calendarYear!,
        MM: calendarMonth!,
        dd: calendarDay!,
        HH: pad(hour),
        mm: pad(minute),
        ss: pad(second),
      })[token]!,
  );
  return locale === "fa"
    ? result.replace(/[0-9]/g, (digit) => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)]!)
    : result;
}
export function localDateTimeToUtc(
  value: string,
  timezone: SupportedTimezone,
): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) throw new Error("Expected YYYY-MM-DDTHH:mm");
  const [, y, m, d, h, min] = match;
  if (+m < 1 || +m > 12 || +d < 1 || +d > 31 || +h > 23 || +min > 59)
    throw new Error("Invalid local date and time");
  const desired = Date.UTC(+y, +m - 1, +d, +h, +min);
  const requestedDate = new Date(desired);
  if (
    requestedDate.getUTCFullYear() !== +y ||
    requestedDate.getUTCMonth() !== +m - 1 ||
    requestedDate.getUTCDate() !== +d
  )
    throw new Error("Invalid local date and time");
  let guess = desired;
  for (let i = 0; i < 4; i++) {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(guess));
    const get = (type: string) =>
      Number(parts.find((p) => p.type === type)?.value);
    const represented = Date.UTC(
      get("year"),
      get("month") - 1,
      get("day"),
      get("hour"),
      get("minute"),
    );
    const delta = desired - represented;
    if (!delta) break;
    guess += delta;
  }
  const candidates: number[] = [];
  for (let offset = -180; offset <= 180; offset += 15) {
    const candidate = guess + offset * 60000;
    const parts = formatterParts(new Date(candidate), timezone);
    if (
      partNumber(parts, "year") === +y &&
      partNumber(parts, "month") === +m &&
      partNumber(parts, "day") === +d &&
      partNumber(parts, "hour") === +h &&
      partNumber(parts, "minute") === +min
    )
      candidates.push(candidate);
  }
  if (!candidates.length)
    throw new Error(
      "This local time does not exist because daylight saving time skips it.",
    );
  // During a fall-back DST overlap, pick the first occurrence of that wall time.
  return new Date(Math.min(...candidates)).toISOString();
}
export function monthGrid(anchor: Date, calendar: CalendarSystem): Date[] {
  const start =
    calendar === "jalali" ? jalaliStart(anchor) : gregorianStart(anchor);
  const end = calendar === "jalali" ? jalaliEnd(anchor) : gregorianEnd(anchor);
  const days =
    calendar === "jalali"
      ? jalaliDays({ start, end })
      : gregorianDays({ start, end });
  const first = days[0]!;
  const weekday =
    calendar === "jalali" ? (first.getDay() + 1) % 7 : first.getDay();
  const last = days[days.length - 1]!;
  const trailing = (7 - ((weekday + days.length) % 7)) % 7;
  return [
    ...Array.from({ length: weekday }, (_, i) => addDays(first, i - weekday)),
    ...days,
    ...Array.from({ length: trailing }, (_, i) => addDays(last, i + 1)),
  ];
}
export function shiftMonth(
  anchor: Date,
  calendar: CalendarSystem,
  direction: number,
): Date {
  return calendar === "jalali"
    ? addJalaliMonths(anchor, direction)
    : addMonthsGregorian(anchor, direction);
}
