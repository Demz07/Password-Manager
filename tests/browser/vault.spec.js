import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

async function enter(page) {
  const button = page.locator('#introOpenBtn');
  await expect(button).toBeEnabled();
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#introScreen')).toBeHidden();
}

const master = 'heron walnut orchard violet 529';
const secret = 'Synthetic-only-secret!8472';
async function create(page) {
  await page.goto('./');
  await enter(page);
  await page.locator('#setupPassword').fill(master);
  await page.locator('#setupConfirm').fill(master);
  await page.locator('#setupSubmit').click();
  await expect(page.locator('#vaultScreen')).toBeVisible();
}
async function add(page, site = 'Example account') {
  await page.locator('#newEntryBtn').click();
  await page.locator('#entrySite').fill(site);
  await page.locator('#entryUsername').fill('synthetic@example.invalid');
  await page.locator('#entryNextBtn').click();
  await page.locator('#entryPassword').fill(secret);
  await page.locator('#entryNextBtn').click();
  await page.locator('#entryNotes').fill('Test note <script>window.pwned = true</script>');
  await page.locator('#entrySaveBtn').click();
  await expect(page.locator('#entryDialog')).not.toBeVisible();
}
async function unlock(page, password = master) {
  await page.locator('#unlockPassword').fill(password);
  await page.locator('#unlockSubmit').click();
  await expect(page.locator('#vaultScreen')).toBeVisible();
}
async function raw(page) { return page.evaluate(() => localStorage.getItem('vault.v1')); }

test('full workflow: create, encrypt, reveal, edit, search, rekey, reload, backup, restore, delete', async ({ page }) => {
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await create(page);
  await add(page, '<img src=x onerror="window.pwned=true">');
  expect(await raw(page)).not.toContain(secret);
  expect(await raw(page)).not.toContain(master);
  expect(await raw(page)).not.toContain('synthetic@example.invalid');
  expect(await page.evaluate(() => window.pwned)).toBeUndefined();
  await page.locator('[data-action="reveal"]').click();
  await expect(page.locator('.entry code')).toHaveText(secret);
  await page.locator('[data-action="reveal"]').click();
  await expect(page.locator('.entry code')).not.toHaveText(secret);
  await page.locator('[data-action="edit"]').click();
  await page.locator('#entrySite').fill('Revised account');
  await page.locator('#entryNextBtn').click();
  await page.locator('#entryNextBtn').click();
  await page.locator('#entrySaveBtn').click();
  await expect(page.locator('#entryDialog')).not.toBeVisible();
  await page.locator('.entry-more-toggle').click();
  await page.locator('[data-action="favorite"]').click();
  await expect(page.locator('#statFav')).toHaveText('1');
  await page.locator('#searchInput').fill('nothing matches this');
  await expect(page.locator('#emptyTitle')).toHaveText('Nothing matches');
  await page.locator('#searchInput').fill('Revised');
  await expect(page.locator('.entry')).toHaveCount(1);
  await page.locator('#settingsBtn').click();
  await page.locator('#settingsPasswordTab').click();
  await page.locator('#changeCurrent').fill(master);
  await page.locator('#changeNew').fill('new random master phrase 67');
  await page.locator('#changeConfirm').fill('new random master phrase 67');
  await page.locator('#settingsForm button[type="submit"]').click();
  await expect(page.locator('#settingsOk')).toBeVisible();
  await page.locator('#settingsCloseBtn').click();
  const backupPromise = page.waitForEvent('download');
  await page.locator('#exportBtn').click();
  const download = await backupPromise;
  const fs = await import('node:fs/promises');
  const backup = await fs.readFile(await download.path());
  expect(backup.toString()).not.toContain(secret);
  await page.reload();
  await enter(page);
  await expect(page.locator('#unlockForm')).toBeVisible();
  await page.locator('#unlockPassword').fill(master);
  await page.locator('#unlockSubmit').click();
  await expect(page.locator('#unlockError')).toContainText('Could not unlock');
  await page.waitForTimeout(1100);
  await unlock(page, 'new random master phrase 67');
  await page.locator('#settingsBtn').click();
  await page.locator('#settingsDangerTab').click();
  await page.locator('#deleteConfirm').fill('DELETE');
  await page.locator('#deleteVaultBtn').click();
  await page.locator('#confirmOkBtn').click();
  await expect(page.locator('#setupForm')).toBeVisible();
  expect(await raw(page)).toBeNull();
  await page.locator('#importFile').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: backup });
  await expect(page.locator('#unlockForm')).toBeVisible();
  await unlock(page, 'new random master phrase 67');
  await expect(page.locator('.entry-site')).toContainText('Revised account');
  expect(errors).toEqual([]);
});

test('locking clears open editor, generator, settings, revealed values and search', async ({ page }) => {
  await create(page); await add(page);
  await page.locator('[data-action="reveal"]').click();
  await page.locator('#searchInput').fill('Example');
  await page.locator('#newEntryBtn').click();
  await page.locator('#entrySite').fill('Unsaved entry');
  await page.locator('#entryNextBtn').click();
  await page.locator('#entryPassword').fill('unsaved sensitive secret');
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, value: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await expect(page.locator('#lockScreen')).toBeVisible();
  expect(await page.locator('#entryPassword').inputValue()).toBe('');
  expect(await page.locator('#searchInput').inputValue()).toBe('');
  expect(await page.locator('#entryList').textContent()).toBe('');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  expect(await page.content()).not.toContain(secret);
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, value: false }); });
  await unlock(page);
  await page.locator('#generatorBtn').click();
  expect(await page.locator('#genOutput').inputValue()).not.toBe('');
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  expect(await page.locator('#genOutput').inputValue()).toBe('');
});

test('failed persistence preserves previous ciphertext and does not report success', async ({ page }) => {
  await create(page); await add(page);
  const previous = await raw(page);
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('Full', 'QuotaExceededError'); }; });
  await page.locator('[data-action="edit"]').click();
  await page.locator('#entrySite').fill('Should not persist');
  await page.locator('#entryNextBtn').click();
  await page.locator('#entryNextBtn').click();
  await page.locator('#entrySaveBtn').click();
  await expect(page.locator('#entryError')).toContainText('could not save');
  expect(await raw(page)).toBe(previous);
  await page.locator('#entryCancelBtn').click();
  await expect(page.locator('.entry-site')).toHaveText('Example account');
});

test('corrupt local data is never silently replaced and can be recovered with a valid backup', async ({ page }) => {
  await create(page);
  const backup = await raw(page);
  await page.evaluate(() => localStorage.setItem('vault.v1', 'damaged-but-valuable-file'));
  await page.reload();
  await enter(page);
  await expect(page.locator('#storageError')).toBeVisible();
  await expect(page.locator('#setupForm')).not.toBeVisible();
  expect(await raw(page)).toBe('damaged-but-valuable-file');
  await page.locator('#importFile').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(backup) });
  await expect(page.locator('#confirmDialog')).toBeVisible();
  await page.locator('#confirmOkBtn').click();
  await expect(page.locator('#unlockForm')).toBeVisible();
  expect(await raw(page)).toBe('damaged-but-valuable-file');
  await unlock(page);
});

test('wrong backup password and invalid KDF cannot overwrite the current vault', async ({ page }) => {
  await create(page); await add(page);
  const before = await raw(page);
  await page.locator('#lockState').click();
  const bad = JSON.parse(before); bad.kdf.iterations = 1;
  await page.locator('#importFile').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(bad)) });
  await expect(page.locator('#toast')).toContainText('Unsupported');
  expect(await raw(page)).toBe(before);
  await page.locator('#importFile').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(before) });
  await page.locator('#confirmOkBtn').click();
  await page.locator('#unlockPassword').fill('incorrect password');
  await page.locator('#unlockSubmit').click();
  await expect(page.locator('#unlockError')).toBeVisible();
  expect(await raw(page)).toBe(before);
  await page.locator('#cancelImportBtn').click();
  await expect(page.locator('#cancelImportBtn')).not.toBeVisible();
});

test('auto-lock while crypto is pending does not reopen the vault or save stale plaintext', async ({ page }) => {
  await create(page);
  const before = await raw(page);
  await page.evaluate(() => {
    const encrypt = crypto.subtle.encrypt.bind(crypto.subtle);
    crypto.subtle.encrypt = async (...args) => { await new Promise(resolve => setTimeout(resolve, 350)); return encrypt(...args); };
  });
  await page.locator('#newEntryBtn').click();
  await page.locator('#entrySite').fill('Pending entry');
  await page.locator('#entryNextBtn').click();
  await page.locator('#entryPassword').fill(secret);
  await page.locator('#entryNextBtn').click();
  await page.locator('#entrySaveBtn').click();
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  await page.waitForTimeout(650);
  await expect(page.locator('#lockScreen')).toBeVisible();
  expect(await raw(page)).toBe(before);
  expect(await page.locator('#entryPassword').inputValue()).toBe('');
});

test('inactivity locks after configured timeout', async ({ page }) => {
  await create(page);
  await page.locator('#settingsBtn').click();
  await page.locator('#settingAutolock').selectOption('30');
  await page.locator('#settingsForm button[type="submit"]').click();
  await expect(page.locator('#settingsOk')).toBeVisible();
  await page.locator('#settingsCloseBtn').click();
  await page.clock.install();
  await page.locator('#searchInput').click();
  await page.clock.fastForward(31000);
  await expect(page.locator('#lockScreen')).toBeVisible();
});

test('cross-tab saved changes invalidate an open vault', async ({ page, context }) => {
  await create(page);
  const other = await context.newPage();
  await other.goto('./');
  await enter(other);
  await unlock(other);
  // Simulated storage event delivery is real: a write from the other page.
  await other.evaluate(() => localStorage.removeItem('vault.v1'));
  await expect(page.locator('#lockScreen')).toBeVisible();
  await expect(page.locator('#setupForm')).toBeVisible();
});

