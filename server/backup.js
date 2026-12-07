// Consistent online SQLite snapshot. Never copies a live DB with plain `cp`.
import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';
import { chmodSync, openSync, closeSync } from 'node:fs';
let db;
try {
  const destination = process.argv[2];
  if (!process.env.VAULT_DB || !destination || !destination.endsWith('.sqlite') || resolve(destination) === resolve(process.env.VAULT_DB)) throw new Error('Usage: node server/backup.js /private/path/new-backup.sqlite (destination must not already exist)');
  process.umask(0o077);
  db = new DatabaseSync(process.env.VAULT_DB, { readOnly: true });
  if (!db.prepare('SELECT id FROM owner WHERE id=1').get()) throw new Error('No enrolled owner.');
  db.exec('PRAGMA busy_timeout=5000');
  // Exclusive creation also refuses an existing *empty* file, which SQLite
  // itself would otherwise accept. Only write in a private operator directory.
  closeSync(openSync(destination, 'wx', 0o600));
  db.prepare('VACUUM INTO ?').run(resolve(destination));
  const snapshot = new DatabaseSync(resolve(destination));
  try { snapshot.exec('DELETE FROM sessions'); } finally { snapshot.close(); }
  chmodSync(destination, 0o600);
  console.log('Authentication snapshot created. Encrypt it off-host; back up the server key separately. It contains no browser vault data.');
} catch (error) { console.error(error.message); process.exitCode = 1; }
finally { db?.close(); }
