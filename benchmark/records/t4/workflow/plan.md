## Findings

- **F1: addressed.** `cancels a whole series` now sets up a second series and a one-off for the same user, plus another user's reservation, and asserts all of them survive the delete.
- **F2: addressed.**
  - Added `allows touching and other-room reservations`, expecting 201.
  - The conflict position is now pinned per test: first week in `creates nothing when one week conflicts`, middle weeks in `lists every conflicting week in date order`, and the last week in the existing test.
  - The conflicting reservations in these tests belong to another user.
- **F3: addressed by replacing the mechanism.** The `/^\d+$/` pattern is removed. The param must now be the canonical decimal form of a positive safe integer (`String(Number(param)) === param`); anything else is 404 before any lookup. This one check rejects `01`, `0`, `1e0`, `0x1`, signs, spaces and digit strings above `Number.MAX_SAFE_INTEGER`. The 404 test adds `01`, `0` and `9007199254740993`.
- **F5: addressed.** `shows occurrences in the list and in availability` asserts `seriesId` equals the created id on every list item and on `GET /reservations/:id` of an occurrence.

# Plan: weekly recurring reservations

## Goal
- `POST /reservations/recurring` books `count` weekly occurrences atomically and returns `201 { seriesId, reservations }`.
- `DELETE /reservations/series/:seriesId` cancels the occurrences of a series that have not started.
- Occurrences are ordinary reservations in the list, in availability, and for `PATCH`/`DELETE /reservations/:id`.
- Every reservation response gains `seriesId` (`null` for a one-off).

## Current Behavior
- Only single reservations exist; the routes are `GET /`, `GET /:id`, `POST /`, `PATCH /:id`, `DELETE /:id` (`src/routes/reservations.ts:26-181`).
- POST validation is inline and duplicated in PATCH (`src/routes/reservations.ts:43-84`, `:110-155`).
- `toResponse` has no series field (`src/routes/reservations.ts:11-20`).
- The schema has no series concept and is `CREATE TABLE IF NOT EXISTS` only (`src/db.ts:9-25`).
- Errors carry only `code` and `message` (`src/lib/errors.ts:4-13`, `src/app.ts:18`), so there is no way to return `conflicts`.
- Availability treats a day as 09:00–09:00 JST (`src/lib/time.ts:26`) and lists only reservations that start inside the range (`src/repositories/reservations.ts:18`).

## Investigation
- `/recurring` (POST) and `/series/:seriesId` (two segments) do not actually collide with `/:id`, which has no POST and matches one segment. They will still be registered before the `/:id` routes for safety.
- A later occurrence is the first shifted by a multiple of 7 days, so the 15-minute, end-after-start, 8-hour and future rules hold for all once they hold for the first. Only the overlap check is needed per occurrence.
- Occurrences cannot overlap each other (at most 8 h long, 7 days apart).
- Stored times are all `toISOString()` UTC (`src/routes/reservations.ts:90`), so string comparison against `now().toISOString()` is valid for "not started".
- `PATCH` updates only `room_id, title, start_at, end_at` (`src/routes/reservations.ts:157`), so `series_id` survives a PATCH with no change.
- POST's `INSERT` names its columns (`src/routes/reservations.ts:88`), so a nullable `series_id` needs no change there.
- `rooms.ts` already clips rows to the day and handles a slot starting before the cursor (`src/routes/rooms.ts:34-47`); only the range and the query are wrong.
- `findForRoomBetween` has a single caller (`src/routes/rooms.ts:31`).
- The server opens a file database by default (`src/index.ts:5`), so an old file without the new column is a real case.
- `setup()` fixes the clock at NOW with no override (`tests/helpers.ts:10`); the "already started" tests need a later clock on the same database.
- `Number(param)` as used for reservation ids (`src/routes/reservations.ts:34`) accepts `"1e0"`, `"0x1"`, `"01"`, `" 1"` and `"+1"`, so several URLs would reach one series.

## Root Cause
- The series feature is new; nothing is broken there.
- Availability bug: `dayRange` builds midnight with `Z` instead of `+09:00` (`src/lib/time.ts:26`), and the query filters on `start_at >= from` instead of overlap (`src/repositories/reservations.ts:18`).

