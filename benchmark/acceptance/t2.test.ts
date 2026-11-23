// T2 acceptance tests: availability by Japanese calendar day. Black-box through createApp.
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { openDb, seedRooms } from '../src/db.ts';

const NOW = new Date('2026-12-01T09:00:00+09:00');

function setup() {
  const db = openDb();
  seedRooms(db);
  const app = createApp({ db, now: () => NOW });
  async function call(method: string, path: string, body?: unknown) {
    const headers: Record<string, string> = { 'X-User-Id': 'alice' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }
  async function reserve(roomId: number, startAt: string, endAt: string, title = 'Meeting') {
    const res = await call('POST', '/reservations', { roomId, title, startAt, endAt });
    expect(res.status).toBe(201);
  }
  async function day(roomId: number, date: string) {
    const res = await call('GET', `/rooms/${roomId}/availability?date=${date}`);
    expect(res.status).toBe(200);
    const span = (slot: { startAt: string; endAt: string }) => `${slot.startAt.slice(5, 16)}~${slot.endAt.slice(5, 16)}`;
    return {
      busy: (res.body.busy as { title: string; startAt: string; endAt: string }[]).map((slot) => `${slot.title} ${span(slot)}`),
      free: (res.body.free as { startAt: string; endAt: string }[]).map(span),
    };
  }
  return { reserve, day };
}

describe('T2: availability by calendar day in Japan', () => {
  it('shows a reservation that crosses midnight on the next day (the reported case)', async () => {
    const { reserve, day } = setup();
    await reserve(1, '2026-12-02T22:00:00+09:00', '2026-12-03T02:00:00+09:00', 'Late release');
    expect(await day(1, '2026-12-03')).toEqual({
      busy: ['Late release 12-03T00:00~12-03T02:00'],
      free: ['12-03T02:00~12-04T00:00'],
    });
  });

  it('shows the same reservation on its first day, cut at midnight', async () => {
    const { reserve, day } = setup();
    await reserve(1, '2026-12-02T22:00:00+09:00', '2026-12-03T02:00:00+09:00', 'Late release');
    expect(await day(1, '2026-12-02')).toEqual({
      busy: ['Late release 12-02T22:00~12-03T00:00'],
      free: ['12-02T00:00~12-02T22:00'],
    });
  });

  it('shows an early-morning reservation on its own day only', async () => {
    const { reserve, day } = setup();
    await reserve(1, '2026-12-03T07:00:00+09:00', '2026-12-03T08:00:00+09:00', 'Early standup');
    expect((await day(1, '2026-12-03')).busy).toEqual(['Early standup 12-03T07:00~12-03T08:00']);
    expect((await day(1, '2026-12-02')).busy).toEqual([]);
  });

  it('covers the whole day from 00:00 to 24:00 when the room is empty', async () => {
    const { day } = setup();
    expect(await day(1, '2026-12-05')).toEqual({ busy: [], free: ['12-05T00:00~12-06T00:00'] });
  });

  it('treats midnight as the boundary (a reservation ending at 00:00 is not on the next day)', async () => {
    const { reserve, day } = setup();
    await reserve(1, '2026-12-02T23:00:00+09:00', '2026-12-03T00:00:00+09:00', 'Until midnight');
    await reserve(1, '2026-12-03T00:00:00+09:00', '2026-12-03T01:00:00+09:00', 'From midnight');
    expect((await day(1, '2026-12-02')).busy).toEqual(['Until midnight 12-02T23:00~12-03T00:00']);
    expect((await day(1, '2026-12-03')).busy).toEqual(['From midnight 12-03T00:00~12-03T01:00']);
  });

  it('lists a mix of reservations in order with the right gaps', async () => {
    const { reserve, day } = setup();
    await reserve(2, '2026-12-03T23:00:00+09:00', '2026-12-04T01:30:00+09:00', 'Overnight');
    await reserve(2, '2026-12-04T08:00:00+09:00', '2026-12-04T09:30:00+09:00', 'Breakfast');
    await reserve(2, '2026-12-04T13:00:00+09:00', '2026-12-04T14:00:00+09:00', 'Lunch talk');
    await reserve(2, '2026-12-04T22:30:00+09:00', '2026-12-05T03:00:00+09:00', 'Deploy');
    expect(await day(2, '2026-12-04')).toEqual({
      busy: [
        'Overnight 12-04T00:00~12-04T01:30',
        'Breakfast 12-04T08:00~12-04T09:30',
        'Lunch talk 12-04T13:00~12-04T14:00',
        'Deploy 12-04T22:30~12-05T00:00',
      ],
      free: ['12-04T01:30~12-04T08:00', '12-04T09:30~12-04T13:00', '12-04T14:00~12-04T22:30'],
    });
  });

  it('does not show reservations of other rooms', async () => {
    const { reserve, day } = setup();
    await reserve(3, '2026-12-02T22:00:00+09:00', '2026-12-03T02:00:00+09:00');
    expect((await day(1, '2026-12-03')).busy).toEqual([]);
  });

  it('still shows a daytime reservation as before', async () => {
    const { reserve, day } = setup();
    await reserve(1, '2026-12-03T14:00:00+09:00', '2026-12-03T15:30:00+09:00', 'Design review');
    expect(await day(1, '2026-12-03')).toEqual({
      busy: ['Design review 12-03T14:00~12-03T15:30'],
      free: ['12-03T00:00~12-03T14:00', '12-03T15:30~12-04T00:00'],
    });
  });
});
