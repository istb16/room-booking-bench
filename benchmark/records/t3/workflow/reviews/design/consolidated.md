# Consolidated review

- Generated: 2026-11-22T14:02:02Z
- Iteration: 2
- Snapshot: 9aef64931c89
- Reviewers: 3 ok / 3 total
- Coverage: round complete, change complete
- Findings: 10 (0 duplicate report(s) merged)

## Reviewers

- ok [general] claude-general / claude / opus -- 4 finding(s)
- ok [security] claude-security / claude / sonnet -- 1 finding(s)
- ok [test] claude-test / claude / sonnet -- 5 finding(s)

## Possible duplicates (confirm during triage)

Different reviewers quoting the same code. Auto-merge stays conservative on
purpose -- collapsing two distinct bugs hides one -- so these are suggestions.
Mark a confirmed one with `review triage <id> --status duplicate`.

- F3 ~ F6  (`plan.md#Test Strategy`, shared: `src/routes/reservations.ts:28`, `end_at`, `reservations.ts`)
- F3 ~ F7  (`plan.md#Test Strategy`, shared: `reservations.ts`)
- F6 ~ F7  (`plan.md#Test Strategy`, shared: `reservations.ts`)
- F6 ~ F8  (`plan.md#Test Strategy`, shared: `reservations.ts`)
- F7 ~ F8  (`plan.md#Test Strategy`, shared: `reservations.ts`)

## Findings

### F1 [MEDIUM] tests

- Location: `plan.md#Added in this revision`:n/a
- Reported by: claude-general
- Possible duplicate of: none
- Triage: accepted (SQL compares ISO strings; seeding helper must write toISOString() values from Dates.)
- Problem: The new `seedReservation(db, row)` helper does not say which columns it fills or what format the times take. Every time comparison in the SQL compares strings, and the plan writes seeded times in shorthand like `2026-11-30T01:00Z`.
- Impact: If a row is seeded with a non-canonical string, the comparisons go wrong. For example, `'2026-12-01T00:00Z'` sorts after `'2026-12-01T00:00:00.000Z'`, so `end_at > now` holds when the end equals now. List and DELETE tests could then pin the wrong behaviour. Leaving out `created_at` or using an unknown `room_id` makes the insert throw.
- Evidence: `src/repositories/reservations.ts:8-12` says start/end are in UTC `toISOString()` form. `src/db.ts:8,17,22` sets `foreign_keys = ON`, the `room_id` reference and `created_at NOT NULL`. The plan's seeded rows read "`2026-11-30T01:00Z`–`02:00Z`".
- Recommended fix: Define the helper to take `Date`s and write `start_at`, `end_at` and `created_at` via `toISOString()`, with `room_id` set to a seeded room (1–3). Use only this helper to seed.

### F2 [MEDIUM] tests

- Location: `plan.md#Test Strategy`:n/a
- Reported by: claude-test
- Possible duplicate of: none
- Triage: accepted (endAt-only invalid cases are unpinned; add a few.)
- Problem: Every `invalid_time` case varies only `startAt`: omitted, `5`, no offset, and 10:05. No case makes only `endAt` invalid or off the 15-minute boundary.
- Impact: A refactor that drops `!endAt` or `isQuarterHour(endAt)` from the checks at `src/routes/reservations.ts:68,71` would pass every listed test.
- Evidence: Plan: "`startAt` omitted, `startAt: 5` and `startAt: '2026-12-02T10:00:00'`"; "`startAt` at 10:05". The code has `!startAt || !endAt` (`:68`) and `!isQuarterHour(startAt) || !isQuarterHour(endAt)` (`:71`).
- Recommended fix: Add HTTP cases with a valid `startAt` and `endAt` omitted, `endAt` without an offset, and `endAt` at 11:05. Each must give the exact `invalid_time` message. Add one case with seconds on a quarter-hour minute, `10:00:30`.

### F3 [MEDIUM] tests

- Location: `plan.md#Test Strategy`:n/a
- Reported by: claude-test
- Possible duplicate of: F6, F7
- Triage: accepted (end_at == now list boundary missing (also requested in round 1 F3).)
- Problem: The list test covers started-but-not-ended and ended rows, but not a row whose `end_at` equals `now`. That is the `end_at > ?` boundary, and neither the HTTP nor the service list test pins it.
- Impact: Changing the comparison to `>=` in `findUpcomingForUser` would go unnoticed. A reservation that ends exactly now would start to appear in the list.
- Evidence: Plan: "a seeded started-but-not-ended row included and a seeded ended row excluded". The SQL is `end_at > ?` (`src/routes/reservations.ts:28`).
- Recommended fix: Seed a row with `end_at = 2026-12-01T00:00:00.000Z` (== NOW) and assert it is excluded. Seed one with `end_at` one minute later and assert it is included. Do this at both HTTP and service level.

### F4 [LOW] completeness

