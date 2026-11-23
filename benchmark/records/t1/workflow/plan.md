# Plan (revision 3, final): `PATCH /reservations/:id`

This revision folds in the round-2 findings F1–F3, F5–F7, F9 and F10, and drops the `1e0` claim (F4 rejected). No source file was modified and nothing was run (this session has only read/search tools), so runtime claims come from reading the code.

## Goal

Add `PATCH /reservations/:id` so the owner of a not-yet-started reservation can change any subset of `roomId`, `title`, `startAt`, `endAt`. The merged reservation must pass exactly POST's rules with POST's error codes, ignoring itself in the overlap check. Success returns 200 in POST's response shape. POST's behaviour, including its messages, stays byte-for-byte unchanged.

## Proposed Change

### Check order

1. Read the body, but only record a parse failure — do not throw yet.
2. Load the row: missing → 404 `reservation_not_found`.
3. Not the owner → 403 `forbidden`.
4. `start_at <= now()` → 409 `already_started`.
5. Body unparsable or not a JSON object → 400 `invalid_json`.
6. None of the four keys present → 400 `empty_update`.
7. POST's validations in POST's order on the merged values:
   - 400 `invalid_room_id`, then 404 `room_not_found`
   - 400 `invalid_title`
   - 400 `invalid_time` (parse, then 15-minute boundary, then end after start)
   - 400 `too_long`
   - 400 `in_the_past`
   - 409 `conflict`, excluding the reservation's own id
8. `UPDATE … WHERE id = ? AND user_id = ?`, re-select, 200 with `toResponse(row)`.

Why this order:

- **Matches DELETE.** 404 → 403 → 409 is the existing order at `src/routes/reservations.ts:101-107`.
- **Authorisation before validation.** A non-owner learns nothing about their body, and a started reservation is immutable whatever is sent.
- **404 before 403 leaks nothing new.** `GET /reservations/:id` already shows any reservation to any user.
- **Body awaited first, error deferred.** `await c.req.json()` is the only async point. Awaiting it before the row load keeps every DB read and the write in one synchronous block, as POST already does.

### Decisions

Orchestrator decisions (resolved):

- **`null` is sent and invalid.** Presence means the key exists in the body (`'roomId' in body`); `null` never means "keep".
- **A no-op PATCH returns 200.** It is validated like any other.
- **`:id` parsing is the same expression as GET/DELETE** (`Number(c.req.param('id'))`); an id that matches no row → 404 `reservation_not_found`. No new error code.
- **No `updated_at` column.** No schema change.

Design decisions:

- **Wrong types fail with POST's code:**
  - `roomId: null`, `"1"`, `1.5` → `invalid_room_id`
  - `title: null`, `123` → `invalid_title`
  - `startAt: null` → `invalid_time`
- **Only the four fields are read.** Any other key (`owner`, `userId`, `user_id`, `id`, `createdAt`, …) is ignored, as in POST. PATCH never writes `user_id`, `id` or `created_at`.
- **`{}` or only unknown keys → `empty_update`.** Arrays, `null`, empty or non-JSON bodies → `invalid_json`.
- **Title is trimmed as in POST.**
- **Self-exclusion is by reservation id**, never by user.
- **The UPDATE is guarded by owner (F5).** `WHERE id = ? AND user_id = ?`; if no row is changed, answer 404 `reservation_not_found`. This is unreachable today and is defence in depth.
- **POST keeps both `invalid_json` messages.** `readJsonObject` returns a discriminated result carrying the exact message.
- **PATCH messages:** "Only the owner can change a reservation" and "A reservation that has started cannot be changed".

### Shared helpers

Two module-private functions in `src/routes/reservations.ts`. POST's inline block moves into them verbatim.

```ts
type JsonBody = Record<string, unknown>;
type BodyResult = { ok: true; body: JsonBody } | { ok: false; message: string };

// Never throws, so PATCH can defer the error. Messages are POST's, byte-identical.
async function readJsonObject(c: Context<Env>): Promise<BodyResult> {
  let body: unknown;
  try { body = await c.req.json(); }
  catch { return { ok: false, message: 'Request body must be JSON' }; }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return { ok: false, message: 'Request body must be a JSON object' };
  }
  return { ok: true, body: body as JsonBody };
}

// POST's lines 53-84 moved as-is; the only addition is excludeId.
function validateReservation(db: Db, now: () => Date, input: JsonBody, excludeId: number | null) {
  // roomId type -> room exists -> title trim/length -> parseInstant x2 -> isQuarterHour
  // -> endAt > startAt -> MAX_DURATION_MS -> startAt > now()
  // conflict: '... WHERE room_id = ? AND start_at < ? AND end_at > ? AND id IS NOT ? LIMIT 1'
  //   bound with excludeId (null for POST: `id IS NOT NULL` is always true)
  return { roomId, title, startAt, endAt }; // number, string, Date, Date
}
```

