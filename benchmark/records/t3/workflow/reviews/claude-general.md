# Review

- Reviewer: claude-general
- Provider: claude
- Model: opus
- Role: general
- Snapshot: 097021d44fe6

---

## Finding
- Severity: low
- File: tests/reservations.http.test.ts
- Line: 228-241
- Category: tests
- Problem: The test called "rejects every kind of overlap" only covers three cases: the new booking encloses the existing one, sits inside it, or matches it exactly. It never checks a booking that only partly overlaps, crossing either the start or the end of the existing one. The service-level overlap test checks only the enclosing case.
- Impact: Suppose a later edit to `existsOverlapping` replaces the `start_at < ? AND end_at > ?` check with a "contains or contained-by" check. All current tests would still pass, but bookings that partly overlap would be accepted as double-bookings.
- Evidence: `['2026-12-02T09:00:00+09:00', '2026-12-02T12:00:00+09:00'],` / `['2026-12-02T10:15:00+09:00', '2026-12-02T10:45:00+09:00'],` / `['2026-12-02T10:00:00+09:00', '2026-12-02T11:00:00+09:00'],`
- Fix: Add `['2026-12-02T09:30:00+09:00', '2026-12-02T10:30:00+09:00']` and `['2026-12-02T10:30:00+09:00', '2026-12-02T11:30:00+09:00']` to the case list.
