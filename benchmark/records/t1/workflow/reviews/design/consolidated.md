# Consolidated review

- Generated: 2026-11-22T13:34:10Z
- Iteration: 2
- Snapshot: 7d42824aece8
- Reviewers: 3 ok / 3 total
- Coverage: round complete, change complete
- Findings: 10 (0 duplicate report(s) merged)

## Reviewers

- ok [general] claude-general / claude / opus -- 3 finding(s)
- ok [security] claude-security / claude / sonnet -- 2 finding(s)
- ok [test] claude-test / claude / sonnet -- 5 finding(s)

## Findings

### F1 [MEDIUM] tests

- Location: `plan.md#Proposed Change (UPDATE) / Test Plan`:n/a
- Reported by: claude-test
- Possible duplicate of: none
- Triage: accepted (Valid, cheap test-plan additions)
- Problem: No test checks that a successful PATCH leaves other reservations untouched. The plan's own B (bob's neighbour) is never re-read after a successful PATCH, and `expectUnchanged` is used only after failed updates.
- Impact: A dropped or wrong `WHERE id = ?` in the UPDATE would rewrite every row. The suite would pass, because all the success tests assert only on A.
- Evidence: UPDATE pseudo-code: `UPDATE reservations SET room_id = ?, title = ?, start_at = ?, end_at = ? WHERE id = ?`. `expectUnchanged` appears only under "failed update leaves state unchanged".
- Recommended fix: In "Shrink next to a neighbour" and the multi-field test, call `expectUnchanged(B)` after the PATCH. Also assert that B's `user_id` and `created_at` in the db are unchanged.

### F2 [MEDIUM] tests

- Location: `plan.md#Test Plan (PATCH — success)`:n/a
- Reported by: claude-test
- Possible duplicate of: none
- Triage: accepted (Valid, cheap test-plan additions)
- Problem: Only the title-only case asserts the full body and a GET. The `endAt` only, `startAt` only, `roomId: 2` only and shift cases say just "→ 200".
- Impact: A bug that writes a value into the wrong column passes. Examples are `startAt` landing in `end_at`, or a single-field UPDATE that drops the other merged fields. The multi-field test cannot catch this because all four values change in it.
- Evidence: "`endAt` only (10:30) → 200." / "`startAt` only (10:15) → 200." / "`roomId: 2` only, room 2 free → 200"
- Recommended fix: Run every success case through one helper that asserts the full response body (id, roomId, title, startAt, endAt, owner) and a following GET. Spell out the expected value of each field.

### F3 [MEDIUM] tests

- Location: `plan.md#Test Plan (PATCH — success, F3 multi-field)`:n/a
- Reported by: claude-security
- Possible duplicate of: none
- Triage: accepted (Valid, cheap test-plan additions)
- Problem: The plan never tests that identity or system fields in the body (`owner`, `userId`, `user_id`, `id`, `createdAt`) are ignored. The F3 test sends only the four allowed fields, and the "unknown key" test sends one harmless key.
- Impact: A later change to the merge or UPDATE, such as spreading `body` or adding a column, could let a client reassign ownership or rewrite `id` without any test failing.
- Evidence: Plan: "Unknown key alongside `title` → 200". F3: "body changes `roomId`, `title`, `startAt`, `endAt` together → 200, `owner` still `alice`".
- Recommended fix: Add a case where alice sends `{title, owner:"bob", userId:"bob", id:999, createdAt:…}`. Assert 200, `owner` still alice, the same id, and the `db` row's `user_id` and `created_at` unchanged.

### F4 [LOW] tests

- Location: `plan.md#Decisions (`:id` leniency)`:n/a
- Reported by: claude-test
- Possible duplicate of: none
- Triage: rejected (Number() leniency is inherited from GET/DELETE; do not pin it in tests, just drop the 1e0 claim)
- Problem: The plan asserts that `1e0` resolves to id 1 but has no test for it. The `abc` and `1.5` rows only assert 404.
- Impact: PATCH could switch to stricter id parsing, such as a regex or `parseInt`, and still pass. That would make it diverge from GET and DELETE, which the plan says it must match.
- Evidence: "`1e0` resolves to id 1" (Decisions). The error table lists only `999`, `abc` and `1.5`.
- Recommended fix: Add `PATCH /reservations/1e0` by the owner with a title body → 200. Or drop the claim from the plan.

### F5 [LOW] risk

- Location: `plan.md#Proposed Change (PATCH pseudo-code, check order)`:n/a
- Reported by: claude-security
- Possible duplicate of: none
- Triage: accepted (Add AND user_id guard on UPDATE (defence in depth) and note body-before-auth parse in Risks)
- Problem: The plan reads and parses the request body before the 404/403/409 checks. This is a change the plan names but does not call a security trade-off. Any authenticated user can make the server parse a body against another user's reservation. The final `UPDATE ... WHERE id = ?` has no `AND user_id = ?` guard. Ownership then rests on the earlier check and on there being no `await` in between.
- Impact: A future `await` between the load and the write would turn the ownership and started checks into a check-then-act race. The Risks section mentions this only as a concurrency note.
- Evidence: "`const parsed = await readJsonObject(c); // only await`"; "`UPDATE reservations SET ... WHERE id = ?`"; the Concurrency risk bullet.
- Recommended fix: Make the UPDATE `WHERE id = ? AND user_id = ?`, and assert `changes === 1` or return 409/404 otherwise. Under Risks, note that the body is parsed before authorisation, in line with POST's existing behaviour.