POST becomes:

```ts
const parsed = await readJsonObject(c);
if (!parsed.ok) throw new HttpError(400, 'invalid_json', parsed.message);
const v = validateReservation(db, now, parsed.body, null);
// INSERT + re-select + 201, unchanged
```

PATCH:

```ts
const FIELDS = ['roomId', 'title', 'startAt', 'endAt'] as const;

app.patch('/:id', async (c) => {
  const userId = c.get('userId');
  const parsed = await readJsonObject(c);               // only await; error deferred
  const row = /* SELECT * FROM reservations WHERE id = ? */ Number(c.req.param('id'));
  if (!row) throw 404 reservation_not_found;
  if (row.user_id !== userId) throw 403 forbidden;
  if (new Date(row.start_at) <= now()) throw 409 already_started;
  if (!parsed.ok) throw new HttpError(400, 'invalid_json', parsed.message);
  const body = parsed.body;
  if (!FIELDS.some((k) => k in body)) throw 400 empty_update;

  const merged = {                                      // explicit keys only; never spread body
    roomId:  'roomId'  in body ? body.roomId  : row.room_id,
    title:   'title'   in body ? body.title   : row.title,
    startAt: 'startAt' in body ? body.startAt : row.start_at,
    endAt:   'endAt'   in body ? body.endAt   : row.end_at,
  };
  const v = validateReservation(db, now, merged, row.id);
  const result = /* UPDATE reservations SET room_id = ?, title = ?, start_at = ?, end_at = ?
                    WHERE id = ? AND user_id = ? */ (…, row.id, userId);
  if (Number(result.changes) !== 1) throw 404 reservation_not_found;
  return c.json(toResponse(/* re-selected row */), 200);
});
```

Stored `start_at`/`end_at` are `toISOString()` strings, which `parseInstant`'s regex at `src/lib/time.ts:7` accepts, so the merged values can go through the validator as raw input.

## Files to Modify

| File | Change |
| --- | --- |
| `src/routes/reservations.ts` | Add `readJsonObject` and `validateReservation`, reduce POST to use them, add `app.patch('/:id')`, import the `Context` type from `hono` |
| `tests/reservations.test.ts` | POST characterisation tests, a `PATCH /reservations/:id` describe block, local test helpers |
| `README.md` | API table row and rules paragraph |

No other file changes, including `tests/helpers.ts`.

## Test Plan

### Fixtures

All times are on 2026-12-02 in `+09:00` unless a date is given.

- Clock: `NOW` = 12-01 09:00 (`tests/helpers.ts:5`).
- **A**: alice's `meeting`, room 1, 10:00–11:00, title `Weekly sync` (`tests/reservations.test.ts:4-9`).
- **B**: bob, room 1, 11:00–12:00, created through POST.
- **Started**: inserted directly through `db`, 12-01 08:00–10:00 (`2026-11-30T23:00:00.000Z` to `2026-12-01T01:00:00.000Z`).

Each test creates only the fixtures it names.

### Local helpers in the test file

- `expectError(res, status, code)` asserts status **and** `body.error.code`. Every error case uses it; same-shaped cases are table-driven.
- `expectPatched(id, body, expected)` sends the PATCH as alice and asserts 200, the full response `{id, roomId, title, startAt, endAt, owner}` equal to `expected`, and a following GET equal to the same. Every success case uses it (F2).
- `expectUnchanged(id, original)` GETs a reservation and compares all six response fields to the body returned when it was created.
- `dbRow(id)` reads the raw row, to compare `user_id` and `created_at`.
- `raw(method, path, user, text)` calls `app.request` with a literal body for non-JSON requests.

### Step 0 — POST characterisation, green before the refactor

