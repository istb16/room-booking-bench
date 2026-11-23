# Review

- Reviewer: claude-general
- Provider: claude
- Model: opus
- Role: general
- Snapshot: 743ada434ebc

---

## Finding
- Severity: low
- File: src/routes/reservations.ts
- Line: 157-170, 236-248
- Category: pre-existing
- Problem: The year-10000 limit was added to `POST /reservations/recurring` only. `POST /reservations` (through `validateNew`) and `PATCH /reservations/:id` still accept an end time past 9999-12-31 Japan time, for example `endAt: "9999-12-31T15:00:00Z"`, which is 10000-01-01T00:00 local. The README says the recurring route follows the `POST /reservations` rules, but now a single reservation is accepted when the same time inside a series is refused.
- Impact: For such a reservation, `formatLocal` returns a malformed time like `"+010000-01-01T00:00+09:00"` in every response (create, get, list, patch, availability).
- Evidence: `formatLocal`: `new Date(date.getTime() + OFFSET_MS).toISOString().slice(0, 19) + OFFSET_LABEL` gives `+010000-01-01T00:00` for year 10000; `validateNew` has no upper bound on `endAt`.
- Fix: Move the `LAST_LOCAL_MS` check into a shared helper and call it from `validateNew` and PATCH (on `endAt`). The recurring route keeps calling it on the last occurrence.
