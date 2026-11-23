# Review

- Reviewer: claude-test
- Provider: claude
- Model: sonnet
- Role: test
- Snapshot: 743ada434ebc

---

## Finding
- Severity: low
- File: tests/recurring.test.ts
- Line: 361-380
- Category: tests
- Problem: Not fixed. The non-canonical ids (`'-1'`, `'1.0'`, `'+1'`, `'%201'`) are now covered, but only as alice, the owner. The "someone else's series" case is still tested only with the canonical id. Nothing checks that bob gets 404 rather than 403 for a non-canonical form of alice's series, such as `'01'` or `'+1'`.
- Impact: The route's canonical-form check (`String(id) === param`) could be removed or reordered after the ownership check. The suite would still pass, and non-canonical URLs would then answer 403 and reveal that the series exists.
- Evidence: `for (const id of ['999', ..., '%201']) { call('DELETE', ..., { user: 'alice' }) ... expect(404) }`. The only bob test uses `${created.body.seriesId}`.
- Fix: Run the non-canonical ids (at least `'01'` and `'+1'`) as `user: 'bob'` against alice's series. Expect 404 `series_not_found`, with the reservations still present.

## Finding
- Severity: low
- File: src/routes/reservations.ts
- Line: 76-79, 143-170 (`validateNew`), 196-248 (PATCH)
- Category: pre-existing
- Problem: The 9999-12-31 Japan time limit is enforced only in `/recurring`, and no test covers the single-reservation path. `POST /` and `PATCH /:id` accept `endAt: '9999-12-31T24:00:00+09:00'`. `formatLocal` then adds 9 hours and produces a five-digit-year `+010000-…` string. The new comment says times are "stored and compared as four-digit-year strings", which applies equally to those routes.
- Impact: A single reservation at the end of year 9999 returns a malformed `endAt` in the response. The recurring tests pin the boundary at 400 and the single-reservation routes have no equivalent test, so the two routes are inconsistent.
- Evidence: `validateNew` ends at `if (startAt <= now()) throw ...` with no upper bound. The only bound is `occurrences[count - 1].endAt ... > LAST_LOCAL_MS`.
- Fix: Move the `LAST_LOCAL_MS` check into `validateNew` and the PATCH validation. Add a single `POST /` test with `endAt` at 9999-12-31T24:00+09:00 expecting 400 `invalid_time`.

Of the six items you listed, five are fixed:
- **Count bounds:** `count: 26` is now accepted, and `null` and `0` are rejected. `NaN` and `-1` are still not tested, but 0, 1 and 2.5 already pin the lower bound.
- **Body validation:** invalid JSON, array, `null` and string bodies are tested. So are a missing `roomId` and a missing `startAt`. The no-user 401 on the recurring route was already covered at `tests/recurring.test.ts:250`.
- **Availability `free`:** now asserted, and the expected values are correct.
- **Year-10000 boundary:** fixed in code, with tests for the over-limit, midnight and exact-limit cases.
- **Rollback:** a trigger forces a failure on the third insert. The test asserts that row counts are unchanged and that a retry succeeds.

The sixth item (series ids) is only partly fixed, as the first finding above says.

The fix itself introduced no new problems.
