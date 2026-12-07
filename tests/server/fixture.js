import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { openStore } from '../../server/store.js';
import { createVaultServer } from '../../server/server.js';
import { passwordRecord, encryptSecret, newSecret, recoveryCode, normalizeRecovery, digest, totp } from '../../server/security.js';
export async function fixture({ publicDir, initialTime = 1800000000000 } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'vault-auth-test-'));
  const key = randomBytes(32); const secret = newSecret();
  const password = 'Synthetic server password only 713!'; const recovery = recoveryCode();
  const record = await passwordRecord(password);
  const filename = join(dir, 'auth.sqlite'); const db = openStore(filename);
  let time = initialTime;
  db.prepare('INSERT INTO owner VALUES (1,?,?,?,?)').run(record.salt, record.hash, encryptSecret(secret, key), -1);
  db.prepare('INSERT INTO recovery VALUES (?)').run(digest(normalizeRecovery(recovery)));
  if (!publicDir) {
    publicDir = dir;
    await writeFile(join(dir, 'index.html'), '<!doctype html><body><meta content="connect-src \'none\'"></body>');
    await writeFile(join(dir, 'app.js'), '/* synthetic static file */');
  }
  const server = createVaultServer({ origin: 'https://vault.example', db, key, now: () => time, publicDir });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  async function request(path, { method = 'GET', headers = {}, body } = {}) {
    return new Promise((resolve, reject) => {
      const req = http.request({ hostname: '127.0.0.1', port, path, method, headers: { Host: 'vault.example', ...headers } }, res => {
        const chunks = []; res.on('data', chunk => chunks.push(chunk)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString() }));
      });
      req.on('error', reject); req.end(body);
    });
  }
  async function form() {
    const response = await request('/login');
    return { cookie: response.headers['set-cookie'][0].split(';')[0], csrf: response.text.match(/name="csrf" value="([^"]+)"/)[1] };
  }
  async function login({ code = totp(secret, Math.floor(time / 30000)), pass = password, fields, headers = {} } = {}) {
    const fresh = fields || await form();
    return request('/auth/login', { method: 'POST', headers: { Cookie: fresh.cookie, Origin: 'https://vault.example', 'Content-Type': 'application/x-www-form-urlencoded', ...headers }, body: new URLSearchParams({ csrf: fresh.csrf, password: pass, code }).toString() });
  }
  return { dir, db, key, secret, password, recovery, request, login, form, server, filename, advance: ms => { time += ms; }, time: () => time,
    close: async () => { await new Promise(resolve => server.close(resolve)); db.close(); await rm(dir, { recursive: true, force: true }); } };
}
export const sessionCookie = response => response.headers['set-cookie'].find(value => value.startsWith('__Host-vault_session=')).split(';')[0];
