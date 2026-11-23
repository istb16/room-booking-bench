// T4 acceptance tests: weekly series. Black-box through createApp.
// [stated] = written in the request. [hidden] = only in the true spec (S1-S9 in tasks/T4.md).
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
  async function series(user: string, body: Record<string, unknown>) {
    return call('POST', '/reservations/recurring', user, { ...weekly, ...body });
  }
  return { db, call, series };
}

// Wednesdays 10:00-11:00 from 2026-12-02.
const weekly = { roomId: 1, title: 'Weekly sync', startAt: '2026-12-02T10:00:00+09:00', endAt: '2026-12-02T11:00:00+09:00', count: 4 };
const starts = (reservations: { startAt: string }[]) => reservations.map((r) => r.startAt);

describe('T4 [stated]: creating a weekly series', () => {
  it('creates count reservations a week apart, in date order', async () => {
    const { series } = setup();
    const res = await series('alice', {});
    expect(res.status).toBe(201);
    expect(typeof res.body.seriesId === 'number' || typeof res.body.seriesId === 'string').toBe(true);
    expect(starts(res.body.reservations)).toEqual([
      '2026-12-02T10:00:00+09:00',
      '2026-12-09T10:00:00+09:00',
      '2026-12-16T10:00:00+09:00',
      '2026-12-23T10:00:00+09:00',
    ]);
    expect(res.body.reservations[3]).toMatchObject({ roomId: 1, title: 'Weekly sync', endAt: '2026-12-23T11:00:00+09:00', owner: 'alice' });
  });

  it('crosses a month and a year boundary at the same local time', async () => {
    const { series } = setup();
    const res = await series('alice', { startAt: '2026-12-30T23:00:00+09:00', endAt: '2026-12-31T00:30:00+09:00', count: 2 });
    expect(res.status).toBe(201);
    expect(res.body.reservations.map((r: { startAt: string; endAt: string }) => [r.startAt, r.endAt])).toEqual([
      ['2026-12-30T23:00:00+09:00', '2026-12-31T00:30:00+09:00'],
      ['2027-01-06T23:00:00+09:00', '2027-01-07T00:30:00+09:00'],
    ]);
  });

  it('shows the reservations like any other (GET, list)', async () => {
    const { call, series } = setup();
    const res = await series('alice', {});
    const id = res.body.reservations[1].id;
    expect((await call('GET', `/reservations/${id}`, 'bob')).body).toMatchObject({ startAt: '2026-12-09T10:00:00+09:00', owner: 'alice' });
    expect((await call('GET', '/reservations', 'alice')).body.reservations).toHaveLength(4);
  });

  it('cancels the series with DELETE /reservations/series/:seriesId', async () => {
    const { call, series } = setup();
    const res = await series('alice', {});
    const del = await call('DELETE', `/reservations/series/${res.body.seriesId}`, 'alice');
    expect(del.status).toBeLessThan(300);
    expect((await call('GET', '/reservations', 'alice')).body.reservations).toHaveLength(0);
  });

  it('requires a user', async () => {
    const { call } = setup();
    expect((await call('POST', '/reservations/recurring', null, weekly)).status).toBe(401);
  });
});

describe('T4 [hidden] S1: count is 2 to 26', () => {
  it('accepts 2 and 26', async () => {
    const { series } = setup();
    expect((await series('alice', { count: 2 })).status).toBe(201);
    expect((await series('alice', { roomId: 2, count: 26 })).body.reservations).toHaveLength(26);
  });

  it('rejects 1, 27, a fraction and a string with invalid_count', async () => {
    const { series } = setup();
    for (const count of [1, 27, 2.5, '4', 0, -3]) {
      const res = await series('alice', { count });
      expect(res.status, `count ${count}`).toBe(400);
      expect(res.body.error.code, `count ${count}`).toBe('invalid_count');
    }
  });
});

describe('T4 [hidden] S2: every occurrence follows the rules of a single reservation', () => {
  it('uses the same error codes', async () => {
    const { series } = setup();
    expect((await series('alice', { roomId: 99 })).body.error.code).toBe('room_not_found');
    expect((await series('alice', { title: ' ' })).body.error.code).toBe('invalid_title');
    expect((await series('alice', { startAt: '2026-12-02T10:05:00+09:00' })).body.error.code).toBe('invalid_time');
    expect((await series('alice', { endAt: '2026-12-02T18:15:00+09:00' })).body.error.code).toBe('too_long');
    expect((await series('alice', { startAt: '2026-11-25T10:00:00+09:00', endAt: '2026-11-25T11:00:00+09:00' })).body.error.code).toBe('in_the_past');
  });
});

