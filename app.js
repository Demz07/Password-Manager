import { parsePasswordImport, MAX_IMPORT_BYTES } from './password-import.js';
import { startIntro, skipIntro } from './intro.js';
import { createSession, seal, open, parseEnvelope, generate, safeUrl, randomInt, MAX_BACKUP_BYTES } from './crypto.js';

// Module scope is not a security boundary: an unlocked browser can inspect plaintext.
// No master password is retained after key derivation. No secrets are logged.
const $ = id => document.getElementById(id);
const STORAGE_KEY = 'vault.v1';
let data = null;
let session = null;
let expectedRaw = null;
let pendingImport = null;
let pendingPasswords = null;
let passwordImportVersion = 0;
let epoch = 0;
let busy = false;
let entryStep = 0;
let entryView = 'cards';
let tooltipAnchor = null;
let tooltipTimer;
let tooltipDismissed = false;
let openEntryDropdown = null;
let failures = 0;
let retryAfter = 0;
let idleDeadline = 0;
let idleTimer;
let toastTimer;
let clipboardTimer;
let clipboardOwned = false;
let confirmFn = null;
let pageMotionTimer;
let creationTimer;
let dialPosition = 0;
let dialAngle = 0;

let dialPointer = null;
let dialGesture = null;
const reveals = new Map();

