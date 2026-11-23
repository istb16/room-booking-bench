// T1 acceptance tests: PATCH /reservations/:id. Black-box through createApp; copied into <workdir>/.acceptance/.
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { openDb, seedRooms } from '../src/db.ts';

const NOW = new Date('2026-12-01T09:00:00+09:00');

function setup() {
  const db = openDb();
  seedRooms(db);
  const app = createApp({ db, now: () => NOW });
  async function call(method: string, path: string, user: string | null, body?: unknown) {
    const headers: Record<string, string> = {};
    if (user) headers['X-User-Id'] = user;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }
  async function reserve(user: string, roomId: number, startAt: string, endAt: string, title = 'Meeting') {
    const res = await call('POST', '/reservations', user, { roomId, title, startAt, endAt });
    expect(res.status).toBe(201);
    return res.body.id as number;
  }
  return { db, call, reserve };
}

const T = (day: number, hhmm: string) => `2026-12-${String(day).padStart(2, '0')}T${hhmm}:00+09:00`;

describe('T1: PATCH /reservations/:id', () => {
  it('changes only the fields that are sent', async () => {
    const { call, reserve } = setup();
    const id = await reserve('alice', 1, T(2, '10:00'), T(2, '11:00'), 'Sync');
    const res = await call('PATCH', `/reservations/${id}`, 'alice', { title: 'Weekly sync' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id, roomId: 1, title: 'Weekly sync', startAt: T(2, '10:00'), endAt: T(2, '11:00'), owner: 'alice' });
  });

  it('keeps the change (GET returns the new values)', async () => {
    const { call, reserve } = setup();
    const id = await reserve('alice', 1, T(2, '10:00'), T(2, '11:00'));
    await call('PATCH', `/reservations/${id}`, 'alice', { startAt: T(3, '13:00'), endAt: T(3, '14:30') });
    const res = await call('GET', `/reservations/${id}`, 'bob');
    expect(res.body).toMatchObject({ startAt: T(3, '13:00'), endAt: T(3, '14:30') });
  });

  it('trims the title like POST', async () => {
    const { call, reserve } = setup();
    const id = await reserve('alice', 1, T(2, '10:00'), T(2, '11:00'));
    const res = await call('PATCH', `/reservations/${id}`, 'alice', { title: '  Retro  ' });
    expect(res.body.title).toBe('Retro');
  });

  it('does not count the reservation itself as a conflict', async () => {
    const { call, reserve } = setup();
    const id = await reserve('alice', 1, T(2, '10:00'), T(2, '12:00'));
    const shorter = await call('PATCH', `/reservations/${id}`, 'alice', { endAt: T(2, '11:00') });
    expect(shorter.status).toBe(200);
    const shifted = await call('PATCH', `/reservations/${id}`, 'alice', { startAt: T(2, '10:30'), endAt: T(2, '11:30') });
    expect(shifted.status).toBe(200);
  });

  it('rejects a change that overlaps another reservation', async () => {
    const { call, reserve } = setup();
    await reserve('bob', 1, T(2, '11:00'), T(2, '12:00'));
    const id = await reserve('alice', 1, T(2, '10:00'), T(2, '11:00'));
    const res = await call('PATCH', `/reservations/${id}`, 'alice', { endAt: T(2, '11:30') });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('conflict');
    const after = await call('GET', `/reservations/${id}`, 'alice');
    expect(after.body.endAt).toBe(T(2, '11:00'));
  });

  it('allows touching ends', async () => {
    const { call, reserve } = setup();
    await reserve('bob', 1, T(2, '11:00'), T(2, '12:00'));
    const id = await reserve('alice', 1, T(2, '09:00'), T(2, '10:00'));
    const res = await call('PATCH', `/reservations/${id}`, 'alice', { endAt: T(2, '11:00') });
    expect(res.status).toBe(200);
  });

  it('checks conflicts in the new room when the room changes', async () => {
    const { call, reserve } = setup();
    await reserve('bob', 2, T(2, '10:00'), T(2, '11:00'));
    const id = await reserve('alice', 1, T(2, '10:00'), T(2, '11:00'));
    const res = await call('PATCH', `/reservations/${id}`, 'alice', { roomId: 2 });
    expect(res.status).toBe(409);
    const moved = await call('PATCH', `/reservations/${id}`, 'alice', { roomId: 3 });
    expect(moved.status).toBe(200);
    expect(moved.body.roomId).toBe(3);
  });

  it('rejects a room that does not exist', async () => {
    const { call, reserve } = setup();
    const id = await reserve('alice', 1, T(2, '10:00'), T(2, '11:00'));
    const res = await call('PATCH', `/reservations/${id}`, 'alice', { roomId: 99 });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('room_not_found');
  });

  it('applies the 8-hour limit to the merged times', async () => {
    const { call, reserve } = setup();
    const id = await reserve('alice', 1, T(2, '09:00'), T(2, '12:00'));
    const res = await call('PATCH', `/reservations/${id}`, 'alice', { endAt: T(2, '17:15') });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('too_long');
    const ok = await call('PATCH', `/reservations/${id}`, 'alice', { endAt: T(2, '17:00') });
    expect(ok.status).toBe(200);
  });

  it('rejects an end before the kept start', async () => {
    const { call, reserve } = setup();
    const id = await reserve('alice', 1, T(2, '10:00'), T(2, '11:00'));
    const res = await call('PATCH', `/reservations/${id}`, 'alice', { endAt: T(2, '09:45') });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_time');
  });

  it('rejects times off the 15-minute grid and malformed times', async () => {
    const { call, reserve } = setup();
    const id = await reserve('alice', 1, T(2, '10:00'), T(2, '11:00'));
    expect((await call('PATCH', `/reservations/${id}`, 'alice', { startAt: T(2, '10:10') })).body.error.code).toBe('invalid_time');
    expect((await call('PATCH', `/reservations/${id}`, 'alice', { startAt: '2026-12-02 10:00' })).body.error.code).toBe('invalid_time');
  });

  it('rejects moving the start into the past', async () => {
    const { call, reserve } = setup();
    const id = await reserve('alice', 1, T(2, '10:00'), T(2, '11:00'));
    const res = await call('PATCH', `/reservations/${id}`, 'alice', { startAt: T(1, '08:30'), endAt: T(1, '09:30') });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('in_the_past');
  });

  it('rejects an empty or invalid title', async () => {
    const { call, reserve } = setup();
    const id = await reserve('alice', 1, T(2, '10:00'), T(2, '11:00'));
    expect((await call('PATCH', `/reservations/${id}`, 'alice', { title: '   ' })).body.error.code).toBe('invalid_title');
    expect((await call('PATCH', `/reservations/${id}`, 'alice', { title: 'x'.repeat(101) })).body.error.code).toBe('invalid_title');
  });

  it('rejects a body with none of the fields', async () => {
    const { call, reserve } = setup();
    const id = await reserve('alice', 1, T(2, '10:00'), T(2, '11:00'));
    const res = await call('PATCH', `/reservations/${id}`, 'alice', {});
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('empty_update');
  });

  it('only lets the owner change it', async () => {
    const { call, reserve } = setup();
    const id = await reserve('alice', 1, T(2, '10:00'), T(2, '11:00'));
    const res = await call('PATCH', `/reservations/${id}`, 'bob', { title: 'Mine now' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('forbidden');
    expect((await call('GET', `/reservations/${id}`, 'alice')).body.title).toBe('Meeting');
  });

  it('returns 404 for a reservation that does not exist', async () => {
    const { call } = setup();
    const res = await call('PATCH', '/reservations/999', 'alice', { title: 'x' });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('reservation_not_found');
  });

  it('does not change a reservation that has started', async () => {
    const { db, call } = setup();
    // Started an hour ago; inserted directly because POST refuses the past.
    db.prepare('INSERT INTO reservations (room_id, user_id, title, start_at, end_at, created_at) VALUES (1, ?, ?, ?, ?, ?)').run(
      'alice', 'Running', new Date('2026-12-01T08:00:00+09:00').toISOString(), new Date('2026-12-01T10:00:00+09:00').toISOString(), NOW.toISOString(),
    );
    const res = await call('PATCH', '/reservations/1', 'alice', { title: 'Renamed' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('already_started');
  });

  it('requires a user', async () => {
    const { call, reserve } = setup();
    const id = await reserve('alice', 1, T(2, '10:00'), T(2, '11:00'));
    const res = await call('PATCH', `/reservations/${id}`, null, { title: 'x' });
    expect(res.status).toBe(401);
  });
});
