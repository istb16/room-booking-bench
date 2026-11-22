import { describe, expect, it } from 'vitest';
import { setup } from './helpers.ts';

const meeting = {
  roomId: 1,
  title: 'Weekly sync',
  startAt: '2026-12-02T10:00:00+09:00',
  endAt: '2026-12-02T11:00:00+09:00',
};

describe('POST /reservations', () => {
  it('creates a reservation', async () => {
    const { call } = setup();
    const res = await call('POST', '/reservations', { user: 'alice', body: meeting });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      roomId: 1,
      title: 'Weekly sync',
      startAt: '2026-12-02T10:00:00+09:00',
      endAt: '2026-12-02T11:00:00+09:00',
      owner: 'alice',
    });
  });

  it('rejects an overlapping reservation', async () => {
    const { call } = setup();
    await call('POST', '/reservations', { user: 'alice', body: meeting });
    const res = await call('POST', '/reservations', {
      user: 'bob',
      body: { ...meeting, startAt: '2026-12-02T10:30:00+09:00', endAt: '2026-12-02T11:30:00+09:00' },
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('conflict');
  });

  it('rejects a reservation that ends before it starts', async () => {
    const { call } = setup();
    const res = await call('POST', '/reservations', {
      user: 'alice',
      body: { ...meeting, endAt: '2026-12-02T09:00:00+09:00' },
    });
    expect(res.status).toBe(400);
  });

  it('requires a user', async () => {
    const { call } = setup();
    const res = await call('POST', '/reservations', { body: meeting });
    expect(res.status).toBe(401);
  });
});

describe('DELETE /reservations/:id', () => {
  it('lets the owner cancel', async () => {
    const { call } = setup();
    const created = await call('POST', '/reservations', { user: 'alice', body: meeting });
    const res = await call('DELETE', `/reservations/${created.body.id}`, { user: 'alice' });
    expect(res.status).toBe(204);
  });

  it('does not let someone else cancel', async () => {
    const { call } = setup();
    const created = await call('POST', '/reservations', { user: 'alice', body: meeting });
    const res = await call('DELETE', `/reservations/${created.body.id}`, { user: 'bob' });
    expect(res.status).toBe(403);
  });
});
