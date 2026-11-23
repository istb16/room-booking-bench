# Review

- Reviewer: claude-test
- Provider: claude
- Model: sonnet
- Role: test
- Snapshot: 097021d44fe6

---

## Finding
- Severity: low
- File: tests/reservations.http.test.ts
- Line: n/a (test "rejects every kind of overlap")
- Category: tests
- Problem: The overlap cases are the enclosing, contained and identical ranges. No case starts before the existing reservation and ends inside it, or starts inside it and ends after it.
- Impact: `existsOverlapping` could be changed to check only containment or equality, for example by dropping the `end_at > ?` clause or comparing the wrong bound, and every test would still pass.
- Evidence: The overlap cases are `09:00–12:00`, `10:15–10:45` and `10:00–11:00` against an existing `10:00–11:00`. There is no `09:30–10:30` or `10:30–11:30`.
- Fix: Add the two partial-overlap ranges `09:30–10:30` and `10:30–11:30` to the 409 list. Also add them to the overlap case in the service tests.

## Finding
- Severity: low
- File: tests/reservations.service.test.ts
- Line: n/a (describe 'getReservation')
- Category: tests
- Problem: `getReservation` is tested only for the missing-row 404 at service level. The success path, where it returns the row for an existing id, has no direct test.
- Impact: Only the HTTP characterization test covers the success path, so a service regression there would show up only as an HTTP failure.
- Evidence: The only `getReservation` test is "getReservation throws 404 when missing".
- Fix: Add a test that seeds a row and asserts that `getReservation(db, id)` returns it with the expected fields.
