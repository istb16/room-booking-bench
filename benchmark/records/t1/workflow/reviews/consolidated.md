# Consolidated review

- Generated: 2026-11-22T13:42:16Z
- Iteration: 1
- Snapshot: 7d270957999c
- Reviewers: 4 ok / 4 total
- Coverage: round complete, change complete
- Findings: 3 (0 duplicate report(s) merged)

## Reviewers

- ok [general] claude-general / claude / opus -- 1 finding(s)
- ok [general] codex-general / codex / gpt-6.1-sol -- 0 finding(s)
- ok [security] claude-security / claude / sonnet -- 0 finding(s)
- ok [test] claude-test / claude / sonnet -- 2 finding(s)

## Possible duplicates (confirm during triage)

Different reviewers quoting the same code. Auto-merge stays conservative on
purpose -- collapsing two distinct bugs hides one -- so these are suggestions.
Mark a confirmed one with `review triage <id> --status duplicate`.

- F1 ~ F2  (`tests/reservations.test.ts`, shared: `invalid_json`, `null`)

## Findings

### F1 [LOW] tests

- Location: `tests/reservations.test.ts`:n/a (PATCH `errors` block, the `invalid_json` cases)
- Reported by: claude-general
- Possible duplicate of: F2
- Triage: accepted (Plan lists null/empty body as invalid_json; add raw '', 'null', '"x"', '5' and endAt null/123 cases (fold F2 in))
- Problem: plan.md#Decisions says PATCH answers `invalid_json` to "Arrays, `null`, empty or non-JSON bodies". The tests only cover an array and the text `not json`. Nothing tests a JSON `null` body or an empty body, and PATCH has no `endAt` null or wrong-type case either (only `startAt: null` is tested).
- Impact: The `body === null` branch in `readJsonObject` and the empty-body path are untested for PATCH. If someone changes `readJsonObject` later, for example to allow `null` and treat it as `{}`, `null` could start returning `empty_update` and no test would fail.
- Evidence: `{ name: 'a JSON array', body: [], status: 400, code: 'invalid_json' },` and `raw(ctx, 'PATCH', ..., 'alice', 'not json')` are the only `invalid_json` cases.
- Recommended fix: Add `raw(ctx, 'PATCH', path, 'alice', 'null')` and `raw(..., '')`, both expecting `400 invalid_json`. Also add `{ endAt: null }` and `{ endAt: 123 }`, both expecting `400 invalid_time`.

### F2 [LOW] tests

- Location: `tests/reservations.test.ts`:n/a
- Reported by: claude-test
- Possible duplicate of: F1
- Triage: duplicate (Same as F1)
- Problem: The PATCH `invalid_json` branch is tested only with `[]` and the text `not json`. The other body shapes `readJsonObject` rejects are never sent: an empty body (`''`), a JSON `null`, and a bare string or number.
- Impact: The `body === null` and `typeof !== 'object'` checks could be dropped, and `null` would then reach `'roomId' in body`. That throws a TypeError, which would surface as a 500. No test would fail. The plan lists "empty or non-JSON bodies" as `invalid_json`, but only some are pinned.
- Evidence: `raw(ctx, 'PATCH', ..., 'not json')` and `{ name: 'a JSON array', body: [], ... }` are the only malformed-body cases.
- Recommended fix: Add PATCH cases (and one POST case) with raw bodies `''`, `'null'`, `'"x"'` and `'5'`, each expecting 400 `invalid_json`.

### F3 [LOW] tests

- Location: `tests/reservations.test.ts`:n/a
- Reported by: claude-test
- Possible duplicate of: none
- Triage: accepted (startAt == NOW boundary for in_the_past untested (POST and PATCH))
- Problem: The `startAt <= now()` boundary is untested for a new start value. The `in_the_past` cases for POST and PATCH use `08:00` on 12-01, an hour before NOW. No case sets `startAt` exactly to NOW (`at('09:00','01')`). The stored-row boundary ("starts exactly now" → `already_started`) is tested, but that is a different check.
- Impact: Changing `<=` to `<` in `validateReservation` would let a reservation start at the current instant. All tests would still pass.
- Evidence: `'times before now'` uses `startAt: at('08:00', '01'), endAt: at('09:00', '01')`.
- Recommended fix: Add a case with `startAt: at('09:00','01')` and a valid end (for example `at('10:00','01')`) expecting 400 `in_the_past`. Add the same case for POST.
