// Real HTTPS + secure-cookie browser integration. Synthetic credentials only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import https from 'node:https';
import http from 'node:http';
import { chromium } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { browserOptions } from '../../scripts/browser.js';
import { fixture } from './fixture.js';
import { totp } from '../../server/security.js';

// Build the allowlisted artifact rather than relying on stale local dist files.
execFileSync(process.execPath, ['scripts/build.js']);
test('HTTPS browser: password + TOTP, local vault isolation, expiry/lock, recovery, sign-out and mobile accessibility', { timeout: 60000 }, async () => {
  const f = await fixture({ publicDir: resolve('dist'), initialTime: Date.now() });
  let proxy; let browser;
  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(f.dir, 'tls.key'), '-out', join(f.dir, 'tls.crt'), '-subj', '/CN=localhost', '-days', '1'], { stdio: 'ignore' });
    proxy = https.createServer({ key: await readFile(join(f.dir, 'tls.key')), cert: await readFile(join(f.dir, 'tls.crt')) }, (req, res) => {
      const upstream = http.request({ hostname: '127.0.0.1', port: f.server.address().port, path: req.url, method: req.method,
        headers: { ...req.headers, host: 'vault.example', ...(req.headers.origin ? { origin: req.headers.origin === `https://localhost:${proxy.address().port}` ? 'https://vault.example' : req.headers.origin } : {}) } }, response => {
        res.writeHead(response.statusCode, response.headers); response.pipe(res);
      });
      upstream.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(upstream);
    });
    await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
    browser = await chromium.launch(await browserOptions());
    const context = await browser.newContext({ ignoreHTTPSErrors: true, reducedMotion: 'reduce', viewport: { width: 348, height: 789 } });
    const page = await context.newPage();
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    const requests = []; page.on('request', r => { if (r.method() === 'POST') requests.push({ url: r.url(), body: r.postData() }); });
    const base = `https://localhost:${proxy.address().port}`;
    await page.goto(base);
    await page.waitForURL('**/login');
    assert.equal(await page.locator('h1').textContent(), 'Two steps. Your space.');
    assert.deepEqual((await new AxeBuilder({ page }).analyze()).violations, []);
    if (process.env.VAULT_REVIEW === '1') await page.screenshot({ path: '.arena/review/gateway-login-mobile.png' });
    for (const id of ['password', 'code']) await page.locator(`#${id}`).fill(id === 'password' ? f.password : 'invalid');
    await page.getByRole('button', { name: 'Sign in securely' }).click();
    await page.getByRole('alert').waitFor();
    assert.equal(await page.locator('#password').inputValue(), '');
    await page.locator('#password').fill(f.password);
    // Server fixture uses its controlled clock; no waiting for real time steps.
    await page.locator('#code').fill(totp(f.secret, Math.floor(f.time() / 30000)));
    await page.getByRole('button', { name: 'Sign in securely' }).click();
    await page.waitForURL(base + '/');
    await page.locator('#introOpenBtn').click();
    await page.locator('.gateway-signout').waitFor();
    const cookies = await context.cookies();
    const session = cookies.find(c => c.name === '__Host-vault_session');
    assert.equal(session.httpOnly, true); assert.equal(session.secure, true); assert.equal(session.sameSite, 'Strict');
    assert.equal(await page.evaluate(() => document.cookie.includes('__Host-vault_session')), false);
    await page.locator('#setupPassword').fill('Synthetic browser master 581!');
    await page.locator('#setupConfirm').fill('Synthetic browser master 581!');
    await page.locator('#setupSubmit').click();
    await page.locator('#vaultScreen').waitFor({ state: 'visible' });
    await page.locator('.gateway-signout').scrollIntoViewIfNeeded();
    assert.ok(await page.locator('.gateway-signout').isVisible());
    if (process.env.VAULT_REVIEW === '1') await page.screenshot({ path: '.arena/review/gateway-vault-mobile.png' });
    assert.equal(requests.some(r => r.body?.includes('Synthetic+browser+master') || r.body?.includes('Synthetic browser master')), false);
    const ciphertext = await page.evaluate(() => localStorage.getItem('vault.v1'));
    assert.ok(ciphertext); assert.equal(ciphertext.includes('Synthetic browser master'), false);
    await page.locator('#helpBtn').click();
    await page.locator('#securityTopic').selectOption('3');
    assert.match(await page.locator('.security-card.is-active').textContent(), /TOTP does not add encryption/);
    await page.locator('#helpCloseBtn').click();
    // Session check expires remotely, closes active sensitive dialog, and leaves
    // encrypted local storage untouched. Focus initiates an immediate recheck.
    await page.locator('#newEntryBtn').click();
    await page.locator('#entrySite').fill('Synthetic confidential draft');
    f.advance(900001);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForURL('**/login');
    assert.equal(await page.evaluate(() => localStorage.getItem('vault.v1')), ciphertext);
    assert.equal(await page.locator('#entrySite').count(), 0);
    // Recovery substitutes only for TOTP, not for password or browser master.
    await page.locator('#password').fill(f.password);
    await page.locator('#code').fill(f.recovery);
    await page.getByRole('button', { name: 'Sign in securely' }).click();
    await page.waitForURL(base + '/');
    await page.locator('#introOpenBtn').click();
    await page.locator('#unlockForm').waitFor({ state: 'visible' });
    await page.locator('.gateway-signout').click();
    await page.waitForURL('**/login');
    assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 0);
    assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM recovery').get().n, 0);
    assert.deepEqual(errors, []);
    await context.close();
  } finally {
    await browser?.close();
    if (proxy) await new Promise(resolve => proxy.close(resolve));
    await f.close();
  }
});