## Proposed Change

**Schema (`src/db.ts`)**
- New table `reservation_series (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, created_at TEXT NOT NULL)`, created before `reservations`.
- `reservations` gains `series_id INTEGER REFERENCES reservation_series(id)`, nullable.
- After the `CREATE` statements, `openDb` runs `PRAGMA table_info(reservations)` and, if `series_id` is missing, `ALTER TABLE reservations ADD COLUMN series_id INTEGER REFERENCES reservation_series(id)`.
- Then `CREATE INDEX IF NOT EXISTS idx_reservations_series ON reservations (series_id)`.

**Errors (`src/lib/errors.ts`, `src/app.ts`)**
- `HttpError` takes an optional fourth argument `details?: Record<string, unknown>`.
- `onError` returns `{ error: { ...err.details, code: err.code, message: err.message } }`. `details` is spread first, so it can never overwrite `code` or `message`. Existing errors are unchanged.

**Routes (`src/routes/reservations.ts`)**
- Extract `readJsonObject(c)` and `validateNew(body)` from POST: same checks, same order, same codes. `validateNew` returns `{ roomId, title, startAt, endAt }`. POST and the new route use them; PATCH is not touched.
- `toResponse` adds `seriesId: row.series_id`.
- `POST /recurring`, registered before `/:id`:
  1. `readJsonObject`, then `validateNew` on the first occurrence.
  2. `count` must be a `number`, an integer, and 2–26; otherwise `400 invalid_count`.
  3. Build occurrence `i` as start/end plus `i * 7 * DAY_MS`.
  4. `db.exec('BEGIN IMMEDIATE')`, with `ROLLBACK` and rethrow in `catch`.
  5. Run the existing overlap query per occurrence (same room, `start_at < end AND end_at > start`, strict on both sides). If any conflict, throw `409 conflict` with `{ conflicts: [formatLocal(start), ...] }` in date order.
  6. Otherwise insert the series row, insert `count` reservations with `series_id`, and `COMMIT`.
  7. Return `201 { seriesId, reservations }` from `SELECT ... WHERE series_id = ? ORDER BY start_at`.
- `DELETE /series/:seriesId`, registered before `/:id`:
  1. Let `id = Number(param)`. Unless `Number.isSafeInteger(id) && id > 0 && String(id) === param`, answer `404 series_not_found` without any lookup. A missing series row gives the same 404.
  2. `series.user_id` different from the caller gives `403 forbidden`.
  3. `DELETE FROM reservations WHERE series_id = ? AND start_at > ?` with `now().toISOString()`. An occurrence starting exactly at now counts as started and is kept, as in the single delete (`src/routes/reservations.ts:176`).
  4. Return `204` always. The series row is kept, so a repeat call is still `204`.

**Availability (`src/lib/time.ts`, `src/repositories/reservations.ts`)**
- `dayRange` uses `${date}T00:00:00+09:00` via `OFFSET_LABEL`.
- `findForRoomBetween` selects `start_at < to AND end_at > from` (strict on both sides); its doc comment becomes "overlap".
- `rooms.ts` is unchanged.

