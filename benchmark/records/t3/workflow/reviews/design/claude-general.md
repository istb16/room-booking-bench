# Review

- Reviewer: claude-general
- Provider: claude
- Model: opus
- Role: general
- Snapshot: 9aef64931c89

---

## Finding
- Severity: medium
- File: plan.md#Added in this revision
- Line: n/a
- Category: tests
- Problem: The new `seedReservation(db, row)` helper does not say which columns it fills or what format the times take. Every time comparison in the SQL compares strings, and the plan writes seeded times in shorthand like `2026-11-30T01:00Z`.
- Impact: If a row is seeded with a non-canonical string, the comparisons go wrong. For example, `'2026-12-01T00:00Z'` sorts after `'2026-12-01T00:00:00.000Z'`, so `end_at > now` holds when the end equals now. List and DELETE tests could then pin the wrong behaviour. Leaving out `created_at` or using an unknown `room_id` makes the insert throw.
- Evidence: `src/repositories/reservations.ts:8-12` says start/end are in UTC `toISOString()` form. `src/db.ts:8,17,22` sets `foreign_keys = ON`, the `room_id` reference and `created_at NOT NULL`. The plan's seeded rows read "`2026-11-30T01:00Z`–`02:00Z`".
- Fix: Define the helper to take `Date`s and write `start_at`, `end_at` and `created_at` via `toISOString()`, with `room_id` set to a seeded room (1–3). Use only this helper to seed.

## Finding
- Severity: low
- File: plan.md#Test Strategy
- Line: n/a
- Category: tests
- Problem: The list test checks a started-but-not-ended row and an ended row. It never checks the strict boundary where `end_at` equals now, which `end_at > ?` depends on.
- Impact: A refactor that changes `>` to `>=` in `findUpcomingForUser` would still pass both the HTTP and service tests.
- Evidence: `src/routes/reservations.ts:28` has `end_at > ?` with `now().toISOString()`. The plan's case reads "a seeded started-but-not-ended row included and a seeded ended row excluded".
- Fix: Add a seeded row with `end_at` equal to `NOW.toISOString()` (`2026-12-01T00:00:00.000Z`) and assert that the list leaves it out.

## Finding
- Severity: low
- File: plan.md#Implementation Steps
- Line: n/a
- Category: tests
- Problem: The malformed-JSON case calls `app.request` directly, outside the `call` helper, and does not say to send `X-User-Id`. `requireUser` runs before the route.
- Impact: Without the header the request gets 401 `unauthorized` instead of 400 `invalid_json`. Step 2 would then fail, or someone might "correct" the expected literal to 401.
- Evidence: `src/app.ts:24` has `app.use('*', requireUser)`. `src/auth.ts:12` throws a 401 when the header is missing. The plan says "Use `app.request` directly for the malformed-JSON case."
- Fix: State that the raw request sends `X-User-Id: alice` and `Content-Type: application/json` with the body `{`.

## Finding
- Severity: low
- File: plan.md#Decisions
- Line: n/a
- Category: completeness
- Problem: Decision 7, putting the `rooms`-table lookup in the reservations repository as `roomExists`, is credited to the user. The request only says "All SQL for reservations goes to `src/repositories/reservations.ts`". A lookup on the `rooms` table is the planner's own reading.
- Impact: Decisions marked "User" are treated as fixed. That would block a later reviewer from challenging where a rooms query belongs.
- Evidence: `src/routes/reservations.ts:57` has `SELECT id FROM rooms WHERE id = ?`. Decision 7 is marked "User (orchestrator's reading of the request)".
- Fix: Change "By" to "Me". Give the reason as keeping `rooms.ts` untouched and avoiding a new rooms repository.
