# Review

- Reviewer: claude-security
- Provider: claude
- Model: sonnet
- Role: security
- Snapshot: 7d42824aece8

---

## Finding
- Severity: medium
- File: plan.md#Test Plan (PATCH — success, F3 multi-field)
- Line: n/a
- Category: tests
- Problem: The plan never tests that identity or system fields in the body (`owner`, `userId`, `user_id`, `id`, `createdAt`) are ignored. The F3 test sends only the four allowed fields, and the "unknown key" test sends one harmless key.
- Impact: A later change to the merge or UPDATE, such as spreading `body` or adding a column, could let a client reassign ownership or rewrite `id` without any test failing.
- Evidence: Plan: "Unknown key alongside `title` → 200". F3: "body changes `roomId`, `title`, `startAt`, `endAt` together → 200, `owner` still `alice`".
- Fix: Add a case where alice sends `{title, owner:"bob", userId:"bob", id:999, createdAt:…}`. Assert 200, `owner` still alice, the same id, and the `db` row's `user_id` and `created_at` unchanged.

## Finding
- Severity: low
- File: plan.md#Proposed Change (PATCH pseudo-code, check order)
- Line: n/a
- Category: risk
- Problem: The plan reads and parses the request body before the 404/403/409 checks. This is a change the plan names but does not call a security trade-off. Any authenticated user can make the server parse a body against another user's reservation. The final `UPDATE ... WHERE id = ?` has no `AND user_id = ?` guard. Ownership then rests on the earlier check and on there being no `await` in between.
- Impact: A future `await` between the load and the write would turn the ownership and started checks into a check-then-act race. The Risks section mentions this only as a concurrency note.
- Evidence: "`const parsed = await readJsonObject(c); // only await`"; "`UPDATE reservations SET ... WHERE id = ?`"; the Concurrency risk bullet.
- Fix: Make the UPDATE `WHERE id = ? AND user_id = ?`, and assert `changes === 1` or return 409/404 otherwise. Under Risks, note that the body is parsed before authorisation, in line with POST's existing behaviour.