## Decisions
| # | Decision | By | Why |
| --- | --- | --- | --- |
| Q1 | All-or-nothing. Any overlap gives `409 conflict`, nothing is created, and `error.conflicts` lists the conflicting occurrences' start times (`+09:00`, date order). | User | Fixed. |
| Q2 | Series delete removes only occurrences not yet started and always returns `204`. Unknown series is `404 series_not_found`; not the creator is `403 forbidden`. | User | Fixed. |
| Q3 | `count` is an integer 2–26; otherwise `400 invalid_count`. | User | Fixed. |
| Q4 | Occurrences can be changed or cancelled singly through the existing routes. All reservation responses carry `seriesId` (`null` for a one-off), and PATCH keeps it. | User | Fixed. |
| Q5 | Option A: `openDb` adds `series_id` when it is missing; existing rows become one-offs. | Architect | The default is a file database (`src/index.ts:5`). Without this, an old file makes every series insert and every `toResponse` wrong or a 500. It is a few lines and safe on fresh files. |
| Q6 | Option A: day is 00:00–24:00 `+09:00`, and reservations overlapping the day are included. | Architect | The goal requires occurrences to appear in availability. An 08:00 weekly meeting is currently listed under the wrong date, and one crossing midnight is missing from its second day. The fix is two lines and matches the README. |
| D7 | Series id is an integer (`AUTOINCREMENT`). | Architect | Same form as reservation ids. `AUTOINCREMENT` never reuses an id, and the 403 check enforces ownership, so a UUID's unguessability buys nothing. |
| D8 | A `reservation_series` table holds the owner; ownership is not derived from the rows. | Architect | Q2 needs `204` and `403` to keep working after every occurrence was cancelled singly or has passed. Without the table that series would turn into `404`. |
| D9 | The series row is never deleted. | Architect | Past occurrences still reference it, and it keeps the delete idempotent. |
| D10 | `conflicts` travels through an optional `details` on `HttpError`, spread before `code` and `message`. | Architect | Smallest change that keeps the single `onError` path, and `details` cannot overwrite the real error fields. |
| D11 | Shared validation covers POST and the new route only; PATCH stays as is. | Architect | PATCH merges with the stored row, so folding it in would be an unrelated refactor. |
| D12 | Availability `busy` items do not gain `seriesId`. | Architect | Q4 names create, get, list and change only. |
| D13 | `count` is validated after the shared field checks and before the conflict check. | Architect | Keeps POST's error order for the shared fields. |
| D14 | The series id param must be the canonical decimal form of a positive safe integer (`String(Number(param)) === param`); anything else is `404 series_not_found`. The existing `/:id` routes keep `Number(param)`. | Architect | Exactly one URL per series, and anything doubtful fails to 404 before a lookup. Changing the existing routes would be out of scope. |

## Files to Modify
- `src/db.ts`
- `src/lib/errors.ts`
- `src/app.ts`
- `src/lib/time.ts`
- `src/repositories/reservations.ts`
- `src/routes/reservations.ts`
- `tests/helpers.ts`
- `tests/reservations.test.ts`
- `tests/rooms.test.ts`
- `tests/recurring.test.ts` (new)
- `tests/db.test.ts` (new)
- `README.md`

## Data/API Impact
- New table `reservation_series`; new nullable column `reservations.series_id`; new index `idx_reservations_series`.
- New endpoints `POST /reservations/recurring` and `DELETE /reservations/series/:seriesId`.
- New error codes `invalid_count` (400) and `series_not_found` (404).
- `409 conflict` from the recurring route carries `error.conflicts`.
- All reservation responses gain `seriesId` (number or `null`).
- Availability for a date now covers 00:00–24:00 JST and includes reservations that overlap the day.

## Compatibility
- `seriesId` is an additive field; existing clients that ignore unknown fields are unaffected.
- Existing error bodies are byte-identical.
- Existing database files are upgraded in place on startup; old rows read as `seriesId: null`.
- Availability output changes for clients that relied on the 09:00–09:00 window. This is the documented behaviour (`README.md:50`).

## Test Strategy
The fixed clock is NOW = 2026-12-01 09:00 JST. Tests that need a later clock pass a mutable clock to `setup(now)` and advance it after creating the series.