test('generator choices, responsive layout, network isolation, and accessibility', async ({ page }) => {
  const requests = [];
  page.on('request', request => requests.push(request.url()));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./');
  await enter(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  let audit = await new AxeBuilder({ page }).analyze();
  expect(audit.violations).toEqual([]);
  await create(page);
  await page.locator('#generatorBtn').click();
  await page.locator('#genLength').fill('32');
  await expect(page.locator('#genOutput')).toHaveValue(/.{32}/);
  for (const id of ['genUpper', 'genLower', 'genDigits', 'genSymbols']) await page.locator('#' + id).uncheck();
  await expect(page.locator('#genError')).toContainText('Select at least one');
  await expect(page.locator('#genCopyBtn')).toBeDisabled();
  await page.locator('#genDigits').check();
  await expect(page.locator('#genOutput')).toHaveValue(/^\d{32}$/);
  audit = await new AxeBuilder({ page }).analyze();
  expect(audit.violations).toEqual([]);
  expect(requests.every(url => url.startsWith('http://localhost:3000/'))).toBe(true);
});

test('storage denied blocks creation and never claims to save', async ({ page }) => {
  await page.addInitScript(() => { Storage.prototype.getItem = () => { throw new DOMException('Blocked', 'SecurityError'); }; });
  await page.goto('./');
  await enter(page);
  await expect(page.locator('#storageError')).toBeVisible();
  await expect(page.locator('#setupForm')).not.toBeVisible();
  await expect(page.locator('#unlockForm')).not.toBeVisible();
});

test('a failed password change is transactional and does not alter the master password', async ({ page }) => {
  await create(page); await add(page);
  const previous = await raw(page);
  await page.locator('#settingsBtn').click();
  await page.locator('#settingsPasswordTab').click();
  await page.locator('#changeCurrent').fill(master);
  await page.locator('#changeNew').fill('another synthetic master 648');
  await page.locator('#changeConfirm').fill('another synthetic master 648');
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('Full', 'QuotaExceededError'); }; });
  await page.locator('#settingsForm button[type="submit"]').click();
  await expect(page.locator('#settingsError')).toContainText('could not save');
  expect(await raw(page)).toBe(previous);
  await page.reload();
  await enter(page);
  await unlock(page);
  await expect(page.locator('.entry')).toHaveCount(1);
});

test('revealed passwords auto-hide and the ledger passes automated accessibility checks', async ({ page }) => {
  await create(page); await add(page);
  const audit = await new AxeBuilder({ page }).analyze();
  expect(audit.violations).toEqual([]);
  await page.clock.install();
  await page.locator('[data-action="reveal"]').click();
  await expect(page.locator('.entry code')).toHaveText(secret);
  await page.clock.fastForward(11000);
  await expect(page.locator('.entry code')).not.toHaveText(secret);
});

test('entry action dropdown restores trigger focus after selection and meets touch target size', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await create(page); await add(page);
  await expect(page.locator('[data-action="copy-username"]')).not.toBeVisible();
  await page.locator('.entry-more-toggle').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-action="copy-username"]')).toBeVisible();
  await page.locator('[data-action="favorite"]').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#statFav')).toHaveText('1');
  await expect(page.locator('.entry-more-toggle')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.entry-more-toggle')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('.entry-more-toggle')).toBeFocused();
  const sizes = await page.locator('button:visible, summary:visible').evaluateAll(elements => elements.map(el => {
    const rect = el.getBoundingClientRect();
    return { label: el.textContent, width: rect.width, height: rect.height };
  }));
  expect(sizes.filter(size => size.width < 44 || size.height < 44)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('pointer dialogs have functional motion; keyboard and reduced-motion dialogs do not', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('./');
  await enter(page);
  await page.locator('#helpBtn').click();
  await expect(page.locator('#helpDialog')).toHaveCSS('animation-name', 'dialog-enter');
  await page.keyboard.press('Escape');
  await page.locator('#helpBtn').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#helpDialog')).toHaveCSS('animation-name', 'none');
  await page.keyboard.press('Escape');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('#helpBtn').click();
  await expect(page.locator('#helpDialog')).toHaveCSS('animation-name', 'none');
  await expect(page.locator('#helpDialog')).toHaveCSS('transform', 'none');
});

test('slow crypto shows loading feedback and restores action label after completion', async ({ page }) => {
  await create(page);
  await page.evaluate(() => {
    const encrypt = crypto.subtle.encrypt.bind(crypto.subtle);
    crypto.subtle.encrypt = async (...args) => { await new Promise(resolve => setTimeout(resolve, 800)); return encrypt(...args); };
  });
  await page.locator('#newEntryBtn').click();
  await page.locator('#entrySite').fill('Synthetic loading test');
  await page.locator('#entryNextBtn').click();
  await page.locator('#entryPassword').fill(secret);
  await page.locator('#entryNextBtn').click();
  await page.locator('#entrySaveBtn').click();
  await expect(page.locator('#entrySaveBtn')).toHaveText('Encrypting and saving…');
  await expect(page.locator('#entrySaveBtn')).toBeDisabled();
  await expect(page.locator('#entryForm .operation-status')).toBeVisible();
  await expect(page.locator('#entryDialog')).not.toBeVisible();
  await page.locator('#newEntryBtn').click();
  await expect(page.locator('#entrySaveBtn')).toHaveText('Save entry');
  await expect(page.locator('#entrySaveBtn')).toBeEnabled();
});

test('silver dial supports pointer turning and keyboard control without unlocking', async ({ page }) => {
  await page.goto('./');
  await enter(page);
  const dial = page.locator('#dialControl');
  await dial.focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  await expect(dial).toHaveAttribute('aria-valuenow', '1');
  await page.keyboard.press('End');
  await expect(dial).toHaveAttribute('aria-valuenow', '99');
  await page.keyboard.press('Home');
  const box = await dial.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + 8);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 8, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(dial).toHaveAttribute('aria-valuenow', '25');
  await expect(page.locator('#vaultScreen')).not.toBeVisible();
  expect(await raw(page)).toBeNull();
  await page.locator('#setupPassword').fill('synthetic password length test');
  await expect(dial).toHaveAttribute('data-motion', 'typing');
});

test('actual safe page opens only after success, manager zooms in, and locking cancels motion immediately', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await create(page);
  await expect(page.locator('#lockBtn, #openingDoor')).toHaveCount(0);
  await expect(page.locator('#lockScreen')).toHaveClass(/page-opening/);
  await expect(page.locator('#lockScreen')).toHaveAttribute('inert');
  await expect(page.locator('#lockScreen')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('#lockScreen .safe-door')).toHaveCSS('animation-name', 'safe-panel-zoom-in');
  await expect(page.locator('#vaultScreen')).toHaveCSS('animation-name', 'manager-zoom-in');
  await expect(page.locator('#lockScreen .safe-door')).toHaveCSS('pointer-events', 'none');
  await expect(page.locator('#lockScreen')).toHaveCSS('position', 'static');
  await expect(page.locator('#lockScreen .safe-door')).toHaveCSS('position', 'fixed');
  await expect(page.locator('#setupPassword')).toHaveValue('');
  await expect(page.locator('#setupConfirm')).toHaveValue('');
  await page.locator('#lockState').click();
  await expect(page.locator('#vaultScreen')).toBeHidden();
  await expect(page.locator('#lockScreen')).not.toHaveClass(/page-opening/);
  await expect(page.locator('#lockScreen')).not.toHaveAttribute('inert');
  await expect(page.locator('#lockScreen')).not.toHaveAttribute('aria-hidden');
  await expect(page.locator('#entryList')).toBeEmpty();
  await expect(page.locator('#lockScreen .safe-door')).toHaveCSS('animation-name', 'none');
  await page.locator('#unlockPassword').fill('wrong synthetic password');
  await page.locator('#unlockSubmit').click();
  await expect(page.locator('#unlockError')).toBeVisible();
  await expect(page.locator('#lockScreen')).not.toHaveClass(/page-opening/);
  await page.waitForTimeout(1100);
  await unlock(page);
  await expect(page.locator('#vaultScreen')).toHaveCSS('animation-name', 'manager-zoom-in');
  await expect(page.locator('#unlockPassword')).toHaveValue('');
  await expect(page.locator('#lockScreen')).toBeHidden();
  await expect(page.locator('#vaultScreen')).not.toHaveClass(/page-entering/);
});

test('reduced motion and keyboard input skip or cancel page-opening and zoom effects', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await create(page);
  await expect(page.locator('#lockScreen')).toBeHidden();
  await expect(page.locator('#vaultScreen')).toHaveCSS('animation-name', 'none');
  await page.locator('#lockState').click();
  await expect(page.locator('#lockScreen .safe-door')).toHaveCSS('animation-name', 'none');
  await unlock(page);
  await expect(page.locator('#vaultScreen')).toHaveCSS('animation-name', 'none');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.locator('#lockState').click();
  await page.locator('#unlockPassword').fill(master);
  await page.locator('#unlockSubmit').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#vaultScreen')).toBeVisible();
  await expect(page.locator('#lockScreen')).toBeHidden();
  await expect(page.locator('#vaultScreen')).toHaveCSS('animation-name', 'none');
  await page.locator('#lockState').click();
  await unlock(page);
  await expect(page.locator('#vaultScreen')).toHaveCSS('animation-name', 'manager-zoom-in');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('#lockScreen')).toBeHidden();
  await expect(page.locator('#vaultScreen')).not.toHaveClass(/page-entering/);
});

test('silver identity, floating password labels, animated eye controls and strength meter', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('./');
  const headerMark = await page.locator('.brand-mark svg').innerHTML();
  expect(await page.locator('.intro-logo svg').innerHTML()).toBe(headerMark);
  await expect(page.locator('.intro-logo')).toHaveCSS('color', 'rgb(205, 213, 224)');
  await enter(page);
  await expect(page.locator('.mechanism-label, .hardware-spec')).toHaveCount(0);
  await expect(page.locator('#dialHint')).toHaveClass('visually-hidden');
  await expect(page.locator('#lockState .state-icon')).toBeVisible();
  await expect(page.locator('#helpBtn svg')).toBeVisible();
  const label = page.locator('label[for="setupPassword"]');
  await expect(label).toHaveCSS('transform', 'none');
  await page.locator('#setupPassword').click();
  await expect.poll(() => label.evaluate(el => new DOMMatrix(getComputedStyle(el).transform).m42)).toBe(-13);
  await page.locator('#setupPassword').fill(master);
  await expect(page.locator('#setupMeterBar')).toHaveCSS('transition-duration', '0.42s, 0.25s');
  await page.locator('#setupShow').click();
  await expect(page.locator('#setupPassword')).toHaveAttribute('type', 'text');
  await expect(page.locator('#setupShow')).toHaveAccessibleName('Hide master password');
  await expect(page.locator('#setupShow .eye-slash')).toHaveCSS('stroke-dashoffset', '0px');
  await page.locator('#setupShow').click();
  await expect(page.locator('#setupPassword')).toHaveAttribute('type', 'password');
  await expect(page.locator('#setupShow')).toHaveAccessibleName('Show master password');
  await page.locator('#setupConfirm').fill(master);
  await page.locator('#setupSubmit').click();
  await expect(page.locator('#vaultScreen')).toBeVisible();
  await expect(page.locator('#creationFeedback')).toBeVisible();
  await expect(page.locator('#creationFeedback')).toHaveCSS('animation-name', 'creation-complete');
  await expect(page.locator('#lockStateText')).toHaveText('Unlocked');
  await expect(page.locator('#lockState .state-icon')).toBeVisible();
  await page.locator('#lockState').click();
  await expect(page.locator('#creationFeedback')).toBeHidden();
  await expect(page.locator('#lockStateText')).toHaveText('Locked');
  await expect(page.locator('#setupShow')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#setupShow .eye-icon')).toHaveCount(1);
  await expect(page.locator('label[for="unlockPassword"]')).toHaveCSS('transform', 'none');
});