| Case | Expected |
| --- | --- |
| Raw `not json` | 400 `invalid_json`, message exactly `Request body must be JSON` |
| Body `[]` | 400 `invalid_json`, message exactly `Request body must be a JSON object` |
| Body `{}` (F10) | 400 `invalid_room_id` |
| `roomId: "1"` | 400 `invalid_room_id` |
| `roomId: 99` | 404 `room_not_found` |
| Valid room, no `title` key (F10); `title: 123` | 400 `invalid_title` |
| Title `""`, `"   "`, 101 characters | 400 `invalid_title` |
| `startAt` without offset; 10:07; end ≤ start | 400 `invalid_time` |
| 10:00 to `endAt: 18:07` — off-boundary and over 8 hours (F10) | 400 `invalid_time` |
| 10:00–18:15 | 400 `too_long` |
| Start before NOW | 400 `in_the_past` |
| Bob holds room 1 on 12-01 10:00–11:00; POST 12-01 08:45–16:45 (F10) | 400 `in_the_past` |
| Overlap | 409 `conflict` |
| Bad `roomId` plus bad title | 400 `invalid_room_id` |

Success boundaries: exactly 8 hours → 201; touching ends → 201; title trimmed on create. The existing six tests must pass unmodified.

### PATCH — success (all through `expectPatched`; `id` and `owner: alice` unchanged in every row)

| Fixtures | Body | Expected roomId, title, time |
| --- | --- | --- |
| A | `title: "New"` | 1, `New`, 10:00–11:00 |
| A | `title: "  New  "` | 1, `New`, 10:00–11:00 |
| A | 100-character title | 1, that title, 10:00–11:00 |
| A | `endAt: 10:30` | 1, `Weekly sync`, 10:00–10:30 |
| A | `startAt: 10:15` | 1, `Weekly sync`, 10:15–11:00 |
| A | `startAt: 03:00` — exactly 8 hours (F7) | 1, `Weekly sync`, 03:00–11:00 |
| A | `endAt: 18:00` — exactly 8 hours | 1, `Weekly sync`, 10:00–18:00 |
| A | `startAt: 10:30, endAt: 11:30` — overlaps its own slot | 1, `Weekly sync`, 10:30–11:30 |
| A, B | `startAt: 10:30` — shrink next to a neighbour | 1, `Weekly sync`, 10:30–11:00 |
| alice's 09:00–10:00 and B only, **no A** (F9) | `startAt: 10:00, endAt: 11:00` — shift to touch B | 1, `Weekly sync`, 10:00–11:00 |
| A | `roomId: 2` | 2, `Weekly sync`, 10:00–11:00 |
| A, bob's room 2 10:00–11:00 | `title: "New"` | 1, `New`, 10:00–11:00 |
| A | `startAt: "2026-12-02T03:00:00Z", endAt: "2026-12-02T04:00:00Z"` | 1, `Weekly sync`, 12:00–13:00 in `+09:00` |
| A | `title: "New", foo: 1` | 1, `New`, 10:00–11:00 |
| A | A's own four values (no-op) | identical to A |
| A, B | `roomId: 2, title: "Moved", startAt: 13:00, endAt: 14:00` (multi-field) | 2, `Moved`, 13:00–14:00 |
| A | `title: "New", owner: "bob", userId: "bob", user_id: "bob", id: 999, createdAt: "2020-01-01T00:00:00Z"` (F3) | 1, `New`, 10:00–11:00 |

Extra assertions:

- **Other rows untouched (F1).** In "shrink next to a neighbour", the room-2 title case and the multi-field case, call `expectUnchanged` on bob's reservation and assert its `dbRow` (`user_id`, `created_at`) equals the row read before the PATCH.
- **Own system fields untouched.** In the multi-field and F3 cases, set A's `created_at` to a sentinel (`2026-11-20T00:00:00.000Z`) through `db` first, because the fixed clock would hide a rewrite. Afterwards assert `dbRow(A)` has `user_id = 'alice'` and the sentinel. In the F3 case also assert reservation 999 does not exist.
- **Room move frees the old slot.** After the `roomId: 2` case, bob's POST into room 1 10:00–11:00 → 201.

### PATCH — errors (all through `expectError`, on A unless noted)

| Case | Expected |
| --- | --- |
| No `X-User-Id` | 401 `unauthorized` |
| id 999; `/reservations/abc`; `/reservations/1.5` | 404 `reservation_not_found` |
| Bob patches A | 403 `forbidden` |
| Started reservation; one with `start_at` equal to NOW | 409 `already_started` |
| Raw `not json`; `[]` | 400 `invalid_json` |
| `{}`; `{ "foo": 1 }` | 400 `empty_update` |
| `roomId` of `"1"`, `1.5`, `null` | 400 `invalid_room_id` |
| `roomId: 99` | 404 `room_not_found` |
| Title `""`, `"   "`, 101 characters, `null`, `123` | 400 `invalid_title` |
| `startAt: null`; no offset; 10:07 | 400 `invalid_time` |
| `startAt: 11:00` alone (equals stored end) | 400 `invalid_time` |
| `endAt: 10:00` alone; `endAt: 09:45` alone (≤ stored start) | 400 `invalid_time` |
| `endAt: 18:15` alone | 400 `too_long` |
| `startAt: 02:00` alone — stored end 11:00, 9 hours (F7) | 400 `too_long` |
| `startAt` and `endAt` both before NOW | 400 `in_the_past` |
| With B, `endAt: 11:15` alone | 409 `conflict` |
| With B, 10:30–11:30 — overlaps A's own old slot and B | 409 `conflict` |
| With B, 11:30–12:30 — overlaps B only | 409 `conflict` |
| Alice's own second reservation in room 1 at 11:00–12:00, `endAt: 11:15` on A (F6) | 409 `conflict` |
| Bob holds room 2 at 10:30–11:30, `roomId: 2` alone | 409 `conflict` |

