import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('real loading completes but entry waits for an explicit user action', async ({ page }) => {
  let releaseFonts;
  const fonts = new Promise(resolve => { releaseFonts = resolve; });
  await page.route('**/*.woff2', async route => { await fonts; await route.continue(); });
  await page.goto('./', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#introOpenBtn')).toBeDisabled();
  await expect(page.locator('#introStatus')).toHaveCount(0);
  await expect(page.locator('#appShell')).toHaveAttribute('inert');
  releaseFonts();
  await expect(page.locator('#introOpenBtn')).toBeEnabled();
  await expect(page.locator('.intro-load-track, .intro-security')).toHaveCount(0);
  await page.waitForTimeout(1300);
  await expect(page.locator('#introScreen')).toBeVisible();
  await expect(page.locator('#appShell')).toHaveAttribute('aria-hidden', 'true');
  const audit = await new AxeBuilder({ page }).analyze();
  expect(audit.violations).toEqual([]);
  await page.keyboard.press('Enter');
  await expect(page.locator('#introScreen')).toBeHidden();
  await expect(page.locator('#appShell')).not.toHaveAttribute('inert');
  await expect(page.locator('#dialControl')).toBeFocused();
  expect(await page.evaluate(() => localStorage.getItem('vault.v1'))).toBeNull();
});

test('swipes, wheel and Arrow Up never open the tap-only title', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('#introOpenBtn')).toBeEnabled();
  for (const target of ['#introOpenBtn', '.intro-logo']) {
    const box = await page.locator(target).boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y - 140, { steps: 12 });
    await page.mouse.up();
    await expect(page.locator('#introScreen')).toHaveAttribute('data-phase', 'ready');
  }
  await page.mouse.wheel(0, -400);
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('#introScreen')).toHaveAttribute('data-phase', 'ready');
  await expect(page.locator('.intro-shutter-top')).toHaveCSS('transform', 'none');
  await page.locator('#introOpenBtn').click();
  await expect(page.locator('#introScreen')).toBeHidden();
});

test('simple logo settles once while the background follows the cursor and resets', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('./');
  await expect(page.locator('#introOpenBtn')).toBeEnabled();
  await expect(page.locator('.intro-logo svg')).toHaveCount(1);
  await expect(page.locator('.intro-logo-holo, .intro-logo-aim, .intro-logo-magnet')).toHaveCount(0);
  await expect(page.locator('.intro-logo')).toHaveCSS('animation-name', 'intro-logo-arrive');
  await expect(page.locator('.intro-logo')).toHaveCSS('animation-iteration-count', '1');
  await expect(page.locator('.intro-logo')).toHaveCSS('transform', 'none');
  await page.mouse.move(1100, 150);
  await expect(page.locator('.intro-atmosphere')).toHaveClass(/is-following/);
  await expect.poll(() => page.locator('.intro-spotlight').evaluate(el => new DOMMatrix(getComputedStyle(el).transform).m41)).toBeGreaterThan(50);
  await expect(page.locator('.intro-logo')).toHaveCSS('transform', 'none');
  await expect(page.locator('.intro-ambient')).toHaveCSS('animation-name', 'intro-light-drift');
  await page.locator('#introScreen').dispatchEvent('pointerleave');
  await expect(page.locator('.intro-spotlight')).toHaveCSS('transform', 'none');
  await expect(page.locator('.intro-atmosphere')).not.toHaveClass(/is-following/);
  await page.mouse.move(1050, 200);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('.intro-logo')).toHaveCSS('animation-name', 'none');
  await expect(page.locator('.intro-ambient')).toHaveCSS('animation-name', 'none');
  await expect(page.locator('.intro-spotlight')).toHaveCSS('transform', 'none');
  await page.mouse.move(1000, 100);
  await expect(page.locator('.intro-atmosphere')).not.toHaveClass(/is-following/);
  await page.locator('#introOpenBtn').click();
  await expect(page.locator('#introScreen')).toBeHidden();
});

test('reduced motion and keyboard entry skip transitions without skipping the gate', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./');
  await expect(page.locator('#introOpenBtn')).toBeEnabled();
  await expect(page.locator('.intro-logo')).toHaveCSS('animation-name', 'none');
  await expect(page.locator('#introScreen')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.locator('#introScreen')).toBeHidden();
  await page.locator('#dialControl').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#setupPassword')).toBeFocused();
  await page.keyboard.type('synthetic only');
  await expect(page.locator('#dialNeedle')).toHaveCSS('transition-duration', '0s');
});

test('tap knob focuses the master password and typing uses interruptible eased dial motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('./');
  await expect(page.locator('#introOpenBtn')).toBeEnabled();
  await page.keyboard.press('Enter');
  await page.locator('#dialControl').click();
  await expect(page.locator('#setupPassword')).toBeFocused();
  await page.keyboard.type('synthetic only passphrase', { delay: 15 });
  await expect(page.locator('#dialControl')).toHaveAttribute('data-motion', 'typing');
  await expect(page.locator('#dialNeedle')).toHaveCSS('transition-duration', '0.42s');
  const before = await page.locator('#dialControl').getAttribute('aria-valuenow');
  await page.keyboard.press('Backspace');
  await expect(page.locator('#dialControl')).not.toHaveAttribute('aria-valuenow', before);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  await expect(page.locator('#dialControl')).toHaveAttribute('data-motion', 'direct');
  await expect(page.locator('#dialControl')).toHaveAttribute('aria-valuenow', '0');
  await expect(page.locator('#setupPassword')).toHaveValue('');
});

