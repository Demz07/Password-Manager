import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { base32, totp, verifyTotp, encryptSecret, decryptSecret, keyFromEnv, digest } from '../../server/security.js';
import { createVaultServer } from '../../server/server.js';
import { openStore, reserveAttempt } from '../../server/store.js';
import { fixture, sessionCookie } from './fixture.js';

test('TOTP matches RFC 6238 truncation, skew window, and replay rejection; secret encryption authenticates', () => {
  const secret = base32(Buffer.from('12345678901234567890'));
  assert.equal(totp(secret, 1), '287082');
  assert.equal(verifyTotp(secret, '287082', -1, 59000), 1);
  assert.equal(verifyTotp(secret, '287082', 1, 59000), null);
  assert.equal(verifyTotp(secret, '287082', -1, 120000), null);
  assert.equal(verifyTotp(secret, ' 287082', -1, 59000), null);
  const key = keyFromEnv('a'.repeat(64));
  const value = encryptSecret(secret, key);
  assert.equal(decryptSecret(value, key), secret);
  assert.notEqual(encryptSecret(secret, key), value);
  assert.throws(() => decryptSecret(value, Buffer.alloc(32)));
  assert.throws(() => keyFromEnv('weak'));
});

test('gateway fails closed before enrollment, with wrong key or insecure/cross-path origin', async () => {
  const f = await fixture();
  try {
    for (const origin of ['http://vault.example', 'https://vault.example/', 'https://vault.example/path']) assert.throws(() => createVaultServer({ origin, db: f.db, key: f.key }));
    assert.throws(() => createVaultServer({ origin: 'https://vault.example', db: f.db, key: Buffer.alloc(32) }));
    f.db.exec('DELETE FROM owner');
    assert.throws(() => createVaultServer({ origin: 'https://vault.example', db: f.db, key: f.key }));
  } finally { await f.close(); }
});

