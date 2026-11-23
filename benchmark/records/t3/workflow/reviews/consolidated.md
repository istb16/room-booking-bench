# Consolidated review

- Generated: 2026-11-22T14:17:51Z
- Iteration: 1
- Snapshot: 097021d44fe6
- Reviewers: 4 ok / 4 total
- Coverage: round complete, change complete
- Findings: 3 (0 duplicate report(s) merged)

## Reviewers

- ok [general] claude-general / claude / opus -- 1 finding(s)
- ok [general] codex-general / codex / gpt-6.1-sol -- 0 finding(s)
- ok [security] claude-security / claude / sonnet -- 0 finding(s)
- ok [test] claude-test / claude / sonnet -- 2 finding(s)

## Findings

### F1 [LOW] tests

- Location: `tests/reservations.http.test.ts`:228-241
- Reported by: claude-general
- Possible duplicate of: none
- Triage: accepted (10:30-11:30 is covered by tests/reservations.test.ts:25, but a booking crossing the existing start (09:30-10:30) is not pinned. Cheap test-only addition.)
- Problem: The test called "rejects every kind of overlap" only covers three cases: the new booking encloses the existing one, sits inside it, or matches it exactly. It never checks a booking that only partly overlaps, crossing either the start or the end of the existing one. The service-level overlap test checks only the enclosing case.
- Impact: Suppose a later edit to `existsOverlapping` replaces the `start_at < ? AND end_at > ?` check with a "contains or contained-by" check. All current tests would still pass, but bookings that partly overlap would be accepted as double-bookings.
- Evidence: `['2026-12-02T09:00:00+09:00', '2026-12-02T12:00:00+09:00'],` / `['2026-12-02T10:15:00+09:00', '2026-12-02T10:45:00+09:00'],` / `['2026-12-02T10:00:00+09:00', '2026-12-02T11:00:00+09:00'],`
- Recommended fix: Add `['2026-12-02T09:30:00+09:00', '2026-12-02T10:30:00+09:00']` and `['2026-12-02T10:30:00+09:00', '2026-12-02T11:30:00+09:00']` to the case list.

### F2 [LOW] tests

- Location: `tests/reservations.http.test.ts`:n/a (test "rejects every kind of overlap")
- Reported by: claude-test
- Possible duplicate of: none
- Triage: duplicate (Same as F1.)
- Problem: The overlap cases are the enclosing, contained and identical ranges. No case starts before the existing reservation and ends inside it, or starts inside it and ends after it.
- Impact: `existsOverlapping` could be changed to check only containment or equality, for example by dropping the `end_at > ?` clause or comparing the wrong bound, and every test would still pass.
- Evidence: The overlap cases are `09:00–12:00`, `10:15–10:45` and `10:00–11:00` against an existing `10:00–11:00`. There is no `09:30–10:30` or `10:30–11:30`.
- Recommended fix: Add the two partial-overlap ranges `09:30–10:30` and `10:30–11:30` to the 409 list. Also add them to the overlap case in the service tests.

### F3 [LOW] tests

- Location: `tests/reservations.service.test.ts`:n/a (describe 'getReservation')
- Reported by: claude-test
- Possible duplicate of: none
- Triage: accepted (Success path is covered at HTTP level only; a direct service test is cheap.)
- Problem: `getReservation` is tested only for the missing-row 404 at service level. The success path, where it returns the row for an existing id, has no direct test.
- Impact: Only the HTTP characterization test covers the success path, so a service regression there would show up only as an HTTP failure.
- Evidence: The only `getReservation` test is "getReservation throws 404 when missing".
- Recommended fix: Add a test that seeds a row and asserts that `getReservation(db, id)` returns it with the expected fields.
