# Review

- Reviewer: claude-test
- Provider: claude
- Model: sonnet
- Role: test
- Snapshot: 7d42824aece8

---

## Finding
- Severity: medium
- File: plan.md#Test Plan (PATCH — success)
- Line: n/a
- Category: tests
- Problem: Only the title-only case asserts the full body and a GET. The `endAt` only, `startAt` only, `roomId: 2` only and shift cases say just "→ 200".
- Impact: A bug that writes a value into the wrong column passes. Examples are `startAt` landing in `end_at`, or a single-field UPDATE that drops the other merged fields. The multi-field test cannot catch this because all four values change in it.
- Evidence: "`endAt` only (10:30) → 200." / "`startAt` only (10:15) → 200." / "`roomId: 2` only, room 2 free → 200"
- Fix: Run every success case through one helper that asserts the full response body (id, roomId, title, startAt, endAt, owner) and a following GET. Spell out the expected value of each field.

## Finding
- Severity: medium
- File: plan.md#Proposed Change (UPDATE) / Test Plan
- Line: n/a
- Category: tests
- Problem: No test checks that a successful PATCH leaves other reservations untouched. The plan's own B (bob's neighbour) is never re-read after a successful PATCH, and `expectUnchanged` is used only after failed updates.
- Impact: A dropped or wrong `WHERE id = ?` in the UPDATE would rewrite every row. The suite would pass, because all the success tests assert only on A.
- Evidence: UPDATE pseudo-code: `UPDATE reservations SET room_id = ?, title = ?, start_at = ?, end_at = ? WHERE id = ?`. `expectUnchanged` appears only under "failed update leaves state unchanged".
- Fix: In "Shrink next to a neighbour" and the multi-field test, call `expectUnchanged(B)` after the PATCH. Also assert that B's `user_id` and `created_at` in the db are unchanged.

## Finding
- Severity: low
- File: plan.md#Test Plan (Step 0 — POST characterisation)
- Line: n/a
- Category: tests
- Problem: Step 0 pins only one POST precedence pair, bad `roomId` plus bad title. The extraction touches the whole chain, and POST-specific input is missing from the characterisation: missing or non-string `title`, an empty `{}` body, and `in_the_past` versus `conflict`.
- Impact: A reorder inside `validateReservation` would change POST's codes without a POST test failing. Only the PATCH precedence table would catch it. The claim "POST unchanged" would rest on tests of the other endpoint.
- Evidence: Step 0 table: "Bad `roomId` plus bad title | 400 `invalid_room_id`". The `title: 123` mapping is claimed for PATCH only.
- Fix: Add these POST cases to Step 0: `{}` gives `invalid_room_id`; a valid room with no `title` gives `invalid_title`; a past start overlapping an existing reservation gives `in_the_past`; and `endAt: 18:07` gives `invalid_time`.

## Finding
- Severity: low
- File: plan.md#Decisions (`:id` leniency)
- Line: n/a
- Category: tests
- Problem: The plan asserts that `1e0` resolves to id 1 but has no test for it. The `abc` and `1.5` rows only assert 404.
- Impact: PATCH could switch to stricter id parsing, such as a regex or `parseInt`, and still pass. That would make it diverge from GET and DELETE, which the plan says it must match.
- Evidence: "`1e0` resolves to id 1" (Decisions). The error table lists only `999`, `abc` and `1.5`.
- Fix: Add `PATCH /reservations/1e0` by the owner with a title body → 200. Or drop the claim from the plan.

## Finding
- Severity: low
- File: plan.md#Test Plan (PATCH — errors)
- Line: n/a
- Category: tests
- Problem: `too_long` is exercised only through `endAt` alone. No case moves `startAt` alone earlier so that the stored end makes the duration exceed 8 hours. No case checks that a PATCH that changes only a stored-boundary field keeps working after `roomId` moves.
- Impact: A merge bug that applies the 8-hour check only to a sent `endAt` would go unnoticed.
- Evidence: "`endAt: 18:15` alone | 400 `too_long`" is the only `too_long` single-field case. The boundary case is "`endAt: 18:00` alone".
- Fix: Add `startAt: 02:00` alone (stored end 11:00, 9 hours) → 400 `too_long`. Add `startAt: 03:00` alone (exactly 8 hours) → 200.
