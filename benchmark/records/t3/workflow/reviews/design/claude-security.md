# Review

- Reviewer: claude-security
- Provider: claude
- Model: sonnet
- Role: security
- Snapshot: 9aef64931c89

---

## Finding
- Severity: low
- File: plan.md#Test Strategy
- Line: n/a
- Category: authz
- Problem: The plan adds `lets any user read a reservation`, which pins GET `/:id` returning any user's title and owner with no ownership check. `getReservation(db, id)` has no `userId` parameter. The plan never flags this as an existing authorization gap that it keeps on purpose.
- Impact: The gap becomes a documented, tested contract. Fixing it later means changing the service signature and a test that reads as the intended rule. The service also trusts the route to supply `userId`, with no check that it is non-empty.
- Evidence: `src/routes/reservations.ts:33-39` has no owner check. The plan has `getReservation(db, id)` and the test "lets any user read a reservation: 200 with the full body for a non-owner".
- Fix: Add a Risks entry saying the missing owner check on GET `/:id` is deliberately preserved and is a candidate for a separate change. Label the test as characterization of current behaviour, not a requirement. Optionally have `getReservation` take `userId` and ignore it.