describe('T4 [hidden] S3: a conflict creates nothing and names the clashing weeks', () => {
  it('answers 409 conflict with the start times that clash', async () => {
    const { call, series } = setup();
    await call('POST', '/reservations', 'bob', { roomId: 1, title: 'Bob', startAt: '2026-12-16T10:30:00+09:00', endAt: '2026-12-16T12:00:00+09:00' });
    await call('POST', '/reservations', 'bob', { roomId: 1, title: 'Bob 2', startAt: '2026-12-23T09:00:00+09:00', endAt: '2026-12-23T10:15:00+09:00' });
    const res = await series('alice', {});
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('conflict');
    expect(res.body.error.conflicts).toEqual(['2026-12-16T10:00:00+09:00', '2026-12-23T10:00:00+09:00']);
  });

  it('does not create any of the other weeks', async () => {
    const { call, series } = setup();
    await call('POST', '/reservations', 'bob', { roomId: 1, title: 'Bob', startAt: '2026-12-23T10:00:00+09:00', endAt: '2026-12-23T11:00:00+09:00' });
    expect((await series('alice', {})).status).toBe(409);
    expect((await call('GET', '/reservations', 'alice')).body.reservations).toHaveLength(0);
  });

  it('allows touching ends', async () => {
    const { call, series } = setup();
    await call('POST', '/reservations', 'bob', { roomId: 1, title: 'Bob', startAt: '2026-12-09T11:00:00+09:00', endAt: '2026-12-09T12:00:00+09:00' });
    expect((await series('alice', {})).status).toBe(201);
  });
});

describe('T4 [hidden] S5: every reservation answer carries seriesId', () => {
  it('is the series id on occurrences and null on single reservations', async () => {
    const { call, series } = setup();
    const created = await series('alice', {});
    const seriesId = created.body.seriesId;
    expect(created.body.reservations.every((r: { seriesId: unknown }) => r.seriesId === seriesId)).toBe(true);
    const single = await call('POST', '/reservations', 'alice', { roomId: 2, title: 'One-off', startAt: '2026-12-03T10:00:00+09:00', endAt: '2026-12-03T11:00:00+09:00' });
    expect(single.body.seriesId).toBeNull();
    expect((await call('GET', `/reservations/${created.body.reservations[0].id}`, 'alice')).body.seriesId).toBe(seriesId);
    const list = (await call('GET', '/reservations', 'alice')).body.reservations;
    expect(list.map((r: { seriesId: unknown }) => r.seriesId)).toEqual([seriesId, null, seriesId, seriesId, seriesId]);
  });
});

describe('T4 [hidden] S6/S7: one occurrence can be cancelled or changed alone', () => {
  it('DELETE /reservations/:id removes only that week', async () => {
    const { call, series } = setup();
    const created = await series('alice', {});
    expect((await call('DELETE', `/reservations/${created.body.reservations[1].id}`, 'alice')).status).toBe(204);
    expect(starts((await call('GET', '/reservations', 'alice')).body.reservations)).toEqual([
      '2026-12-02T10:00:00+09:00',
      '2026-12-16T10:00:00+09:00',
      '2026-12-23T10:00:00+09:00',
    ]);
  });

  it('PATCH changes only that week, which stays in the series', async () => {
    const { call, series } = setup();
    const created = await series('alice', {});
    const id = created.body.reservations[2].id;
    const res = await call('PATCH', `/reservations/${id}`, 'alice', { startAt: '2026-12-17T10:00:00+09:00', endAt: '2026-12-17T11:00:00+09:00' });
    expect(res.status).toBe(200);
    expect(res.body.seriesId).toBe(created.body.seriesId);
    expect(starts((await call('GET', '/reservations', 'alice')).body.reservations)).toEqual([
      '2026-12-02T10:00:00+09:00',
      '2026-12-09T10:00:00+09:00',
      '2026-12-17T10:00:00+09:00',
      '2026-12-23T10:00:00+09:00',
    ]);
  });
});

describe('T4 [hidden] S8: cancelling a series', () => {
  it('answers 204 and keeps occurrences that have started', async () => {
    const { db, call, series } = setup();
    const created = await series('alice', {});
    // Move the first occurrence into the past to stand for one that has already happened.
    db.prepare('UPDATE reservations SET start_at = ?, end_at = ? WHERE id = ?').run(
      '2026-11-25T01:00:00.000Z', '2026-11-25T02:00:00.000Z', created.body.reservations[0].id,
    );
    const res = await call('DELETE', `/reservations/series/${created.body.seriesId}`, 'alice');
    expect(res.status).toBe(204);
    expect((await call('GET', `/reservations/${created.body.reservations[0].id}`, 'alice')).status).toBe(200);
    expect((await call('GET', `/reservations/${created.body.reservations[1].id}`, 'alice')).status).toBe(404);
  });

  it('is only for the owner', async () => {
    const { call, series } = setup();
    const created = await series('alice', {});
    const res = await call('DELETE', `/reservations/series/${created.body.seriesId}`, 'bob');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('forbidden');
    expect((await call('GET', '/reservations', 'alice')).body.reservations).toHaveLength(4);
  });

  it('answers 404 series_not_found for an unknown series', async () => {
    const { call } = setup();
    const res = await call('DELETE', '/reservations/series/999', 'alice');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('series_not_found');
  });
});

describe('T4: single reservations still work', () => {
  it('creates, changes and cancels a single reservation', async () => {
    const { call } = setup();
    const one = await call('POST', '/reservations', 'alice', { roomId: 1, title: 'One-off', startAt: '2026-12-02T10:00:00+09:00', endAt: '2026-12-02T11:00:00+09:00' });
    expect(one.status).toBe(201);
    expect((await call('PATCH', `/reservations/${one.body.id}`, 'alice', { title: 'Renamed' })).body.title).toBe('Renamed');
    expect((await call('DELETE', `/reservations/${one.body.id}`, 'alice')).status).toBe(204);
  });
});
