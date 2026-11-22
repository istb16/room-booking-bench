import { Hono } from 'hono';
import { requireUser, type Env } from './auth.ts';
import type { Db } from './db.ts';
import { HttpError } from './lib/errors.ts';
import { reservationRoutes } from './routes/reservations.ts';
import { roomRoutes } from './routes/rooms.ts';

export interface AppOptions {
  db: Db;
  /** The current time; tests pass a fixed clock. */
  now?: () => Date;
}

export function createApp({ db, now = () => new Date() }: AppOptions) {
  const app = new Hono<Env>();

  app.onError((err, c) => {
    if (err instanceof HttpError) return c.json({ error: { code: err.code, message: err.message } }, err.status);
    console.error(err);
    return c.json({ error: { code: 'internal', message: 'Internal server error' } }, 500);
  });
  app.notFound((c) => c.json({ error: { code: 'not_found', message: 'Not found' } }, 404));

  app.use('*', requireUser);
  app.route('/rooms', roomRoutes(db));
  app.route('/reservations', reservationRoutes(db, now));
  return app;
}
