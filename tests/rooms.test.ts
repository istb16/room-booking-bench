import { describe, expect, it } from 'vitest';
import { setup } from './helpers.ts';

describe('GET /rooms', () => {
  it('lists the rooms', async () => {
    const { call } = setup();
    const res = await call('GET', '/rooms', { user: 'alice' });
    expect(res.status).toBe(200);
    expect(res.body.rooms.map((room: { name: string }) => room.name)).toEqual(['Sakura', 'Momiji', 'Fuji']);
  });
});

describe('GET /rooms/:id/availability', () => {
  it('shows a reservation as busy', async () => {
    const { call } = setup();
    await call('POST', '/reservations', {
      user: 'alice',
      body: { roomId: 2, title: 'Design review', startAt: '2026-12-03T14:00:00+09:00', endAt: '2026-12-03T15:30:00+09:00' },
    });
    const res = await call('GET', '/rooms/2/availability?date=2026-12-03', { user: 'bob' });
    expect(res.status).toBe(200);
    expect(res.body.busy).toEqual([
      expect.objectContaining({ title: 'Design review', startAt: '2026-12-03T14:00:00+09:00', endAt: '2026-12-03T15:30:00+09:00' }),
    ]);
  });

  it('rejects a bad date', async () => {
    const { call } = setup();
    const res = await call('GET', '/rooms/2/availability?date=2026-13-01', { user: 'bob' });
    expect(res.status).toBe(400);
  });
});