- Location: `plan.md#Decisions`:n/a
- Reported by: claude-general
- Possible duplicate of: none
- Triage: rejected (The owner's original request (Japanese) says SQL is collected in src/repositories/reservations.ts, with no carve-out; crediting the user is correct.)
- Problem: Decision 7, putting the `rooms`-table lookup in the reservations repository as `roomExists`, is credited to the user. The request only says "All SQL for reservations goes to `src/repositories/reservations.ts`". A lookup on the `rooms` table is the planner's own reading.
- Impact: Decisions marked "User" are treated as fixed. That would block a later reviewer from challenging where a rooms query belongs.
- Evidence: `src/routes/reservations.ts:57` has `SELECT id FROM rooms WHERE id = ?`. Decision 7 is marked "User (orchestrator's reading of the request)".
- Recommended fix: Change "By" to "Me". Give the reason as keeping `rooms.ts` untouched and avoiding a new rooms repository.

### F5 [LOW] tests

- Location: `plan.md#Implementation Steps`:n/a
- Reported by: claude-general
- Possible duplicate of: none
- Triage: accepted (Raw request must send X-User-Id or it would get 401 instead of invalid_json.)
- Problem: The malformed-JSON case calls `app.request` directly, outside the `call` helper, and does not say to send `X-User-Id`. `requireUser` runs before the route.
- Impact: Without the header the request gets 401 `unauthorized` instead of 400 `invalid_json`. Step 2 would then fail, or someone might "correct" the expected literal to 401.
- Evidence: `src/app.ts:24` has `app.use('*', requireUser)`. `src/auth.ts:12` throws a 401 when the header is missing. The plan says "Use `app.request` directly for the malformed-JSON case."
- Recommended fix: State that the raw request sends `X-User-Id: alice` and `Content-Type: application/json` with the body `{`.

### F6 [LOW] tests

- Location: `plan.md#Test Strategy`:n/a
- Reported by: claude-general
- Possible duplicate of: F3, F7, F8
- Triage: duplicate (Same as F3.)
- Problem: The list test checks a started-but-not-ended row and an ended row. It never checks the strict boundary where `end_at` equals now, which `end_at > ?` depends on.
- Impact: A refactor that changes `>` to `>=` in `findUpcomingForUser` would still pass both the HTTP and service tests.
- Evidence: `src/routes/reservations.ts:28` has `end_at > ?` with `now().toISOString()`. The plan's case reads "a seeded started-but-not-ended row included and a seeded ended row excluded".
- Recommended fix: Add a seeded row with `end_at` equal to `NOW.toISOString()` (`2026-12-01T00:00:00.000Z`) and assert that the list leaves it out.

### F7 [LOW] authz

- Location: `plan.md#Test Strategy`:n/a
- Reported by: claude-security
- Possible duplicate of: F3, F6, F8
- Triage: accepted (Only add a Risks note and label the test as characterization; no behaviour change (out of scope).)
- Problem: The plan adds `lets any user read a reservation`, which pins GET `/:id` returning any user's title and owner with no ownership check. `getReservation(db, id)` has no `userId` parameter. The plan never flags this as an existing authorization gap that it keeps on purpose.
- Impact: The gap becomes a documented, tested contract. Fixing it later means changing the service signature and a test that reads as the intended rule. The service also trusts the route to supply `userId`, with no check that it is non-empty.
- Evidence: `src/routes/reservations.ts:33-39` has no owner check. The plan has `getReservation(db, id)` and the test "lets any user read a reservation: 200 with the full body for a non-owner".
- Recommended fix: Add a Risks entry saying the missing owner check on GET `/:id` is deliberately preserved and is a candidate for a separate change. Label the test as characterization of current behaviour, not a requirement. Optionally have `getReservation` take `userId` and ignore it.

### F8 [LOW] tests

- Location: `plan.md#Test Strategy`:n/a
- Reported by: claude-test
- Possible duplicate of: F6, F7
- Triage: accepted (Trim-then-measure order is not pinned.)
- Problem: The title length boundary is tested only with unpadded strings. The code trims first and then measures, and no case separates trimmed length from raw length.
- Impact: A refactor that checks `body.title.length` before trimming would pass. The `'  Weekly sync  '` case is far below 100, so it does not catch this.
- Evidence: Code: `body.title.trim()` then `title.length > MAX_TITLE_LENGTH` (`src/routes/reservations.ts:61-62`). Plan: only `'a'.repeat(100)` and `'a'.repeat(101)`.
- Recommended fix: Add the case `'  ' + 'a'.repeat(100) + '  '`, which must give 201 with the stored title being the 100 characters. Add `' ' + 'a'.repeat(101)`, which must give 400.

### F9 [LOW] tests

- Location: `plan.md#Test Strategy`:n/a
- Reported by: claude-test
- Possible duplicate of: none
- Triage: accepted (Service rule table must list literal rows; add cancel 404.)
- Problem: `createReservation reports each rule` is specified only as a table "using the rejecting inputs of the HTTP cases above". It names no rows and no expected values. Decision 14 also says the service tests keep one case per rule, which this entry contradicts.
- Impact: The implementer can write a table that omits rules or asserts only the code. `cancelReservation`'s 404 for a missing id also has no service test; only `getReservation` has one.
- Evidence: Plan: "a table of status, code and message for every rule"; the service list has `getReservation throws 404 when missing` but no `cancelReservation` 404.
- Recommended fix: List the table rows by rule: invalid_room_id, invalid_title, the three invalid_time messages, too_long and in_the_past. Each row gets its literal status, code and message. Add `cancelReservation throws 404 reservation_not_found` for a missing id.

### F10 [LOW] tests

- Location: `plan.md#Test Strategy`:n/a
- Reported by: claude-test
- Possible duplicate of: none
- Triage: accepted (Accept test isolation (fresh setup per id form). Recording literals from the unchanged code is intended characterization, not a defect.)
- Problem: `treats id forms as before` runs DELETE `1e0` (204) against the same reservation 1 that the other cases read. The plan does not fix the order, so the cases depend on each other. It also lets the expected literals be rewritten to whatever the code returns.
- Impact: If DELETE `1e0` runs before the others, later GET and DELETE cases see a missing row. The 404 results then pass for the wrong reason. The test can no longer tell NaN, `1.5` and `-1` from an id that simply no longer exists.
- Evidence: Plan: "with alice's reservation 1 present, each case is asserted as a literal"; "DELETE `1e0` as alice is expected to give 204".
- Recommended fix: Run `1e0` in a separate `it`, or run it last, with a fresh `setup()` for each id form. For the 404 forms, also assert the reservation still exists afterwards (GET 1 gives 200).
