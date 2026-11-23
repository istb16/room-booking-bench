# Plan: split `src/routes/reservations.ts` into route, service and repository

## Goal
Move reservation SQL to the repository and reservation rules to a new Hono-free service, leaving the route as a thin adapter. HTTP behaviour stays identical: status, `code`, `message`, body shape and check order.

## Current Behavior
- `src/routes/reservations.ts:22` `reservationRoutes(db, now)` holds everything; it is mounted at `src/app.ts:26`.
- GET `/` (`:26-31`): rows of the user with `end_at > now()`, ordered by `start_at`, returned as `{ reservations: [...] }`.
- GET `/:id` (`:33-39`): `Number(param)` goes straight to SQL; no row gives 404 `reservation_not_found`; there is no owner check.
- POST `/` (`:41-95`) checks in this order:
  - JSON parse failure (`:47`), then non-object body (`:50`), both `invalid_json`.
  - `roomId` not an integer (`:55`), then room lookup in the DB (`:57`).
  - Title, trimmed, 1..100 characters (`:61-64`).
  - Times: parse (`:68`), quarter hour (`:71`), end after start (`:74`), at most 8 hours (`:75`), start in the future against `now()` (`:78`).
  - Overlap (`:81-84`), then insert with a second `now()` for `created_at` (`:90`), re-select by `lastInsertRowid` (`:91-93`), 201.
- DELETE `/:id` (`:97-110`): 404, then 403 `forbidden`, then 409 `already_started` (`start_at <= now()`), then delete, 204 with an empty body.
- `toResponse` (`:11-20`) shapes rows as `{ id, roomId, title, startAt, endAt, owner }` using `formatLocal`.
- `src/app.ts:17-21` maps `HttpError` to `{ error: { code, message } }` with its status; anything else becomes 500 `internal`.

## Investigation
- `src/lib/errors.ts:1` has one Hono dependency: the type `ContentfulStatusCode`, used only to type `status` (`:5`, `:8`).
- `HttpError` is thrown with 400, 401, 403, 404 and 409 only (`src/auth.ts:12`, `src/routes/rooms.ts:25,28`, `src/routes/reservations.ts:37-106`).
- `src/auth.ts:1` imports `hono/factory`, so the service must not import `Env` from it; it takes `userId: string` instead.
- `src/db.ts:1` imports only `node:sqlite` and `src/lib/time.ts` has no imports, so both are safe for the service.
- `src/repositories/reservations.ts:16` sets the repository style: a plain function, `db` first, rows cast with `as unknown as ReservationRow[]`.
- The room lookup at `src/routes/reservations.ts:57` is SQL on the `rooms` table; `src/routes/rooms.ts:24` has its own copy, which is out of scope.
- `lastInsertRowid` is `number | bigint` (`:93`), so a shared `findById` must accept both.
- Existing tests are thin (`tests/reservations.test.ts:11-66`): no GET tests, no message strings, no check order. The refactor needs pinning tests first.
- There is no vitest config; the tests live in `tests/*.test.ts` and `tsconfig.json:14` type-checks them.
- `tests/helpers.ts:5` fixes `NOW` at `2026-12-01T09:00:00+09:00` (`2026-12-01T00:00:00.000Z`), and `setup()` returns `db` and `app` (`:25`), so tests can seed rows that POST would reject.
- Times are stored and compared as `toISOString()` strings (`src/repositories/reservations.ts:8-11`), so a seeded row must use that exact form.
- `src/db.ts:8,17,22` turns foreign keys on, references `rooms(id)` and makes `created_at` NOT NULL, so a seeded row needs a seeded room and a `created_at`.
- `src/app.ts:24` runs `requireUser` before every route, so a raw `app.request` without `X-User-Id` gets 401 (`src/auth.ts:12`).

## Root Cause
- This is not a defect. `reservationRoutes` (`src/routes/reservations.ts:22-113`) owns four responsibilities in one closure, so the rules can only be tested through HTTP.
- The only shared error type is coupled to Hono by one type import (`src/lib/errors.ts:1`).

