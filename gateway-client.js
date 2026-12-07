// Served/injected only by the authenticated production gateway. No credentials
// or session identifiers are accessible to this module (HttpOnly cookies).
let ending = false;
let deadline = 0;
let timer;
let pending = null;
function expire() {
  if (ending) return;
  ending = true;
  clearTimeout(timer);
  window.dispatchEvent(new Event('vault-server-session-ended'));
  // Do not destroy storage; local encrypted vaults/backups remain recoverable.
  location.replace('/login');
}
async function check() {
  if (ending || pending) return pending;
  pending = (async () => {
    try {
      const response = await fetch('/auth/session', { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(5000) });
      if (!response.ok) throw new Error('Session unavailable');
      const result = await response.json();
      if (!result.authenticated || !Number.isSafeInteger(result.expires) || result.expires <= Date.now()) throw new Error('Session expired');
      deadline = Math.min(result.expires, Date.now() + 15 * 60_000);
      clearTimeout(timer);
      timer = setTimeout(expire, Math.max(0, deadline - Date.now()));
    } catch { expire(); }
    finally { pending = null; }
  })();
  return pending;
}
const signOut = document.createElement('button');
signOut.type = 'button'; signOut.className = 'btn btn-ghost gateway-signout'; signOut.textContent = 'Sign out';
signOut.title = 'Lock this vault and revoke all server sessions';
signOut.addEventListener('click', async () => {
  window.dispatchEvent(new Event('vault-server-session-ended'));
  signOut.disabled = true;
  try {
    const response = await fetch('/auth/logout', { method: 'POST', credentials: 'same-origin', headers: { 'X-Vault-Request': '1' }, signal: AbortSignal.timeout(5000) });
    if (!response.ok && response.status !== 401) throw new Error('Sign-out failed');
    expire();
  } catch {
    signOut.disabled = false;
    signOut.textContent = 'Retry sign-out';
    signOut.title = 'Vault locked. Server revocation failed; retry or close the browser. Session expires within 15 minutes.';
  }
});
document.body.dataset.gateway = 'true';
document.querySelector('.site-foot')?.append(signOut);
window.addEventListener('focus', () => { if (deadline && Date.now() >= deadline) expire(); else check(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
window.addEventListener('pageshow', event => { if (event.persisted) { window.dispatchEvent(new Event('vault-server-session-ended')); check(); } });
setInterval(check, 30_000);
check();
// Keep the privacy explanation accurate for the backend deployment only.
const privacy = document.querySelectorAll('.security-card-content');
if (privacy[3]) {
  privacy[3].querySelector('h3').textContent = 'Local vault, server-protected access';
  privacy[3].querySelector('p').textContent = 'This deployment checks a separate server sign-in password and authenticator or recovery code before serving the app. The browser checks that server session every 30 seconds. Vault entries and the vault master password stay in this browser; the server stores only authentication records, not vault backups. TOTP does not add encryption to exported backups or prevent phishing, compromised page code, extensions or malware.';
  // Navigation labels were generated from the static text by app.js.
  const label = 'Local vault, server-protected access';
  document.querySelector('#securityTopic option[value="3"]')?.replaceChildren(document.createTextNode(`4 / 7 · ${label}`));
  document.querySelectorAll('.security-dot')[3]?.setAttribute('aria-label', `Card 4: ${label}`);
  document.querySelectorAll('.security-card-trigger')[3]?.setAttribute('aria-label', `04: ${label}`);
}
