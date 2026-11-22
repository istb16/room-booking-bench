import { createApp } from '../src/app.ts';
import { openDb, seedRooms } from '../src/db.ts';

/** The fixed "now" of the tests: 2026-12-01 09:00 in Tokyo. */
export const NOW = new Date('2026-12-01T09:00:00+09:00');

export function setup() {
  const db = openDb();
  seedRooms(db);
  const app = createApp({ db, now: () => NOW });

  async function call(method: string, path: string, options: { user?: string; body?: unknown } = {}) {
    const headers: Record<string, string> = {};
    if (options.user) headers['X-User-Id'] = options.user;
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await app.request(path, {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }

  return { db, app, call };
}