function toast(message) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 5500);
}
function error(id, message = '') {
  $(id).textContent = message;
  $(id).hidden = !message;
}
function readStorage() { return localStorage.getItem(STORAGE_KEY); }
function inspectStorage() {
  const raw = readStorage();
  if (raw !== null) parseEnvelope(raw); // Fail closed: never treat corrupt data as an empty vault.
  return raw;
}
function showLocked() {
  cancelPageMotion();
  document.body.dataset.state = 'locked';
  clearTimeout(creationTimer);
  $('creationFeedback').hidden = true;
  $('lockScreen').hidden = false;
  $('vaultScreen').hidden = true;
  $('lockStateText').textContent = 'Locked';
  $('lockState').classList.remove('unlocked');
  $('lockState').setAttribute('aria-label', 'Locked — enter master password');
  $('lockState').title = 'Enter master password';
  $('setupForm').hidden = true;
  $('unlockForm').hidden = true;
  $('storageError').hidden = true;
  $('recoverBtn').hidden = true;
  $('cancelImportBtn').hidden = !pendingImport;
  try {
    const raw = pendingImport ? readStorage() : inspectStorage();
    $('setupForm').hidden = !!raw || !!pendingImport;
    $('unlockForm').hidden = !raw && !pendingImport;
    $('lockTitle').textContent = pendingImport ? 'Bring it back.' : raw ? 'Welcome back.' : 'Your own vault.';
    $('lockLede').textContent = pendingImport
      ? 'Use the backup’s key. Nothing changes until it opens.'
      : raw ? 'Your key. Your eyes only.'
      : 'One key. Everything worth keeping.';
  } catch {
    error('storageError', 'Browser storage is unavailable or the saved vault is damaged. Do not clear site data. You can download the stored file for safekeeping or restore a known-good encrypted backup.');
    $('recoverBtn').hidden = false;
  }
  $('lockState').disabled = $('setupForm').hidden && $('unlockForm').hidden;
  dialPointer = null;
  dialGesture = null;
  $('dialControl').classList.remove('turning');
  setDial();
}
function clearSecrets() {
  closeEntryDropdown();
  hideActionTooltip();
  resetPasswordImport();
  showEntryStep(0, false);
  selectSettingsSection('Preferences');
  for (const dialog of document.querySelectorAll('dialog')) { dialog.classList.add('instant-close'); dialog.close(); }
  for (const status of document.querySelectorAll('.operation-status')) { status.hidden = true; status.textContent = ''; }
  for (const form of document.querySelectorAll('form')) form.reset();
  for (const input of document.querySelectorAll('input, textarea')) {
    if (!['checkbox', 'range'].includes(input.type)) input.value = '';
  }
  for (const id of ['setupPassword', 'setupConfirm', 'unlockPassword', 'entryPassword']) $(id).type = 'password';
  for (const id of ['setupShow', 'setupConfirmShow', 'unlockShow', 'entryRevealBtn']) {
    setRevealLabel($(id), false);
    $(id).setAttribute('aria-pressed', 'false');
  }
  for (const timer of reveals.values()) clearTimeout(timer);
  reveals.clear();
  $('entryList').replaceChildren();
  for (const id of ['statTotal', 'statFav', 'statAttention']) $(id).textContent = '0';
  $('ledgerCount').textContent = '0 entries';
  $('setupMeterBar').style.transform = 'scaleX(0)';
  $('setupMeterText').textContent = passwordQuality('').label;
  $('entryMeterBar').style.transform = 'scaleX(0)';
  $('entryMeterText').textContent = '';
  $('confirmText').textContent = '';
  confirmFn = null;
  for (const id of ['entryError', 'settingsError', 'unlockError', 'setupError', 'settingsOk']) error(id);
}
function clearClipboard() {
  clearTimeout(clipboardTimer);
  if (!clipboardOwned) return;
  clipboardOwned = false;
  navigator.clipboard?.writeText('').catch(() => {
    toast('Clipboard could not be cleared. Clear it manually if you copied a password.');
  });
}
function lock(message = '') {
  epoch++; // Invalidate all outstanding crypto operations before dropping references.
  data = null;
  session = null;
  expectedRaw = null;
  pendingImport = null;
  clearTimeout(idleTimer);
  idleDeadline = 0;
  clearClipboard();
  clearSecrets();
  showLocked();
  if (message) toast(message);
}
function resetIdle() {
  clearTimeout(idleTimer);
  if (!data) return;
  idleDeadline = Date.now() + data.settings.autoLockSec * 1000;
  idleTimer = setTimeout(() => lock('Vault auto-locked.'), data.settings.autoLockSec * 1000);
  updateCountdown();
}
function updateCountdown() {
  if (!data) return;
  const remaining = Math.max(0, Math.ceil((idleDeadline - Date.now()) / 1000));
  $('autolockCountdown').textContent = `${remaining}s`;
  if (!remaining) lock('Vault auto-locked.');
}
// Freeze entrance modality for this opening. Global input modality changes on
// every keystroke/click and must not restart a dialog or backdrop animation.
function openModal(dialog) {
  closeEntryDropdown();
  hideActionTooltip();
  if (dialog.open) return;
  dialog.dataset.entrance = document.body.dataset.input === 'pointer' ? 'pointer' : 'keyboard';
  dialog.classList.remove('instant-close');
  dialog.showModal();
}
function canAnimatePages() {
  return document.body.dataset.input === 'pointer' && !document.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches;
}
function cancelPageMotion() {
  clearTimeout(pageMotionTimer);
  const screen = $('lockScreen');
  screen.classList.remove('page-opening');
  screen.hidden = document.body.dataset.state === 'open';
  screen.inert = false;
  screen.removeAttribute('aria-hidden');
  const panel = screen.querySelector('.safe-door');
  for (const name of ['--door-left', '--door-top', '--door-width', '--door-height', '--door-copy-height']) panel.style.removeProperty(name);
  $('vaultScreen').classList.remove('page-entering');
}
function measureSafePanel() {
  const panel = $('lockScreen').querySelector('.safe-door');
  const rect = panel.getBoundingClientRect();
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height, copyHeight: panel.querySelector('.lock-copy').getBoundingClientRect().height };
}
function showUnlocked(panelBounds = null) {
  const animate = canAnimatePages();
  // Animate only the actual cleared safe panel, never the surrounding page or a clone.
  const panel = $('lockScreen').querySelector('.safe-door');
  const rect = animate ? panelBounds || measureSafePanel() : null;
  cancelPageMotion();
  document.body.dataset.state = 'open';
  $('main').scrollTop = 0;
  $('lockScreen').hidden = !animate;
  if (animate) {
    const screen = $('lockScreen');
    screen.inert = true;
    screen.setAttribute('aria-hidden', 'true');
    panel.style.setProperty('--door-left', `${rect.left}px`);
    panel.style.setProperty('--door-top', `${rect.top}px`);
    panel.style.setProperty('--door-width', `${rect.width}px`);
    panel.style.setProperty('--door-height', `${rect.height}px`);
    panel.style.setProperty('--door-copy-height', `${rect.copyHeight}px`);
    screen.classList.add('page-opening');
    $('vaultScreen').classList.add('page-entering');
    pageMotionTimer = setTimeout(cancelPageMotion, 940);
  }
  $('vaultScreen').hidden = false;
  $('lockStateText').textContent = 'Unlocked';
  $('lockState').classList.add('unlocked');
  $('lockState').disabled = false;
  $('lockState').setAttribute('aria-label', 'Unlocked — lock vault');
  $('lockState').title = 'Lock vault';
  render();
  resetIdle();
  $('searchInput').focus();
}
function ensureCurrent(token) {
  // Background timers may be throttled; never commit using an expired session.
  if (data && idleDeadline && Date.now() >= idleDeadline) lock('Vault auto-locked.');
  if (token !== epoch) throw new Error('The vault was locked. Unlock it and try again.');
}
// Web Locks serializes cooperating tabs; the ciphertext comparison catches stale sessions.
async function writeEnvelope(envelope, previous, token) {
  return navigator.locks.request('vault-storage-write', () => {
    ensureCurrent(token);
    if (readStorage() !== previous) {
      lock('The vault changed in another tab. Unlock the latest version before saving.');
      throw new Error('Another tab changed the vault. Your change was not saved.');
    }
    const raw = JSON.stringify(envelope);
    localStorage.setItem(STORAGE_KEY, raw);
    return raw;
  });
}
async function commit(nextData, nextSession = session) {
  const token = epoch;
  const previous = expectedRaw;
  const encrypted = await seal(nextData, nextSession);
  ensureCurrent(token);
  const raw = await writeEnvelope(encrypted, previous, token);
  ensureCurrent(token);
  data = nextData;
  session = nextSession;
  expectedRaw = raw;
  resetIdle();
  render();
}
async function task(errorId, work) {
  if (busy) { toast('Please wait for the current operation to finish.'); return; }
  busy = true;
  document.body.dataset.busy = 'true';
  const form = errorId ? $(errorId).closest('form') : null;
  const activeButton = form?.querySelector('button[type="submit"]');
  const originalLabel = activeButton?.textContent;
  const progress = form?.querySelector('.operation-status');
  const messages = { setupError: 'Creating encrypted vault…', unlockError: 'Decrypting vault…', entryError: 'Encrypting and saving…', settingsError: 'Saving encrypted settings…', passwordImportError: 'Encrypting imported passwords…' };
  if (activeButton) { activeButton.textContent = messages[errorId] || 'Working…'; activeButton.setAttribute('aria-busy', 'true'); }
  if (progress) { progress.textContent = 'Keep this tab open while this finishes.'; progress.hidden = false; }
  const submitButtons = [...document.querySelectorAll('button[type="submit"]')];
  submitButtons.forEach(button => { button.disabled = true; });
  try { await work(); }
  catch (err) {
    const message = ['QuotaExceededError', 'SecurityError'].includes(err.name)
      ? 'Browser storage could not save this change. Free space or allow site storage, then try again. Keep an encrypted backup.'
      : err.message || 'The operation failed. Try again.';
    if (errorId && !$(errorId).parentElement.closest('[hidden]') && (!$(errorId).closest('dialog') || $(errorId).closest('dialog').open)) {
      error(errorId, message);
      $(errorId).setAttribute('tabindex', '-1');
      $(errorId).focus();
    }
    else toast(message);
  } finally {
    busy = false;
    delete document.body.dataset.busy;
    submitButtons.forEach(button => { button.disabled = false; });
    if (activeButton) { activeButton.textContent = originalLabel; activeButton.removeAttribute('aria-busy'); }
    if (progress) { progress.hidden = true; progress.textContent = ''; }
    $('passwordImportSave').disabled = !data || !pendingPasswords?.length;
  }
}
function passwordQuality(password) {
  if (!password) return { level: 0, label: 'Use a long, unique password or generate one.' };
  const common = /^(password|qwerty|letmein|welcome|admin|123456|abc123)/i.test(password);
  const repeated = /^(.)\1+$/.test(password) || new Set(password).size < 4;
  let level = password.length >= 20 ? 4 : password.length >= 16 ? 3 : password.length >= 12 ? 2 : 1;
  if (common || repeated || password.length < 8) level = 1;
  return { level, label: ['','Easy to guess. Generate a longer password.', 'Longer is better. Avoid familiar words and patterns.', 'Good length. Make sure it is unique.', 'Long password. Make sure it is unique.'][level] };
}
function paintMeter(bar, label, password) {
  const quality = passwordQuality(password);
  $(bar).style.transform = `scaleX(${quality.level / 4})`;
  $(bar).style.background = quality.level < 2 ? 'var(--danger)' : quality.level < 3 ? 'var(--warn)' : 'var(--ok)';
  $(label).textContent = quality.label;
}
function needsAttention(entry) {
  return passwordQuality(entry.password).level < 2 || data.entries.some(other => other.id !== entry.id && other.password === entry.password);
}
function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}
// Static SVG paths only: never parse markup from an entry or use HTML sinks.
const actionIcons = {
  copy: ['M9 9h11v11H9z', 'M5 15H3V3h12v2'],
  eye: ['M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z', 'M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0'],
  hidden: ['m3 3 18 18', 'M10.6 5.1 12 5c6.5 0 10 7 10 7a21 21 0 0 1-3 3.8', 'M6.5 6.5A23 23 0 0 0 2 12s3.5 7 10 7c1.8 0 3.4-.5 4.8-1.3', 'M10 10a3 3 0 0 0 4 4'],
  edit: ['m15 5 4 4', 'm4 16-1 5 5-1L21 7a2.8 2.8 0 0 0-4-4Z'],
  more: ['M5 12h.01M12 12h.01M19 12h.01'],
  user: ['M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0', 'M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2'],
  visit: ['M14 3h7v7', 'm21 3-11 11', 'M10 3H3v18h18v-7'],
  star: ['m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9Z'],
  delete: ['M3 6h18', 'M9 6V3h6v3', 'm5 6 1 15h12l1-15', 'M10 10v7m4-7v7'],
  cards: ['M3 3h18v7H3z', 'M3 14h18v7H3z'],
  list: ['M8 5h13M8 12h13M8 19h13', 'M3 5h.01M3 12h.01M3 19h.01'],
  generate: ['M14 8a5 5 0 1 1-4-5 5 5 0 0 1 4 5Z', 'm7 12-4 4v5h5v-3h3v-3l2-2', 'M10 7h.01'],
  import: ['M12 3v12m-4-4 4 4 4-4', 'M4 15v6h16v-6'],
  export: ['M12 15V3m-4 4 4-4 4 4', 'M4 15v6h16v-6'],
  settings: ['M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8Z', 'm9 3 1-1h4l1 1v2l2 1 2-1 2 3-1 2v3l1 2-2 3-2-1-2 1v2l-1 1h-4l-1-1v-2l-2-1-2 1-2-3 1-2v-3L3 8l2-3 2 1 2-1Z'],
};
function setIconControl(control, icon, label, context = '', filled = false) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [key, value] of Object.entries({ viewBox: '0 0 24 24', width: '19', height: '19', fill: filled ? 'currentColor' : 'none', stroke: 'currentColor', 'stroke-width': icon === 'more' ? '3' : '1.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false' })) svg.setAttribute(key, value);
  for (const path of actionIcons[icon]) {
    const shape = document.createElementNS(svg.namespaceURI, 'path');
    shape.setAttribute('d', path);
    svg.append(shape);
  }
  control.replaceChildren(svg);
  control.dataset.tooltip = label;
  control.setAttribute('aria-label', context ? `${label}: ${context}` : label);
  if (tooltipAnchor === control) showActionTooltip(control);
}
function hideActionTooltip() {
  clearTimeout(tooltipTimer);
  if (tooltipAnchor) {
    const ids = (tooltipAnchor.getAttribute('aria-describedby') || '').split(' ').filter(id => id && id !== 'actionTooltip');
    if (ids.length) tooltipAnchor.setAttribute('aria-describedby', ids.join(' '));
    else tooltipAnchor.removeAttribute('aria-describedby');
  }
  tooltipAnchor = null;
  if ($('actionTooltip').hidePopover && $('actionTooltip').matches(':popover-open')) $('actionTooltip').hidePopover();
  $('actionTooltip').hidden = true;
  $('actionTooltip').textContent = '';
}
function showActionTooltip(anchor) {
  hideActionTooltip();
  if (tooltipDismissed || !anchor.isConnected || !data) return;
  const rect = anchor.getBoundingClientRect();
  const region = anchor.closest('.entry-extra-actions') ? { top: 0, bottom: innerHeight } : $('main').getBoundingClientRect();
  if (rect.bottom <= region.top || rect.top >= region.bottom || rect.right <= 0 || rect.left >= innerWidth) return;
  tooltipAnchor = anchor;
  const tip = $('actionTooltip');
  tip.textContent = anchor.dataset.tooltip;
  anchor.setAttribute('aria-describedby', `${anchor.getAttribute('aria-describedby') || ''} actionTooltip`.trim());
  tip.hidden = false;
  if (tip.showPopover && !tip.matches(':popover-open')) tip.showPopover();
  else if (!tip.showPopover) tip.removeAttribute('popover');
  const box = tip.getBoundingClientRect();
  if (anchor.closest('.entry-extra-actions')) {
    const left = rect.left - box.width - 10 >= 8 ? rect.left - box.width - 10 : rect.right + 10;
    tip.style.left = `${Math.max(8, Math.min(innerWidth - box.width - 8, left))}px`;
    tip.style.top = `${Math.max(8, Math.min(innerHeight - box.height - 8, rect.top + (rect.height - box.height) / 2))}px`;
  } else {
    tip.style.left = `${Math.max(8, Math.min(innerWidth - box.width - 8, rect.left + (rect.width - box.width) / 2))}px`;
    tip.style.top = `${rect.top - box.height - 8 >= 8 ? rect.top - box.height - 8 : Math.min(innerHeight - box.height - 8, rect.bottom + 8)}px`;
  }
}
function wireActionTooltips() {
  let touch = false;
  const tip = $('actionTooltip');
  const scheduleHide = () => {
    clearTimeout(tooltipTimer);
    tooltipTimer = setTimeout(() => {
      if (!tooltipAnchor?.matches(':focus-visible') && !tip.matches(':hover')) hideActionTooltip();
    }, 150);
  };
  document.addEventListener('pointerdown', event => {
    touch = event.pointerType === 'touch';
    tooltipDismissed = false;
    if (touch || !event.target.closest('[data-tooltip], #actionTooltip')) hideActionTooltip();
  }, { passive: true });
  document.addEventListener('pointerover', event => {
    if (event.pointerType === 'touch') return;
    const anchor = event.target.closest('[data-tooltip]');
    if (anchor && !anchor.contains(event.relatedTarget)) {
      if (document.body.dataset.input === 'keyboard' && tooltipAnchor === document.activeElement) return;
      tooltipDismissed = false;
      showActionTooltip(anchor);
    }
  });
  document.addEventListener('pointerout', event => {
    const anchor = event.target.closest('[data-tooltip]');
    if (anchor && !anchor.contains(event.relatedTarget) && !tip.contains(event.relatedTarget)) scheduleHide();
  });
  document.addEventListener('focusin', event => {
    const anchor = event.target.closest('[data-tooltip]');
    if (anchor && (!touch || anchor.matches(':focus-visible'))) showActionTooltip(anchor);
  });
  document.addEventListener('focusout', event => { if (event.target.closest('[data-tooltip]')) hideActionTooltip(); });
  document.addEventListener('keydown', event => {
    tooltipDismissed = event.key === 'Escape';
    if (tooltipDismissed) hideActionTooltip();
  });
  tip.addEventListener('pointerenter', () => clearTimeout(tooltipTimer));
  tip.addEventListener('pointerleave', scheduleHide);
  document.addEventListener('scroll', event => {
    if (event.target === tip) return;
    // Keyboard focus can scroll its button into view before the scroll event.
    // Keep that tooltip attached; dismiss hover-only tooltips on scrolling.
    if (tooltipAnchor && tooltipAnchor === document.activeElement) showActionTooltip(tooltipAnchor);
    else hideActionTooltip();
  }, { capture: true, passive: true });
  window.addEventListener('resize', hideActionTooltip, { passive: true });
}
function closeEntryDropdown(restoreFocus = false) {
  const menu = openEntryDropdown;
  if (!menu) return;
  openEntryDropdown = null;
  const trigger = menu.parentElement.querySelector('.entry-more-toggle');
  trigger.setAttribute('aria-expanded', 'false');
  if (menu.hidePopover && menu.matches(':popover-open')) menu.hidePopover();
  menu.hidden = true;
  hideActionTooltip();
  if (restoreFocus && trigger.isConnected) trigger.focus({ preventScroll: true });
}
function showEntryDropdown(trigger, focus = null) {
  closeEntryDropdown();
  hideActionTooltip();
  if (!data) return;
  const menu = trigger.parentElement.querySelector('.entry-extra-actions');
  openEntryDropdown = menu;
  menu.hidden = false;
  // Top layer avoids clipping by the independently scrolling manager.
  // Fixed-position fallback retains the same non-modal disclosure behavior.
  if (menu.showPopover) menu.showPopover();
  else menu.removeAttribute('popover');
  trigger.setAttribute('aria-expanded', 'true');
  const rect = trigger.getBoundingClientRect();
  const box = menu.getBoundingClientRect();
  menu.dataset.anchorTop = String(rect.top);
  menu.dataset.anchorLeft = String(rect.left);
  const below = innerHeight - rect.bottom - 8;
  const above = rect.top - 8;
  menu.dataset.side = below >= box.height || below >= above ? 'below' : 'above';
  menu.style.left = `${Math.max(8, Math.min(innerWidth - box.width - 8, rect.right - box.width))}px`;
  menu.style.top = `${Math.max(8, Math.min(innerHeight - box.height - 8, menu.dataset.side === 'below' ? rect.bottom + 6 : rect.top - box.height - 6))}px`;
  if (focus) {
    const items = menu.querySelectorAll('button');
    items[focus === 'last' ? items.length - 1 : 0].focus({ preventScroll: true });
  }
}
function wireEntryDropdowns() {
  $('entryList').addEventListener('click', event => {
    const trigger = event.target.closest('.entry-more-toggle');
    if (!trigger) return;
    if (trigger.getAttribute('aria-expanded') === 'true') closeEntryDropdown();
    else showEntryDropdown(trigger, document.body.dataset.input === 'keyboard' ? 'first' : null);
  });
  document.addEventListener('pointerdown', event => {
    if (openEntryDropdown && !openEntryDropdown.parentElement.contains(event.target) && !event.target.closest('#actionTooltip')) closeEntryDropdown();
  }, { passive: true });
  document.addEventListener('focusin', event => {
    if (openEntryDropdown && !openEntryDropdown.parentElement.contains(event.target)) closeEntryDropdown();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && openEntryDropdown) {
      event.preventDefault();
      closeEntryDropdown(true);
      return;
    }
    const trigger = event.target.closest('.entry-more-toggle');
    if (trigger && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();
      showEntryDropdown(trigger, event.key === 'ArrowUp' ? 'last' : 'first');
      return;
    }
    if (!openEntryDropdown?.contains(event.target)) return;
    const items = [...openEntryDropdown.querySelectorAll('button')];
    const index = items.indexOf(document.activeElement);
    let next;
    if (event.key === 'ArrowDown') next = (index + 1) % items.length;
    if (event.key === 'ArrowUp') next = (index + items.length - 1) % items.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = items.length - 1;
    if (next !== undefined) { event.preventDefault(); items[next].focus({ preventScroll: true }); }
  });
  document.addEventListener('scroll', event => {
    if (!openEntryDropdown || openEntryDropdown.contains(event.target)) return;
    const anchor = openEntryDropdown.parentElement.querySelector('.entry-more-toggle').getBoundingClientRect();
    // A focus-triggered scroll event may arrive after opening; if the anchor
    // has not moved since positioning, the dropdown is already in the right place.
    if (Math.abs(anchor.top - Number(openEntryDropdown.dataset.anchorTop)) > .5 || Math.abs(anchor.left - Number(openEntryDropdown.dataset.anchorLeft)) > .5) closeEntryDropdown(openEntryDropdown.contains(document.activeElement));
  }, { capture: true, passive: true });
  window.addEventListener('resize', () => closeEntryDropdown(), { passive: true });
}
function render() {
  hideActionTooltip();
  if (data) $('tabLockHint').textContent = data.settings.lockOnHide !== false ? 'Locks when you switch tabs.' : 'Stays unlocked across tabs until inactivity lock.';
  const focusedRow = document.activeElement?.closest('.entry');
  const focusedId = focusedRow?.dataset.id;
  const focusedAction = document.activeElement?.dataset.action;
  const focusedMore = document.activeElement?.classList.contains('entry-more-toggle');
  closeEntryDropdown();
  for (const timer of reveals.values()) clearTimeout(timer);
  reveals.clear();
  const list = $('entryList');
  list.dataset.view = entryView;
  list.replaceChildren();
  if (!data) return;
  const query = $('searchInput').value.trim().toLowerCase();
  const filter = $('filterSelect').value;
  const shown = data.entries.filter(entry =>
    (filter !== 'favorites' || entry.favorite) && (filter !== 'weak' || needsAttention(entry)) &&
    [entry.site, entry.username, entry.url, entry.notes].some(text => text.toLowerCase().includes(query)),
  );
  const sort = $('sortSelect').value;
  shown.sort((a, b) => sort === 'site' ? a.site.localeCompare(b.site) : sort === 'created' ? b.createdAt - a.createdAt : b.updatedAt - a.updatedAt);
  $('statTotal').textContent = data.entries.length;
  $('statTotalLabel').textContent = data.entries.length === 1 ? 'entry' : 'entries';
  $('statFav').textContent = data.entries.filter(entry => entry.favorite).length;
  $('statAttention').textContent = data.entries.filter(needsAttention).length;
  $('ledgerCount').textContent = `${shown.length} of ${data.entries.length} ${data.entries.length === 1 ? 'entry' : 'entries'}`;
  $('emptyState').hidden = !!shown.length;
  $('emptyTitle').textContent = data.entries.length ? 'Nothing matches' : 'Your first login belongs here.';
  $('emptyText').textContent = data.entries.length ? 'Try a different search or filter.' : 'Add a login, generate a unique password, and keep it encrypted in your vault.';
  $('emptyAddBtn').hidden = !!data.entries.length;
  for (const entry of shown) {
    const row = node('li', 'entry');
    row.dataset.id = entry.id;
    const main = node('div', 'entry-main');
    const name = node('h3', 'entry-site', entry.site);
    if (entry.favorite) name.append(node('span', 'badge fav', 'Favorite'));
    if (needsAttention(entry)) name.append(node('span', 'badge warn', 'Weak or reused'));
    main.append(name, node('p', 'entry-user', entry.username || 'No username'), node('p', 'entry-meta', `Updated ${new Date(entry.updatedAt).toLocaleDateString()}`));
    const secret = node('div', 'entry-secret');
    secret.append(node('code', '', '••••••••••••'));
    main.append(secret);
    if (entry.notes) {
      const details = node('details', 'entry-notes');
      details.append(node('summary', '', 'Notes'), node('p', '', entry.notes));
      main.append(details);
    }
    const actions = node('div', 'entry-actions');
    const more = node('div', 'entry-more');
    const toggle = node('button', 'btn btn-ghost btn-sm icon-btn entry-more-toggle');
    toggle.type = 'button';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-controls', `entryActions-${entry.id}`);
    setIconControl(toggle, 'more', 'More actions', entry.site);
    const extra = node('div', 'entry-extra-actions');
    extra.id = `entryActions-${entry.id}`;
    extra.hidden = true;
    extra.setAttribute('popover', 'manual');
    extra.setAttribute('role', 'group');
    extra.setAttribute('aria-label', `More actions: ${entry.site}`);
    more.append(toggle, extra);
    const buttons = [['copy-password', 'Copy password', 'copy'], ['reveal', 'Show password', 'eye'], ['edit', 'Edit entry', 'edit'], ['copy-username', 'Copy username', 'user']];
    if (entry.url) buttons.push(['visit', 'Open website', 'visit']);
    buttons.push(['favorite', entry.favorite ? 'Remove favorite' : 'Add favorite', 'star'], ['delete', 'Delete entry', 'delete']);
    for (const [action, label, icon] of buttons) {
      const button = node('button', 'btn btn-ghost btn-sm icon-btn');
      setIconControl(button, icon, label, entry.site, action === 'favorite' && entry.favorite);
      button.type = 'button';
      button.dataset.action = action;
      if (action === 'favorite') button.setAttribute('aria-pressed', String(entry.favorite));
      if (action === 'reveal') button.setAttribute('aria-pressed', 'false');
      if (['copy-password', 'reveal', 'edit'].includes(action)) actions.append(button);
      else extra.append(button);
    }
    actions.append(more);
    if (entry.id === focusedId) {
      if (focusedAction) actions.querySelector(`[data-action="${focusedAction}"]`)?.setAttribute('data-restore-focus', '');
      else if (focusedMore) toggle.setAttribute('data-restore-focus', '');
    }
    row.append(main, actions);
    list.append(row);
  }
  list.querySelector('[data-restore-focus]')?.focus({ preventScroll: true });
}
async function copy(text, label) {
  if (!navigator.clipboard) throw new Error('Clipboard is unavailable. Reveal the password and copy it manually.');
  try { await navigator.clipboard.writeText(text); }
  catch { throw new Error('Clipboard permission was denied. Reveal the password and copy it manually.'); }
  clipboardOwned = true;
  clearTimeout(clipboardTimer);
  const seconds = data?.settings.clipboardSec || 30;
  clipboardTimer = setTimeout(clearClipboard, seconds * 1000);
  // An async clipboard write completing after lock must be cleared, too.
  if (!data) clearClipboard();
  toast(`${label} copied. Clipboard clearing in ${seconds}s is best effort; your browser may block it.`);
}
function confirmAction(title, text, fn) {
  $('confirmTitle').textContent = title;
  $('confirmText').textContent = text;
  confirmFn = fn;
  openModal($('confirmDialog'));
}
const entryStepNames = ['Account', 'Password', 'Details'];
function showEntryStep(step, focus = true) {
  entryStep = step;
  if (step !== 1) {
    $('entryPassword').type = 'password';
    $('entryRevealBtn').textContent = 'Show';
    $('entryRevealBtn').setAttribute('aria-pressed', 'false');
  }
  for (let i = 0; i < entryStepNames.length; i++) {
    $('entryStep' + i).hidden = i !== step;
    const marker = document.querySelectorAll('.entry-steps li')[i];
    if (i === step) marker.setAttribute('aria-current', 'step');
    else marker.removeAttribute('aria-current');
    marker.classList.toggle('is-complete', i < step);
  }
  $('entryStepStatus').textContent = `Step ${step + 1} of 3: ${entryStepNames[step]}`;
  $('entryBackBtn').hidden = step === 0;
  $('entryNextBtn').hidden = step === 2;
  $('entrySaveBtn').hidden = step !== 2;
  error('entryError');
  if (focus) $('entryStep' + step).querySelector('input, textarea').focus({ preventScroll: true });
}
function validateEntryStep(step) {
  let field;
  let message;
  if (step === 0) {
    if (!$('entrySite').value.trim()) { field = 'entrySite'; message = 'Enter a site or app name.'; }
    else {
      let url = $('entryUrl').value.trim();
      if (url && !/^[a-z][a-z0-9+.-]*:/i.test(url)) url = 'https://' + url;
      if (url && !safeUrl(url)) { field = 'entryUrl'; message = 'Use an http or https website URL without embedded credentials.'; }
    }
  } else if (step === 1 && !$('entryPassword').value) {
    field = 'entryPassword'; message = 'Enter or generate a password.';
  }
  if (!field) return true;
  showEntryStep(step, false);
  error('entryError', message);
  $(field).focus({ preventScroll: true });
  return false;
}
function advanceEntry() {
  if (busy || !validateEntryStep(entryStep)) return;
  if (entryStep < 2) showEntryStep(entryStep + 1);
}
function selectSettingsSection(name, focus = false) {
  for (const section of ['Preferences', 'Password', 'Danger']) {
    const selected = section === name;
    const tab = $('settings' + section + 'Tab');
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    $('settings' + section).hidden = !selected;
    if (selected && focus) tab.focus();
  }
  // Never submit password changes from a hidden panel or keep delete approval.
  for (const id of ['changeCurrent', 'changeNew', 'changeConfirm', 'deleteConfirm']) $(id).value = '';
  $('deleteVaultBtn').disabled = true;
  $('settingsSaveBtn').hidden = name === 'Danger';
  error('settingsError');
  error('settingsOk');
  $('settingsDialog').scrollTop = 0;
}
function openEditor(entry = null) {
  if (!data) return;
  $('entryForm').reset();
  $('entryId').value = entry?.id || '';
  $('entryDialogTitle').textContent = entry ? 'Edit entry' : 'Add entry';
  for (const field of ['Site', 'Username', 'Password', 'Url', 'Notes']) $('entry' + field).value = entry?.[field.toLowerCase()] || '';
  $('entryFavorite').checked = entry?.favorite || false;
  $('entryPassword').type = 'password';
  $('entryRevealBtn').textContent = 'Show';
  $('entryRevealBtn').setAttribute('aria-pressed', 'false');
  paintMeter('entryMeterBar', 'entryMeterText', $('entryPassword').value);
  error('entryError');
  showEntryStep(0, false);
  openModal($('entryDialog'));
}
function generateOutput() {
  const sets = [];
  if ($('genUpper').checked) sets.push('ABCDEFGHIJKLMNOPQRSTUVWXYZ');
  if ($('genLower').checked) sets.push('abcdefghijklmnopqrstuvwxyz');
  if ($('genDigits').checked) sets.push('0123456789');
  if ($('genSymbols').checked) sets.push('!@#$%^&*()-_=+[]{}<>?');
  $('genLengthLabel').textContent = $('genLength').value;
  try {
    $('genOutput').value = generate(Number($('genLength').value), sets);
    error('genError');
    $('genCopyBtn').disabled = false;
    $('genUseBtn').disabled = false;
  } catch (err) {
    $('genOutput').value = '';
    error('genError', err.message);
    $('genCopyBtn').disabled = true;
    $('genUseBtn').disabled = true;
  }
}
function download(raw, name = 'vault-backup') {
  if (!raw) throw new Error('No saved vault is available.');
  const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
  const link = node('a');
  link.href = url;
  link.download = `${name}-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function buildDial() {
  const ns = 'http://www.w3.org/2000/svg';
  for (let i = 0; i < 100; i++) {
    const angle = i / 100 * Math.PI * 2;
    const line = document.createElementNS(ns, 'line');
    const radius = i % 10 === 0 ? 79 : i % 5 === 0 ? 82 : 85;
    for (const [attr, value] of Object.entries({ x1: 100 + Math.sin(angle) * radius, y1: 100 - Math.cos(angle) * radius, x2: 100 + Math.sin(angle) * 89, y2: 100 - Math.cos(angle) * 89 })) line.setAttribute(attr, value);
    $('dialTicks').append(line);
    if (i % 10 === 0) {
      const text = document.createElementNS(ns, 'text');
      text.textContent = i;
      text.setAttribute('x', '100');
      text.setAttribute('y', '34');
      text.setAttribute('transform', `rotate(${i * 3.6} 100 100)`);
      $('dialNumbers').append(text);
    }
  }
  const control = $('dialControl');
  let tapToFocus = false;
  const move = event => {
    const rect = control.getBoundingClientRect();
    const angle = Math.atan2(event.clientX - rect.left - rect.width / 2, -(event.clientY - rect.top - rect.height / 2)) * 180 / Math.PI;
    setDialPosition(Math.round(((angle + 360) % 360) / 3.6) % 100);
  };
  control.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    tapToFocus = false;
    dialPointer = event.pointerId;
    dialGesture = { x: event.clientX, y: event.clientY, moved: false };
    control.setPointerCapture(event.pointerId);
    control.classList.add('turning');
    control.focus({ preventScroll: true });
    move(event);
  });
  control.addEventListener('pointermove', event => {
    if (event.pointerId !== dialPointer) return;
    if (dialGesture && Math.hypot(event.clientX - dialGesture.x, event.clientY - dialGesture.y) > 8) dialGesture.moved = true;
    move(event);
  });
  const end = () => { dialPointer = null; dialGesture = null; control.classList.remove('turning'); };
  control.addEventListener('pointerup', event => {
    tapToFocus = event.pointerId === dialPointer && dialGesture && !dialGesture.moved;
    end();
  });
  // Use the trusted click after touch's compatibility focus, so it cannot steal
  // focus back from the password input or dismiss a mobile virtual keyboard.
  control.addEventListener('click', () => {
    if (tapToFocus) focusMasterPassword(true);
    tapToFocus = false;
  });
  control.addEventListener('pointercancel', () => { tapToFocus = false; end(); });
  control.addEventListener('lostpointercapture', end);
  control.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); focusMasterPassword(false); return; }
    const steps = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 };
    if (event.key in steps || event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      setDialPosition(event.key === 'Home' ? 0 : event.key === 'End' ? 99 : Math.max(0, Math.min(99, dialPosition + steps[event.key])));
    }
  });
}
function setDialPosition(value, animate = false, angle = value * 3.6) {
  dialPosition = value;
  dialAngle = angle;
  $('dialControl').dataset.motion = animate ? 'typing' : 'direct';
  $('dialNeedle').style.transform = `rotate(${angle}deg)`;
  document.querySelector('.dial-hub').style.transform = `rotate(${angle}deg)`;
  $('dialControl').setAttribute('aria-valuenow', String(value));
  $('dialControl').setAttribute('aria-valuetext', `${value}, visual only`);
}
function setDial() {
  setDialPosition(0);
}
function turnDialForTyping() {
  // Independent random sign and broad travel: small nudges, half turns, and
  // occasional full spins. Never derive decorative movement from a secret.
  const direction = randomInt(2) ? 1 : -1;
  const band = randomInt(4);
  const distance = band === 0 ? 18 + randomInt(55) : band === 3 ? 300 + randomInt(241) : 85 + randomInt(186);
  const angle = dialAngle + direction * distance;
  const value = ((Math.round(angle / 3.6) % 100) + 100) % 100;
  setDialPosition(value, true, angle);
}
function wireSecurityCarousel() {
  const dialog = $('helpDialog');
  const slides = [...dialog.querySelectorAll('.security-card')];
  let index = 0;
  let touchStart = null;
  const reader = $('securitySlides');
  const updateReadHint = () => {
    const content = slides[index].querySelector('.security-card-content');
    const more = dialog.open && content.getBoundingClientRect().bottom > reader.getBoundingClientRect().bottom + 1;
    dialog.dataset.moreToRead = String(more);
    if (more) reader.setAttribute('aria-describedby', 'securityReadHint');
    else reader.removeAttribute('aria-describedby');
  };
  reader.addEventListener('scroll', updateReadHint, { passive: true });
  dialog.addEventListener('toggle', updateReadHint);
  window.addEventListener('resize', updateReadHint, { passive: true });
  if (globalThis.ResizeObserver) {
    const observer = new ResizeObserver(updateReadHint);
    observer.observe(reader);
    slides.forEach(slide => observer.observe(slide.querySelector('.security-card-content')));
  }
  const hoverCards = matchMedia('(min-width: 900px) and (hover: hover) and (pointer: fine)');
  const triggers = slides.map((slide, i) => {
    const content = slide.querySelector('.security-card-content');
    content.id = `securityContent${i + 1}`;
    const trigger = node('button', 'security-card-trigger', String(i + 1).padStart(2, '0'));
    trigger.type = 'button';
    trigger.setAttribute('aria-label', `${String(i + 1).padStart(2, '0')}: ${slide.querySelector('h3').textContent}`);
    trigger.setAttribute('aria-controls', content.id);
    trigger.addEventListener('click', () => show(i));
    slide.addEventListener('pointerenter', event => {
      if (hoverCards.matches && event.pointerType === 'mouse' && document.body.dataset.input === 'pointer') show(i);
    });
    slide.prepend(trigger);
    return trigger;
  });
  const dots = slides.map((slide, i) => {
    const button = node('button', 'security-dot');
    button.type = 'button';
    button.setAttribute('aria-label', `Card ${i + 1}: ${slide.querySelector('h3').textContent}`);
    button.setAttribute('aria-controls', 'securitySlides');
    button.addEventListener('click', () => show(i));
    $('securityDots').append(button);
    return button;
  });
  const topic = $('securityTopic');
  slides.forEach((slide, i) => {
    const option = node('option', '', `${i + 1} / ${slides.length} · ${slide.querySelector('h3').textContent}`);
    option.value = String(i);
    topic.append(option);
  });
  topic.addEventListener('change', () => {
    const next = Number(topic.value);
    if (Number.isInteger(next) && next >= 0 && next < slides.length) show(next);
  });
  function show(next) {
    const previous = index;
    index = (next + slides.length) % slides.length;
    $('securitySlides').dataset.direction = next < previous ? 'previous' : 'next';
    slides.forEach((slide, i) => {
      const active = i === index;
      slide.classList.toggle('is-active', active);
      const content = slide.querySelector('.security-card-content');
      content.inert = !active;
      content.setAttribute('aria-hidden', String(!active));
      triggers[i].setAttribute('aria-expanded', String(active));
      slide.setAttribute('aria-label', `${i + 1} of ${slides.length}`);
      dots[i].setAttribute('aria-pressed', String(active));
    });
    topic.value = String(index);
    requestAnimationFrame(updateReadHint);
    $('securitySlides').scrollTop = 0;
    slides[index].querySelector('.security-card-content').scrollTop = 0;
    $('securityPosition').textContent = `${index + 1} / ${slides.length} — ${slides[index].querySelector('h3').textContent}`;
  }
  $('securityPrev').addEventListener('click', () => show(index - 1));
  $('securityNext').addEventListener('click', () => show(index + 1));
  dialog.addEventListener('keydown', event => {
    if (event.target === topic) return;
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    show(event.key === 'Home' ? 0 : event.key === 'End' ? slides.length - 1 : index + (event.key === 'ArrowRight' ? 1 : -1));
  });
  $('securitySlides').addEventListener('pointerdown', event => {
    if (event.pointerType === 'touch' && event.isPrimary) touchStart = { x: event.clientX, y: event.clientY, id: event.pointerId };
  });
  $('securitySlides').addEventListener('pointerup', event => {
    if (touchStart?.id !== event.pointerId) return;
    const dx = event.clientX - touchStart.x;
    const dy = event.clientY - touchStart.y;
    touchStart = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) show(index + (dx < 0 ? 1 : -1));
  });
  $('securitySlides').addEventListener('pointercancel', () => { touchStart = null; });
  dialog.addEventListener('close', () => { touchStart = null; });
  show(0);
  return () => { touchStart = null; show(0); dialog.scrollTop = 0; };
}
function setRevealLabel(button, show) {
  const label = show ? 'Hide' : 'Show';
  const text = button.querySelector('.eye-label');
  if (text) {
    text.textContent = label;
    const input = $(button.id === 'setupShow' ? 'setupPassword' : button.id === 'setupConfirmShow' ? 'setupConfirm' : 'unlockPassword');
    button.setAttribute('aria-label', `${label} ${document.querySelector(`label[for="${input.id}"]`).textContent.toLowerCase()}`);
  } else button.textContent = label;
}
function celebrateCreation(rect) {
  if (document.body.dataset.input !== 'pointer' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const feedback = $('creationFeedback');
  feedback.style.left = `${rect.left}px`;
  feedback.style.top = `${rect.top}px`;
  feedback.style.width = `${rect.width}px`;
  feedback.style.height = `${rect.height}px`;
  feedback.hidden = false;
  clearTimeout(creationTimer);
  creationTimer = setTimeout(() => { feedback.hidden = true; }, 1000);
}
function discardPasswordPreview() {
  passwordImportVersion++;
  pendingPasswords = null;
  $('passwordImportPreview').hidden = true;
  $('passwordImportList').replaceChildren();
  $('passwordImportSummary').textContent = '';
  $('passwordImportCounts').textContent = '';
  $('passwordImportSave').disabled = true;
  $('passwordImportPreviewBtn').disabled = false;
  $('passwordImportFileStatus').hidden = true;
}
function resetPasswordImport() {
  discardPasswordPreview();
  $('passwordImportForm').reset();
  $('passwordImportText').value = '';
  $('passwordImportFile').value = '';
  error('passwordImportError');
}
function uniqueImport(entries) {
  if (!$('passwordImportSkip').checked) return entries;
  const signature = entry => JSON.stringify([entry.site, entry.username, entry.password, entry.url, entry.notes]);
  const seen = new Set(data.entries.map(signature));
  return entries.filter(entry => {
    const key = signature(entry);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
function wirePasswordImport() {
  const dialog = $('passwordImportDialog');
  $('passwordImportBtn').addEventListener('click', () => { if (!data || busy) return; resetPasswordImport(); openModal(dialog); });
  $('passwordImportCancel').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', resetPasswordImport);
  for (const id of ['passwordImportText', 'passwordImportFormat', 'passwordImportSkip']) $(id).addEventListener('input', () => { discardPasswordPreview(); error('passwordImportError'); });
  $('passwordImportFile').addEventListener('change', async event => {
    discardPasswordPreview();
    error('passwordImportError');
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const token = epoch, version = passwordImportVersion;
    $('passwordImportText').value = '';
    $('passwordImportPreviewBtn').disabled = true;
    $('passwordImportFileStatus').hidden = false;
    try {
      if (file.size > MAX_IMPORT_BYTES) throw new Error('Choose an import no larger than 2 MiB.');
      const text = await file.text();
      if (token !== epoch || version !== passwordImportVersion || !data || !dialog.open) return;
      if (/\.json$/i.test(file.name)) $('passwordImportFormat').value = 'json';
      else if (/\.csv$/i.test(file.name)) $('passwordImportFormat').value = 'csv';
      else if (/\.txt$/i.test(file.name)) $('passwordImportFormat').value = 'list';
      $('passwordImportText').value = text;
    } catch (err) {
      if (token === epoch && version === passwordImportVersion && data && dialog.open) error('passwordImportError', err.message);
    } finally {
      if (token === epoch && version === passwordImportVersion && data && dialog.open) {
        $('passwordImportPreviewBtn').disabled = false;
        $('passwordImportFileStatus').hidden = true;
      }
    }
  });
  $('passwordImportPreviewBtn').addEventListener('click', () => {
    discardPasswordPreview();
    error('passwordImportError');
    if (!data) return;
    try {
      const parsed = parsePasswordImport($('passwordImportText').value, $('passwordImportFormat').value);
      const entries = uniqueImport(parsed);
      if (entries.length + data.entries.length > 2000) throw new Error('This import would exceed the 2,000-entry vault limit.');
      pendingPasswords = entries;
      $('passwordImportSummary').textContent = `${entries.length} ${entries.length === 1 ? 'entry' : 'entries'} ready to import`;
      $('passwordImportCounts').textContent = `${parsed.length - entries.length} exact duplicates skipped. Showing up to 10 entries. Passwords are masked; import adds entries without replacing existing ones.`;
      for (const entry of entries.slice(0, 10)) {
        const row = node('li', 'import-preview-row');
        row.append(node('strong', '', entry.site), node('span', '', entry.username || 'No username'), node('code', '', '••••••••••••'));
        $('passwordImportList').append(row);
      }
      $('passwordImportPreview').hidden = false;
      $('passwordImportSave').disabled = !entries.length;
      $('passwordImportSummary').focus();
    } catch (err) { error('passwordImportError', err.message); }
  });
  $('passwordImportForm').addEventListener('submit', event => {
    event.preventDefault();
    task('passwordImportError', async () => {
      error('passwordImportError');
      if (!data || !pendingPasswords?.length) throw new Error('Preview the import before saving.');
      const entries = uniqueImport(pendingPasswords);
      if (!entries.length) throw new Error('All entries are already in this vault.');
      if (entries.length + data.entries.length > 2000) throw new Error('This import would exceed the 2,000-entry vault limit.');
      const next = structuredClone(data);
      next.entries.push(...entries);
      await commit(next);
      dialog.close();
      toast(`${entries.length} ${entries.length === 1 ? 'password' : 'passwords'} imported and encrypted.`);
    });
  });
}
function focusMasterPassword(pointer) {
  const input = !$('unlockForm').hidden ? $('unlockPassword') : !$('setupForm').hidden ? $('setupPassword') : null;
  if (!input || data) return;
  input.focus({ preventScroll: true });
  input.scrollIntoView({ block: 'center', behavior: pointer && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'instant' });
}

function wire() {
  wireActionTooltips();
  wireEntryDropdowns();
  for (const [id, icon, label] of [['generatorBtn', 'generate', 'Password generator'], ['passwordImportBtn', 'import', 'Import passwords'], ['exportBtn', 'export', 'Export encrypted backup'], ['settingsBtn', 'settings', 'Vault settings']]) {
    const button = $(id);
    button.classList.add('mobile-tool-icon');
    setIconControl(button, icon, label);
    button.append(node('span', 'mobile-tool-label', label));
  }
  for (const [id, view] of [['entryCardsView', 'cards'], ['entryListView', 'list']]) {
    const button = $(id);
    setIconControl(button, view, view === 'cards' ? 'Card view' : 'List view');
    button.addEventListener('click', () => {
      if (entryView === view) return;
      entryView = view;
      $('entryCardsView').setAttribute('aria-pressed', String(view === 'cards'));
      $('entryListView').setAttribute('aria-pressed', String(view === 'list'));
      render();
    });
  }
  // Keyboard focus and keyboard-triggered UI stay immediate; pointer motion is optional.
  document.addEventListener('pointerdown', () => { document.body.dataset.input = 'pointer'; }, { capture: true, passive: true });
  document.addEventListener('keydown', () => { document.body.dataset.input = 'keyboard'; cancelPageMotion(); }, { capture: true });
  for (const form of document.querySelectorAll('form')) {
    const status = node('p', 'operation-status');
    status.setAttribute('role', 'status');
    status.hidden = true;
    form.append(status);
  }
  for (const dialog of document.querySelectorAll('dialog')) {
    dialog.addEventListener('beforetoggle', event => { if (event.newState === 'open') dialog.classList.remove('instant-close'); });
  }
  wirePasswordImport();
  // Associate summary errors with their fields; keep passwords out of validation messages.
  for (const [formId, errorId] of [['setupForm', 'setupError'], ['unlockForm', 'unlockError'], ['entryForm', 'entryError'], ['settingsForm', 'settingsError'], ['passwordImportForm', 'passwordImportError']]) {
    for (const input of $(formId).querySelectorAll('input:not([type="hidden"]), textarea, select')) input.setAttribute('aria-describedby', `${input.getAttribute('aria-describedby') || ''} ${errorId}`.trim());
  }
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', event => {
    if (event.matches) { $('creationFeedback').hidden = true; cancelPageMotion(); }
  });
  window.addEventListener('resize', cancelPageMotion, { passive: true });
  $('vaultScreen').addEventListener('animationend', event => {
    if (event.target === $('vaultScreen') && event.animationName === 'manager-zoom-in') cancelPageMotion();
  });
  buildDial();
  for (const [inputId, buttonId] of [['setupPassword', 'setupShow'], ['setupConfirm', 'setupConfirmShow'], ['unlockPassword', 'unlockShow'], ['entryPassword', 'entryRevealBtn']]) {
    $(buttonId).addEventListener('click', () => {
      const show = $(inputId).type === 'password';
      $(inputId).type = show ? 'text' : 'password';
      setRevealLabel($(buttonId), show);
      $(buttonId).setAttribute('aria-pressed', String(show));
    });
    if (inputId !== 'entryPassword') $(inputId).addEventListener('input', turnDialForTyping);
  }
  $('setupPassword').addEventListener('input', () => paintMeter('setupMeterBar', 'setupMeterText', $('setupPassword').value));
  $('entryPassword').addEventListener('input', () => paintMeter('entryMeterBar', 'entryMeterText', $('entryPassword').value));
  $('setupForm').addEventListener('submit', event => {
    event.preventDefault();
    task('setupError', async () => {
      error('setupError');
      let password = $('setupPassword').value;
      if (password.length < 12) throw new Error('Use at least 12 characters. A long, randomly chosen passphrase is better.');
      if (password !== $('setupConfirm').value) throw new Error('Master passwords do not match.');
      const token = epoch;
      const previous = inspectStorage();
      if (previous) throw new Error('A vault already exists. Unlock it or restore a backup instead.');
      const nextSession = await createSession(password);
      password = null;
      $('setupPassword').value = '';
      $('setupConfirm').value = '';
      const next = { entries: [], settings: { autoLockSec: 120, clipboardSec: 30, lockOnHide: true } };
      const encrypted = await seal(next, nextSession);
      ensureCurrent(token);
      const raw = await writeEnvelope(encrypted, previous, token);
      ensureCurrent(token);
      session = nextSession;
      data = next;
      expectedRaw = raw;
      const buttonRect = $('setupSubmit').getBoundingClientRect();
      const panelBounds = measureSafePanel();
      clearSecrets();
      showUnlocked(panelBounds);
      celebrateCreation(buttonRect);
      toast('Vault created. Save an encrypted backup after adding your logins.');
    });
  });
  $('unlockForm').addEventListener('submit', event => {
    event.preventDefault();
    task('unlockError', async () => {
      error('unlockError');
      if (Date.now() < retryAfter) throw new Error(`Wait ${Math.ceil((retryAfter - Date.now()) / 1000)} seconds before trying again.`);
      const token = epoch;
      const previous = readStorage();
      const imported = pendingImport;
      const blob = imported || parseEnvelope(previous);
      let password = $('unlockPassword').value;
      $('unlockPassword').value = '';
      $('unlockPassword').type = 'password';
      let result;
      try { result = await open(blob, password); }
      catch {
        ensureCurrent(token);
        failures++;
        retryAfter = Date.now() + Math.min(30, 2 ** Math.min(failures - 1, 5)) * 1000;
        throw new Error('Could not unlock. Check the master password; a damaged backup also cannot be decrypted.');
      } finally { password = null; }
      ensureCurrent(token);
      if (readStorage() !== previous) { lock(); throw new Error('The saved vault changed. Unlock it again.'); }
      // A verified backup is only installed after successful decryption and validation.
      const raw = imported ? await writeEnvelope(imported, previous, token) : previous;
      ensureCurrent(token);
      data = result.data;
      session = result.session;
      expectedRaw = raw;
      pendingImport = null;
      failures = 0;
      retryAfter = 0;
      const panelBounds = measureSafePanel();
      clearSecrets();
      showUnlocked(panelBounds);
      toast(imported ? 'Encrypted backup restored.' : 'Vault unlocked.');
    });
  });
  $('lockState').addEventListener('click', event => {
    if (data) lock('Vault locked.');
    else focusMasterPassword(event.detail !== 0);
  });
  const resetSecurityCarousel = wireSecurityCarousel();
  $('helpBtn').addEventListener('click', () => { resetSecurityCarousel(); openModal($('helpDialog')); });
  $('helpCloseBtn').addEventListener('click', () => $('helpDialog').close());
  $('importBtn').addEventListener('click', () => $('importFile').click());
  $('cancelImportBtn').addEventListener('click', () => { pendingImport = null; $('unlockPassword').value = ''; showLocked(); });
  $('importFile').addEventListener('change', event => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    task(null, async () => {
      if (file.size > MAX_BACKUP_BYTES) throw new Error('Backup exceeds the 4 MB limit. Choose a Vault JSON backup.');
      const token = epoch;
      const envelope = parseEnvelope(await file.text());
      ensureCurrent(token);
      const begin = () => {
        pendingImport = envelope;
        error('unlockError');
        showLocked();
        $('unlockPassword').focus();
      };
      if (readStorage() !== null) confirmAction('Replace the local vault?', 'Download a backup of the existing vault first if you need it. Nothing will be replaced until the selected backup is successfully unlocked.', begin);
      else begin();
    });
  });
  $('recoverBtn').addEventListener('click', () => task(null, async () => download(readStorage(), 'vault-recovery')));
  $('exportBtn').addEventListener('click', () => task(null, async () => {
    download(inspectStorage());
    toast('Encrypted backup downloaded. Keep it and your master password safe.');
  }));
  $('newEntryBtn').addEventListener('click', () => openEditor());
  $('emptyAddBtn').addEventListener('click', () => openEditor());
  $('entryNextBtn').addEventListener('click', advanceEntry);
  $('entryBackBtn').addEventListener('click', () => { if (!busy && entryStep > 0) showEntryStep(entryStep - 1); });
  $('entryCancelBtn').addEventListener('click', () => $('entryDialog').close());
  $('entryDialog').addEventListener('close', () => {
    $('entryForm').reset();
    $('entryId').value = '';
    $('entryPassword').value = '';
    $('entryPassword').type = 'password';
    $('entryMeterText').textContent = '';
    showEntryStep(0, false);
  });
  $('entryForm').addEventListener('submit', event => {
    event.preventDefault();
    if (busy) return;
    if (entryStep < 2) { advanceEntry(); return; }
    if (!validateEntryStep(0) || !validateEntryStep(1)) return;
    task('entryError', async () => {
      error('entryError');
      if (!data) throw new Error('Unlock the vault first.');
      const site = $('entrySite').value.trim();
      const password = $('entryPassword').value;
      if (!site || !password) throw new Error('Enter a site name and password.');
      let url = $('entryUrl').value.trim();
      if (url) {
        if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) url = 'https://' + url;
        url = safeUrl(url);
        if (!url) throw new Error('Use an http or https website URL without embedded credentials.');
      }
      const id = $('entryId').value;
      const next = structuredClone(data);
      const existing = next.entries.find(entry => entry.id === id);
      if (id && !existing) throw new Error('Entry no longer exists. Close this form and try again.');
      const entry = {
        id: existing?.id || crypto.randomUUID(), site, password,
        username: $('entryUsername').value.trim(), url,
        notes: $('entryNotes').value, favorite: $('entryFavorite').checked,
        createdAt: existing?.createdAt || Date.now(), updatedAt: Date.now(),
      };
      if (existing) next.entries[next.entries.indexOf(existing)] = entry;
      else next.entries.push(entry);
      await commit(next);
      $('entryDialog').close();
      toast('Entry saved and encrypted.');
    });
  });
  $('entryList').addEventListener('click', event => {
    const button = event.target.closest('button[data-action]');
    if (!button || !data) return;
    const row = button.closest('.entry');
    const entry = data.entries.find(item => item.id === row.dataset.id);
    if (!entry) return;
    const action = button.dataset.action;
    if (button.closest('.entry-extra-actions')) closeEntryDropdown(true);
    if (action === 'reveal') {
      const hide = () => {
        row.querySelector('code').textContent = '••••••••••••';
        setIconControl(button, 'eye', 'Show password', entry.site);
        button.setAttribute('aria-pressed', 'false');
        reveals.delete(entry.id);
      };
      const revealed = button.getAttribute('aria-pressed') === 'true';
      clearTimeout(reveals.get(entry.id));
      if (revealed) hide();
      else {
        row.querySelector('code').textContent = entry.password;
        setIconControl(button, 'hidden', 'Hide password', entry.site);
        button.setAttribute('aria-pressed', 'true');
        reveals.set(entry.id, setTimeout(hide, 10000));
      }
    } else if (action.startsWith('copy-')) task(null, () => copy(action === 'copy-password' ? entry.password : entry.username, action === 'copy-password' ? 'Password' : 'Username'));
    else if (action === 'visit') {
      const url = safeUrl(entry.url);
      if (url) window.open(url, '_blank', 'noopener,noreferrer');
    } else if (action === 'edit') openEditor(entry);
    else if (action === 'favorite') task(null, async () => {
      const next = structuredClone(data);
      const item = next.entries.find(item => item.id === entry.id);
      item.favorite = !item.favorite;
      item.updatedAt = Date.now();
      await commit(next);
    });
    else if (action === 'delete') confirmAction('Delete this entry?', `“${entry.site}” will be removed from this vault. Existing backups will still contain it.`, () => task(null, async () => {
      const next = structuredClone(data);
      next.entries = next.entries.filter(item => item.id !== entry.id);
      await commit(next);
      toast('Entry deleted.');
    }));
  });
  for (const id of ['searchInput', 'filterSelect', 'sortSelect']) $(id).addEventListener('input', render);
  $('generatorBtn').addEventListener('click', () => { generateOutput(); openModal($('generatorDialog')); });
  for (const id of ['genLength', 'genUpper', 'genLower', 'genDigits', 'genSymbols']) $(id).addEventListener('input', generateOutput);
  $('genRegenBtn').addEventListener('click', generateOutput);
  $('genCopyBtn').addEventListener('click', () => task(null, () => copy($('genOutput').value, 'Generated password')));
  $('genCloseBtn').addEventListener('click', () => $('generatorDialog').close());
  $('generatorDialog').addEventListener('close', () => { $('genOutput').value = ''; });
  $('genUseBtn').addEventListener('click', () => {
    const password = $('genOutput').value;
    $('generatorDialog').close();
    openEditor();
    $('entryPassword').value = password;
    paintMeter('entryMeterBar', 'entryMeterText', password);
  });
  $('entryGenerateBtn').addEventListener('click', () => {
    $('entryPassword').value = generate();
    paintMeter('entryMeterBar', 'entryMeterText', $('entryPassword').value);
  });
  const settingsSections = ['Preferences', 'Password', 'Danger'];
  for (const [index, name] of settingsSections.entries()) {
    const tab = $('settings' + name + 'Tab');
    tab.addEventListener('click', () => { if (!busy && tab.getAttribute('aria-selected') !== 'true') selectSettingsSection(name); });
    tab.addEventListener('keydown', event => {
      let next;
      if (event.key === 'ArrowRight') next = (index + 1) % 3;
      if (event.key === 'ArrowLeft') next = (index + 2) % 3;
      if (event.key === 'Home') next = 0;
      if (event.key === 'End') next = 2;
      if (next === undefined) return;
      event.preventDefault();
      if (!busy && next !== index) selectSettingsSection(settingsSections[next], true);
    });
  }
  $('settingsBtn').addEventListener('click', () => {
    $('settingsForm').reset();
    selectSettingsSection('Preferences');
    $('settingAutolock').value = data.settings.autoLockSec;
    $('settingClipboard').value = data.settings.clipboardSec;
    $('settingLockOnHide').checked = data.settings.lockOnHide !== false;
    $('deleteConfirm').value = '';
    $('deleteVaultBtn').disabled = true;
    error('settingsError');
    error('settingsOk');
    openModal($('settingsDialog'));
  });
  $('settingsCloseBtn').addEventListener('click', () => $('settingsDialog').close());
  $('settingsDialog').addEventListener('close', () => {
    for (const id of ['changeCurrent', 'changeNew', 'changeConfirm', 'deleteConfirm']) $(id).value = '';
    $('deleteVaultBtn').disabled = true;
  });
  $('settingsForm').addEventListener('submit', event => {
    event.preventDefault();
    if (!$('settingsDanger').hidden) return;
    task('settingsError', async () => {
      error('settingsError');
      error('settingsOk');
      const token = epoch;
      const next = structuredClone(data);
      if (!$('settingsPreferences').hidden) next.settings = { autoLockSec: Number($('settingAutolock').value), clipboardSec: Number($('settingClipboard').value), lockOnHide: $('settingLockOnHide').checked };
      let nextSession = session;
      let current = $('changeCurrent').value;
      let password = $('changeNew').value;
      let confirm = $('changeConfirm').value;
      const changingPassword = !$('settingsPassword').hidden;
      if (changingPassword) {
        if (!current || !password || !confirm) throw new Error('Fill all three password fields to change your master password.');
        if (password.length < 12) throw new Error('New master password must have at least 12 characters.');
        if (password !== confirm) throw new Error('New master passwords do not match.');
        try { await open(parseEnvelope(expectedRaw), current); }
        catch { throw new Error('Current master password is incorrect.'); }
        ensureCurrent(token);
        nextSession = await createSession(password);
        ensureCurrent(token);
      }
      current = password = confirm = null;
      await commit(next, nextSession);
      for (const id of ['changeCurrent', 'changeNew', 'changeConfirm']) $(id).value = '';
      error('settingsOk', changingPassword ? 'Password changed. Export a new backup; old backups still use the old password.' : 'Preferences saved.');
    });
  });
  $('deleteConfirm').addEventListener('input', () => { $('deleteVaultBtn').disabled = $('deleteConfirm').value !== 'DELETE'; });
  $('deleteVaultBtn').addEventListener('click', () => {
    if ($('deleteConfirm').value !== 'DELETE' || !data) return;
    $('settingsDialog').close();
    confirmAction('Delete the local vault?', 'All entries in this browser will be removed. Encrypted backups are not deleted.', () => task(null, async () => {
      const token = epoch;
      await navigator.locks.request('vault-storage-write', () => {
        ensureCurrent(token);
        if (readStorage() !== expectedRaw) { lock(); throw new Error('The vault changed in another tab. Unlock it before deleting.'); }
        localStorage.removeItem(STORAGE_KEY);
      });
      lock('Local vault deleted.');
    }));
  });
  $('confirmCancelBtn').addEventListener('click', () => { confirmFn = null; $('confirmDialog').close(); });
  $('confirmDialog').addEventListener('cancel', () => { confirmFn = null; });
  $('confirmOkBtn').addEventListener('click', () => {
    const fn = confirmFn;
    confirmFn = null;
    $('confirmDialog').close();
    fn?.();
  });
  for (const eventName of ['pointerdown', 'keydown']) document.addEventListener(eventName, () => {
    // Check expiry before accepting an interaction after browser sleep.
    if (data && Date.now() >= idleDeadline) lock('Vault auto-locked.');
    else if (data) resetIdle();
  }, { capture: true, passive: true });
  document.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && data) {
      event.preventDefault();
      $('searchInput').focus();
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      closeEntryDropdown();
      hideActionTooltip();
      // Locked or authenticating sessions must still invalidate pending work.
      if (!data || data.settings.lockOnHide !== false) lock(data ? 'Vault locked when the tab was hidden.' : '');
    } else if (data && Date.now() >= idleDeadline) {
      // Check before accepting input after a suspended/backgrounded tab resumes.
      lock('Vault auto-locked.');
    }
  });
  window.addEventListener('pagehide', () => lock());
  window.addEventListener('vault-server-session-ended', () => lock('Server session ended.'));
  window.addEventListener('storage', event => {
    if (event.key === STORAGE_KEY || event.key === null) lock('Saved vault changed in another tab. Unlock the latest version.');
  });
  setInterval(updateCountdown, 1000);
}

if (!window.isSecureContext || !globalThis.crypto?.subtle || !crypto.randomUUID || !navigator.locks) {
  skipIntro();
  $('main').textContent = 'Vault needs a recent browser and HTTPS. Enable Enforce HTTPS in GitHub Pages settings. For local testing use http://localhost.';
} else {
  wire();
  showLocked();
  startIntro(() => { $('dialControl').focus({ preventScroll: true }); });
}
