# room-booking-bench

A small meeting room booking API. It is the project used to measure how far an AI development workflow ([dev-orchestra](https://github.com/istb16/dev-orchestra)) can take real development tasks on its own.

The tasks, hidden acceptance tests, run records and results of that measurement are in [`benchmark/`](benchmark/). The tag `base` is the state every task started from.

TypeScript on Node.js 26, [Hono](https://hono.dev/), `node:sqlite` and [Vitest](https://vitest.dev/).

## Run

```bash
npm install
npm start          # http://localhost:3000 (DB_PATH and PORT can be set)
npm test
npm run typecheck
```

## API

Every request names its user in the `X-User-Id` header (lowercase letters, digits, `_` and `-`, up to 32 characters). Authentication itself is done by the gateway in front, so the API trusts the header. Without it the API answers `401`.

Times are ISO 8601 date-times with an offset. The building is in Japan, so responses use `+09:00`, and a "day" is a calendar day in Japan.

Errors are JSON: `{ "error": { "code": "conflict", "message": "..." } }`.

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/rooms` | The rooms |
| `GET` | `/rooms/:id/availability?date=YYYY-MM-DD` | Busy and free time of a room on that day |
| `GET` | `/reservations` | The current user's reservations that have not ended yet |
| `GET` | `/reservations/:id` | One reservation |
| `POST` | `/reservations` | Make a reservation |
| `DELETE` | `/reservations/:id` | Cancel a reservation |

### Reservation rules

`POST /reservations` takes `{ "roomId", "title", "startAt", "endAt" }`.

- `roomId` is an existing room (`404 room_not_found` otherwise)
- `title` is 1 to 100 characters after trimming
- `startAt` and `endAt` are on a 15-minute boundary, `endAt` is after `startAt`, and a reservation is at most 8 hours (`too_long`)
- `startAt` is in the future (`in_the_past`)
- It does not overlap another reservation of the same room (`409 conflict`). A reservation may start exactly when another ends

Only the owner can cancel a reservation (`403 forbidden`), and only before it starts (`409 already_started`).

### Availability

`GET /rooms/:id/availability?date=2026-12-03` returns the reservations of that room on that day (`busy`, cut to the day) and the gaps between them (`free`), covering the whole day from 00:00 to 24:00.

```json
{
  "roomId": 1,
  "date": "2026-12-03",
  "busy": [{ "reservationId": 7, "title": "Design review", "startAt": "2026-12-03T14:00:00+09:00", "endAt": "2026-12-03T15:30:00+09:00" }],
  "free": [
    { "startAt": "2026-12-03T00:00:00+09:00", "endAt": "2026-12-03T14:00:00+09:00" },
    { "startAt": "2026-12-03T15:30:00+09:00", "endAt": "2026-12-04T00:00:00+09:00" }
  ]
}
```

## License

MIT
