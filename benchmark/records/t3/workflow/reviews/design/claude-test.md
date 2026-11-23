# Review

- Reviewer: claude-test
- Provider: claude
- Model: sonnet
- Role: test
- Snapshot: 9aef64931c89

---

## Finding
- Severity: medium
- File: plan.md#Test Strategy
- Line: n/a
- Category: tests
- Problem: Every `invalid_time` case varies only `startAt`: omitted, `5`, no offset, and 10:05. No case makes only `endAt` invalid or off the 15-minute boundary.
- Impact: A refactor that drops `!endAt` or `isQuarterHour(endAt)` from the checks at `src/routes/reservations.ts:68,71` would pass every listed test.
- Evidence: Plan: "`startAt` omitted, `startAt: 5` and `startAt: '2026-12-02T10:00:00'`"; "`startAt` at 10:05". The code has `!startAt || !endAt` (`:68`) and `!isQuarterHour(startAt) || !isQuarterHour(endAt)` (`:71`).
- Fix: Add HTTP cases with a valid `startAt` and `endAt` omitted, `endAt` without an offset, and `endAt` at 11:05. Each must give the exact `invalid_time` message. Add one case with seconds on a quarter-hour minute, `10:00:30`.

## Finding
- Severity: medium
- File: plan.md#Test Strategy
- Line: n/a
- Category: tests
- Problem: The list test covers started-but-not-ended and ended rows, but not a row whose `end_at` equals `now`. That is the `end_at > ?` boundary, and neither the HTTP nor the service list test pins it.
- Impact: Changing the comparison to `>=` in `findUpcomingForUser` would go unnoticed. A reservation that ends exactly now would start to appear in the list.
- Evidence: Plan: "a seeded started-but-not-ended row included and a seeded ended row excluded". The SQL is `end_at > ?` (`src/routes/reservations.ts:28`).
- Fix: Seed a row with `end_at = 2026-12-01T00:00:00.000Z` (== NOW) and assert it is excluded. Seed one with `end_at` one minute later and assert it is included. Do this at both HTTP and service level.

## Finding
- Severity: low
- File: plan.md#Test Strategy
- Line: n/a
- Category: tests
- Problem: The title length boundary is tested only with unpadded strings. The code trims first and then measures, and no case separates trimmed length from raw length.
- Impact: A refactor that checks `body.title.length` before trimming would pass. The `'  Weekly sync  '` case is far below 100, so it does not catch this.
- Evidence: Code: `body.title.trim()` then `title.length > MAX_TITLE_LENGTH` (`src/routes/reservations.ts:61-62`). Plan: only `'a'.repeat(100)` and `'a'.repeat(101)`.
- Fix: Add the case `'  ' + 'a'.repeat(100) + '  '`, which must give 201 with the stored title being the 100 characters. Add `' ' + 'a'.repeat(101)`, which must give 400.

## Finding
- Severity: low
- File: plan.md#Test Strategy
- Line: n/a
- Category: tests
- Problem: `createReservation reports each rule` is specified only as a table "using the rejecting inputs of the HTTP cases above". It names no rows and no expected values. Decision 14 also says the service tests keep one case per rule, which this entry contradicts.
- Impact: The implementer can write a table that omits rules or asserts only the code. `cancelReservation`'s 404 for a missing id also has no service test; only `getReservation` has one.
- Evidence: Plan: "a table of status, code and message for every rule"; the service list has `getReservation throws 404 when missing` but no `cancelReservation` 404.
- Fix: List the table rows by rule: invalid_room_id, invalid_title, the three invalid_time messages, too_long and in_the_past. Each row gets its literal status, code and message. Add `cancelReservation throws 404 reservation_not_found` for a missing id.

## Finding
- Severity: low
- File: plan.md#Test Strategy
- Line: n/a
- Category: tests
- Problem: `treats id forms as before` runs DELETE `1e0` (204) against the same reservation 1 that the other cases read. The plan does not fix the order, so the cases depend on each other. It also lets the expected literals be rewritten to whatever the code returns.
- Impact: If DELETE `1e0` runs before the others, later GET and DELETE cases see a missing row. The 404 results then pass for the wrong reason. The test can no longer tell NaN, `1.5` and `-1` from an id that simply no longer exists.
- Evidence: Plan: "with alice's reservation 1 present, each case is asserted as a literal"; "DELETE `1e0` as alice is expected to give 204".
- Fix: Run `1e0` in a separate `it`, or run it last, with a fresh `setup()` for each id form. For the 404 forms, also assert the reservation still exists afterwards (GET 1 gives 200).
