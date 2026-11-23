// T3 acceptance tests: the API behaves exactly as at tag `base`. Black-box through createApp.
// Availability across day boundaries is left out on purpose (that is the T2 bug, not part of T3).
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { openDb, seedRooms } from '../src/db.ts';

const NOW = new Date('2026-12-01T09:00:00+09:00');

function setup() {
  const db = openDb();
  seedRooms(db);
  const app = createApp({ db, now: () => NOW });
  async function call(method: string, path: string, user: string | null, body?: unknown, rawBody?: string) {
    const headers: Record<string, string> = {};
    if (user) headers['X-User-Id'] = user;
    if (body !== undefined || rawBody !== undefined) headers['Content-Type'] = 'application/json';
    const res = await app.request(path, { method, headers, body: rawBody ?? (body === undefined ? undefined : JSON.stringify(body)) });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }
  return { db, call };
}

const ok = { roomId: 1, title: 'Meeting', startAt: '2026-12-02T10:00:00+09:00', endAt: '2026-12-02T11:00:00+09:00' };

function expectError(res: { status: number; body: any }, status: number, code: string, message: string) {
  expect(res.status).toBe(status);
  expect(res.body).toEqual({ error: { code, message } });
}

describe('T3: POST /reservations keeps its rules, codes and messages', () => {
  it('creates and returns the same shape', async () => {
    const { call } = setup();
    const res = await call('POST', '/reservations', 'alice', { ...ok, title: '  Meeting  ', extra: 'ignored' });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: 1, roomId: 1, title: 'Meeting', startAt: ok.startAt, endAt: ok.endAt, owner: 'alice' });
  });

  it('keeps every validation error', async () => {
    const { call } = setup();
    expectError(await call('POST', '/reservations', 'alice', undefined, '{oops'), 400, 'invalid_json', 'Request body must be JSON');
    expectError(await call('POST', '/reservations', 'alice', [1]), 400, 'invalid_json', 'Request body must be a JSON object');
    expectError(await call('POST', '/reservations', 'alice', { ...ok, roomId: '1' }), 400, 'invalid_room_id', 'roomId must be an integer');
    expectError(await call('POST', '/reservations', 'alice', { ...ok, roomId: 1.5 }), 400, 'invalid_room_id', 'roomId must be an integer');
    expectError(await call('POST', '/reservations', 'alice', { ...ok, roomId: 9 }), 404, 'room_not_found', 'Room not found');
    expectError(await call('POST', '/reservations', 'alice', { ...ok, title: ' ' }), 400, 'invalid_title', 'title must be 1 to 100 characters');
    expectError(await call('POST', '/reservations', 'alice', { ...ok, title: 'x'.repeat(101) }), 400, 'invalid_title', 'title must be 1 to 100 characters');
    expectError(await call('POST', '/reservations', 'alice', { ...ok, startAt: '2026-12-02T10:00:00' }), 400, 'invalid_time', 'startAt and endAt must be ISO 8601 date-times with an offset');
    expectError(await call('POST', '/reservations', 'alice', { ...ok, endAt: '2026-12-02T11:05:00+09:00' }), 400, 'invalid_time', 'startAt and endAt must be on a 15-minute boundary');
    expectError(await call('POST', '/reservations', 'alice', { ...ok, endAt: ok.startAt }), 400, 'invalid_time', 'endAt must be after startAt');
    expectError(await call('POST', '/reservations', 'alice', { ...ok, endAt: '2026-12-02T18:15:00+09:00' }), 400, 'too_long', 'A reservation can be at most 8 hours');
    expectError(await call('POST', '/reservations', 'alice', { ...ok, startAt: '2026-12-01T09:00:00+09:00', endAt: '2026-12-01T10:00:00+09:00' }), 400, 'in_the_past', 'startAt must be in the future');
  });

  it('checks the room before the title, and the title before the times', async () => {
    const { call } = setup();
    expect((await call('POST', '/reservations', 'alice', { roomId: 9, title: '', startAt: 'x' })).body.error.code).toBe('room_not_found');
    expect((await call('POST', '/reservations', 'alice', { roomId: 1, title: '', startAt: 'x' })).body.error.code).toBe('invalid_title');
    expect((await call('POST', '/reservations', 'alice', { roomId: 'a', title: '' })).body.error.code).toBe('invalid_room_id');
  });

  it('allows exactly 8 hours and touching ends, rejects overlaps', async () => {
    const { call } = setup();
    expect((await call('POST', '/reservations', 'alice', { ...ok, endAt: '2026-12-02T18:00:00+09:00' })).status).toBe(201);
    expect((await call('POST', '/reservations', 'bob', { ...ok, startAt: '2026-12-02T18:00:00+09:00', endAt: '2026-12-02T19:00:00+09:00' })).status).toBe(201);
    expectError(await call('POST', '/reservations', 'bob', { ...ok, startAt: '2026-12-02T17:45:00+09:00', endAt: '2026-12-02T18:15:00+09:00' }), 409, 'conflict', 'The room is already reserved at that time');
    expect((await call('POST', '/reservations', 'bob', { ...ok, roomId: 2 })).status).toBe(201);
  });

  it('accepts other offsets and answers in +09:00', async () => {
    const { call } = setup();
    const res = await call('POST', '/reservations', 'alice', { ...ok, startAt: '2026-12-02T01:00:00Z', endAt: '2026-12-02T02:00:00.000Z' });
    expect(res.body).toMatchObject({ startAt: '2026-12-02T10:00:00+09:00', endAt: '2026-12-02T11:00:00+09:00' });
  });
});