test('all vault assets require real server authentication; strict headers, host, paths and methods', async () => {
  const f = await fixture();
  try {
    for (const path of ['/', '/app.js', '/gateway-client.js', '/crypto.js']) {
      const response = await f.request(path); assert.equal(response.status, 303); assert.equal(response.headers.location, '/login');
    }
    const login = await f.request('/login');
    for (const [header, expected] of Object.entries({ 'cache-control': 'no-store', 'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin', 'cross-origin-opener-policy': 'same-origin' })) assert.equal(login.headers[header], expected);
    assert.match(login.headers['content-security-policy'], /frame-ancestors 'none'/);
    assert.match(login.headers['content-security-policy'], /form-action 'self'/);
    assert.match(login.headers['strict-transport-security'], /31536000/);
    assert.equal((await f.request('/', { headers: { Host: 'evil.example' } })).status, 421);
    assert.equal((await f.request('/login', { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
    assert.equal((await f.request('/auth/session')).status, 401);
    assert.equal((await f.request('/login?password=bad')).status, 400);
    const signed = await f.login(); assert.equal(signed.status, 303);
    const cookie = sessionCookie(signed);
    assert.match(signed.headers['set-cookie'][0], /Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=900/);
    assert.match(signed.headers['set-cookie'][1], /Max-Age=0/);
    const stored = f.db.prepare('SELECT hash FROM sessions').get().hash;
    assert.equal(stored, digest(cookie.split('=')[1]));
    const html = await f.request('/', { headers: { Cookie: cookie } });
    assert.equal(html.status, 200); assert.match(html.text, /gateway-client.js/); assert.match(html.text, /connect-src 'self'/);
    assert.match(html.headers['content-security-policy'], /form-action 'none'/);
    for (const path of ['/.env', '/server/server.js', '/auth.sqlite', '/%2e%2e/package.json', '/assets/fonts/../../server/server.js']) assert.equal((await f.request(path, { headers: { Cookie: cookie } })).status, 404);
    const head = await f.request('/app.js', { method: 'HEAD', headers: { Cookie: cookie } }); assert.equal(head.status, 200); assert.equal(head.text, '');
  } finally { await f.close(); }
});

test('requires password AND factor; TOTP and recovery are single-use, wrong passwords cannot consume recovery', async () => {
  const f = await fixture();
  try {
    assert.equal((await f.login({ pass: 'wrong', code: f.recovery })).status, 401);
    assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM recovery').get().n, 1);
    assert.equal((await f.login({ code: 'bad-code' })).status, 401);
    assert.equal((await f.login()).status, 303);
    assert.equal((await f.login()).status, 401); // Replay same TOTP counter.
    assert.equal((await f.login({ code: f.recovery })).status, 303);
    assert.equal((await f.login({ code: f.recovery })).status, 401);
    assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM recovery').get().n, 0);
    f.advance(30000);
    assert.equal((await f.login()).status, 303);
    const file = await readFile(f.filename);
    assert.equal(file.includes(Buffer.from(f.secret)), false);
    assert.equal(file.includes(Buffer.from(f.password)), false);
    assert.equal((await stat(f.filename)).mode & 0o777, 0o600);
  } finally { await f.close(); }
});

test('persistent throttling reserves attempts across connections, restarts and spoofed forwarded IPs', async () => {
  const f = await fixture();
  try {
    for (let attempt = 0; attempt < 5; attempt++) assert.equal((await f.login({ pass: 'wrong', headers: { 'X-Forwarded-For': `10.0.0.${attempt}` } })).status, 401);
    assert.equal((await f.login()).status, 429);
    const second = openStore(f.filename);
    assert.equal(reserveAttempt(second, f.time()), false); second.close();
    f.advance(15 * 60_000 + 1);
    assert.equal((await f.login()).status, 303);
  } finally { await f.close(); }
});

test('CSRF, Origin, oversized requests and duplicate fields rejected without authenticating', async () => {
  const f = await fixture();
  try {
    const form = await f.form();
    assert.equal((await f.login({ fields: { ...form, csrf: 'fake' } })).status, 403);
    assert.equal((await f.login({ headers: { Origin: 'https://evil.example' } })).status, 403);
    f.advance(600_001);
    assert.equal((await f.login({ fields: form })).status, 403);
    const fresh = await f.form();
    const headers = { Origin: 'https://vault.example', Cookie: fresh.cookie, 'Content-Type': 'application/x-www-form-urlencoded' };
    assert.equal((await f.request('/auth/login', { method: 'POST', headers, body: `csrf=${fresh.csrf}&password=x&password=y&code=123456` })).status, 400);
    assert.equal((await f.request('/auth/login', { method: 'POST', headers, body: 'a'.repeat(5000) })).status, 400);
    assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 0);
  } finally { await f.close(); }
});

test('absolute expiry and sign-out revoke server access; CSRF cannot sign out another session', async () => {
  const f = await fixture();
  try {
    const cookie = sessionCookie(await f.login());
    const valid = await f.request('/auth/session', { headers: { Cookie: cookie } }); assert.equal(valid.status, 200);
    assert.equal(JSON.parse(valid.text).expires, f.time() + 900000);
    assert.equal((await f.request('/auth/logout', { method: 'POST', headers: { Cookie: cookie, Origin: 'https://evil.example', 'X-Vault-Request': '1' } })).status, 403);
    assert.equal((await f.request('/auth/session', { headers: { Cookie: cookie } })).status, 200);
    f.advance(900001);
    assert.equal((await f.request('/auth/session', { headers: { Cookie: cookie } })).status, 401);
    assert.equal((await f.request('/app.js', { headers: { Cookie: cookie } })).status, 303);
    const replacement = sessionCookie(await f.login());
    assert.notEqual(replacement, cookie);
    assert.equal((await f.request('/auth/logout', { method: 'POST', headers: { Cookie: replacement, Origin: 'https://vault.example', 'X-Vault-Request': '1' } })).status, 204);
    assert.equal((await f.request('/auth/session', { headers: { Cookie: replacement } })).status, 401);
  } finally { await f.close(); }
});

test('consistent auth snapshots exclude sessions, preserve source, and refuse overwrite', async () => {
  const f = await fixture();
  try {
    await f.login();
    const { execFileSync } = await import('node:child_process');
    const { join } = await import('node:path');
    const destination = join(f.dir, 'backup.sqlite');
    const empty = join(f.dir, 'empty.sqlite');
    await writeFile(empty, '');
    assert.throws(() => execFileSync(process.execPath, ['server/backup.js', empty], { env: { ...process.env, VAULT_DB: f.filename }, stdio: 'pipe' }));
    execFileSync(process.execPath, ['server/backup.js', destination], { env: { ...process.env, VAULT_DB: f.filename }, stdio: 'pipe' });
    const snapshot = openStore(destination);
    assert.equal(snapshot.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.equal(snapshot.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 0);
    assert.equal(snapshot.prepare('SELECT COUNT(*) AS n FROM owner').get().n, 1);
    snapshot.close();
    assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 1);
    assert.throws(() => execFileSync(process.execPath, ['server/backup.js', destination], { env: { ...process.env, VAULT_DB: f.filename }, stdio: 'pipe' }));
  } finally { await f.close(); }
});
