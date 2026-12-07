# Security model and limitations

## Status

This application has not received an independent security audit. Its encryption uses standard Web Crypto primitives, but correct cryptography does not establish the security of the entire application, browser, host, or supply chain. For high-value credentials, use a mature, independently audited password manager.

## Protected at rest

The vault encrypts all entry content and settings with AES-256-GCM and a PBKDF2-HMAC-SHA-256-derived key (600,000 iterations). Keys are non-exportable `CryptoKey` objects. A new salt is used at creation/rekey, and a fresh random IV is used on each save. Plaintext byte buffers used for encryption/decryption are cleared after use. Password strings and parsed JavaScript objects cannot be reliably zeroed because of garbage collection and string copies.

Only the version, fixed algorithm identifiers, salt, IV, and ciphertext are saved. No secret is embedded in the page source, query string, local-storage metadata, or logs. Local storage is not a secret location; it holds encrypted data that an attacker can copy and attack offline. A weak master password remains vulnerable to guessing. UI delays do not stop offline attacks and can be bypassed in DevTools.

## Not protected

- **Unlocked DevTools/memory:** secrets must be available to the app to display/copy/edit. DevTools can inspect them while unlocked. Password-type inputs are masking only.
- **Compromised browser/device:** extensions, malware, keyloggers, clipboard history, screen capture, and OS compromise are outside this app's protection.
- **Compromised hosting/source:** altered JavaScript can capture a master password on the next unlock. CSP is defense in depth, not a defense against a trusted script being replaced. Protect GitHub, workflows, dependencies, and release reviews.
- **Shared origin:** other apps on the same origin can read/change local storage and may interfere with the vault. GitHub Pages project subpaths on a shared `username.github.io` origin are not isolated. Prefer a dedicated custom domain/origin used only for this app.
- **Loss/rollback:** local storage can be deleted, replaced, or rolled back. There is no server-backed integrity history, multi-device sync, account recovery, or independent freshness guarantee. Authenticated encryption detects tampering, not replacement by an older valid backup.
- **Backups:** exported files are encrypted but vulnerable to offline password guessing. Old files continue to use the old password after rekey. Never commit real backups or secrets to Git.
- **Memory erasure:** locking releases references and removes UI content, but does not promise forensic erasure, immediate garbage collection, or removal of browser crash dumps.

## Application safeguards

- Only Web Crypto encryption/randomness; no custom cipher implementation and no third-party runtime JavaScript.
- Password generation uses rejection sampling, not biased modulo selection.
- Imported envelope schema, algorithm names, exact KDF cost, base64, sizes, decrypted schema, duplicate IDs, and URLs are validated. Backups over 4 MB, decrypted vaults over about 2 MB, and more than 2,000 entries are rejected.
- Failed decrypt/validation never replaces existing data. Invalid saved data blocks creation rather than being silently overwritten. The recovery-download option preserves the exact stored file.
- Saves work on copies and only update the unlocked state after successful ciphertext persistence. Quota/storage failures are visible. A lock-generation token invalidates pending crypto work on lock.
- Web Locks serialize cooperating browser-tab writes, ciphertext comparisons reject stale state, and storage events lock other sessions. This does not prevent deliberate interference by malicious same-origin code.
- Text is rendered through `textContent`/DOM creation, not HTML injection sinks. URL opening allows only HTTP(S), without embedded credentials, and uses `noopener,noreferrer`.
- Auto-lock defaults to 2 minutes (30 seconds to 10 minutes configurable). Hiding the tab locks by default. An encrypted `lockOnHide` boolean (default true, including for legacy vaults/backups) can explicitly disable this one trigger: the decrypted vault/key and current drafts then remain in memory while another tab/app is active. This is a privacy/security tradeoff, not automatic unlocking; no master password or persistent unlock key is stored. Manual locking, navigation/pagehide, inactivity, and storage invalidation remain unconditional. Browser suspension can delay timers; expiry is also checked on visibility return, before accepting interactions, and before pending writes commit. Reloads always require the master password.
- Revealed entry passwords re-hide after 10 seconds. Sensitive editor, settings, and generator controls clear when dialogs close or the vault locks.
- Clipboard writes fail visibly; clearing is best effort and can be blocked. No clipboard-read permission is requested.

## Content security policy and hosting

The page enforces this **meta** CSP before any subresource:

```
default-src 'self';
script-src 'self';
style-src 'self';
font-src 'self';
img-src 'self' data:;
connect-src 'none';
object-src 'none';
base-uri 'none';
form-action 'none';
require-trusted-types-for 'script';
trusted-types 'none';
```

Trusted Types is enforced where supported (currently Chromium-family browsers); other browsers still receive the remaining policy. There are no inline scripts, remote fonts, eval, remote scripts, analytics, or background API requests. Links explicitly opened by the user are not background requests and are not blocked by `connect-src`. Same-origin static assets are trusted; if those files are compromised, the app is compromised.

GitHub Pages does **not** support arbitrary response-header configuration from a repository. In particular:

- `frame-ancestors` cannot be enforced from a meta CSP. It was deliberately not placed there as a misleading control.
- `X-Frame-Options`, `Permissions-Policy`, HSTS, and `X-Content-Type-Options` require host/CDN support. A meta `Permissions-Policy` is not a substitute.
- The development server sends `X-Content-Type-Options` and `Referrer-Policy`; this does not prove Pages sends them.
- The page uses a supported `referrer` meta policy, but cannot configure all response headers.

