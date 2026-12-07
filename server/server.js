import { serverKey } from './config.js';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openStore, reserveAttempt, transaction } from './store.js';
import { equal, passwordRecord, decryptSecret, verifyTotp, digest, csrf, randomToken, normalizeRecovery } from './security.js';

const SESSION_MS = 15 * 60_000;
const LOGIN_COOKIE = '__Host-vault_login';
const SESSION_COOKIE = '__Host-vault_session';
const staticFiles = /^(index\.html|styles\.css|app\.js|intro\.js|crypto\.js|password-import\.js|gateway-client\.js|assets\/fonts\/[\w.-]+)$/;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
const root = resolve('dist');
const baseCsp = "default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; require-trusted-types-for 'script'; trusted-types 'none'";
function headers(response, login = false) {
  response.setHeader('Content-Security-Policy', login ? baseCsp.replace("form-action 'none'", "form-action 'self'") : baseCsp);
  response.setHeader('Strict-Transport-Security', 'max-age=31536000');
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', login ? 'same-origin' : 'no-referrer');
  response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()');
  response.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  response.setHeader('Cache-Control', 'no-store');
}
function cookie(name, value, age) { return `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${age}`; }
function getCookie(request, name) {
  const matches = (request.headers.cookie || '').split(';').map(v => v.trim()).filter(v => v.startsWith(`${name}=`));
  return matches.length === 1 ? matches[0].slice(name.length + 1) : '';
}
function redirect(response, location) { response.writeHead(303, { Location: location }); response.end(); }
function text(response, status, body) { response.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' }); response.end(body); }
function json(response, status, body) { response.writeHead(status, { 'Content-Type': 'application/json' }); response.end(JSON.stringify(body)); }
async function formBody(request) {
  if (request.headers['content-type'] !== 'application/x-www-form-urlencoded') throw new Error('Invalid request.');
  let length = 0; const chunks = [];
  for await (const chunk of request) {
    length += chunk.length;
    if (length > 4096) throw new Error('Invalid request.');
    chunks.push(chunk);
  }
  const params = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
  if (['password', 'code', 'csrf'].some(name => params.getAll(name).length !== 1)) throw new Error('Invalid request.');
  return params;
}
function loginPage(token, message = '') {
  // Only server-generated base64url tokens and fixed messages enter this template.
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Vault · Secure sign-in</title><link rel="stylesheet" href="/auth/login.css"></head><body><main><p class="eyebrow">VAULT · SERVER ACCESS</p><h1>Two steps. Your space.</h1><p>Sign in to access the app. Your vault master password is a separate key and never goes to this server.</p>${message ? `<p role="alert">${message}</p>` : ''}<form method="post" action="/auth/login"><input type="hidden" name="csrf" value="${token}"><input class="hidden" name="username" autocomplete="username" value="vault-owner" readonly tabindex="-1" aria-hidden="true"><label for="password">Server sign-in password</label><input id="password" name="password" type="password" autocomplete="current-password" maxlength="256" required autofocus><label for="code">Authenticator or recovery code</label><input id="code" name="code" type="text" autocomplete="one-time-code" autocapitalize="none" spellcheck="false" maxlength="64" required><p class="hint">Use a current six-digit code or one unused recovery code. TOTP codes cannot be reused.</p><button type="submit">Sign in securely</button></form><p class="hint">Lost your authenticator? Use an offline recovery code, then ask the server operator to rotate enrollment. No email reset or public registration.</p></main></body></html>`;
}
export function createVaultServer({ origin: configuredOrigin, db, key, now = Date.now, publicDir = root }) {
  const origin = new URL(configuredOrigin);
  if (origin.protocol !== 'https:' || origin.origin !== configuredOrigin || origin.username || origin.password) throw new Error('VAULT_ORIGIN must be an exact HTTPS origin without a trailing slash or path.');
  const owner = db.prepare('SELECT * FROM owner WHERE id=1').get();
  if (!owner) throw new Error('Enroll the owner with npm run server:setup before starting the service.');
  decryptSecret(owner.secret, key); // Wrong/lost server key must fail closed at startup.
  let hashing = false;
  const server = http.createServer({ maxHeaderSize: 8192 }, async (request, response) => {
    headers(response);
    try {
      if (request.url === '/healthz' && request.method === 'GET') {
        db.prepare('SELECT 1').get(); text(response, 200, 'ok'); return;
      }
      if (request.headers.host !== origin.host) { text(response, 421, 'Unrecognized host.'); return; }
      if (request.headers['sec-fetch-site'] === 'cross-site') { text(response, 403, 'Cross-site request rejected.'); return; }
      // Never trust X-Forwarded-* for authentication, host selection or rate limits.
      const url = new URL(request.url, configuredOrigin);
      if (url.search || !['GET', 'HEAD', 'POST'].includes(request.method)) { text(response, 400, 'Invalid request.'); return; }
      const stamp = now();
      const sessionToken = getCookie(request, SESSION_COOKIE);
      const session = /^[A-Za-z0-9_-]{43}$/.test(sessionToken)
        ? db.prepare('SELECT expires FROM sessions WHERE hash=? AND expires>?').get(digest(sessionToken), stamp) : null;
      if (url.pathname === '/auth/login' && request.method === 'POST') {
        headers(response, true);
        if (request.headers.origin !== configuredOrigin) { text(response, 403, 'Invalid origin.'); return; }
        const params = await formBody(request);
        const loginCookie = getCookie(request, LOGIN_COOKIE);
        const issuedAt = Number(loginCookie.split('.')[0]);
        if (!/^\d{13}\.[A-Za-z0-9_-]{43}$/.test(loginCookie) || issuedAt > stamp || stamp - issuedAt > 600_000 || !equal(csrf(loginCookie, key), params.get('csrf'))) {
          text(response, 403, 'Sign-in form expired. Reload /login.'); return;
        }
        const password = params.get('password'); const code = params.get('code').trim();
        if (password.length > 256 || code.length > 64) { text(response, 400, 'Invalid request.'); return; }
        if (hashing || !reserveAttempt(db, stamp)) {
          response.setHeader('Retry-After', '900'); text(response, 429, 'Sign-in temporarily limited. Wait 15 minutes and try again.'); return;
        }
        const current = db.prepare('SELECT * FROM owner WHERE id=1').get();
        let record;
        hashing = true;
        try { record = await passwordRecord(password, current.salt); } finally { hashing = false; }
        const passwordOK = equal(record.hash, current.hash);
        const token = randomToken(); const expires = now() + SESSION_MS;
        const authenticated = transaction(db, () => {
          const latest = db.prepare('SELECT * FROM owner WHERE id=1').get();
          if (!passwordOK || latest.hash !== current.hash || latest.secret !== current.secret) return false;
          const step = verifyTotp(decryptSecret(latest.secret, key), code, latest.last_step, now());
          if (step !== null) db.prepare('UPDATE owner SET last_step=? WHERE id=1').run(step);
          else {
            const normalized = normalizeRecovery(code);
            if (!/^[a-f0-9]{32}$/.test(normalized)) return false;
            const removed = db.prepare('DELETE FROM recovery WHERE hash=?').run(digest(normalized));
            if (removed.changes !== 1) return false;
          }
          db.prepare('DELETE FROM sessions WHERE expires<=?').run(now());
          // Bound storage and active sessions, invalidate oldest if necessary.
          db.exec('DELETE FROM sessions WHERE hash IN (SELECT hash FROM sessions ORDER BY expires DESC LIMIT -1 OFFSET 9)');
          db.prepare('INSERT INTO sessions VALUES (?,?)').run(digest(token), expires);
          db.exec('UPDATE attempts SET count=0,reset=0 WHERE id=1');
          return true;
        });
        if (!authenticated) { renderLogin(response, 'Sign-in failed. Check both credentials or try an unused recovery code.', 401); return; }
        response.setHeader('Set-Cookie', [cookie(SESSION_COOKIE, token, SESSION_MS / 1000), cookie(LOGIN_COOKIE, '', 0)]);
        redirect(response, '/'); return;
      }
      if (url.pathname === '/auth/logout' && request.method === 'POST') {
        if (request.headers.origin !== configuredOrigin || request.headers['x-vault-request'] !== '1') { text(response, 403, 'Invalid request.'); return; }
        if (!session) { text(response, 401, 'Session expired.'); return; }
        db.exec('DELETE FROM sessions'); // Single owner: sign out revokes all browsers.
        response.setHeader('Set-Cookie', cookie(SESSION_COOKIE, '', 0)); response.writeHead(204); response.end(); return;
      }
      if (request.method === 'POST') { text(response, 404, 'Not found.'); return; }
      if (url.pathname === '/login') { renderLogin(response); return; }
      if (url.pathname === '/auth/login.css') {
        const body = await readFile(new URL('./login.css', import.meta.url));
        response.writeHead(200, { 'Content-Type': types['.css'] }); response.end(request.method === 'HEAD' ? undefined : body); return;
      }
      if (url.pathname === '/auth/session') {
        if (!session) { json(response, 401, { authenticated: false }); return; }
        json(response, 200, { authenticated: true, expires: session.expires }); return;
      }
      if (!session) { redirect(response, '/login'); return; }
      const pathname = decodeURIComponent(url.pathname).replace(/^\//, '') || 'index.html';
      if (!staticFiles.test(pathname)) { text(response, 404, 'Not found.'); return; }
      let body = await readFile(resolve(publicDir, pathname));
      if (pathname === 'index.html') {
        // Production-only augmentation; Pages remains an explicit local-only build.
        body = body.toString().replace("connect-src 'none'", "connect-src 'self'")
          .replace('</body>', '<script type="module" src="/gateway-client.js"></script></body>');
      }
      response.writeHead(200, { 'Content-Type': types[extname(pathname)] || 'application/octet-stream' });
      response.end(request.method === 'HEAD' ? undefined : body);
    } catch {
      // Do not log request bodies, credentials, cookies, TOTP secrets or backups.
      if (!response.headersSent) text(response, 400, 'Request could not be completed.'); else response.end();
    }
  });
  function renderLogin(response, message = '', status = 200) {
    headers(response, true);
    const value = `${now()}.${randomToken()}`;
    response.setHeader('Set-Cookie', cookie(LOGIN_COOKIE, value, 600));
    response.writeHead(status, { 'Content-Type': types['.html'] }); response.end(loginPage(csrf(value, key), message));
  }
  server.requestTimeout = 10_000; server.headersTimeout = 10_000;
  server.keepAliveTimeout = 5000; server.maxRequestsPerSocket = 100;
  return server;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  let db;
  try {
    const key = serverKey();
    db = openStore(process.env.VAULT_DB);
    const server = createVaultServer({ origin: process.env.VAULT_ORIGIN, db, key });
    server.listen(Number(process.env.PORT || 3000), process.env.HOST || '127.0.0.1', () => console.log('Vault gateway ready. HTTPS reverse proxy required.'));
    const shutdown = () => { server.close(() => { db.close(); process.exit(0); }); setTimeout(() => process.exit(1), 10_000).unref(); };
    process.on('SIGTERM', shutdown); process.on('SIGINT', shutdown);
  } catch (error) { console.error(`Gateway startup failed: ${error.message}`); db?.close(); process.exitCode = 1; }
}
