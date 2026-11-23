# Review

- Reviewer: claude-test
- Provider: claude
- Model: sonnet
- Role: test
- Snapshot: 7d270957999c

---

## Finding
- Severity: low
- File: tests/reservations.test.ts
- Line: n/a
- Category: tests
- Problem: The PATCH `invalid_json` branch is tested only with `[]` and the text `not json`. The other body shapes `readJsonObject` rejects are never sent: an empty body (`''`), a JSON `null`, and a bare string or number.
- Impact: The `body === null` and `typeof !== 'object'` checks could be dropped, and `null` would then reach `'roomId' in body`. That throws a TypeError, which would surface as a 500. No test would fail. The plan lists "empty or non-JSON bodies" as `invalid_json`, but only some are pinned.
- Evidence: `raw(ctx, 'PATCH', ..., 'not json')` and `{ name: 'a JSON array', body: [], ... }` are the only malformed-body cases.
- Fix: Add PATCH cases (and one POST case) with raw bodies `''`, `'null'`, `'"x"'` and `'5'`, each expecting 400 `invalid_json`.

## Finding
- Severity: low
- File: tests/reservations.test.ts
- Line: n/a
- Category: tests
- Problem: The `startAt <= now()` boundary is untested for a new start value. The `in_the_past` cases for POST and PATCH use `08:00` on 12-01, an hour before NOW. No case sets `startAt` exactly to NOW (`at('09:00','01')`). The stored-row boundary ("starts exactly now" → `already_started`) is tested, but that is a different check.
- Impact: Changing `<=` to `<` in `validateReservation` would let a reservation start at the current instant. All tests would still pass.
- Evidence: `'times before now'` uses `startAt: at('08:00', '01'), endAt: at('09:00', '01')`.
- Fix: Add a case with `startAt: at('09:00','01')` and a valid end (for example `at('10:00','01')`) expecting 400 `in_the_past`. Add the same case for POST.