test('security information opens at the heading, is accessible and skips animation for reduced motion', async ({ page }) => {
  await page.goto('./');
  await enter(page);
  await page.locator('#helpBtn').click();
  await expect(page.locator('#helpTitle')).toBeFocused();
  expect(await page.locator('#helpDialog').evaluate(el => el.scrollTop)).toBe(0);
  await expect(page.locator('#helpDialog .security-card')).toHaveCount(7);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(page.locator('#helpBtn')).toBeFocused();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('#helpBtn').click();
  await expect(page.locator('.security-card').first()).toHaveCSS('animation-name', 'none');
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#lockState')).toBeVisible();
  await expect(page.locator('#helpBtn')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('security carousel shows one card, navigates both ways, wraps, and resets on reopen', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('./');
  await enter(page);
  await expect(page.locator('#setupShow')).toHaveCSS('border-top-width', '0px');
  await expect(page.locator('#setupShow')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await page.locator('#helpBtn').click();
  await expect(page.locator('.security-card-content:visible')).toHaveCount(1);
  await expect(page.locator('#securityPosition')).toContainText('1 / 7');
  await expect(page.locator('#helpDialog')).toHaveCSS('transform', 'none');
  const height = await page.locator('#securitySlides').evaluate(el => el.getBoundingClientRect().height);
  for (let i = 2; i <= 7; i++) {
    await page.locator('#securityNext').click();
    await expect(page.locator('#securityPosition')).toContainText(`${i} / 7`);
    await expect(page.locator('.security-card-content:visible')).toHaveCount(1);
    await expect(page.locator('.security-card-content[aria-hidden="true"]')).toHaveCount(6);
    expect(await page.locator('#securitySlides').evaluate(el => el.getBoundingClientRect().height)).toBe(height);
  }
  await expect(page.locator('.security-card.is-active')).toContainText('unaudited');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.locator('#securityNext').click();
  await expect(page.locator('#securityPosition')).toContainText('1 / 7');
  await page.locator('#securityPrev').click();
  await expect(page.locator('#securityPosition')).toContainText('7 / 7');
  await expect(page.locator('#securityPrev')).toBeFocused();
  await page.keyboard.press('Home');
  await expect(page.locator('#securityPosition')).toContainText('1 / 7');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#securityPosition')).toContainText('2 / 7');
  await expect(page.locator('.security-card.is-active')).toHaveCSS('animation-name', 'none');
  await page.locator('.security-dot').nth(3).click();
  await expect(page.locator('#securityPosition')).toContainText('4 / 7');
  await expect(page.locator('.security-dot').nth(3)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await page.locator('#helpBtn').click();
  await expect(page.locator('#securityPosition')).toContainText('1 / 7');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('#securityNext').click();
  await expect(page.locator('.security-card.is-active')).toHaveCSS('animation-name', 'none');
});

test('security carousel supports mobile touch swipes without horizontal overflow', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await page.goto('http://localhost:3000/Password-Manager/');
  await expect(page.locator('#introOpenBtn')).toBeEnabled();
  await page.locator('#introOpenBtn').tap();
  await expect(page.locator('#introScreen')).toBeHidden();
  await page.locator('#helpBtn').tap();
  const rect = await page.locator('#securitySlides').boundingBox();
  const cdp = await context.newCDPSession(page);
  const y = rect.y + rect.height / 2;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 290, y }] });
  for (let x = 270; x >= 100; x -= 10) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('#securityPosition')).toContainText('2 / 7');
  await expect(page.locator('.security-card-content:visible')).toHaveCount(1);
  expect(await page.locator('#helpDialog').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  for (const dot of await page.locator('.security-arrow, #securityTopic').all()) {
    const box = await dot.boundingBox();
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  await context.close();
});

test('lock-status button focuses authentication when locked and locks immediately when unlocked', async ({ page }) => {
  await page.goto('./');
  await enter(page);
  const badge = page.locator('#lockState');
  await expect(badge).toHaveRole('button');
  await expect(badge).toHaveAccessibleName('Locked — enter master password');
  await badge.click();
  await expect(page.locator('#setupPassword')).toBeFocused();
  expect(await page.evaluate(() => localStorage.getItem('vault.v1'))).toBeNull();
  await page.locator('#setupPassword').fill(master);
  await page.locator('#setupConfirm').fill(master);
  await page.locator('#setupSubmit').click();
  await expect(page.locator('#vaultScreen')).toBeVisible();
  await expect(badge).toHaveAccessibleName('Unlocked — lock vault');
  await expect(badge.locator('svg')).toBeVisible();
  await badge.click();
  await expect(page.locator('#vaultScreen')).toBeHidden();
  await expect(page.locator('#openingDoor')).toHaveCount(0);
  await expect(page.locator('#creationFeedback')).toBeHidden();
  await expect(badge).toHaveAccessibleName('Locked — enter master password');
  await badge.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#unlockPassword')).toBeFocused();
  await expect(page.locator('#vaultScreen')).toBeHidden();
  await page.locator('#unlockPassword').fill(master);
  await page.locator('#unlockSubmit').click();
  await expect(page.locator('#vaultScreen')).toBeVisible();
  await badge.focus();
  await page.keyboard.press('Space');
  await expect(page.locator('#vaultScreen')).toBeHidden();
  await expect(page.locator('#unlockPassword')).toHaveValue('');
});

test('mobile page transition is interruptible and cannot reveal private content after pagehide', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await create(page);
  await expect(page.locator('#lockScreen')).toHaveClass(/page-opening/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('#lockScreen')).toBeHidden();
  await expect(page.locator('#vaultScreen')).not.toHaveClass(/page-entering/);
  await page.locator('#lockState').click();
  await page.locator('#unlockPassword').fill(master);
  await page.locator('#unlockSubmit').click();
  await expect(page.locator('#lockScreen')).toHaveClass(/page-opening/);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  await expect(page.locator('#vaultScreen')).toBeHidden();
  await expect(page.locator('#lockScreen')).not.toHaveClass(/page-opening/);
  await expect(page.locator('#unlockPassword')).toHaveValue('');
  await page.waitForTimeout(800);
  await expect(page.locator('#vaultScreen')).toBeHidden();
  await expect(page.locator('#lockScreen')).toBeVisible();
});

test('credited privacy cards expand on hover and remain operable with keyboard and reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('./');
  await enter(page);
  await page.locator('#helpBtn').click();
  const cards = page.locator('.security-card');
  await expect(cards).toHaveCount(7);
  await expect(page.locator('.security-card-trigger')).toHaveCount(7);
  await cards.nth(2).hover();
  await expect(cards.nth(2)).toHaveClass(/is-active/);
  await expect.poll(async () => {
    const active = await cards.nth(2).boundingBox();
    const collapsed = await cards.nth(0).boundingBox();
    return active.width / collapsed.width;
  }).toBeGreaterThan(4);
  await expect(cards.nth(2)).toHaveCSS('transition-duration', '0.3s, 0.3s');
  await expect(cards.nth(2).locator('button')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('.security-card-content:visible')).toHaveCount(1);
  await cards.nth(4).locator('button').focus();
  await page.keyboard.press('Enter');
  await expect(cards.nth(4)).toHaveClass(/is-active/);
  await expect(cards.nth(4)).toHaveCSS('transition-duration', '0s');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await cards.nth(5).hover();
  // A click also selects a card for users without hover or motion.
  await cards.nth(5).locator('button').click();
  await expect(cards.nth(5)).toHaveClass(/is-active/);
  await expect(cards.nth(5)).toHaveCSS('transition-duration', '0s');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('safe is centered and compact across desktop, tablet, phone and landscape without cropping controls', async ({ page }) => {
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 1024, height: 768 }, { width: 768, height: 1024 }, { width: 390, height: 844 }, { width: 320, height: 568 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(viewport);
    await page.goto('./');
    await enter(page);
    const geometry = await page.evaluate(() => {
      const panel = document.querySelector('.safe-door').getBoundingClientRect();
      const main = document.querySelector('#main').getBoundingClientRect();
      const dial = document.querySelector('.dial-assembly').getBoundingClientRect();
      return { panel: { x: panel.x, y: panel.y, width: panel.width, height: panel.height }, main: { x: main.x, y: main.y, width: main.width, height: main.height }, dial: dial.width, documentWidth: document.documentElement.scrollWidth, viewWidth: innerWidth };
    });
    expect(geometry.documentWidth).toBeLessThanOrEqual(geometry.viewWidth);
    expect(Math.abs(geometry.panel.x + geometry.panel.width / 2 - viewport.width / 2)).toBeLessThan(2);
    expect(Math.abs(geometry.panel.y + geometry.panel.height / 2 - (geometry.main.y + geometry.main.height / 2))).toBeLessThan(2);
    if (viewport.width <= 639) expect(geometry.dial).toBeLessThanOrEqual(128);
    if (viewport.width >= 640 && viewport.width <= 1000) expect(geometry.panel.height).toBeLessThan(650);
    await expect(page.locator('#setupSubmit')).toBeVisible();
    for (const id of ['setupShow', 'setupConfirmShow', 'setupSubmit', 'lockState', 'helpBtn']) {
      const box = await page.locator(`#${id}`).boundingBox();
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    await page.locator('#setupSubmit').scrollIntoViewIfNeeded();
    expect(await page.locator('#setupSubmit').evaluate(el => {
      const r = el.getBoundingClientRect();
      return r.top >= 0 && r.bottom <= innerHeight;
    })).toBe(true);
  }
});

test('only the safe panel opens smoothly and resizing cancels its frozen geometry', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await create(page);
  const panel = page.locator('#lockScreen .safe-door');
  await expect(panel).toHaveCSS('animation-duration', '0.6s');
  await expect(page.locator('#lockScreen')).toHaveCSS('animation-name', 'none');
  await expect(page.locator('#lockScreen')).toHaveCSS('transform', 'none');
  await expect(page.locator('#main')).toHaveCSS('transform', 'none');
  await expect(page.locator('.topbar')).toHaveCSS('transform', 'none');
  await expect(page.locator('#vaultScreen')).toHaveCSS('animation-name', 'manager-zoom-in');
  await expect(panel).toHaveCSS('position', 'fixed');
  await page.setViewportSize({ width: 768, height: 1024 });
  await expect(page.locator('#lockScreen')).toBeHidden();
  await expect(page.locator('#vaultScreen')).not.toHaveClass(/page-entering/);
  expect(await panel.evaluate(el => el.style.getPropertyValue('--door-width'))).toBe('');
  await page.locator('#lockState').click();
  await expect(page.locator('#lockScreen')).toBeVisible();
  await expect(panel).toHaveCSS('position', 'relative');
});