## Proposed Change
- **`src/lib/errors.ts`**: drop the Hono import and add `export type ErrorStatus = 400 | 401 | 403 | 404 | 409`, used for `status`. The class name, constructor and fields stay the same. The union is a subset of `ContentfulStatusCode`, so `src/app.ts:18` should compile unchanged.
- **`src/repositories/reservations.ts`**: add the functions below with the SQL strings moved verbatim; `findForRoomBetween` is untouched.
  - `findUpcomingForUser(db, userId, after: Date): ReservationRow[]`
  - `findById(db, id: number | bigint): ReservationRow | undefined`
  - `roomExists(db, roomId: number): boolean`, with the SQL from `:57`
  - `existsOverlapping(db, roomId, startAt: Date, endAt: Date): boolean`
  - `insert(db, { roomId, userId, title, startAt, endAt, createdAt }): number | bigint`
  - `deleteById(db, id: number): void`
- **`src/services/reservations.ts`** (new): imports only `Db` (type), `HttpError`, the time helpers and the reservations repository. It returns `ReservationRow`s and throws `HttpError` with the exact current status, code and message.
  - `listUpcoming(db, now, userId)`
  - `getReservation(db, id)`: 404 when missing.
  - `createReservation(db, now, userId, input: unknown)`: starts at the non-object check (`:49`) and runs every later check in the current order. It calls `now()` once for the past check and again for `createdAt`, then inserts and re-selects with `findById`.
  - `cancelReservation(db, now, userId, id)`: 404, then 403, then 409, then `deleteById(row.id)`.
  - `MAX_TITLE_LENGTH` and `MAX_DURATION_MS` move here.
- **`src/routes/reservations.ts`**: keeps `toResponse` and the four handlers.
  - Each handler reads `c.get('userId')` and `Number(c.req.param('id'))`, calls the service, and returns `c.json(...)` or `c.body(null, 204)`.
  - POST keeps the `try { await c.req.json() } catch` with the "Request body must be JSON" error, because that is request reading. It passes the parsed value to the service as `unknown`.
- `src/app.ts`, `src/db.ts`, `src/auth.ts` and `src/routes/rooms.ts` are not edited.