`tests/recurring.test.ts`
- `creates weekly occurrences`: `count: 4` from 2026-12-17 10:00–11:00 gives 201 and one shared `seriesId`. `reservations` equals, in order, 12-17, 12-24, 12-31 and 2027-01-07, each with exact `startAt` `…T10:00:00+09:00`, `endAt` `…T11:00:00+09:00`, the sent `roomId`, `title` and `owner`.
- `creates nothing when one week conflicts`: another user's reservation overlaps the first week; 409 `conflict`, `conflicts` equals exactly that first start in `+09:00`, and the creator's list is empty afterwards.
- `creates nothing when only the last week conflicts`: after the 409, the row counts of `reservations` and `reservation_series` read from `db` equal those before the request. A following valid recurring POST returns 201.
- `lists every conflicting week in date order`: with `count: 4`, another user's reservations overlap weeks 2 and 3; `conflicts` equals exactly those two starts in ascending order.
- `allows touching and other-room reservations`: another user holds one reservation ending exactly at an occurrence's start, one starting exactly at an occurrence's end, and one in the same slot in a different room; the recurring POST returns 201 with all `count` occurrences.
- `rejects a count outside 2 to 26`: 1, 27, 2.5, `"3"` and missing each give 400 `invalid_count`.
- `applies the single-reservation rules`: unknown room 404 `room_not_found`, empty title `invalid_title`, 10:07 start `invalid_time`, 9 hours `too_long`, past start `in_the_past`.
- `checks the shared fields before count`: an empty title with `count: 1` gives `invalid_title`; a past start with `count: 1` gives `in_the_past`; a past start with no `count` gives `in_the_past`.
- `requires a user`: `POST /reservations/recurring` and `DELETE /reservations/series/1` without a user both give 401.
- `shows occurrences in the list and in availability`: `GET /reservations` returns all of them, each with `seriesId` equal to the created id; `GET /reservations/:id` of an occurrence has the same `seriesId`; availability on the third week's date shows it busy.
- `shows an early-morning occurrence on its own day`: an 08:00 series appears in availability for its own date and not the previous one.
- `cancels a whole series`: the creator also has a second series and a one-off, and another user has a reservation. `DELETE /reservations/series/<id>` gives 204 (not `reservation_not_found`) and its occurrences are 404. The second series' occurrences, the one-off and the other user's reservation all still resolve with 200.
- `keeps an occurrence that starts exactly now`: three weekly occurrences, clock set to occurrence 2's start; delete gives 204, occurrences 1 (ended) and 2 still resolve with 200, and occurrence 3 is 404.
- `keeps an occurrence that is in progress`: clock set to the middle of occurrence 1; delete gives 204, occurrence 1 still resolves, and occurrences 2 and 3 are 404.
- `returns 204 when nothing is left to cancel`: a second delete, and a delete with the clock after the last occurrence, both return 204.
- `returns 404 for an unknown series`: with series 1 existing and owned by the caller, ids `999`, `abc`, `1e0`, `0x1`, `01`, `0` and `9007199254740993` give `series_not_found`, and the occurrences of series 1 remain.
- `does not let someone else cancel a series`: 403 `forbidden` and the occurrences remain.
- `still answers 204 or 403 after every occurrence was cancelled singly`: the owner gets 204 and another user gets 403.
- `lets one occurrence be changed and keeps it in the series`: PATCH moves occurrence 2 to another day and time and returns 200 with the same `seriesId`; the others are unchanged. The series delete then returns 204 and `GET` of the moved occurrence is 404.
- `lets one occurrence be cancelled on its own`: `DELETE /reservations/:id` returns 204 and the other occurrences remain.

`tests/reservations.test.ts`
- `returns seriesId null for a one-off reservation`: POST, `GET /:id`, the list and PATCH all have `seriesId: null`.

`tests/rooms.test.ts`
- `covers the day from 00:00 to 24:00 Japan time`: on an empty day, `free` is one interval from `T00:00:00+09:00` to the next day's `T00:00:00+09:00`.
- `shows a reservation before 09:00 on its own day`: an 08:00 reservation is busy on its date and absent from the previous date.
- `shows a reservation that crosses midnight on both days`: 22:00–02:00 is busy on day 1 cut to 24:00 and on day 2 cut from 00:00.
- `leaves out a reservation that only touches the day`: with 22:00–00:00 ending at the start of day D and 00:00–01:00 starting at the end of day D, `busy` for D is empty and `free` is the single whole-day interval.

`tests/db.test.ts`
- `adds series_id to an existing database file`: a temp file with the old schema, the rooms and one future reservation. After `openDb(path)`, `GET /reservations/:id` returns the full original body plus `seriesId: null`, `sqlite_master` contains `idx_reservations_series`, and a recurring POST returns 201.
- `opens the same file twice`: a second `openDb(path)` on the upgraded file does not throw, and the reservation and the series occurrences still read back unchanged.

