import type { Db } from '../db.ts';

export interface ReservationRow {
  id: number;
  room_id: number;
  user_id: string;
  title: string;
  /** UTC, `toISOString()` form */
  start_at: string;
  /** UTC, `toISOString()` form */
  end_at: string;
  created_at: string;
}

/** Reservations of a room that fall within [from, to), oldest first. */
export function findForRoomBetween(db: Db, roomId: number, from: Date, to: Date): ReservationRow[] {
  return db
    .prepare('SELECT * FROM reservations WHERE room_id = ? AND start_at >= ? AND start_at < ? ORDER BY start_at')
    .all(roomId, from.toISOString(), to.toISOString()) as unknown as ReservationRow[];
}
