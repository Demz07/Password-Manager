import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, chmodSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
export function openStore(filename) {
  if (!filename || !resolve(filename).endsWith('.sqlite')) throw new Error('VAULT_DB must point to a .sqlite file on persistent storage.');
  process.umask(0o077);
  mkdirSync(dirname(resolve(filename)), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(filename);
  chmodSync(filename, 0o600);
  db.exec(`PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS owner (id INTEGER PRIMARY KEY CHECK(id=1), salt TEXT NOT NULL, hash TEXT NOT NULL, secret TEXT NOT NULL, last_step INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS recovery (hash TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS attempts (id INTEGER PRIMARY KEY CHECK(id=1), count INTEGER NOT NULL, reset INTEGER NOT NULL);
    INSERT OR IGNORE INTO attempts VALUES (1,0,0);`);
  return db;
}
export function transaction(db, action) {
  db.exec('BEGIN IMMEDIATE');
  try { const result = action(); db.exec('COMMIT'); return result; }
  catch (error) { db.exec('ROLLBACK'); throw error; }
}
// Reserve attempts before password hashing, so concurrent requests cannot evade
// throttling. Single-owner global budget intentionally trades availability for
// bounded online guesses. It persists across restarts and never grows by IP.
export function reserveAttempt(db, now) {
  return transaction(db, () => {
    const state = db.prepare('SELECT * FROM attempts WHERE id=1').get();
    if (state.reset <= now) {
      db.prepare('UPDATE attempts SET count=1, reset=? WHERE id=1').run(now + 15 * 60_000); return true;
    }
    if (state.count >= 5) return false;
    db.prepare('UPDATE attempts SET count=count+1 WHERE id=1').run(); return true;
  });
}