### F6 [LOW] tests

- Location: `plan.md#Test Plan (PATCH — errors / success)`:n/a
- Reported by: claude-general
- Possible duplicate of: none
- Triage: accepted (Valid, cheap test-plan additions)
- Problem: Every overlap case uses a reservation owned by bob, so nothing tests that the overlap check skips only the reservation's own id. If the check skipped all of the owner's reservations, or skipped by `user_id` instead of `id`, every listed test would still pass.
- Impact: Someone could write `AND user_id IS NOT ?` or similar instead of `id IS NOT ?`. Alice could then double-book a room against her own other reservation, and no test would catch it. This breaks rule 4/5 ("no overlap with other reservations").
- Evidence: All `conflict` rows say "With B present" or "Bob holds room 2 …". POST at `src/routes/reservations.ts:82` checks overlap against every reservation in the room, whoever owns it.
- Recommended fix: Add an error case: alice holds a second reservation in room 1 at 12-02 11:00–12:00 and sends `endAt: 11:15` on A → expect 409 `conflict`.

### F7 [LOW] tests

- Location: `plan.md#Test Plan (PATCH — errors)`:n/a
- Reported by: claude-test
- Possible duplicate of: none
- Triage: accepted (Valid, cheap test-plan additions)
- Problem: `too_long` is exercised only through `endAt` alone. No case moves `startAt` alone earlier so that the stored end makes the duration exceed 8 hours. No case checks that a PATCH that changes only a stored-boundary field keeps working after `roomId` moves.
- Impact: A merge bug that applies the 8-hour check only to a sent `endAt` would go unnoticed.
- Evidence: "`endAt: 18:15` alone | 400 `too_long`" is the only `too_long` single-field case. The boundary case is "`endAt: 18:00` alone".
- Recommended fix: Add `startAt: 02:00` alone (stored end 11:00, 9 hours) → 400 `too_long`. Add `startAt: 03:00` alone (exactly 8 hours) → 200.

### F8 [LOW] tests

- Location: `plan.md#Test Plan (PATCH — success)`:n/a
- Reported by: claude-general
- Possible duplicate of: none
- Triage: duplicate (Same as F1)
- Problem: After a successful PATCH, no test checks that other reservations were left alone. `expectUnchanged` runs only after failed PATCHes, and it checks only the reservation being patched.
- Impact: An `UPDATE` that is too broad (missing or wrong `WHERE id = ?`) would also overwrite B. Every success test would still pass, because each one re-selects only A.
- Evidence: The plan says "`expectUnchanged(id, original)` GETs the reservation …" and "Each case sends a multi-field body, asserts the error, then calls `expectUnchanged`". The shrink-next-to-B and "Bob holds room 2 … alice patches A's title" cases never read B back.
- Recommended fix: In "Shrink next to a neighbour" and the room-2 title case, also call `expectUnchanged(B.id, B)` after the 200.

### F9 [LOW] tests

- Location: `plan.md#Test Plan (PATCH — success)`:n/a
- Reported by: claude-general
- Possible duplicate of: none
- Triage: accepted (Valid, cheap test-plan additions)
- Problem: The new "Shift to touch a neighbour" case (the fix for the old vacuous case) does not say whether fixture A also exists in that test. The plan defines A as the base fixture. If A is present, moving alice's 09:00–10:00 reservation to 10:00–11:00 lands exactly on A and should return 409, not 200.
- Impact: Depending on how the setup is read, the implementer either writes a test that fails against a correct implementation, or quietly drops A without the plan saying so.
- Evidence: The plan says "Base: alice's `meeting`, room 1, 12-02 10:00–11:00 … Called A below." and "alice's reservation created at 09:00–10:00, B present; PATCH to 10:00–11:00 → 200".
- Recommended fix: State that this case creates only the 09:00–10:00 reservation and B (no A). Or move the case to start at 12:00–13:00 and touch B from the other side.

### F10 [LOW] tests

- Location: `plan.md#Test Plan (Step 0 — POST characterisation)`:n/a
- Reported by: claude-test
- Possible duplicate of: none
- Triage: accepted (Valid, cheap test-plan additions)
- Problem: Step 0 pins only one POST precedence pair, bad `roomId` plus bad title. The extraction touches the whole chain, and POST-specific input is missing from the characterisation: missing or non-string `title`, an empty `{}` body, and `in_the_past` versus `conflict`.
- Impact: A reorder inside `validateReservation` would change POST's codes without a POST test failing. Only the PATCH precedence table would catch it. The claim "POST unchanged" would rest on tests of the other endpoint.
- Evidence: Step 0 table: "Bad `roomId` plus bad title | 400 `invalid_room_id`". The `title: 123` mapping is claimed for PATCH only.
- Recommended fix: Add these POST cases to Step 0: `{}` gives `invalid_room_id`; a valid room with no `title` gives `invalid_title`; a past start overlapping an existing reservation gives `in_the_past`; and `endAt: 18:07` gives `invalid_time`.