test('entire returning lockScreen is centered on the screen when it fits', async ({ page }) => {
  await create(page);
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 1024, height: 768 }, { width: 768, height: 1024 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    await page.goto('./');
    await enter(page);
    await expect(page.locator('#unlockForm')).toBeVisible();
    const geometry = await page.locator('#lockScreen').evaluate(el => {
      const rect = el.getBoundingClientRect();
      return { centerX: rect.x + rect.width / 2, centerY: rect.y + rect.height / 2, scrollHeight: document.documentElement.scrollHeight, scrollWidth: document.documentElement.scrollWidth };
    });
    expect(Math.abs(geometry.centerX - viewport.width / 2)).toBeLessThan(2);
    expect(Math.abs(geometry.centerY - viewport.height / 2)).toBeLessThan(2);
    expect(geometry.scrollHeight).toBeLessThanOrEqual(viewport.height);
    expect(geometry.scrollWidth).toBeLessThanOrEqual(viewport.width);
  }
});

test('taller safe zooms in on unlock without rotation or layout resizing', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await create(page);
  const geometry = await page.locator('.safe-door').evaluate(panel => {
    const animation = panel.getAnimations().find(a => a.animationName === 'safe-panel-zoom-in');
    animation.pause();
    const frames = [0, 300, 600].map(time => {
      animation.currentTime = time;
      const rect = panel.getBoundingClientRect();
      const m = new DOMMatrix(getComputedStyle(panel).transform);
      return { width: panel.offsetWidth, height: panel.offsetHeight, centerX: rect.x + rect.width / 2, centerY: rect.y + rect.height / 2, sx: m.m11, sy: m.m22, rotation: [m.m12, m.m21, m.m13, m.m23, m.m31, m.m32], perspective: m.m34 };
    });
    return { frames, frozenWidth: parseFloat(panel.style.getPropertyValue('--door-width')), frozenHeight: parseFloat(panel.style.getPropertyValue('--door-height')), frozenCopy: parseFloat(panel.style.getPropertyValue('--door-copy-height')), copyHeight: panel.querySelector('.lock-copy').getBoundingClientRect().height / frames.at(-1).sy };
  });
  expect(geometry.frames[0].height).toBeGreaterThanOrEqual(660);
  for (const frame of geometry.frames) {
    expect(frame.width).toBeCloseTo(geometry.frozenWidth, 0);
    expect(frame.height).toBeCloseTo(geometry.frozenHeight, 0);
    expect(frame.sx).toBeCloseTo(frame.sy, 5);
    expect(frame.rotation).toEqual([0, 0, 0, 0, 0, 0]);
    expect(frame.perspective).toBe(0);
    expect(frame.centerX).toBeCloseTo(geometry.frames[0].centerX, 1);
    expect(frame.centerY).toBeCloseTo(geometry.frames[0].centerY, 1);
  }
  expect(geometry.frames.at(-1).sx).toBeCloseTo(1.06, 4);
  expect(geometry.frames[1].sx).toBeGreaterThan(geometry.frames[0].sx);
  expect(geometry.copyHeight).toBeCloseTo(geometry.frozenCopy, 0);
  await page.locator('#lockState').click();
  await expect(page.locator('.safe-door')).toHaveCSS('animation-name', 'none');
  await expect(page.locator('#lockScreen')).toBeVisible();
});

test('single and list password imports preview masked entries, append encrypted data and skip exact duplicates', async ({ page }) => {
  await create(page);
  await add(page, 'Existing login');
  await page.locator('#passwordImportBtn').click();
  await page.locator('#passwordImportFormat').selectOption('json');
  const input = JSON.stringify({ site: '<img src=x onerror=alert(1)>', username: 'imported-user', password: 'Only-synthetic-import!956' });
  const previous = await raw(page);
  await page.locator('#passwordImportText').fill(input);
  await expect(page.locator('#passwordImportSave')).toBeDisabled();
  await page.locator('#passwordImportPreviewBtn').click();
  await expect(page.locator('#passwordImportSummary')).toHaveText('1 entry ready to import');
  await expect(page.locator('#passwordImportPreview')).not.toContainText('Only-synthetic-import!956');
  await expect(page.locator('#passwordImportPreview img')).toHaveCount(0);
  expect(await raw(page)).toBe(previous);
  await page.locator('#passwordImportSave').click();
  await expect(page.locator('#passwordImportDialog')).toBeHidden();
  await expect(page.locator('#entryList .entry')).toHaveCount(2);
  expect(await raw(page)).not.toContain('Only-synthetic-import!956');
  await expect(page.locator('#passwordImportText')).toHaveValue('');
  await page.locator('#passwordImportBtn').click();
  await page.locator('#passwordImportFormat').selectOption('json');
  await page.locator('#passwordImportText').fill(input);
  await page.locator('#passwordImportPreviewBtn').click();
  await expect(page.locator('#passwordImportSummary')).toHaveText('0 entries ready to import');
  await expect(page.locator('#passwordImportSave')).toBeDisabled();
  await page.locator('#passwordImportFormat').selectOption('list');
  await page.locator('#passwordImportText').fill('one synthetic password\nsecond synthetic password');
  await expect(page.locator('#passwordImportPreview')).toBeHidden();
  await page.locator('#passwordImportPreviewBtn').click();
  await expect(page.locator('#passwordImportSummary')).toHaveText('2 entries ready to import');
  await page.locator('#passwordImportSave').click();
  await expect(page.locator('#passwordImportDialog')).toBeHidden();
  await expect(page.locator('#entryList .entry')).toHaveCount(4);
  await page.locator('#lockState').click();
  await unlock(page);
  await expect(page.locator('#entryList .entry')).toHaveCount(4);
});

test('CSV file imports validate all records and failed storage never partially adds passwords', async ({ page }) => {
  await create(page);
  await page.locator('#passwordImportBtn').click();
  await page.locator('#passwordImportFile').setInputFiles({ name: 'synthetic.csv', mimeType: 'text/csv', buffer: Buffer.from('name,url,username,password\nFile login,https://example.com,me,"comma,synthetic"') });
  await expect(page.locator('#passwordImportText')).toHaveValue(/File login/);
  await page.locator('#passwordImportPreviewBtn').click();
  await expect(page.locator('#passwordImportSummary')).toContainText('1 entry');
  const previous = await raw(page);
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('denied', 'QuotaExceededError'); }; });
  await page.locator('#passwordImportSave').click();
  await expect(page.locator('#passwordImportError')).toContainText('could not save');
  expect(await raw(page)).toBe(previous);
  await expect(page.locator('#entryList .entry')).toHaveCount(0);
  await expect(page.locator('#passwordImportDialog')).toBeVisible();
  await page.locator('#passwordImportCancel').click();
  await expect(page.locator('#passwordImportText')).toHaveValue('');
  await expect(page.locator('#passwordImportList')).toBeEmpty();
});

test('import rejects unsafe data and clears pending plaintext immediately on lock', async ({ page }) => {
  await create(page);
  await page.locator('#passwordImportBtn').click();
  await page.locator('#passwordImportFormat').selectOption('json');
  await page.locator('#passwordImportText').fill(JSON.stringify([{ site: 'Valid', password: secret }, { site: 'Unsafe', password: secret, url: 'javascript:alert(1)' }]));
  await page.locator('#passwordImportPreviewBtn').click();
  await expect(page.locator('#passwordImportError')).toContainText('unsafe');
  await expect(page.locator('#passwordImportSave')).toBeDisabled();
  await expect(page.locator('#passwordImportError')).not.toContainText(secret);
  await page.locator('#passwordImportFormat').selectOption('list');
  await page.locator('#passwordImportText').fill(secret);
  await page.locator('#passwordImportPreviewBtn').click();
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  await expect(page.locator('#passwordImportDialog')).toBeHidden();
  await expect(page.locator('#passwordImportText')).toHaveValue('');
  await expect(page.locator('#passwordImportSave')).toBeDisabled();
  await expect(page.locator('#passwordImportList')).toBeEmpty();
  await expect(page.locator('#vaultScreen')).toBeHidden();
});

test('import dialog is accessible and responsive, Escape clears text and reduced motion skips modal effects', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await create(page);
  await page.locator('#passwordImportBtn').click();
  await expect(page.locator('#passwordImportTitle')).toBeFocused();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(await page.locator('#passwordImportDialog').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.locator('#passwordImportText').fill('temporary synthetic input');
  await page.keyboard.press('Escape');
  await expect(page.locator('#passwordImportText')).toHaveValue('');
  await expect(page.locator('#passwordImportBtn')).toBeFocused();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('#passwordImportBtn').click();
  await expect(page.locator('#passwordImportDialog')).toHaveCSS('animation-name', 'none');
  await expect(page.locator('#passwordImportDialog')).toHaveCSS('transition-duration', '0s');
});

test('late file reads cannot repopulate import plaintext after locking', async ({ page }) => {
  await create(page);
  await page.locator('#passwordImportBtn').click();
  await page.evaluate(() => { File.prototype.text = () => new Promise(resolve => { window.finishImportRead = resolve; }); });
  await page.locator('#passwordImportFile').setInputFiles({ name: 'synthetic.txt', mimeType: 'text/plain', buffer: Buffer.from('synthetic late file') });
  await expect(page.locator('#passwordImportFileStatus')).toBeVisible();
  await expect(page.locator('#passwordImportPreviewBtn')).toBeDisabled();
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  await page.evaluate(() => window.finishImportRead('synthetic late file'));
  await expect(page.locator('#passwordImportText')).toHaveValue('');
  await expect(page.locator('#passwordImportDialog')).toBeHidden();
  await expect(page.locator('#passwordImportSave')).toBeDisabled();
});

test('all main modals have consistent pointer entrances and exits while security closes stay immediate', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await create(page);
  for (const [button, dialog] of [['newEntryBtn', 'entryDialog'], ['generatorBtn', 'generatorDialog'], ['settingsBtn', 'settingsDialog'], ['passwordImportBtn', 'passwordImportDialog'], ['helpBtn', 'helpDialog']]) {
    await page.locator(`#${button}`).click();
    const modal = page.locator(`#${dialog}`);
    await expect(modal).toHaveCSS('animation-name', 'dialog-enter');
    await expect(modal).toHaveCSS('transform', 'none');
    await expect(modal).toHaveCSS('transition-behavior', /allow-discrete/);
    await modal.evaluate(el => el.close());
    await expect.poll(() => modal.evaluate(el => el.getAnimations().some(animation => animation.transitionProperty === 'display'))).toBe(true);
    await expect(modal).toBeHidden();
  }
  await page.locator('#passwordImportBtn').click();
  await page.locator('#passwordImportText').fill('synthetic only sensitive input');
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  await expect(page.locator('#passwordImportDialog')).toHaveClass(/instant-close/);
  await expect(page.locator('#passwordImportDialog')).toHaveCSS('transition-duration', '0s');
  await expect(page.locator('#passwordImportDialog')).toBeHidden();
  await expect(page.locator('#passwordImportText')).toHaveValue('');
});

