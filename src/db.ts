import { DatabaseSync } from 'node:sqlite';

export type Db = DatabaseSync;

/** Opens the database (in memory by default) and creates the tables. */
export function openDb(path = ':memory:'): Db {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(`
    CREATE TABLE IF NOT EXISTS rooms (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      capacity INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS reservations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_id INTEGER NOT NULL REFERENCES rooms(id),
      user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      start_at TEXT NOT NULL,
      end_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_reservations_room_start ON reservations (room_id, start_at);
  `);
  return db;
}

/** The rooms of the office. */
export const ROOMS = [
  { id: 1, name: 'Sakura', capacity: 4 },
  { id: 2, name: 'Momiji', capacity: 8 },
  { id: 3, name: 'Fuji', capacity: 20 },
];

export function seedRooms(db: Db): void {
  const insert = db.prepare('INSERT OR IGNORE INTO rooms (id, name, capacity) VALUES (?, ?, ?)');
  for (const room of ROOMS) insert.run(room.id, room.name, room.capacity);
}
