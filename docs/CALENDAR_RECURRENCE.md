# Calendar and Recurrence

All stored instants are UTC ISO timestamps. User-local input is converted with IANA timezone data through `Intl`; nonexistent wall times during a daylight-saving jump are rejected. The Mini App's native Gregorian date input is converted using the profile timezone. Jalali month arithmetic and date conversion use `date-fns-jalali`; no calendar offset formulas are maintained in project code.

The calendar API accepts `GET /api/calendar?start=YYYY-MM-DD&end=YYYY-MM-DD` and returns user-owned tasks with starts/deadlines in the requested date range. The Mini App displays a navigable month grid in the selected calendar and highlights scheduled items.

Recurrence definitions live in `task_series`. Completing an occurrence does not overwrite it; one-minute scheduled processing creates subsequent task records with unique `(series_id, occurrence_on)` identity. Catch-up is bounded to 30 occurrences per series per run. Daily, weekly (optional weekday array), monthly, and custom weekday-interval schedules are supported. Skipped dates are created as their own incomplete occurrence records, preserving history. Deleting a series deactivates future generation; existing occurrences remain.

Monthly recurrence uses date-fns month arithmetic, which clamps end-of-month dates (for example January 31 to February 28). Summary/digest sending is not yet attached to the scheduler.