test('locking during import encryption preserves existing ciphertext and clears the staging dialog', async ({ page }) => {
  await create(page);
  const previous = await raw(page);
  await page.locator('#passwordImportBtn').click();
  await page.locator('#passwordImportFormat').selectOption('list');
  await page.locator('#passwordImportText').fill('synthetic in-flight import password');
  await page.locator('#passwordImportPreviewBtn').click();
  await page.evaluate(() => {
    const encrypt = crypto.subtle.encrypt.bind(crypto.subtle);
    crypto.subtle.encrypt = async (...args) => { await new Promise(resolve => setTimeout(resolve, 350)); return encrypt(...args); };
  });
  await page.locator('#passwordImportSave').click();
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  await page.waitForTimeout(600);
  expect(await raw(page)).toBe(previous);
  await expect(page.locator('#vaultScreen')).toBeHidden();
  await expect(page.locator('#passwordImportDialog')).toBeHidden();
  await expect(page.locator('#passwordImportText')).toHaveValue('');
  await expect(page.locator('#passwordImportSave')).toBeDisabled();
  await unlock(page);
  await expect(page.locator('#entryList .entry')).toHaveCount(0);
});

test('browser-autofill styling keeps the eye visible, separate and usable without input events', async ({ page, context }) => {
  await create(page);
  await page.locator('#lockState').click();
  const cdp = await context.newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const { root } = await cdp.send('DOM.getDocument');
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#unlockPassword' });
  // Exercise Chromium's autofill pseudo-state, not a custom class. Supplying the
  // value directly simulates password managers that do not emit input events.
  await page.locator('#unlockPassword').evaluate((el, value) => { el.value = value; }, master);
  await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['autofill'] });
  expect(await page.locator('#unlockPassword').evaluate(el => el.matches(':autofill'))).toBe(true);
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }, { width: 320, height: 568 }]) {
    await page.setViewportSize(viewport);
    const input = page.locator('#unlockPassword');
    const button = page.locator('#unlockShow');
    await expect(button.locator('.eye-icon')).toBeVisible();
    await expect(button).toHaveCSS('opacity', '1');
    await expect(button).toHaveCSS('border-top-width', '0px');
    const inputBox = await input.boundingBox();
    const eyeBox = await button.boundingBox();
    expect(eyeBox.x).toBeGreaterThanOrEqual(inputBox.x + inputBox.width);
    expect(eyeBox.width).toBeGreaterThanOrEqual(44);
    expect(eyeBox.height).toBeGreaterThanOrEqual(44);
    await expect(input).toHaveCSS('-webkit-text-fill-color', 'rgb(240, 242, 245)');
    await expect(input).toHaveCSS('appearance', 'none');
    await expect.poll(() => page.locator('label[for="unlockPassword"]').evaluate(el => new DOMMatrix(getComputedStyle(el).transform).m42)).toBe(viewport.width <= 639 ? -11 : -13);
    await button.click();
    await expect(input).toHaveAttribute('type', 'text');
    await expect(input).toHaveValue(master);
    await expect(button).toHaveAccessibleName('Hide master password');
    await button.click();
    await expect(input).toHaveAttribute('type', 'password');
    await expect(button).toHaveAccessibleName('Show master password');
  }
  await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] });
  await page.locator('#unlockSubmit').click();
  await expect(page.locator('#vaultScreen')).toBeVisible();
  await expect(page.locator('#unlockPassword')).toHaveValue('');
});

test('entry form does not replay its entrance when switching between typing and clicking fields', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await create(page);
  await page.locator('#newEntryBtn').click();
  const dialog = page.locator('#entryDialog');
  await expect(dialog).toHaveCSS('transform', 'none');
  await dialog.evaluate(el => {
    window.entryMotionRestarts = [];
    el.addEventListener('animationstart', event => {
      if (event.target === el) window.entryMotionRestarts.push(event.animationName);
    });
  });
  for (const [id, value] of [['entrySite', 'Stable form'], ['entryUsername', 'synthetic user'], ['entryPassword', secret], ['entryNotes', 'Synthetic note']]) {
    if (id === 'entryPassword' || id === 'entryNotes') await page.locator('#entryNextBtn').click();
    await page.locator(`#${id}`).click();
    await page.locator(`#${id}`).pressSequentially(value);
    await page.keyboard.press('Tab');
  }
  // Force the saving state to remain visible long enough to inspect it.
  await page.evaluate(() => {
    const encrypt = crypto.subtle.encrypt.bind(crypto.subtle);
    crypto.subtle.encrypt = async (...args) => { await new Promise(resolve => setTimeout(resolve, 600)); return encrypt(...args); };
  });
  await page.locator('#entrySaveBtn').click();
  await expect(page.locator('#entrySaveBtn')).toBeDisabled();
  await expect(dialog).toHaveCSS('transform', 'none');
  await expect(dialog).toHaveCSS('opacity', '1');
  expect(await page.evaluate(() => window.entryMotionRestarts)).toEqual([]);
  await expect(dialog).toBeHidden();
  await expect(page.locator('.entry h3')).toHaveText('Stable form');
  await expect(page.locator('#entryPassword')).toHaveValue('');
});

test('entry stepper validates each step, preserves Back values, and saves only on the final step', async ({ page }) => {
  await create(page);
  const before = await raw(page);
  await page.locator('#newEntryBtn').click();
  await expect(page.locator('.entry-steps [aria-current="step"]')).toContainText('Account');
  await expect(page.locator('#entrySaveBtn')).toBeHidden();
  await page.locator('#entryNextBtn').click();
  await expect(page.locator('#entryError')).toContainText('site or app name');
  await expect(page.locator('#entrySite')).toBeFocused();
  await page.locator('#entrySite').fill('Stepper account');
  await page.locator('#entryUrl').fill('javascript:alert(1)');
  await page.locator('#entryNextBtn').click();
  await expect(page.locator('#entryUrl')).toBeFocused();
  await expect(page.locator('#entryStep0')).toBeVisible();
  await page.locator('#entryUrl').fill('example.com');
  await page.locator('#entrySite').press('Enter');
  await expect(page.locator('#entryPassword')).toBeFocused();
  await page.locator('#entryNextBtn').click();
  await expect(page.locator('#entryError')).toContainText('generate a password');
  await page.locator('#entryGenerateBtn').click();
  const generated = await page.locator('#entryPassword').inputValue();
  expect(generated.length).toBeGreaterThan(10);
  await page.locator('#entryRevealBtn').click();
  await expect(page.locator('#entryPassword')).toHaveAttribute('type', 'text');
  await page.locator('#entryNextBtn').click();
  await expect(page.locator('#entryNotes')).toBeFocused();
  await page.locator('#entryNotes').fill('Kept between steps');
  await page.locator('#entryFavorite').check();
  await page.locator('#entryBackBtn').click();
  await expect(page.locator('#entryPassword')).toHaveValue(generated);
  await page.locator('#entryBackBtn').click();
  await expect(page.locator('#entrySite')).toHaveValue('Stepper account');
  await expect(page.locator('#entryUrl')).toHaveValue('example.com');
  expect(await raw(page)).toBe(before);
  await page.locator('#entryNextBtn').click();
  await page.locator('#entryNextBtn').click();
  await expect(page.locator('#entryNotes')).toHaveValue('Kept between steps');
  await expect(page.locator('#entryFavorite')).toBeChecked();
  await page.locator('#entrySaveBtn').click();
  await expect(page.locator('#entryDialog')).toBeHidden();
  expect(await raw(page)).not.toBe(before);
  expect(await raw(page)).not.toContain(generated);
  await page.locator('#newEntryBtn').click();
  await expect(page.locator('#entryStep0')).toBeVisible();
  await expect(page.locator('#entrySite')).toHaveValue('');
  await expect(page.locator('#entryPassword')).toHaveValue('');
  await expect(page.locator('#entryPassword')).toHaveAttribute('type', 'password');
  await page.locator('#entryCancelBtn').click();
});

test('settings tabs isolate actions, support keyboard navigation and clear abandoned password/delete fields', async ({ page }) => {
  await create(page);
  await page.locator('#settingsBtn').click();
  await expect(page.locator('#settingsPreferencesTab')).toHaveAttribute('aria-selected', 'true');
  await page.locator('#settingsPreferencesTab').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#settingsPasswordTab')).toBeFocused();
  await expect(page.locator('#settingsPassword')).toBeVisible();
  await page.locator('#settingsSaveBtn').click();
  await expect(page.locator('#settingsError')).toContainText('all three');
  await page.locator('#changeCurrent').fill(master);
  await page.locator('#changeNew').fill('Abandoned synthetic secret');
  await page.locator('#settingsPasswordTab').click();
  await expect(page.locator('#changeNew')).toHaveValue('Abandoned synthetic secret');
  await page.locator('#settingsPreferencesTab').click();
  await expect(page.locator('#changeCurrent')).toHaveValue('');
  await expect(page.locator('#changeNew')).toHaveValue('');
  await page.locator('#settingClipboard').selectOption('10');
  await page.locator('#settingsSaveBtn').click();
  await expect(page.locator('#settingsOk')).toHaveText('Preferences saved.');
  await page.locator('#settingsPreferencesTab').focus();
  await page.keyboard.press('End');
  await expect(page.locator('#settingsDangerTab')).toBeFocused();
  await expect(page.locator('#settingsSaveBtn')).toBeHidden();
  const beforeDelete = await raw(page);
  await page.locator('#deleteConfirm').fill('DELETE');
  await page.locator('#deleteConfirm').press('Enter');
  await expect(page.locator('#confirmDialog')).toBeHidden();
  expect(await raw(page)).toBe(beforeDelete);
  await page.locator('#settingsPreferencesTab').click();
  await page.locator('#settingsDangerTab').click();
  await expect(page.locator('#deleteConfirm')).toHaveValue('');
  await expect(page.locator('#deleteVaultBtn')).toBeDisabled();
  await page.keyboard.press('Escape');
  await page.locator('#settingsBtn').click();
  await expect(page.locator('#settingsPreferences')).toBeVisible();
});

