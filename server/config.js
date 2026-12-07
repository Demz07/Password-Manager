import { readFileSync } from 'node:fs';
import { keyFromEnv } from './security.js';
export function serverKey() {
  if (process.env.VAULT_SERVER_KEY && process.env.VAULT_SERVER_KEY_FILE) throw new Error('Configure one server-key source, not both.');
  return keyFromEnv(process.env.VAULT_SERVER_KEY_FILE ? readFileSync(process.env.VAULT_SERVER_KEY_FILE, 'utf8').trim() : process.env.VAULT_SERVER_KEY);
}
