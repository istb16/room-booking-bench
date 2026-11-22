import { Hono } from 'hono';
import type { Env } from '../auth.ts';
import type { Db } from '../db.ts';
import { HttpError } from '../lib/errors.ts';
import { dayRange, formatLocal, isValidDate } from '../lib/time.ts';
import { findForRoomBetween } from '../repositories/reservations.ts';

interface Interval {
  start: Date;
  end: Date;
}

export function roomRoutes(db: Db) {
  const app = new Hono<Env>();

  app.get('/', (c) => {
    const rooms = db.prepare('SELECT id, name, capacity FROM rooms ORDER BY id').all();
    return c.json({ rooms });
  });

  // Busy and free time of a room on one day (in the building's time zone).
  app.get('/:id/availability', (c) => {
    const roomId = Number(c.req.param('id'));
    const room = Number.isInteger(roomId) ? db.prepare('SELECT id FROM rooms WHERE id = ?').get(roomId) : undefined;
    if (!room) throw new HttpError(404, 'room_not_found', 'Room not found');

    const date = c.req.query('date');
    if (!isValidDate(date)) throw new HttpError(400, 'invalid_date', 'date must be YYYY-MM-DD');

    const { from, to } = dayRange(date);
    const rows = findForRoomBetween(db, roomId, from, to);

    // Clip each reservation to the day.
    const busy = rows.map((row) => ({
      reservationId: row.id,
      title: row.title,
      start: new Date(Math.max(new Date(row.start_at).getTime(), from.getTime())),
      end: new Date(Math.min(new Date(row.end_at).getTime(), to.getTime())),
    }));

    const free: Interval[] = [];
    let cursor = from;
    for (const slot of busy) {
      if (slot.start > cursor) free.push({ start: cursor, end: slot.start });
      if (slot.end > cursor) cursor = slot.end;
    }
    if (cursor < to) free.push({ start: cursor, end: to });

    return c.json({
      roomId,
      date,
      busy: busy.map((slot) => ({
        reservationId: slot.reservationId,
        title: slot.title,
        startAt: formatLocal(slot.start),
        endAt: formatLocal(slot.end),
      })),
      free: free.map((slot) => ({ startAt: formatLocal(slot.start), endAt: formatLocal(slot.end) })),
    });
  });

  return app;
}