test('compact settings and entry steps fit phone/desktop, expose only active fields and pass accessibility checks', async ({ page }) => {
  await create(page);
  for (const [width, height] of [[1440, 900], [390, 844], [320, 568], [667, 375]]) {
    await page.setViewportSize({ width, height });
    await page.locator('#settingsBtn').click();
    for (const name of ['Preferences', 'Password', 'Danger']) {
      await page.locator(`#settings${name}Tab`).click();
      const metrics = await page.locator('#settingsDialog').evaluate(el => ({ h: el.scrollHeight, ch: el.clientHeight, w: el.scrollWidth, cw: el.clientWidth, bar: getComputedStyle(el).scrollbarWidth }));
      expect(metrics.h, `${width}x${height} settings ${name}`).toBeLessThanOrEqual(metrics.ch + 1);
      expect(metrics.w).toBeLessThanOrEqual(metrics.cw + 1);
      expect(metrics.bar).toBe('none');
      await expect(page.locator('#settingsDialog [role="tabpanel"]:visible')).toHaveCount(1);
      if (width === 390) expect((await new AxeBuilder({ page }).include('#settingsDialog').analyze()).violations).toEqual([]);
    }
    await page.locator('#settingsCloseBtn').click();
    await page.locator('#newEntryBtn').click();
    for (let step = 0; step < 3; step++) {
      await expect(page.locator('.entry-step:visible')).toHaveCount(1);
      const metrics = await page.locator('#entryDialog').evaluate(el => ({ h: el.scrollHeight, ch: el.clientHeight, w: el.scrollWidth, cw: el.clientWidth }));
      expect(metrics.h, `${width}x${height} entry step ${step}`).toBeLessThanOrEqual(metrics.ch + 1);
      expect(metrics.w).toBeLessThanOrEqual(metrics.cw + 1);
      if (width === 390) expect((await new AxeBuilder({ page }).include('#entryDialog').analyze()).violations).toEqual([]);
      if (step === 0) await page.locator('#entrySite').fill('Fit check');
      if (step === 1) await page.locator('#entryPassword').fill(secret);
      if (step < 2) await page.locator('#entryNextBtn').click();
    }
    await page.locator('#entryCancelBtn').click();
  }
});

test('locking clears every entry step immediately and generator-seeded entries still start at Account', async ({ page }) => {
  await create(page);
  const before = await raw(page);
  for (const step of [0, 1, 2]) {
    await page.locator('#newEntryBtn').click();
    await page.locator('#entrySite').fill('Unsaved step');
    if (step >= 1) {
      await page.locator('#entryNextBtn').click();
      await page.locator('#entryPassword').fill(secret);
    }
    if (step === 2) {
      await page.locator('#entryNextBtn').click();
      await page.locator('#entryNotes').fill('Unsaved private note');
    }
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
    await expect(page.locator('#entryDialog')).toBeHidden();
    for (const id of ['entrySite', 'entryPassword', 'entryNotes']) await expect(page.locator(`#${id}`)).toHaveValue('');
    expect(await raw(page)).toBe(before);
    await unlock(page);
  }
  await page.locator('#generatorBtn').click();
  const generated = await page.locator('#genOutput').inputValue();
  await page.locator('#genUseBtn').click();
  await expect(page.locator('#entryStep0')).toBeVisible();
  await page.locator('#entrySite').fill('Generated account');
  await page.locator('#entryNextBtn').click();
  await expect(page.locator('#entryPassword')).toHaveValue(generated);
  await expect(page.locator('#entryPassword')).toHaveAttribute('type', 'password');
  await page.locator('#entryCancelBtn').click();
  await page.locator('#newEntryBtn').click();
  await expect(page.locator('#entryStep0')).toBeVisible();
  await expect(page.locator('#entryPassword')).toHaveValue('');
});

test('privacy dialog and all seven cards have no scrollbar chrome without clipping their warnings', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./');
  await enter(page);
  for (const [width, height] of [[1440, 900], [1024, 768], [390, 844], [320, 568], [667, 375]]) {
    await page.setViewportSize({ width, height });
    await page.locator('#helpBtn').click();
    const dialog = page.locator('#helpDialog');
    await expect(dialog).toHaveCSS('scrollbar-width', 'none');
    for (let card = 0; card < 7; card++) {
      await page.keyboard.press('Home');
      for (let next = 0; next < card; next++) await page.keyboard.press('ArrowRight');
      const content = page.locator('.security-card.is-active .security-card-content');
      await expect(content).toHaveCSS('scrollbar-width', 'none');
      const sizes = await content.evaluate(el => ({ height: el.clientHeight, fullHeight: el.scrollHeight, width: el.clientWidth, fullWidth: el.scrollWidth }));
      expect(sizes.fullHeight, `${width}x${height} card ${card + 1} copy is not internally clipped`).toBeLessThanOrEqual(sizes.height + 1);
      expect(sizes.fullWidth).toBeLessThanOrEqual(sizes.width + 1);
      if (width >= 900) {
        await expect(content).toHaveCSS('overflow-y', 'auto');
        const fits = await dialog.evaluate(el => el.scrollHeight <= el.clientHeight + 1);
        expect(fits, `${width}x${height} card ${card + 1} dialog fits`).toBe(true);
      }
    }
    await expect(page.locator('.security-card.is-active')).toContainText('unaudited');
    // Small/zoomed viewports can still scroll to the footer, with no content
    // removed or overflow hidden just to remove the scrollbar chrome.
    const scroll = await dialog.evaluate(el => { el.scrollTop = el.scrollHeight; return { top: el.scrollTop, max: el.scrollHeight - el.clientHeight }; });
    expect(scroll.top).toBe(scroll.max);
    await page.locator('#helpCloseBtn').click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('#helpBtn')).toBeFocused();
  }
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.locator('#helpBtn').click();
  const enlarged = await page.locator('.security-card.is-active .security-card-content').evaluate(el => {
    el.querySelector('p').style.fontSize = '32px';
    el.scrollTop = el.scrollHeight;
    return { top: el.scrollTop, max: el.scrollHeight - el.clientHeight, bar: getComputedStyle(el).scrollbarWidth };
  });
  expect(enlarged.max).toBeGreaterThan(0);
  expect(enlarged.top).toBe(enlarged.max);
  expect(enlarged.bar).toBe('none');
});

async function visibility(page, hidden) {
  await page.evaluate(value => {
    Object.defineProperty(document, 'hidden', { configurable: true, value });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
}
async function stayUnlockedAcrossTabs(page) {
  await page.locator('#settingsBtn').click();
  await expect(page.locator('#settingLockOnHide')).toBeChecked();
  await page.locator('#settingLockOnHide').uncheck();
  await page.locator('#settingAutolock').selectOption('30');
  await page.locator('#settingsSaveBtn').click();
  await expect(page.locator('#settingsOk')).toHaveText('Preferences saved.');
  await page.locator('#settingsCloseBtn').click();
}

test('tab-switch preference is encrypted and persistent, keeps only the current session, and can be re-enabled', async ({ page }) => {
  await create(page);
  await stayUnlockedAcrossTabs(page);
  expect(await raw(page)).not.toContain('lockOnHide');
  await expect(page.locator('#tabLockHint')).toContainText('Stays unlocked');
  await visibility(page, true);
  await expect(page.locator('body')).toHaveAttribute('data-state', 'open');
  await visibility(page, false);
  await expect(page.locator('#vaultScreen')).toBeVisible();
  await page.reload();
  await enter(page);
  await expect(page.locator('#lockScreen')).toBeVisible();
  await unlock(page);
  await page.locator('#settingsBtn').click();
  await expect(page.locator('#settingLockOnHide')).not.toBeChecked();
  await page.locator('#settingLockOnHide').check();
  await page.locator('#settingsSaveBtn').click();
  await expect(page.locator('#settingsOk')).toBeVisible();
  await page.locator('#settingsCloseBtn').click();
  await visibility(page, true);
  await expect(page.locator('#lockScreen')).toBeVisible();
  await visibility(page, false);
  await expect(page.locator('#lockScreen')).toBeVisible();
});

test('staying unlocked across tabs never bypasses inactivity expiry, manual lock, navigation or storage invalidation', async ({ page }) => {
  await create(page);
  await stayUnlockedAcrossTabs(page);
  await page.clock.install();
  await page.locator('#searchInput').click();
  await visibility(page, true);
  // Simulate suspended timers: wall clock moves without running timer callbacks.
  await page.clock.setSystemTime(Date.now() + 60000);
  await visibility(page, false);
  await expect(page.locator('#lockScreen')).toBeVisible();
  await unlock(page);
  await page.locator('#lockState').click();
  await expect(page.locator('#lockScreen')).toBeVisible();
  await unlock(page);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  await expect(page.locator('#lockScreen')).toBeVisible();
  await unlock(page);
  await page.evaluate(() => window.dispatchEvent(new StorageEvent('storage', { key: 'vault.v1' })));
  await expect(page.locator('#lockScreen')).toBeVisible();
});

test('a failed tab-switch preference save keeps the secure policy and previous ciphertext', async ({ page }) => {
  await create(page);
  const before = await raw(page);
  await page.locator('#settingsBtn').click();
  await page.locator('#settingLockOnHide').uncheck();
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('Full', 'QuotaExceededError'); }; });
  await page.locator('#settingsSaveBtn').click();
  await expect(page.locator('#settingsError')).toContainText('could not save');
  expect(await raw(page)).toBe(before);
  await visibility(page, true);
  await expect(page.locator('#lockScreen')).toBeVisible();
  await expect(page.locator('#settingsDialog')).toBeHidden();
});

