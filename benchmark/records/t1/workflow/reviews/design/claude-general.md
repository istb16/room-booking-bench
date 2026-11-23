# Review

- Reviewer: claude-general
- Provider: claude
- Model: opus
- Role: general
- Snapshot: 7d42824aece8

---

## Finding
- Severity: low
- File: plan.md#Test Plan (PATCH — errors / success)
- Line: n/a
- Category: tests
- Problem: Every overlap case uses a reservation owned by bob, so nothing tests that the overlap check skips only the reservation's own id. If the check skipped all of the owner's reservations, or skipped by `user_id` instead of `id`, every listed test would still pass.
- Impact: Someone could write `AND user_id IS NOT ?` or similar instead of `id IS NOT ?`. Alice could then double-book a room against her own other reservation, and no test would catch it. This breaks rule 4/5 ("no overlap with other reservations").
- Evidence: All `conflict` rows say "With B present" or "Bob holds room 2 …". POST at `src/routes/reservations.ts:82` checks overlap against every reservation in the room, whoever owns it.
- Fix: Add an error case: alice holds a second reservation in room 1 at 12-02 11:00–12:00 and sends `endAt: 11:15` on A → expect 409 `conflict`.

## Finding
- Severity: low
- File: plan.md#Test Plan (PATCH — success)
- Line: n/a
- Category: tests
- Problem: After a successful PATCH, no test checks that other reservations were left alone. `expectUnchanged` runs only after failed PATCHes, and it checks only the reservation being patched.
- Impact: An `UPDATE` that is too broad (missing or wrong `WHERE id = ?`) would also overwrite B. Every success test would still pass, because each one re-selects only A.
- Evidence: The plan says "`expectUnchanged(id, original)` GETs the reservation …" and "Each case sends a multi-field body, asserts the error, then calls `expectUnchanged`". The shrink-next-to-B and "Bob holds room 2 … alice patches A's title" cases never read B back.
- Fix: In "Shrink next to a neighbour" and the room-2 title case, also call `expectUnchanged(B.id, B)` after the 200.

## Finding
- Severity: low
- File: plan.md#Test Plan (PATCH — success)
- Line: n/a
- Category: tests
- Problem: The new "Shift to touch a neighbour" case (the fix for the old vacuous case) does not say whether fixture A also exists in that test. The plan defines A as the base fixture. If A is present, moving alice's 09:00–10:00 reservation to 10:00–11:00 lands exactly on A and should return 409, not 200.
- Impact: Depending on how the setup is read, the implementer either writes a test that fails against a correct implementation, or quietly drops A without the plan saying so.
- Evidence: The plan says "Base: alice's `meeting`, room 1, 12-02 10:00–11:00 … Called A below." and "alice's reservation created at 09:00–10:00, B present; PATCH to 10:00–11:00 → 200".
- Fix: State that this case creates only the 09:00–10:00 reservation and B (no A). Or move the case to start at 12:00–13:00 and touch B from the other side.
