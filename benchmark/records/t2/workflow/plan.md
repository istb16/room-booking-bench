# Plan: availability misses reservations that cross midnight (JST)

I could not save this to the plan file or call ExitPlanMode because this session only has read/search tools, so the plan is below in full. No code was changed and nothing was run; the analysis is from reading the code.

## Goal

Make `GET /rooms/:id/availability?date=D` report every reservation that overlaps the JST calendar day D, clipped to `[D 00:00 +09:00, D+1 00:00 +09:00)`, with `free` as the complement. The fix is minimal, with no schema change and no unrelated refactoring.

## Root Cause

Your reading is correct: there are two independent defects, and the reported case needs both fixed.

**Defect 1: `dayRange` builds a UTC day (`src/lib/time.ts:25-29`).**
`new Date(`${date}T00:00:00Z`)` makes the window for `2026-12-03` equal to `12-03T00:00Z .. 12-04T00:00Z`, which is 09:00 JST to 09:00 JST the next day. The correct window is `12-02T15:00Z .. 12-03T15:00Z`.

**Defect 2: `findForRoomBetween` filters on start only (`src/repositories/reservations.ts:18`).**
`start_at >= ? AND start_at < ?` drops any reservation that started before `from` but is still running. The handler's clipping in `src/routes/rooms.ts:37-38` already expects such rows, so the query is the odd one out.

**The reported case** is stored as `2026-12-02T13:00:00.000Z .. 2026-12-02T17:00:00.000Z`:

| Variant | Window for `date=2026-12-03` | Predicate | Result |
|---|---|---|---|
| Current | `12-03T00:00Z .. 12-04T00:00Z` | start in window | Missed: start 13:00Z is before `from` |
| Only `dayRange` fixed | `12-02T15:00Z .. 12-03T15:00Z` | start in window | Missed: start 13:00Z is still before `from` |
| Only the query fixed | `12-03T00:00Z .. 12-04T00:00Z` | overlap | Missed: end 17:00Z is 7 hours before `from` |
| Both fixed | `12-02T15:00Z .. 12-03T15:00Z` | overlap | Found, clipped to 00:00–02:00 JST |

**One correction to the bug report.** With the current code, `free` is not "00:00 onwards". It is `2026-12-03T09:00:00+09:00 .. 2026-12-04T09:00:00+09:00`, because `from`/`to` are the UTC day rendered through `formatLocal`. That is a second visible symptom of Defect 1, and it already contradicts the README example (lines 54-56). The existing test does not catch it because it asserts only `busy`.

**Confirmed usage.** `dayRange` and `findForRoomBetween` are each referenced only at `src/routes/rooms.ts:30-31`. `TIME_ZONE_OFFSET_MINUTES` is used only inside `time.ts`.

## Proposed Change

**1. `src/lib/time.ts`, `dayRange`:** shift the day start by the existing `OFFSET_MS` constant, mirroring how `formatLocal` uses it.

```ts
/** Start (inclusive) and end (exclusive) of the calendar day `date` (`YYYY-MM-DD`) in the building's time zone. */
export function dayRange(date: string): { from: Date; to: Date } {
  const from = new Date(new Date(`${date}T00:00:00Z`).getTime() - OFFSET_MS);
  const to = new Date(from.getTime() + DAY_MS);
  return { from, to };
}
```

`from + DAY_MS` stays correct because Japan has no daylight saving time. `isValidDate` stays as is; its `Z` is only a calendar-validity check.

**2. `src/repositories/reservations.ts`, `findForRoomBetween`:** use the same overlap predicate as the conflict check in `src/routes/reservations.ts:82`.

```ts
/** Reservations of a room that overlap [from, to), oldest first. */
export function findForRoomBetween(db: Db, roomId: number, from: Date, to: Date): ReservationRow[] {
  return db
    .prepare('SELECT * FROM reservations WHERE room_id = ? AND start_at < ? AND end_at > ? ORDER BY start_at')
    .all(roomId, to.toISOString(), from.toISOString()) as unknown as ReservationRow[];
}
```

The bind order becomes `(roomId, to, from)`: `start_at < to` and `end_at > from`. This swap is the easiest thing to get wrong when implementing.

**3. `src/routes/rooms.ts`:** no change. With the two fixes the handler is already correct:
- **Clipping:** every returned row overlaps the window, so the clipped interval is never empty.
- **Ordering:** `ORDER BY start_at` is kept, and clipping with `max(start, from)` preserves that order.
- **Free gaps:** the cursor loop needs `busy` sorted by start, which still holds. A reservation crossing in yields a clipped start equal to `from`, so no empty leading gap is emitted.
- **Boundaries:** a reservation ending exactly at 00:00 fails `end_at > from`, and one starting exactly at 24:00 fails `start_at < to`, so neither appears on the adjacent day.

