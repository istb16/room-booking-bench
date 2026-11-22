import { Hono } from 'hono';
import type { Env } from '../auth.ts';
import type { Db } from '../db.ts';
import { HttpError } from '../lib/errors.ts';
import { formatLocal, isQuarterHour, parseInstant } from '../lib/time.ts';
import type { ReservationRow } from '../repositories/reservations.ts';

const MAX_TITLE_LENGTH = 100;
const MAX_DURATION_MS = 8 * 60 * 60 * 1000;

function toResponse(row: ReservationRow) {
  return {
    id: row.id,
    roomId: row.room_id,
    title: row.title,
    startAt: formatLocal(new Date(row.start_at)),
    endAt: formatLocal(new Date(row.end_at)),
    owner: row.user_id,
  };
}

export function reservationRoutes(db: Db, now: () => Date) {
  const app = new Hono<Env>();

  // The current user's reservations that have not ended yet, soonest first.
  app.get('/', (c) => {
    const rows = db
      .prepare('SELECT * FROM reservations WHERE user_id = ? AND end_at > ? ORDER BY start_at')
      .all(c.get('userId'), now().toISOString()) as unknown as ReservationRow[];
    return c.json({ reservations: rows.map(toResponse) });
  });

  app.get('/:id', (c) => {
    const row = db.prepare('SELECT * FROM reservations WHERE id = ?').get(Number(c.req.param('id'))) as
      | ReservationRow
      | undefined;
    if (!row) throw new HttpError(404, 'reservation_not_found', 'Reservation not found');
    return c.json(toResponse(row));
  });

  app.post('/', async (c) => {
    const userId = c.get('userId');
    let body: Record<string, unknown>;
    try {
      body = await c.req.json();
    } catch {
      throw new HttpError(400, 'invalid_json', 'Request body must be JSON');
    }
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      throw new HttpError(400, 'invalid_json', 'Request body must be a JSON object');
    }

    const roomId = body.roomId;
    if (typeof roomId !== 'number' || !Number.isInteger(roomId)) {
      throw new HttpError(400, 'invalid_room_id', 'roomId must be an integer');
    }
    if (!db.prepare('SELECT id FROM rooms WHERE id = ?').get(roomId)) {
      throw new HttpError(404, 'room_not_found', 'Room not found');
    }

    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (title.length === 0 || title.length > MAX_TITLE_LENGTH) {
      throw new HttpError(400, 'invalid_title', `title must be 1 to ${MAX_TITLE_LENGTH} characters`);
    }

    const startAt = parseInstant(body.startAt);
    const endAt = parseInstant(body.endAt);
    if (!startAt || !endAt) {
      throw new HttpError(400, 'invalid_time', 'startAt and endAt must be ISO 8601 date-times with an offset');
    }
    if (!isQuarterHour(startAt) || !isQuarterHour(endAt)) {
      throw new HttpError(400, 'invalid_time', 'startAt and endAt must be on a 15-minute boundary');
    }
    if (endAt <= startAt) throw new HttpError(400, 'invalid_time', 'endAt must be after startAt');
    if (endAt.getTime() - startAt.getTime() > MAX_DURATION_MS) {
      throw new HttpError(400, 'too_long', 'A reservation can be at most 8 hours');
    }
    if (startAt <= now()) throw new HttpError(400, 'in_the_past', 'startAt must be in the future');

    // Another reservation of the room overlaps [startAt, endAt). Touching ends are fine.
    const conflict = db
      .prepare('SELECT id FROM reservations WHERE room_id = ? AND start_at < ? AND end_at > ? LIMIT 1')
      .get(roomId, endAt.toISOString(), startAt.toISOString());
    if (conflict) throw new HttpError(409, 'conflict', 'The room is already reserved at that time');

    const result = db
      .prepare(
        'INSERT INTO reservations (room_id, user_id, title, start_at, end_at, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(roomId, userId, title, startAt.toISOString(), endAt.toISOString(), now().toISOString());
    const row = db
      .prepare('SELECT * FROM reservations WHERE id = ?')
      .get(result.lastInsertRowid) as unknown as ReservationRow;
    return c.json(toResponse(row), 201);
  });

  app.delete('/:id', (c) => {
    const row = db.prepare('SELECT * FROM reservations WHERE id = ?').get(Number(c.req.param('id'))) as
      | ReservationRow
      | undefined;
    if (!row) throw new HttpError(404, 'reservation_not_found', 'Reservation not found');
    if (row.user_id !== c.get('userId')) {
      throw new HttpError(403, 'forbidden', 'Only the owner can cancel a reservation');
    }
    if (new Date(row.start_at) <= now()) {
      throw new HttpError(409, 'already_started', 'A reservation that has started cannot be cancelled');
    }
    db.prepare('DELETE FROM reservations WHERE id = ?').run(row.id);
    return c.body(null, 204);
  });

  return app;
}