test('actual touch swipe stays on title, tap enters and knob tap focuses input', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await page.goto('http://localhost:3000/Password-Manager/');
  await expect(page.locator('#introOpenBtn')).toBeEnabled();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 180, y: 650 }] });
  for (let y = 630; y >= 430; y -= 20) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 180, y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('#introScreen')).toHaveAttribute('data-phase', 'ready');
  await expect(page.locator('.intro-ambient')).toHaveCSS('animation-name', 'none');
  await expect(page.locator('.intro-spotlight')).toHaveCSS('transform', 'none');
  await page.locator('#introOpenBtn').tap();
  await expect(page.locator('#introScreen')).toBeHidden();
  await page.locator('#dialControl').tap();
  await expect(page.locator('#setupPassword')).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await context.close();
});

test('unsupported secure APIs bypass the presentation gate and show a useful error', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'isSecureContext', { configurable: true, value: false }));
  await page.goto('./');
  await expect(page.locator('#introScreen')).toBeHidden();
  await expect(page.locator('#appShell')).not.toHaveAttribute('inert');
  await expect(page.locator('#main')).toContainText('Vault needs a recent browser and HTTPS');
});

test('intro fits phone and short landscape screens without a hidden scroll surface', async ({ page }) => {
  for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(viewport);
    await page.goto('./');
    await expect(page.locator('#introOpenBtn')).toBeEnabled();
    const sizes = await page.evaluate(() => ({ width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight, viewWidth: innerWidth, viewHeight: innerHeight }));
    expect(sizes.width).toBeLessThanOrEqual(sizes.viewWidth);
    expect(sizes.height).toBeLessThanOrEqual(sizes.viewHeight);
    const status = await page.locator('#introTitle').boundingBox();
    const button = await page.locator('#introOpenBtn').boundingBox();
    expect(status.y + status.height).toBeLessThan(button.y);
  }
});

test('minimal title has no punctuation or center seam and reveals the main with a zoom-out', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('./');
  await expect(page.locator('#introOpenBtn')).toBeEnabled();
  for (const selector of ['#introTitle', '#introOpenBtn']) {
    expect(await page.locator(selector).innerText()).not.toMatch(/[.…·]/);
  }
  await expect(page.locator('.intro-subtitle, .intro-load-track, #introStatus, .intro-security')).toHaveCount(0);
  const surfaces = await page.evaluate(() => ['.intro-shutter-top', '.intro-shutter-bottom'].map(selector => {
    const style = getComputedStyle(document.querySelector(selector));
    return { image: style.backgroundImage, topBorder: style.borderTopWidth, bottomBorder: style.borderBottomWidth, shadow: style.boxShadow };
  }));
  expect(surfaces[0].image).toBe(surfaces[1].image);
  for (const surface of surfaces) {
    expect(surface.topBorder).toBe('0px');
    expect(surface.bottomBorder).toBe('0px');
    expect(surface.shadow).toBe('none');
  }
  await page.locator('#introOpenBtn').click();
  await expect(page.locator('#main')).toHaveCSS('animation-name', 'vault-zoom-settle');
  const scale = await page.locator('#main').evaluate(element => new DOMMatrix(getComputedStyle(element).transform).a);
  expect(scale).toBeGreaterThan(1);
  await expect(page.locator('#introScreen')).toBeHidden();
  await expect(page.locator('#main')).toHaveCSS('transform', 'none');
});

test('typing turns the dial in both directions with varied travel, unrelated to password characters', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('#introOpenBtn')).toBeEnabled();
  await page.keyboard.press('Enter');
  await page.locator('#setupPassword').focus();
  const angles = [0];
  for (const character of 'synthetic input for varied dial turns only') {
    await page.keyboard.type(character);
    angles.push(await page.locator('#dialNeedle').evaluate(element => parseFloat(element.style.transform.slice(7))));
  }
  const turns = angles.slice(1).map((angle, index) => angle - angles[index]);
  expect(turns.some(turn => turn > 0)).toBe(true);
  expect(turns.some(turn => turn < 0)).toBe(true);
  for (const turn of turns) {
    expect(Math.abs(turn)).toBeGreaterThanOrEqual(18);
    expect(Math.abs(turn)).toBeLessThanOrEqual(540);
  }
  expect(turns.some(turn => Math.abs(turn) >= 300)).toBe(true);
  expect(new Set(turns.map(Math.abs)).size).toBeGreaterThan(5);
  await expect(page.locator('#vaultScreen')).not.toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('vault.v1'))).toBeNull();
});
