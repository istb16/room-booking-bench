# Review

- Reviewer: claude-general
- Provider: claude
- Model: opus
- Role: general
- Snapshot: 7d270957999c

---

## Finding
- Severity: low
- File: tests/reservations.test.ts
- Line: n/a (PATCH `errors` block, the `invalid_json` cases)
- Category: tests
- Problem: plan.md#Decisions says PATCH answers `invalid_json` to "Arrays, `null`, empty or non-JSON bodies". The tests only cover an array and the text `not json`. Nothing tests a JSON `null` body or an empty body, and PATCH has no `endAt` null or wrong-type case either (only `startAt: null` is tested).
- Impact: The `body === null` branch in `readJsonObject` and the empty-body path are untested for PATCH. If someone changes `readJsonObject` later, for example to allow `null` and treat it as `{}`, `null` could start returning `empty_update` and no test would fail.
- Evidence: `{ name: 'a JSON array', body: [], status: 400, code: 'invalid_json' },` and `raw(ctx, 'PATCH', ..., 'alice', 'not json')` are the only `invalid_json` cases.
- Fix: Add `raw(ctx, 'PATCH', path, 'alice', 'null')` and `raw(..., '')`, both expecting `400 invalid_json`. Also add `{ endAt: null }` and `{ endAt: 123 }`, both expecting `400 invalid_time`.
