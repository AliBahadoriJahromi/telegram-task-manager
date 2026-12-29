import { useState } from "react";
import { format as formatJalali } from "date-fns-jalali";
import {
  calendarDateKey,
  dateAtTimezone,
  monthGrid,
  shiftMonth,
} from "../../src/calendar";
import { t, type Locale } from "../../src/i18n";
import type { CalendarSystem, SupportedTimezone } from "../../src/calendar";

const calendarLocale = (locale: Locale, calendar: CalendarSystem) =>
  locale === "fa"
    ? `fa-IR-u-ca-${calendar === "jalali" ? "persian" : "gregory"}-nu-arabext`
    : `en-US-u-ca-${calendar === "jalali" ? "persian" : "gregory"}-nu-latn`;

const dateCarrier = (value: string) => {
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  return new Date(year!, month! - 1, day!, 12);
};

export function CalendarDateTimeInput({
  name,
  label,
  defaultValue = "",
  locale,
  calendar,
  timezone,
}: {
  name: string;
  label: string;
  defaultValue?: string;
  locale: Locale;
  calendar: CalendarSystem;
  timezone: SupportedTimezone;
}) {
  const [value, setValue] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const initialDate = defaultValue
    ? dateCarrier(defaultValue)
    : dateAtTimezone(new Date(), timezone);
  const [visibleMonth, setVisibleMonth] = useState(initialDate);
  const selectedDate = value ? dateCarrier(value) : null;
  const time = value ? value.slice(11, 16) : "09:00";
  const grid = monthGrid(visibleMonth, calendar);
  const formatCalendarDate = (
    date: Date,
    options: Intl.DateTimeFormatOptions,
  ) =>
    new Intl.DateTimeFormat(calendarLocale(locale, calendar), {
      ...options,
      timeZone: "UTC",
    }).format(
      new Date(
        Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), 12),
      ),
    );
  const monthKey = (date: Date) =>
    calendar === "jalali"
      ? formatJalali(date, "yyyy-MM")
      : `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
  const weekStart = calendar === "jalali" ? 6 : 0;
  const weekdays = Array.from({ length: 7 }, (_, index) => {
    const weekday = (weekStart + index) % 7;
    const date = new Date(Date.UTC(2023, 0, 1 + weekday, 12));
    return new Intl.DateTimeFormat(calendarLocale(locale, calendar), {
      weekday: "short",
      timeZone: "UTC",
    }).format(date);
  });
  const chooseDay = (date: Date) => {
    const day = calendarDateKey(date);
    setValue(`${day}T${time}`);
    setVisibleMonth(date);
    setOpen(false);
  };

  return (
    <div className="calendar-date-time">
      <span className="field-label">{label}</span>
      <input type="hidden" name={name} value={value} />
      <div className="date-time-controls">
        <button
          className="date-picker-trigger"
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((current) => !current)}
        >
          {selectedDate
            ? formatCalendarDate(selectedDate, {
                year: "numeric",
                month: "long",
                day: "numeric",
              })
            : t(locale, "Choose date")}
        </button>
        <input
          aria-label={t(locale, "Time")}
          type="time"
          value={time}
          onChange={(event) => {
            const date = selectedDate ?? dateAtTimezone(new Date(), timezone);
            setValue(`${calendarDateKey(date)}T${event.target.value}`);
          }}
        />
        {value && (
          <button
            className="text-button"
            type="button"
            onClick={() => setValue("")}
          >
            {t(locale, "Clear")}
          </button>
        )}
      </div>
      {open && (
        <div className="date-picker-popover">
          <div className="calendar-controls">
            <button
              type="button"
              aria-label={t(locale, "Previous month")}
              onClick={() =>
                setVisibleMonth(shiftMonth(visibleMonth, calendar, -1))
              }
            >
              {locale === "fa" ? "→" : "←"}
            </button>
            <strong>
              {formatCalendarDate(visibleMonth, {
                month: "long",
                year: "numeric",
              })}
            </strong>
            <button
              type="button"
              aria-label={t(locale, "Next month")}
              onClick={() =>
                setVisibleMonth(shiftMonth(visibleMonth, calendar, 1))
              }
            >
              {locale === "fa" ? "←" : "→"}
            </button>
          </div>
          <div className="date-picker-grid">
            {weekdays.map((weekday, index) => (
              <span className="date-picker-weekday" key={`${weekday}-${index}`}>
                {weekday}
              </span>
            ))}
            {grid.map((day) => {
              const isSelected =
                selectedDate &&
                calendarDateKey(selectedDate) === calendarDateKey(day);
              return (
                <button
                  className={`calendar-day ${monthKey(day) !== monthKey(visibleMonth) ? "outside" : ""} ${isSelected ? "selected" : ""}`}
                  key={calendarDateKey(day)}
                  type="button"
                  aria-pressed={Boolean(isSelected)}
                  onClick={() => chooseDay(day)}
                >
                  {formatCalendarDate(day, { day: "numeric" })}
                </button>
              );
            })}
          </div>
          <button
            className="text-button date-picker-today"
            type="button"
            onClick={() => chooseDay(dateAtTimezone(new Date(), timezone))}
          >
            {t(locale, "Today")}
          </button>
        </div>
      )}
    </div>
  );
}