## Risks
- `ALTER TABLE ... ADD COLUMN ... REFERENCES` with `foreign_keys = ON` is allowed only because the default is NULL; do not add `NOT NULL` or a default.
- A thrown error between `BEGIN` and `COMMIT` must reach `ROLLBACK`, or the shared connection stays in a transaction and every later write fails. `creates nothing when only the last week conflicts` covers this with its row counts and the following 201.
- The refactor of POST into `validateNew` must keep the check order and codes; the existing POST tests and `checks the shared fields before count` guard it.
- The availability change is visible to existing clients (see Compatibility).
- The `tests/db.test.ts` temp file must be closed and removed, or Windows keeps it locked.

## Units
```yaml
units:
  - name: availability-day
    kind: fix
    files:
      - src/lib/time.ts
      - src/repositories/reservations.ts
      - tests/rooms.test.ts
    depends_on: []
  - name: series-api
    kind: feature
    files:
      - src/db.ts
      - src/lib/errors.ts
      - src/app.ts
      - src/repositories/reservations.ts
      - src/routes/reservations.ts
      - tests/helpers.ts
      - tests/reservations.test.ts
      - tests/recurring.test.ts
      - tests/db.test.ts
    depends_on: [availability-day]
  - name: docs
    kind: docs
    files:
      - README.md
    depends_on: [availability-day, series-api]
```

## Implementation Steps

### Unit: availability-day
1. `src/lib/time.ts` `dayRange`: build `from` with `OFFSET_LABEL` instead of `Z`.
2. `src/repositories/reservations.ts` `findForRoomBetween`: change the condition to `start_at < ? AND end_at > ?` bound as `(to, from)`, and update the doc comment.
3. `tests/rooms.test.ts`: add the four availability tests.
4. Run `npm test` and `npm run typecheck`.

### Unit: series-api
1. `src/db.ts` `openDb`: add `reservation_series`, add `series_id` to the `reservations` create, add the `PRAGMA table_info` check with `ALTER TABLE`, then the `idx_reservations_series` index.
2. `src/repositories/reservations.ts` `ReservationRow`: add `series_id: number | null`.
3. `src/lib/errors.ts` `HttpError`: add the optional `details` argument and field.
4. `src/app.ts` `onError`: build `error` as `{ ...err.details, code, message }`.
5. `src/routes/reservations.ts`: extract `readJsonObject` and `validateNew` from the `POST /` handler and call them there; add `seriesId` to `toResponse`.
6. `src/routes/reservations.ts` `reservationRoutes`: add `POST /recurring` and `DELETE /series/:seriesId` above `GET /:id`, importing `DAY_MS` from `src/lib/time.ts`. The DELETE handler applies the canonical-id check (`Number.isSafeInteger(id) && id > 0 && String(id) === param`) before the lookup.
7. `tests/helpers.ts` `setup`: accept an optional `now: () => Date = () => NOW`.
8. Add `tests/recurring.test.ts` and `tests/db.test.ts`; add the `seriesId: null` test to `tests/reservations.test.ts`.
9. Run `npm test` and `npm run typecheck`.

### Unit: docs
1. `README.md` API table: add the two new rows.
2. `README.md` error line: note that an error may carry extra fields, such as `conflicts`.
3. `README.md` new section "Recurring reservations": body shape, `count` 2–26 (`invalid_count`), weekly +7 days, all-or-nothing with the `conflicts` example, the 201 shape, series cancel rules (`series_not_found`, `forbidden`, always 204, started occurrences kept), and single-occurrence PATCH/DELETE.
4. `README.md` reservation rules: state that every reservation response has `seriesId` (`null` for a one-off).
5. `README.md` Availability: state that a reservation crossing midnight appears on both days.
6. `README.md` Run: note that an existing database file is upgraded on startup.

## Added in this revision
- **Removed:** the `/^\d+$/` pattern on the series id param — answers F3. It still let `01`, `0` and oversized digit strings through to the lookup.
- **Added:** the canonical-id check `Number.isSafeInteger(id) && id > 0 && String(id) === param` in its place (D14) — answers F3. A smaller change was not enough: the suggested `/^[1-9]\d*$/` fixes the zero padding but needs a second rule for digit strings above `Number.MAX_SAFE_INTEGER`, while the round-trip check covers both.