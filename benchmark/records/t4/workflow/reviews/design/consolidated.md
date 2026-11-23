# Consolidated review

- Generated: 2026-11-22T15:07:04Z
- Iteration: 2
- Snapshot: c7eddd2548fa
- Reviewers: 3 ok / 3 total
- Coverage: round complete, change complete
- Findings: 5 (0 duplicate report(s) merged)

## Reviewers

- ok [general] claude-general / claude / sonnet -- 0 finding(s)
- ok [security] claude-security / claude / sonnet -- 0 finding(s)
- ok [test] claude-test / claude / sonnet -- 5 finding(s)

## Findings

### F1 [MEDIUM] tests

- Location: `plan.md#Test Strategy (`cancels a whole series`, `keeps an occurrence…`)`:n/a
- Reported by: claude-test
- Possible duplicate of: none
- Triage: accepted (cheap, valid test gaps for series scoping, touching ends and seriesId on every response)
- Problem: No test checks that series delete is scoped to its own series. Nothing checks that the same user's one-off reservations, a second series, or another user's reservations survive.
- Impact: A handler that drops the `series_id = ?` filter, or deletes by `user_id`, still passes. In `cancels a whole series` the only data is the one series.
- Evidence: `cancels a whole series` asserts "the list is empty". The list is the creator's list only, with a single series.
- Recommended fix: Before deleting, create a second series and a one-off for the same user, plus a reservation for another user. Assert all of them remain after the delete.

### F2 [MEDIUM] tests

- Location: `plan.md#Test Strategy (`creates nothing when one week conflicts`, `lists every conflicting week`)`:n/a
- Reported by: claude-test
- Possible duplicate of: none
- Triage: accepted (cheap, valid test gaps for series scoping, touching ends and seriesId on every response)
- Problem: The overlap boundary is never tested for the recurring route. The plan does not say which week the conflict is in, and no case has an existing reservation touching an occurrence end to start. No case has the same slot in a different room. No case has a reservation by another user, which is the realistic conflict.
- Impact: A `<=`/`>=` slip in the new per-occurrence query, or one that drops `room_id`, gives false 409s or misses real ones without any test failing.
- Evidence: "`conflicts` equals the one clashing start"; the touching and different-room cases appear nowhere in the Test Strategy.
- Recommended fix: Add `allows touching and other-room reservations`, expecting 201 when an existing one ends exactly at an occurrence start and another sits in a different room. Pin the conflict at week 1 in one test and in the middle in another.

### F3 [MEDIUM] tests

- Location: `plan.md#Test Strategy (`returns 404 for an unknown series`) / D14`:n/a
- Reported by: claude-test
- Possible duplicate of: none
- Triage: accepted (use /^[1-9]\d*$/ so 01 does not alias series 1)
- Problem: `/^\d+$/` followed by `Number()` still accepts `01`, `001` and `+0`-style zero padding, so several URLs reach series 1. This contradicts D14's "one URL per series". The 404 test lists `999`, `abc`, `1e0` and `0x1`, but not `01`.
- Impact: The implementation passes every named test while `DELETE /series/01` cancels series 1. The F6 fix is only partly closed.
- Evidence: D14 "digits only … One URL per series"; the test lists ids `999`, `abc`, `1e0`, `0x1`. `src/routes/reservations.ts:34` uses `Number(param)`.
- Recommended fix: Use `/^[1-9]\d*$/` and add `01` and `0` to the 404 ids. Also add a digit string above `Number.MAX_SAFE_INTEGER`.

### F4 [LOW] tests

- Location: `plan.md#Test Strategy (`adds series_id to an existing database file`)`:n/a
- Reported by: claude-test
- Possible duplicate of: none
- Triage: rejected (the ALTER statement is reviewed directly; schema-introspecting the FK adds test weight for little value)
- Problem: F8 asked for the FK to be asserted, and the plan covers only the index. Nothing shows that the `ALTER`-added column carries the `REFERENCES` clause.
- Impact: An `ALTER TABLE ADD COLUMN series_id INTEGER` without the reference would pass. Upgraded files would then diverge from fresh ones.
- Evidence: The test asserts "`sqlite_master` contains `idx_reservations_series`" and nothing about the foreign key.
- Recommended fix: Assert `PRAGMA foreign_key_list(reservations)` includes `reservation_series` after the upgrade. Alternatively, assert that inserting a bogus `series_id` fails.

### F5 [LOW] tests

- Location: `plan.md#Test Strategy (`shows occurrences in the list…`, `returns seriesId null…`)`:n/a
- Reported by: claude-test
- Possible duplicate of: none
- Triage: accepted (cheap, valid test gaps for series scoping, touching ends and seriesId on every response)
- Problem: Q4 requires a non-null `seriesId` on create, get, list and change responses. Only create and PATCH are asserted non-null. `GET /:id` and `GET /reservations` for series occurrences are checked for presence only.
- Impact: If `toResponse` were bypassed on the list or get path for series rows, all tests would still pass.
- Evidence: `shows occurrences in the list and in availability`: "returns all of them"; the `seriesId` assertions cover only one-offs (null) and PATCH.
- Recommended fix: In that test, assert `seriesId` equals the created id for every list item and for `GET /:id`.