## Files to Modify

| File | Change |
|---|---|
| `src/lib/time.ts` | `dayRange` body and doc comment |
| `src/repositories/reservations.ts` | SQL predicate, bind order and doc comment in `findForRoomBetween` |
| `tests/rooms.test.ts` | New regression tests |

`src/routes/rooms.ts`, `README.md` and the schema are untouched; the README already describes the intended behaviour.

## Tests

Add these inside the existing `describe('GET /rooms/:id/availability')`, using `setup()` and `call` as the current tests do. Each test gets a fresh DB. All times below are valid for `POST /reservations`: after NOW, on quarter hours, and at most 8 hours long. Assert `busy` with `expect.objectContaining({ title, startAt, endAt })` inside `toEqual([...])`, and `free` with an exact `toEqual`. The end of day renders as the next day's `T00:00:00+09:00`, as in the README.

1. **Crossing in from the previous day (the reported case).** Room 1, `12-02T22:00 .. 12-03T02:00`.
   - `date=2026-12-03`: `busy` = `[12-03T00:00 .. 12-03T02:00]`, `free` = `[12-03T02:00 .. 12-04T00:00]`.

2. **Crossing out into the next day.** `12-03T23:00 .. 12-04T01:00`.
   - `date=2026-12-03`: `busy` = `[12-03T23:00 .. 12-04T00:00]`, `free` = `[12-03T00:00 .. 12-03T23:00]`.
   - `date=2026-12-04`: `busy` = `[12-04T00:00 .. 12-04T01:00]`, `free` = `[12-04T01:00 .. 12-05T00:00]`.

3. **Early JST morning, which is the previous UTC day.** `12-03T03:00 .. 12-03T05:00` (stored as `12-02T18:00Z .. 20:00Z`).
   - `date=2026-12-03`: `busy` = `[03:00 .. 05:00]`, `free` = `[12-03T00:00 .. 03:00]` and `[05:00 .. 12-04T00:00]`.
   - `date=2026-12-02`: `busy` = `[]`, `free` = `[12-02T00:00 .. 12-03T00:00]`.
   - This isolates Defect 1: today the reservation shows up on 12-02, and fixing only the query does not help.

4. **Ending exactly at 00:00.** `12-02T22:00 .. 12-03T00:00`.
   - `date=2026-12-03`: `busy` = `[]`, `free` = `[12-03T00:00 .. 12-04T00:00]`.
   - `date=2026-12-02`: `busy` = `[12-02T22:00 .. 12-03T00:00]`, `free` = `[12-02T00:00 .. 12-02T22:00]` with no trailing gap.

5. **Ordering and gaps with several reservations (recommended addition).** Same room: `12-02T22:00 .. 12-03T02:00`, `12-03T14:00 .. 15:30`, `12-03T23:00 .. 12-04T01:00`. Create them out of chronological order.
   - `date=2026-12-03`: `busy` in order = `[00:00 .. 02:00]`, `[14:00 .. 15:30]`, `[23:00 .. 12-04T00:00]`.
   - `free` = `[02:00 .. 14:00]`, `[15:30 .. 23:00]`.

In each test, also assert the POST returned 201 so a setup failure does not pass as an empty `busy`.

Verification: `npm test` and `npm run typecheck`. Before the fix, tests 1–5 should all fail; after it, they pass along with the existing suite. To confirm both fixes are needed, apply each alone: test 1 fails either way.

## Risks

- **Bind order swap** in `findForRoomBetween`: getting it backwards returns nearly everything or nothing. Tests 2 and 4 would catch it.
- **Behaviour change for clients:** every response's `free` window moves from 09:00–09:00 JST to 00:00–24:00 JST, and reservations between 00:00 and 09:00 JST move to the correct date. This is the documented behaviour, but any client that compensated for the old output will see a difference.
- **String comparison of timestamps** relies on all stored values being in `toISOString()` form. That holds because the only insert path is `src/routes/reservations.ts:90`, and the conflict check already depends on it.
- **Fixed +09:00 offset** means `from + DAY_MS` is only valid without daylight saving time. That is true for Japan and matches the existing assumption in `time.ts:1`.
- **Performance:** the overlap predicate cannot use a range on `start_at` alone as tightly as before. At this scale it is negligible, and adding an index is out of scope.