test('unlocked header stays at the top while only the manager scrolls on desktop and phone', async ({ page }) => {
  await create(page);
  await page.locator('#passwordImportBtn').click();
  await page.locator('#passwordImportFormat').selectOption('json');
  await page.locator('#passwordImportText').fill(JSON.stringify(Array.from({ length: 24 }, (_, index) => ({ site: `Synthetic account ${index + 1}`, password: secret }))));
  await page.locator('#passwordImportPreviewBtn').click();
  await page.locator('#passwordImportSave').click();
  await expect(page.locator('#passwordImportDialog')).toBeHidden();
  await expect(page.locator('.entry')).toHaveCount(24);
  for (const [width, height] of [[1440, 900], [390, 844], [320, 568], [667, 375]]) {
    await page.setViewportSize({ width, height });
    await page.locator('#main').evaluate(el => { el.scrollTop = 0; });
    const before = await page.locator('.topbar').boundingBox();
    const main = await page.locator('#main').boundingBox();
    expect(main.y).toBeGreaterThanOrEqual(before.height - 1);
    await page.mouse.move(main.x + main.width / 2, main.y + Math.min(60, main.height / 2));
    await page.mouse.wheel(0, 1000);
    await expect.poll(() => page.locator('#main').evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    const after = await page.locator('.topbar').boundingBox();
    expect(after.y).toBe(0);
    expect(after.height).toBe(before.height);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(page.locator('#lockState')).toBeInViewport();
    await expect(page.locator('#helpBtn')).toBeInViewport();
    await page.locator('#helpBtn').click();
    await expect(page.locator('#helpDialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.locator('#main').evaluate(el => { el.scrollTop = el.scrollHeight; });
    await expect(page.locator('.entry').last()).toBeInViewport();
  }
  await page.locator('#lockState').click();
  await expect(page.locator('#lockScreen')).toBeVisible();
  await expect(page.locator('body')).toHaveCSS('overflow-y', 'visible');
});

test('expired background sessions cannot complete pending encrypted saves when tab locking is off', async ({ page }) => {
  await create(page);
  await stayUnlockedAcrossTabs(page);
  const before = await raw(page);
  await page.clock.install();
  await page.locator('#newEntryBtn').click();
  await page.locator('#entrySite').fill('Expired background draft');
  await page.locator('#entryNextBtn').click();
  await page.locator('#entryPassword').fill(secret);
  await page.locator('#entryNextBtn').click();
  await page.evaluate(() => {
    const encrypt = crypto.subtle.encrypt.bind(crypto.subtle);
    crypto.subtle.encrypt = async (...args) => {
      await new Promise(resolve => { window.releaseBackgroundSave = resolve; });
      return encrypt(...args);
    };
  });
  await page.locator('#entrySaveBtn').click();
  await expect(page.locator('#entrySaveBtn')).toBeDisabled();
  await visibility(page, true);
  await expect(page.locator('body')).toHaveAttribute('data-state', 'open');
  await page.clock.setSystemTime(Date.now() + 60000);
  await page.evaluate(() => window.releaseBackgroundSave());
  await expect(page.locator('#lockScreen')).toBeVisible();
  expect(await raw(page)).toBe(before);
  await expect(page.locator('#entryPassword')).toHaveValue('');
});

test('entry tools are icon-only, tooltips support pointer/keyboard and Escape, reveal labels stay in sync', async ({ page }) => {
  await create(page); await add(page);
  const icons = page.locator('.entry-actions button, .entry-more-toggle');
  for (const button of await icons.all()) {
    expect(await button.textContent()).toBe('');
    await expect(button.locator('svg[aria-hidden="true"]')).toHaveCount(1);
    expect(await button.getAttribute('aria-label')).toBeTruthy();
  }
  const copy = page.locator('[data-action="copy-password"]');
  await copy.hover();
  const tip = page.locator('#actionTooltip');
  await expect(tip).toHaveText('Copy password');
  await expect(copy).toHaveAttribute('aria-describedby', 'actionTooltip');
  await tip.hover();
  await page.waitForTimeout(200);
  await expect(tip).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tip).toBeHidden();
  await copy.focus();
  await page.keyboard.press('Tab');
  const reveal = page.locator('[data-action="reveal"]');
  await expect(reveal).toBeFocused();
  await expect(tip).toHaveText('Show password');
  await page.keyboard.press('Enter');
  await expect(reveal).toHaveAccessibleName('Hide password: Example account');
  await expect(reveal.locator('svg')).toHaveCount(1);
  await expect(tip).toHaveText('Hide password');
  await expect(page.locator('.entry code')).toHaveText(secret);
  await page.keyboard.press('Enter');
  await expect(reveal).toHaveAccessibleName('Show password: Example account');
  await expect(tip).toHaveText('Show password');
  await page.locator('.entry-more-toggle').focus();
  await page.keyboard.press('Enter');
  await page.locator('[data-action="favorite"]').focus();
  await expect(tip).toHaveText('Add favorite');
  await page.keyboard.press('Enter');
  await expect(page.locator('.entry-more-toggle')).toBeFocused();
  await expect(page.locator('[data-action="favorite"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.entry-extra-actions')).toBeHidden();
  await page.keyboard.press('Enter');
  await page.locator('[data-action="favorite"]').focus();
  await expect(tip).toHaveText('Remove favorite');
  await page.keyboard.press('Escape');
  await expect(tip).toBeHidden();
  await expect(page.locator('.entry-more-toggle')).toBeFocused();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('card/list display switches preserve entries and filters without writing or leaving passwords revealed', async ({ page }) => {
  await create(page); await add(page, 'First synthetic account'); await add(page, 'Second synthetic account');
  const before = await raw(page);
  await expect(page.locator('#entryCardsView')).toHaveAttribute('aria-pressed', 'true');
  const cardHeight = await page.locator('.entry').first().evaluate(el => el.getBoundingClientRect().height);
  await page.locator('[data-action="reveal"]').first().click();
  await expect(page.locator('.entry code').first()).toHaveText(secret);
  await page.locator('#entryListView').click();
  await expect(page.locator('#entryListView')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#entryCardsView')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#entryList')).toHaveAttribute('data-view', 'list');
  await expect(page.locator('.entry')).toHaveCount(2);
  await expect(page.locator('.entry code').first()).not.toHaveText(secret);
  expect(await page.locator('.entry').first().evaluate(el => el.getBoundingClientRect().height)).toBeLessThan(cardHeight);
  await page.locator('#searchInput').fill('First synthetic');
  await expect(page.locator('.entry')).toHaveCount(1);
  await expect(page.locator('#entryList')).toHaveAttribute('data-view', 'list');
  await page.locator('#entryCardsView').click();
  await expect(page.locator('.entry')).toHaveCount(1);
  await expect(page.locator('#searchInput')).toHaveValue('First synthetic');
  await expect(page.locator('#entryList')).toHaveAttribute('data-view', 'cards');
  expect(await raw(page)).toBe(before);
  await page.locator('#searchInput').fill('');
  await page.locator('#entryListView').focus();
  await page.keyboard.press('Space');
  await expect(page.locator('#entryListView')).toHaveAttribute('aria-pressed', 'true');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('icon targets and viewport tooltips fit both displays on small screens and clear on scroll or lock', async ({ page }) => {
  await create(page); await add(page);
  for (const [width, height] of [[1440, 900], [390, 844], [320, 568], [667, 375]]) {
    await page.setViewportSize({ width, height });
    for (const view of ['entryCardsView', 'entryListView']) {
      await page.locator(`#${view}`).click();

      for (const control of await page.locator('.entry-actions > .icon-btn, .entry-more-toggle, .entry-display .icon-btn').all()) {
        await page.keyboard.press('Shift');
        await page.locator('#lockState').focus();
        await control.focus();
        await expect(page.locator('#actionTooltip')).toBeVisible();
        const rect = await control.boundingBox();
        expect(rect.width).toBeGreaterThanOrEqual(44);
        expect(rect.height).toBeGreaterThanOrEqual(44);
        const tip = await page.locator('#actionTooltip').boundingBox();
        expect(tip.x).toBeGreaterThanOrEqual(0);
        expect(tip.x + tip.width).toBeLessThanOrEqual(width);
        expect(tip.y).toBeGreaterThanOrEqual(0);
        expect(tip.y + tip.height).toBeLessThanOrEqual(height);
      }
      await page.locator('.entry-more-toggle').focus();
      await page.keyboard.press('ArrowDown');
      for (const control of await page.locator('.entry-extra-actions .icon-btn').all()) {
        await control.focus();
        await expect(page.locator('#actionTooltip')).toBeVisible();
        const rect = await control.boundingBox();
        expect(rect.width).toBeGreaterThanOrEqual(44);
        expect(rect.height).toBeGreaterThanOrEqual(44);
        const tip = await page.locator('#actionTooltip').boundingBox();
        expect(tip.x).toBeGreaterThanOrEqual(0);
        expect(tip.x + tip.width).toBeLessThanOrEqual(width);
        expect(tip.y).toBeGreaterThanOrEqual(0);
        expect(tip.y + tip.height).toBeLessThanOrEqual(height);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.keyboard.press('Escape');
    }
  }
  await page.locator('#lockState').focus();
  await page.locator('[data-action="copy-password"]').hover();
  await expect(page.locator('#actionTooltip')).toBeVisible();
  await page.locator('#main').evaluate(el => el.dispatchEvent(new Event('scroll')));
  await expect(page.locator('#actionTooltip')).toBeHidden();
  await page.locator('[data-action="reveal"]').focus();
  await expect(page.locator('#actionTooltip')).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  await expect(page.locator('#actionTooltip')).toBeHidden();
  await expect(page.locator('#actionTooltip')).toHaveText('');
  await expect(page.locator('#entryList')).toBeEmpty();
});

test('list-view icon controls still copy, open safe websites and confirm before deleting', async ({ page }) => {
  await create(page);
  await page.locator('#newEntryBtn').click();
  await page.locator('#entrySite').fill('Icon action test');
  await page.locator('#entryUsername').fill('synthetic@example.invalid');
  await page.locator('#entryUrl').fill('https://example.invalid/');
  await page.locator('#entryNextBtn').click();
  await page.locator('#entryPassword').fill(secret);
  await page.locator('#entryNextBtn').click();
  await page.locator('#entrySaveBtn').click();
  await expect(page.locator('#entryDialog')).toBeHidden();
  await page.locator('#entryListView').click();
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async value => { window.syntheticCopied = value; } } });
    window.open = (...args) => { window.syntheticVisit = args; return null; };
  });
  await page.locator('[data-action="copy-password"]').click();
  await expect.poll(() => page.evaluate(() => window.syntheticCopied)).toBe(secret);
  await page.locator('.entry-more-toggle').click();
  await page.locator('[data-action="copy-username"]').click();
  await expect.poll(() => page.evaluate(() => window.syntheticCopied)).toBe('synthetic@example.invalid');
  await page.locator('.entry-more-toggle').click();
  await page.locator('[data-action="visit"]').click();
  expect(await page.evaluate(() => window.syntheticVisit)).toEqual(['https://example.invalid/', '_blank', 'noopener,noreferrer']);
  await page.locator('.entry-more-toggle').click();
  await page.locator('[data-action="delete"]').click();
  await expect(page.locator('#confirmTitle')).toHaveText('Delete this entry?');
  await expect(page.locator('#actionTooltip')).toBeHidden();
  await page.locator('#confirmCancelBtn').click();
  await expect(page.locator('.entry')).toHaveCount(1);
});

test('touch users can switch display and reveal/remask using icon controls without sticky hover tooltips', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await create(page); await add(page, 'Synthetic'.repeat(60));
  await page.locator('#entryListView').tap();
  await expect(page.locator('#entryList')).toHaveAttribute('data-view', 'list');
  await page.locator('[data-action="reveal"]').tap();
  await expect(page.locator('.entry code')).toHaveText(secret);
  await page.locator('[data-action="reveal"]').tap();
  await expect(page.locator('.entry code')).not.toHaveText(secret);
  await expect(page.locator('#actionTooltip')).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await context.close();
});

test('More dropdown floats without resizing entries and supports keyboard/outside dismissal in both views', async ({ page }) => {
  await create(page); await add(page, 'Dropdown one'); await add(page, 'Dropdown two');
  for (const view of ['entryCardsView', 'entryListView']) {
    await page.locator(`#${view}`).click();
    const row = page.locator('.entry').first();
    const trigger = row.locator('.entry-more-toggle');
    const menu = row.locator('.entry-extra-actions');
    const before = await row.boundingBox();
    const nextBefore = await page.locator('.entry').nth(1).boundingBox();
    await trigger.focus();
    await page.keyboard.press('ArrowDown');
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await expect(menu).toBeVisible();
    await expect(menu.locator('button').first()).toBeFocused();
    await expect(menu).toHaveCSS('position', 'fixed');
    expect((await row.boundingBox()).height).toBe(before.height);
    expect((await page.locator('.entry').nth(1).boundingBox()).y).toBe(nextBefore.y);
    await page.keyboard.press('End');
    await expect(menu.locator('button').last()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(menu.locator('button').first()).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(menu.locator('button').last()).toBeFocused();
    await page.keyboard.press('Home');
    await expect(menu.locator('button').first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('ArrowUp');
    await expect(menu.locator('button').last()).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(menu).toBeHidden();
    await trigger.click();
    await page.locator('.ledger-head h2').click();
    await expect(menu).toBeHidden();
    await trigger.click();
    await page.locator('.entry').nth(1).locator('.entry-more-toggle').click();
    await expect(menu).toBeHidden();
    await expect(page.locator('.entry-extra-actions:visible')).toHaveCount(1);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.keyboard.press('Escape');
  }
});

test('More dropdown stays within the viewport and flips above low triggers without changing layout', async ({ page }) => {
  await create(page); await add(page);
  for (const [width, height] of [[1440, 900], [390, 844], [320, 568], [667, 375]]) {
    await page.setViewportSize({ width, height });
    const trigger = page.locator('.entry-more-toggle');
    await trigger.scrollIntoViewIfNeeded();
    const before = await page.locator('.entry').boundingBox();
    await trigger.click();
    const menu = page.locator('.entry-extra-actions');
    await expect(menu).toBeVisible();
    const box = await menu.boundingBox();
    const anchor = await trigger.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(8);
    expect(box.x + box.width).toBeLessThanOrEqual(width - 7);
    expect(box.y).toBeGreaterThanOrEqual(8);
    expect(box.y + box.height).toBeLessThanOrEqual(height - 7);
    if (height - anchor.y - anchor.height < box.height + 8 && anchor.y > box.height + 8) await expect(menu).toHaveAttribute('data-side', 'above');
    expect((await page.locator('.entry').boundingBox()).height).toBe(before.height);
    const moved = await page.locator('#main').evaluate(el => { const old = el.scrollTop; el.scrollTop = old ? old - 1 : old + 1; return el.scrollTop !== old; });
    if (moved) await expect(menu).toBeHidden();
    else await page.keyboard.press('Escape');
    await trigger.click();
    await page.setViewportSize({ width: width + 1, height });
    await expect(menu).toBeHidden();
  }
  await page.locator('.entry-more-toggle').click();
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  await expect(page.locator('.entry-extra-actions')).toHaveCount(0);
  await expect(page.locator('#actionTooltip')).toBeHidden();
  await expect(page.locator('#lockScreen')).toBeVisible();
});

test('More dropdown fixed fallback still opens, acts, and closes when Popover API is unavailable', async ({ page }) => {
  await page.addInitScript(() => { HTMLElement.prototype.showPopover = undefined; HTMLElement.prototype.hidePopover = undefined; });
  await create(page); await add(page);
  await page.locator('.entry-more-toggle').click();
  await expect(page.locator('.entry-extra-actions')).toBeVisible();
  await page.locator('[data-action="favorite"]').click();
  await expect(page.locator('#statFav')).toHaveText('1');
  await expect(page.locator('.entry-extra-actions')).toBeHidden();
  await expect(page.locator('.entry-more-toggle')).toBeFocused();
  await page.locator('.entry-more-toggle').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.entry-extra-actions')).toBeHidden();
});

test('mobile vault uses a compact header and control toolbar so the first entry appears sooner', async ({ page }) => {
  await create(page); await add(page, 'Compact mobile account');
  for (const [width, height] of [[320, 568], [348, 789], [390, 844], [430, 932]]) {
    await page.setViewportSize({ width, height });
    await page.locator('#main').evaluate(el => { el.scrollTop = 0; });
    const geometry = await page.evaluate(() => {
      const box = selector => { const r = document.querySelector(selector).getBoundingClientRect(); return { top: r.top, height: r.height, bottom: r.bottom }; };
      return { header: box('.topbar'), sidebar: box('.sidebar'), entry: box('.entry'), footer: box('.site-foot'), main: box('#main'), overflow: document.documentElement.scrollWidth > innerWidth };
    });
    expect(geometry.header.height).toBeLessThanOrEqual(64);
    expect(geometry.header.top).toBe(0);
    expect(geometry.sidebar.height).toBeLessThanOrEqual(width >= 330 ? 270 : 320);
    expect(geometry.footer.height).toBeLessThanOrEqual(44);
    expect(geometry.entry.top).toBeLessThanOrEqual(width >= 330 ? 450 : 500);
    expect(geometry.entry.top + 24).toBeLessThan(geometry.footer.top);
    expect(geometry.overflow).toBe(false);
    await expect(page.locator('#helpBtn')).toHaveAccessibleName('Privacy & security');
    await expect(page.locator('#searchInput')).toHaveAccessibleName('Search entries');
    await expect(page.locator('#searchInput')).toHaveCSS('font-size', '16px');
    await expect(page.locator('#helpBtn')).toBeInViewport();
    for (const [id, name] of [['generatorBtn', 'Password generator'], ['passwordImportBtn', 'Import passwords'], ['exportBtn', 'Export encrypted backup'], ['settingsBtn', 'Vault settings']]) {
      const button = page.locator(`#${id}`);
      await expect(button).toHaveAccessibleName(name);
      await expect(button.locator('.mobile-tool-label')).toBeHidden();
      await expect(button.locator('svg')).toBeVisible();
      const size = await button.boundingBox();
      expect(size.width).toBeGreaterThanOrEqual(44);
      expect(size.height).toBeGreaterThanOrEqual(44);
    }
    if (width === 348) expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  }
  await page.locator('#settingsBtn').click();
  await expect(page.locator('#settingsDialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('#generatorBtn').click();
  await expect(page.locator('#generatorDialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('#passwordImportBtn').click();
  await expect(page.locator('#passwordImportDialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('#helpBtn').click();
  await expect(page.locator('#helpDialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const id of ['generatorBtn', 'passwordImportBtn', 'exportBtn', 'settingsBtn']) {
    await expect(page.locator(`#${id} .mobile-tool-label`)).toBeVisible();
    await expect(page.locator(`#${id} > svg`)).toBeHidden();
  }
});

test('mobile privacy reader keeps navigation and Close visible with all seven warnings reachable', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./');
  await enter(page);
  for (const [width, height] of [[320, 568], [348, 789], [390, 844], [667, 375]]) {
    await page.setViewportSize({ width, height });
    await page.locator('#helpBtn').click();
    const dialog = page.locator('#helpDialog');
    const reader = page.locator('#securitySlides');
    await expect(page.locator('#securityDots')).toBeHidden();
    await expect(page.locator('#securityTopic option')).toHaveCount(7);
    await expect(page.locator('#securityTopic')).toHaveCSS('font-size', '16px');
    await expect(reader).toHaveCSS('scrollbar-width', 'none');
    for (let index = 0; index < 7; index++) {
      await page.locator('#securityTopic').selectOption(String(index));
      await expect(page.locator('#securityPosition')).toContainText(`${index + 1} / 7`);
      await expect(page.locator('.security-card-content[aria-hidden="false"]')).toHaveCount(1);
      expect(await reader.evaluate(el => el.scrollTop)).toBe(0);
      for (const id of ['securityPrev', 'securityNext', 'securityTopic', 'helpCloseBtn']) {
        await expect(page.locator(`#${id}`)).toBeInViewport({ ratio: 1 });
        const rect = await page.locator(`#${id}`).boundingBox();
        expect(rect.height).toBeGreaterThanOrEqual(44);
        expect(rect.width).toBeGreaterThanOrEqual(44);
      }
      const box = await dialog.boundingBox();
      expect(box.y).toBeGreaterThanOrEqual(10);
      expect(box.y + box.height).toBeLessThanOrEqual(height - 10);
      expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)).toBe(true);
      await reader.evaluate(el => { el.scrollTop = el.scrollHeight; });
      const readable = await page.locator('.security-card.is-active .security-card-content').evaluate(el => el.getBoundingClientRect().bottom <= document.getElementById('securitySlides').getBoundingClientRect().bottom + 1);
      expect(readable).toBe(true);
    }
    if (width === 348) expect((await new AxeBuilder({ page }).include('#helpDialog').analyze()).violations).toEqual([]);
    await page.locator('#helpCloseBtn').click();
    await expect(page.locator('#helpBtn')).toBeFocused();
  }
  await page.setViewportSize({ width: 320, height: 568 });
  await page.locator('#helpBtn').click();
  await page.locator('#securityTopic').selectOption('2');
  await expect(page.locator('#securityReadHint')).toBeVisible();
  await page.locator('#securitySlides').focus();
  await page.keyboard.press('PageDown');
  await expect.poll(() => page.locator('#securitySlides').evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  await expect(page.locator('#helpCloseBtn')).toBeInViewport({ ratio: 1 });
  await page.locator('.security-card.is-active p').evaluate(el => { el.style.fontSize = '24px'; });
  await expect(page.locator('#securityReadHint')).toBeVisible();
  await page.locator('#securitySlides').evaluate(el => { el.scrollTop = el.scrollHeight; });
  await expect(page.locator('#helpCloseBtn')).toBeInViewport({ ratio: 1 });
  expect(await page.locator('.security-card.is-active .security-card-content').evaluate(el => el.getBoundingClientRect().bottom <= document.getElementById('securitySlides').getBoundingClientRect().bottom + 1)).toBe(true);
  await page.locator('.security-card.is-active p').evaluate(el => el.style.removeProperty('font-size'));
  await page.locator('#securityNext').click();
  await expect(page.locator('#securityTopic')).toHaveValue('3');
  expect(await page.locator('#securitySlides').evaluate(el => el.scrollTop)).toBe(0);
  await page.locator('#helpCloseBtn').click();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('#helpBtn').click();
  await expect(page.locator('#securityTopic')).toBeHidden();
  await expect(page.locator('#securityDots')).toBeVisible();
});