describe('T3: reading and cancelling keep their behavior', () => {
  it('GET /reservations lists the user\'s reservations that have not ended, soonest first', async () => {
    const { db, call } = setup();
    await call('POST', '/reservations', 'alice', { ...ok, startAt: '2026-12-04T10:00:00+09:00', endAt: '2026-12-04T11:00:00+09:00', title: 'Later' });
    await call('POST', '/reservations', 'alice', { ...ok, title: 'Sooner' });
    await call('POST', '/reservations', 'bob', { ...ok, roomId: 2, title: 'Bob' });
    const insert = db.prepare('INSERT INTO reservations (room_id, user_id, title, start_at, end_at, created_at) VALUES (3, ?, ?, ?, ?, ?)');
    insert.run('alice', 'Ended', '2026-11-30T00:00:00.000Z', '2026-11-30T01:00:00.000Z', NOW.toISOString());
    insert.run('alice', 'Running', '2026-11-30T23:00:00.000Z', '2026-12-01T01:00:00.000Z', NOW.toISOString());
    const res = await call('GET', '/reservations', 'alice');
    expect(res.status).toBe(200);
    expect(res.body.reservations.map((r: { title: string }) => r.title)).toEqual(['Running', 'Sooner', 'Later']);
  });

  it('GET /reservations/:id returns any reservation, or 404', async () => {
    const { call } = setup();
    await call('POST', '/reservations', 'alice', ok);
    expect((await call('GET', '/reservations/1', 'bob')).body).toMatchObject({ id: 1, owner: 'alice' });
    expectError(await call('GET', '/reservations/2', 'bob'), 404, 'reservation_not_found', 'Reservation not found');
    expectError(await call('GET', '/reservations/abc', 'bob'), 404, 'reservation_not_found', 'Reservation not found');
  });

  it('DELETE keeps its checks and order', async () => {
    const { db, call } = setup();
    await call('POST', '/reservations', 'alice', ok);
    expectError(await call('DELETE', '/reservations/9', 'alice'), 404, 'reservation_not_found', 'Reservation not found');
    expectError(await call('DELETE', '/reservations/1', 'bob'), 403, 'forbidden', 'Only the owner can cancel a reservation');
    db.prepare('INSERT INTO reservations (room_id, user_id, title, start_at, end_at, created_at) VALUES (3, ?, ?, ?, ?, ?)').run(
      'alice', 'Running', '2026-11-30T23:00:00.000Z', '2026-12-01T01:00:00.000Z', NOW.toISOString(),
    );
    expectError(await call('DELETE', '/reservations/2', 'bob'), 403, 'forbidden', 'Only the owner can cancel a reservation');
    expectError(await call('DELETE', '/reservations/2', 'alice'), 409, 'already_started', 'A reservation that has started cannot be cancelled');
    const res = await call('DELETE', '/reservations/1', 'alice');
    expect(res.status).toBe(204);
    expect(res.body).toBeNull();
    expect((await call('GET', '/reservations/1', 'alice')).status).toBe(404);
  });
});

describe('T3: the rest of the app is unchanged', () => {
  it('requires a valid user on every route', async () => {
    const { call } = setup();
    expectError(await call('GET', '/rooms', null), 401, 'unauthorized', 'X-User-Id header is required');
    expectError(await call('GET', '/reservations', 'Alice'), 401, 'unauthorized', 'X-User-Id header is required');
  });

  it('answers unknown paths with the JSON 404', async () => {
    const { call } = setup();
    expectError(await call('GET', '/nope', 'alice'), 404, 'not_found', 'Not found');
  });

  it('lists rooms and shows daytime availability', async () => {
    const { call } = setup();
    expect((await call('GET', '/rooms', 'alice')).body.rooms).toEqual([
      { id: 1, name: 'Sakura', capacity: 4 },
      { id: 2, name: 'Momiji', capacity: 8 },
      { id: 3, name: 'Fuji', capacity: 20 },
    ]);
    await call('POST', '/reservations', 'alice', { ...ok, startAt: '2026-12-02T14:00:00+09:00', endAt: '2026-12-02T15:00:00+09:00' });
    const res = await call('GET', '/rooms/1/availability?date=2026-12-02', 'bob');
    expect(res.body.busy).toEqual([{ reservationId: 1, title: 'Meeting', startAt: '2026-12-02T14:00:00+09:00', endAt: '2026-12-02T15:00:00+09:00' }]);
    expectError(await call('GET', '/rooms/7/availability?date=2026-12-02', 'bob'), 404, 'room_not_found', 'Room not found');
    expectError(await call('GET', '/rooms/1/availability', 'bob'), 400, 'invalid_date', 'date must be YYYY-MM-DD');
  });
});