For full header control, put the site on a dedicated origin behind a hosting layer that can send a CSP response header including `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and a restrictive `Permissions-Policy`. Only add HSTS after confirming HTTPS coverage for every affected host/subdomain. Use report-only CSP rollout where your host supports it before tightening a deployed policy.

After deploying, inspect the real HTTPS response, for example:

```sh
curl -I https://YOUR-DEDICATED-DOMAIN/
```

Enable Pages **Enforce HTTPS**, check for mixed content and browser console errors, and verify any CDN header rules in the actual response. No public-deployment headers have been verified by this local build.

## Local verification

See `README.md` for reproducible commands. The initial implementation passed crypto/schema/generator unit tests and Chromium browser workflows, including wrong-password handling, tampered backups, storage failure, corrupted-storage recovery, master-password change, lock cleanup, pending-crypto cancellation, inactivity locking, cross-tab invalidation, and mobile accessibility checks. A local live Lighthouse Best Practices audit scored 100; that is not an independent security assessment. `npm audit` reported no known vulnerabilities at implementation time (2026-12-06); this is time-dependent and not proof of absence of vulnerabilities.

Do not attach real backups, master passwords, unlocked screenshots, or traces when reporting problems. Report sensitive vulnerabilities privately to the repository maintainer; no dedicated disclosure endpoint is currently configured.

## Startup presentation

The startup tap-to-open title cover is not an authentication control. Bypassing it provides no encryption key and cannot unlock saved data. It blocks accidental interaction with concealed controls using `inert` and `aria-hidden` until presentation entry completes. All security guarantees still depend on the same master-password-derived key. Startup readiness refers to loading the interface and local fonts, not a security scan. The decorative dial uses randomized steps unrelated to password contents or length. Someone watching typing can still estimate password length; visual randomness is not a security control. Its typing motion is cancelled synchronously when the vault locks. No secrets are captured into transition screenshots or clones.

## Plaintext password-list imports

Import passwords is available only inside an unlocked vault and is distinct from encrypted-backup restore. CSV, JSON single-object/array, and newline password lists are parsed locally with a 2 MiB UTF-8 input bound, at most 2,000 entries, bounded fields/CSV columns, HTTP(S)-only validated URLs and fresh local IDs. All entries validate before preview; preview uses text nodes and fixed masking, never HTML or password excerpts in errors. The original pasted text is visible in its textarea and inspectable while staged, as are all secrets in an unlocked browser. Exact duplicate skipping is optional; imports append, never overwrite existing entries.

Saving uses the existing encryption/epoch/Web Locks/transactional persistence path. Invalid inputs, capacity errors and failed writes cannot partially update the stored vault. Pending file reads use session and source-version checks so close/lock/source changes cannot repopulate cleared input. Locking clears pending entries and input immediately and cancels animated modal closes. Staging is not logged, cached or persisted; JS erasure is still not guaranteed. Source exports on disk and clipboard contents are outside the app's control and must be removed by the user. Importing never deletes the original file.


## Optional dedicated-host authentication gateway

The original static threat model above still applies to the browser-local vault and offline backups. The optional backend in `server/` protects **serving the hosted application**, not offline decryption. See [deploy/README.md](deploy/README.md) for the single-owner design, enrollment, hosting requirements, detailed security boundaries and mandatory release checks.

The gateway stores a scrypt sign-in-password hash, AES-GCM-encrypted TOTP enrollment secret (separate server key), last accepted TOTP counter, hashes of random recovery codes and session tokens, and persistent bounded attempt counters. It never receives the vault master password or entries. Successful login requires both password and TOTP/recovery, not an unenforced client prompt. TOTP replay/recovery consumption/session creation are transactional. Enrollment/reset requires trusted operator terminal access; no public setup/reset endpoint exists. Sessions expire absolutely after 15 minutes and require HTTPS-only HttpOnly Strict `__Host-` cookies. Exact host/Origin, HMAC-bound login CSRF tokens, explicit logout headers, no CORS grants, strict allowlisted asset serving, response security headers, private SQLite, body/time/resource limits and persistent global throttling form additional defense layers. Login's same-origin referrer policy retains a native POST Origin without leaking referrers to other origins; app pages use no-referrer.

A TOTP/recovery prompt does **not** turn master-password-only encrypted backups into cryptographic MFA. An attacker with ciphertext can still guess master passwords offline; a long, unique passphrase remains essential. Server compromise or malicious deployed JavaScript can capture browser secrets after unlocking. TOTP is phishable. Session revocation does not erase data already delivered to a browser; client polling/timers/lock-on-resume provide best-effort cleanup, not remote wipe. Suspended tabs may detect revocation later. The global sign-in budget is intentionally denial-of-service-prone to bound distributed guesses for a single owner. No HA/multi-instance, multi-tenant isolation, vault synchronization, public registration, email recovery or independently audited assurance is supplied.

Never commit server keys, DBs, recovery codes, enrollment secrets or real encrypted backups. Server-key loss requires re-enrollment (and makes retained encrypted TOTP secrets unreadable); server-key compromise requires rotation. Auth snapshots are not browser-vault backups. Restoring auth snapshots can resurrect recovery-code hashes: reset enrollment before reopening access. Use protected GitHub/host/DNS accounts, a dedicated HTTPS origin, reviewed immutable images, OS/runtime updates, external availability/certificate/disk monitoring and tested off-host backups. Check real public headers and all runbook gates before treating this as deployed. Container/TLS configuration is not validated merely because local unit/browser tests pass. CI builds the container; production DNS/TLS/host testing and independent security review are still required.