### PATCH — check order

| Case | Expected |
| --- | --- |
| Missing id + `{}`; missing id + raw non-JSON | 404 `reservation_not_found` |
| Bob + invalid field body; bob + raw non-JSON | 403 `forbidden` |
| Bob on alice's started reservation | 403 `forbidden` |
| Alice, started + `{}`; + raw non-JSON; + invalid field body | 409 `already_started` |

### PATCH — two-fault precedence (earlier code wins)

| Body | Expected |
| --- | --- |
| `{ "foo": 1, "room": 99 }` — no recognised key | 400 `empty_update` |
| `roomId: "1"` + `title: ""` | 400 `invalid_room_id` |
| `roomId: 99` + `title: ""` | 404 `room_not_found` |
| `title: ""` + `startAt: "nope"` | 400 `invalid_title` |
| `endAt: 18:07` alone — off-boundary and over 8 hours | 400 `invalid_time` |
| 12-01 08:00–17:00 — 9 hours and in the past | 400 `too_long` |
| With B, `endAt: 18:15` — over 8 hours and overlapping B | 400 `too_long` |
| Bob holds room 1 on 12-01 10:00–11:00; alice sends 12-01 08:45–16:45 | 400 `in_the_past` |

### PATCH — failed update leaves state unchanged

Each case asserts the error, then calls `expectUnchanged(A)`:

- **`conflict`**: with B, `{ title: "Changed", startAt: 10:30, endAt: 11:30 }` → 409.
- **`too_long`**: `{ title: "Changed", roomId: 2, endAt: 18:15 }` → 400.
- **`invalid_title`**: `{ roomId: 2, title: "", startAt: 12:00, endAt: 13:00 }` → 400.

### Verification

`npm test` and `npm run typecheck`. Step 0 runs green before the refactor and again after it.

## README changes

- In the `## API` table, after the POST row: `| PATCH | /reservations/:id | Change a reservation |`.
- In `### Reservation rules`, after the bullet list, add:
  - `PATCH /reservations/:id` takes any of the same four fields; fields not sent keep their value; no field → `400 empty_update`.
  - A field sent as `null` or with a wrong type is rejected like in POST.
  - The result must satisfy the rules above, and the reservation itself is not counted as an overlap.
- Reword the last sentence to: "Only the owner can change or cancel a reservation (`403 forbidden`), and only before it starts (`409 already_started`)."

## Risks

- **POST regression from the extraction.** Guarded by Step 0, including the exact-message and precedence cases, and by moving the code verbatim.
- **Body is parsed before authorisation.** Any authenticated user can make the server parse a body against someone else's reservation. POST already parses any authenticated user's body, nothing from the body is used or revealed before the 404/403/409 checks, and the tests pin that order.
- **Check-then-act depends on no `await` after the row load.** Adding one between the load and the `UPDATE` would open a race. The `AND user_id = ?` guard keeps ownership safe even then, but the started and conflict checks would still need a transaction.
- **Non-numeric `:id` is unverified.** I am inferring from the code that such an id matches no row. If the `abc` case returns 500, GET and DELETE have the same pre-existing bug — report it, do not fix it in this change.
- **Rows that already break the rules.** A row inserted outside the API (for example off the 15-minute boundary) fails a title-only PATCH with `invalid_time`. This follows from rule 4 and is accepted.
- **Coupling to the stored format.** The merge relies on `parseInstant` accepting `toISOString()` output; the title-only test fails loudly if that changes.

## Open Questions

None. Two readings carried over from revision 2 stand unless you say otherwise:

- "End ≤ start plus 8h+" cannot occur in one body, so the `18:07` case covers `invalid_time` before `too_long`.
- "Bad room plus `{}`" is tested as a body with no recognised key giving `empty_update`.