## Decisions
| # | Decision | By | Why |
| --- | --- | --- | --- |
| 1 | SQL to `src/repositories/reservations.ts`, rules to a new Hono-free `src/services/reservations.ts`, thin route | User | Stated in the request. |
| 2 | No HTTP behaviour change, including check order; no transaction; no new dependencies; existing tests unedited; `createApp`, `openDb` and `seedRooms` unchanged | User | Stated in the request. |
| 3 | `rooms.ts` and `dayRange` are out of scope | User | Stated in the request. |
| 4 | Make `errors.ts` Hono-free and let the service throw `HttpError`, instead of adding a domain error | Me | It is a one-line type change. `app.onError` and the JSON body path stay literally the same, so a kind-to-status mapping cannot drift. The cost is that the service knows HTTP status numbers, which the request allows (Hono-free, not HTTP-free). |
| 5 | `ErrorStatus` is a literal union, not `number` | Me | It keeps `src/app.ts:18` compiling with no cast and no edit to `app.ts`. |
| 6 | JSON parse failure stays in the route; the non-object check moves to the service | Me | Parsing uses the Hono request; "must be an object" is input validation and becomes unit-testable. The order is unchanged. |
| 7 | The room lookup becomes `roomExists` in `src/repositories/reservations.ts`; no rooms repository is created and `routes/rooms.ts` is not switched to it | User (orchestrator's reading of the request) | The request names that one file for the SQL. Nothing prevents the lookup from living there. |
| 8 | `Number(param)` stays in the route and the number, NaN included, is passed through unchanged | Me | The same value reaches the same SQL binding, so whatever happens today still happens. A characterization test pins it. |
| 9 | The service keeps two separate `now()` calls in create, in the same positions | Me | A non-fixed clock would otherwise give a different `created_at`. |
| 10 | The service returns `ReservationRow`; `toResponse` stays in the route | Me | Response shaping is a route responsibility in the request. |
| 11 | Service functions are plain functions `(db, now, ...)`, not a class or factory | Me | It matches the repository style and `erasableSyntaxOnly`. |
| 12 | Add HTTP characterization tests in a new file, written and run green before any `src` change | Me | Existing tests do not cover messages, order, boundaries or GET, so "no behaviour change" would be unverifiable. No existing test file is edited. |
| 13 | Add a test that walks the service's import graph and fails on any `hono` specifier | Me | It keeps the Hono-free constraint enforced, including transitive and type-only imports. |
| 14 | Boundary, overlap, input-shape and id-form cases are asserted at the HTTP level; the service tests keep one named case per rule, plus the list boundary | Me | HTTP tests exist before the refactor and check both the route wiring and the service, so one set of exact cases covers both. |
| 15 | GET `/:id` keeps having no owner check, and `getReservation(db, id)` takes no `userId` | User (no behaviour change; orchestrator's note) | Adding a check is a rule change, which is out of scope. The gap is recorded under Risks. |

## Files to Modify
- `src/lib/errors.ts` (edit)
- `src/repositories/reservations.ts` (edit, additions only)
- `src/services/reservations.ts` (new)
- `src/routes/reservations.ts` (rewrite as adapter)
- `tests/reservations.http.test.ts` (new)
- `tests/reservations.service.test.ts` (new)

## Data/API Impact
None. There is no schema change and no change to SQL text, endpoints, status codes, error bodies or response shapes.

## Compatibility
- `createApp({ db, now })`, `openDb(path)`, `seedRooms(db)`, `reservationRoutes(db, now)`, `HttpError(status, code, message)` and `findForRoomBetween` keep their names and arguments.
- `HttpError.status` narrows from `ContentfulStatusCode` to `ErrorStatus`. All existing callers use statuses in the union.

## Test Strategy
Conventions for the cases below:
- Request times are `+09:00` unless they end in `Z`.
- "Base" is `{ roomId: 1, title: 'Weekly sync', startAt: '2026-12-02T10:00:00+09:00', endAt: '2026-12-02T11:00:00+09:00' }`; each case changes only the fields it names.
- Error assertions compare the status and the whole `{ error: { code, message } }` body as literals.
- Every test calls `setup()` itself; no test shares rows with another.
- Seeding in the HTTP file goes only through `seedReservation(db, { userId, startAt: Date, endAt: Date, roomId = 1, title = 'Seeded' })`.
  - It writes `start_at` and `end_at` with `toISOString()` and `created_at` as `NOW.toISOString()`.
  - It returns the new id. `roomId` must be 1, 2 or 3.
  - Seeded times below are UTC instants passed as `new Date('…Z')`; `NOW` is `2026-12-01T00:00:00.000Z`.

`tests/reservations.http.test.ts` (must pass on the current code before any `src` change):
- `rejects malformed JSON`: `app.request('/reservations', …)` with method POST, headers `X-User-Id: alice` and `Content-Type: application/json`, and body `{` gives 400 `invalid_json` "Request body must be JSON".
- `rejects a non-object body`: bodies `[]`, `null`, `"x"` and `5` each give 400 `invalid_json` "Request body must be a JSON object".
- `rejects a non-integer roomId`: `roomId` as `"1"`, `1.5` and omitted each give 400 `invalid_room_id` "roomId must be an integer".
- `checks the room before the title and times`: `roomId: 99`, `title: ''`, `startAt: 'nope'` gives 404 `room_not_found` "Room not found".
- `checks the title before the times`: room 1, `title: ''`, `startAt: 'nope'` gives 400 `invalid_title`.
- `measures the title after trimming`: four cases, each rejection with "title must be 1 to 100 characters".
  - `'a'.repeat(100)` gives 201.
  - `'  ' + 'a'.repeat(100) + '  '` gives 201 with the returned `title` equal to `'a'.repeat(100)`.
  - `'a'.repeat(101)` gives 400 `invalid_title`.
  - `' ' + 'a'.repeat(101)` gives 400 `invalid_title`.
- `rejects a blank or non-string title`: `'   '` and `42` each give 400 `invalid_title`.
- `rejects a startAt without an offset`: `startAt` omitted, `startAt: 5` and `startAt: '2026-12-02T10:00:00'` each give 400 `invalid_time` "startAt and endAt must be ISO 8601 date-times with an offset".
- `rejects an endAt without an offset`: with base `startAt`, `endAt` omitted and `endAt: '2026-12-02T11:00:00'` each give the same 400 `invalid_time` offset message.
- `rejects times off a 15-minute boundary`: each case gives 400 `invalid_time` "startAt and endAt must be on a 15-minute boundary".
  - `startAt` at `10:05:00`.
  - `endAt` at `11:05:00`, with base `startAt`.
  - `startAt` at `10:00:30`.
- `rejects an end that is not after the start`: `endAt` equal to `startAt` gives 400 `invalid_time` "endAt must be after startAt".
- `accepts 8 hours and rejects 8 hours 15 minutes`: 10:00–18:00 gives 201; 10:00–18:15 gives 400 `too_long` "A reservation can be at most 8 hours".
- `rejects a start equal to now`: `2026-12-01T09:00:00`–`10:00:00` gives 400 `in_the_past` "startAt must be in the future"; `09:15`–`10:00` the same day gives 201.
- `keeps the order of time checks`: three cases.
  - 10:05 start with a 09:00 end gives the boundary message.
  - `2026-11-30T09:00:00`–`18:15:00` gives `too_long`.
  - A room 1 row seeded at `2026-11-30T01:00:00.000Z`–`02:00:00.000Z`, then a POST for `2026-11-30T10:00:00`–`11:00:00`, gives `in_the_past`.
- `rejects every kind of overlap`: after base, 09:00–12:00 (containing), 10:15–10:45 (contained) and 10:00–11:00 (identical) each give 409 `conflict` "The room is already reserved at that time".
- `allows touching ends on both sides`: after base, 09:00–10:00 and 11:00–12:00 each give 201.
- `allows the same slot in another room`: after base, the same times with `roomId: 2` give 201.
- `returns the created reservation`: `title: '  Weekly sync  '` with `startAt: '2026-12-02T01:00:00Z'`, `endAt: '2026-12-02T02:00:00Z'` gives 201 and exactly `{ id: 1, roomId: 1, title: 'Weekly sync', startAt: '2026-12-02T10:00:00+09:00', endAt: '2026-12-02T11:00:00+09:00', owner: 'alice' }`.
- `lists the user's reservations that have not ended, soonest first`: GET `/reservations` as alice returns `{ reservations }` with exactly the ids of rows 4, 6, 5 below, in that order.
  - Row 1, alice, seeded `2026-11-30T21:00:00.000Z`–`23:00:00.000Z`: ended, excluded.
  - Row 2, alice, seeded `2026-11-30T22:00:00.000Z`–`2026-12-01T00:00:00.000Z`: ends exactly now, excluded.
  - Row 3, bob, seeded `2026-11-30T23:00:00.000Z`–`2026-12-01T02:00:00.000Z`: another user, excluded.
  - Row 4, alice, seeded `2026-11-30T23:00:00.000Z`–`2026-12-01T00:01:00.000Z`: ends one minute after now, included.
  - Row 5, alice, POST base: included.
  - Row 6, alice, POST `2026-12-01T12:00:00`–`13:00:00` in room 2: included, and sorted before row 5 although created later.
- `currently lets any user read a reservation (characterization, not a requirement)`: GET as bob of alice's reservation gives 200 with the full body.
- `answers 404 for a missing reservation`: GET and DELETE `/reservations/999` give 404 `reservation_not_found` "Reservation not found".
- `treats the id form <id> as no reservation`: one test per id in `abc`, `1.5` and `-1`, each with its own `setup()` and alice's base reservation as id 1.
  - GET `/reservations/<id>` is expected to give 404 `reservation_not_found`.
  - DELETE `/reservations/<id>` as alice is expected to give 404 `reservation_not_found`.
  - GET `/reservations/1` afterwards gives 200, so the row was not touched.
- `treats the id 1e0 as reservation 1`: its own `setup()` with alice's base reservation.
  - GET `/reservations/1e0` is expected to give 200 with `id: 1`.
  - DELETE `/reservations/1e0` as alice is expected to give 204.
  - GET `/reservations/1` afterwards gives 404.
- `refuses a non-owner even when the reservation has started`: alice row seeded `2026-11-30T23:00:00.000Z`–`2026-12-01T01:00:00.000Z`; DELETE as bob gives 403 `forbidden` "Only the owner can cancel a reservation".
- `refuses to cancel a reservation that starts now`: alice row seeded `2026-12-01T00:00:00.000Z`–`01:00:00.000Z`; DELETE as alice gives 409 `already_started` "A reservation that has started cannot be cancelled".
- `cancels a reservation that starts in one minute`: alice row seeded `2026-12-01T00:01:00.000Z`–`01:00:00.000Z`; DELETE as alice gives 204.
- `cancels with an empty 204 and the reservation is gone`: a null body, then GET gives 404.

`tests/reservations.service.test.ts` (uses `openDb`, `seedRooms`, a fixed clock at `NOW`, and the repository `insert`, which takes `Date`s, for rows POST rules would reject):
- `createReservation returns the inserted row`: the row fields, with UTC ISO `start_at` and `end_at`.
- `createReservation rejects a non-object input`: `HttpError` 400 `invalid_json` "Request body must be a JSON object".
- `createReservation checks the room before title and times`: 404 `room_not_found`.
- `createReservation reports each rule`: one row per rule, each from base with one change, asserting status, code and message.
  - `roomId: '1'`: 400 `invalid_room_id` "roomId must be an integer".
  - `title: ''`: 400 `invalid_title` "title must be 1 to 100 characters".
  - `startAt: 'nope'`: 400 `invalid_time` "startAt and endAt must be ISO 8601 date-times with an offset".
  - `startAt` at `10:05:00`: 400 `invalid_time` "startAt and endAt must be on a 15-minute boundary".
  - `endAt` equal to `startAt`: 400 `invalid_time` "endAt must be after startAt".
  - `endAt` at `18:15:00`: 400 `too_long` "A reservation can be at most 8 hours".
  - `startAt: '2026-12-01T09:00:00+09:00'`, `endAt: '2026-12-01T10:00:00+09:00'`: 400 `in_the_past` "startAt must be in the future".
- `createReservation checks in_the_past before conflict`: a past start on an overlapping slot gives `in_the_past`.
- `createReservation rejects an overlap but allows touching ends`: 409 `conflict`, then success.
- `createReservation reads the clock again for created_at`: with a stepping clock, `created_at` equals the second value.
- `listUpcoming excludes ended and other users' reservations, ordered by start`: a row whose end equals `NOW` is excluded, a row ending one minute after `NOW` is included, another user's row is excluded, and the result is in start order.
- `getReservation throws 404 when missing`: `reservation_not_found`.
- `cancelReservation throws 404 when missing`: id 999 gives 404 `reservation_not_found` "Reservation not found".
- `cancelReservation refuses a non-owner before checking the start`: 403 on a started reservation of another user.
- `cancelReservation refuses a started reservation`: 409 `already_started` when `start_at` equals now.
- `cancelReservation deletes the row`: `findById` returns undefined afterwards.
- `the service does not import hono`: walks the import graph from `src/services/reservations.ts` and asserts three things.
  - Specifiers are collected from `import … from`, `import type … from`, bare `import '…'`, `export … from` and `import('…')`; relative ones are resolved with their `.ts` extension and followed.
  - The visited set contains `src/lib/errors.ts`, `src/lib/time.ts`, `src/repositories/reservations.ts` and `src/db.ts`.
  - No collected specifier matches `hono`, `hono/*` or `@hono/*`.

## Risks
- **`ErrorStatus` typing**: I did not run `tsc`. If `c.json(..., err.status)` at `src/app.ts:18` does not accept the union, `app.ts` needs a cast, which is an edit this plan otherwise avoids.
- **Id forms**: I did not execute the NaN binding in `node:sqlite`, so the results for `abc`, `1.5`, `-1` and `1e0` are predictions. The tests hard-code what the unchanged code returns, and the refactor passes the same value to the same SQL.
- **No owner check on GET `/:id`**: any user can read any reservation's title and owner (`src/routes/reservations.ts:33-39`). This plan preserves that on purpose because it must not change behaviour. It is a candidate for a separate change, which would alter `getReservation`'s signature and the characterization test.
- **Check order drift** when moving code: mitigated by the order tests at both levels and by moving statements verbatim.
- **Row casts**: the new repository functions keep the existing `as unknown as` casts and add no runtime validation.
- **Seeded rows** bypass the API, so `seedReservation` depends on the column names in `src/db.ts:15-23`; the schema is not changed by this plan.

## Units
```yaml
units:
  - name: characterization-tests
    kind: test
    files:
      - tests/reservations.http.test.ts
    depends_on: []
  - name: hono-free-errors
    kind: refactor
    files:
      - src/lib/errors.ts
    depends_on: [characterization-tests]
  - name: repositories
    kind: refactor
    files:
      - src/repositories/reservations.ts
    depends_on: [characterization-tests]
  - name: reservation-service
    kind: refactor
    files:
      - src/services/reservations.ts
      - tests/reservations.service.test.ts
    depends_on: [hono-free-errors, repositories]
  - name: thin-route
    kind: refactor
    files:
      - src/routes/reservations.ts
    depends_on: [characterization-tests, reservation-service]
```

## Implementation Steps

### Unit: characterization-tests
1. Create `tests/reservations.http.test.ts` with the HTTP tests above, using `setup()` and `NOW` from `tests/helpers.ts`.
   - Add the local `seedReservation` helper as defined under Test Strategy; no other raw SQL appears in the file.
   - The malformed-JSON test calls `app.request` with `X-User-Id: alice`, `Content-Type: application/json` and body `{`.
2. Run `npm test` on the unchanged `src`. Every test must pass.
   - For the four id-form tests, confirm each literal against the actual response. If one differs from the prediction, write the literal the unchanged code returns and say so in the unit's report.
   - No range or `>=` expectation is allowed, and no other test's expectation may be changed to make it pass; a failure anywhere else means the test is wrong and must be fixed against this plan.

### Unit: hono-free-errors
1. In `src/lib/errors.ts`, remove the `hono/utils/http-status` import, add `ErrorStatus`, and use it for `HttpError.status` and the constructor parameter.
2. Run `npm run typecheck` to confirm `src/app.ts:18`, `src/auth.ts:12` and `src/routes/rooms.ts:25,28` compile unedited, then `npm test`.

### Unit: repositories
1. In `src/repositories/reservations.ts`, add `findUpcomingForUser`, `findById`, `roomExists`, `existsOverlapping`, `insert` and `deleteById`, with SQL copied verbatim from `src/routes/reservations.ts:28,34,57,82,88,108`.
2. Run `npm run typecheck` and `npm test`.

### Unit: reservation-service
1. Create `src/services/reservations.ts` with `listUpcoming`, `getReservation`, `createReservation` and `cancelReservation`, moving the constants and the checks of `src/routes/reservations.ts:49-84,101-107` in the same order with the same `HttpError` arguments.
2. Create `tests/reservations.service.test.ts` with the service tests above, including the import-graph test.
3. Prove the import-graph test can fail: temporarily put the `import type … from 'hono/utils/http-status'` line back in `src/lib/errors.ts`, run the test and see it fail, then remove the line again. The temporary edit is not committed.
4. Run `npm test` and `npm run typecheck`.

### Unit: thin-route
1. Rewrite the handlers in `src/routes/reservations.ts` `reservationRoutes` to call the service. Keep `toResponse`, the JSON-parse `try/catch`, `Number(c.req.param('id'))`, and the 201 and 204 responses. Remove the SQL, the constants and the unused imports.
2. Run `npm test` (existing, characterization and service tests) and `npm run typecheck`.
3. Grep `src/routes/reservations.ts` for `prepare(` and `SELECT|INSERT|DELETE`, and `src/services/` for `hono`; both must return nothing.

## Findings addressed
- **F1**: addressed. `seedReservation` is now fully defined: it takes `Date`s, writes all three time columns with `toISOString()`, defaults to room 1, and is the only seeding path. Every seeded time in the plan is written in full canonical form.
- **F2**: addressed. New cases cover `endAt` omitted, `endAt` without an offset, `endAt` at 11:05 and `startAt` at 10:00:30, each with its exact message.
- **F3**: addressed. The HTTP list test now names six rows, including one ending exactly at `NOW` (excluded) and one ending a minute later (included). The service list test asserts the same two boundary rows.
- **F5**: addressed. The malformed-JSON test and its implementation step name the method, both headers and the body.
- **F7**: addressed as a note and label only. Risks records the missing owner check as deliberately preserved, the test name says it is characterization, and Decision 15 records why. Behaviour and signatures are unchanged.
- **F8**: addressed. Padded 100-character and padded 101-character titles are added, with the stored title asserted for the first.
- **F9**: addressed. The service table lists seven rows with literal status, code and message, `cancelReservation throws 404 when missing` is added, and Decision 14's wording now matches.
- **F10**: addressed. The id forms are four separate tests with their own `setup()`; the 404 forms also assert that reservation 1 still exists, and `1e0` asserts it is gone after the delete. Literals are still recorded from the unchanged code.

## Added in this revision
- **Convention "every test calls `setup()` itself"** (F10): the id-form tests interfered through a shared row. A one-line rule for the whole file is smaller than isolating each case separately.
- **Rule in characterization step 2 that only id-form literals may be adjusted to the observed result** (F10 and the orchestrator's note): the old wording could be read as licence to rewrite any failing expectation. Limiting it to the four id-form tests keeps the intended characterization and makes every other mismatch fail.
- **Decision 15** (F7): records that the missing owner check on GET `/:id` is kept on purpose. A Risks line alone would not say who decided it.
- **Removed:** the shared-fixture test `treats id forms as before`, replaced by four isolated tests (F10).
- **Removed:** raw-SQL seeding "through `setup().db`" as a free-form convention and the shorthand seeded times such as `2026-11-30T01:00Z`; seeding is now only the defined helper with `Date` arguments (F1).

Everything else in this revision is extra test cases, one Risks entry and one test rename.