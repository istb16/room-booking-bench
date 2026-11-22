import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { openDb, seedRooms } from './db.ts';

const db = openDb(process.env.DB_PATH ?? 'room-booking.db');
seedRooms(db);

const port = Number(process.env.PORT ?? 3000);
serve({ fetch: createApp({ db }).fetch, port }, (info) => {
  console.log(`Listening on http://localhost:${info.port}`);
});
