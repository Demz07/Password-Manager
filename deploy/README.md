# Dedicated-origin production deployment (single owner)

This is a **server authentication gateway**, not an online vault service. Use the supplied Node gateway + Caddy together on a dedicated Linux host with Docker Engine / Compose v2. Only Caddy publishes ports. No registration, email delivery, remote vault storage, synchronization, password reset, or multi-user isolation is implemented. Do not deploy this gateway on shared/public-user hosting or call it independently audited.

## What 2FA protects (and what it does not)

1. Server sign-in requires a separate **20+ character sign-in password** and **6-digit TOTP** (SHA1, 30 seconds, ±1 step) or one single-use 128-bit recovery code. Passwords use scrypt N=131072/r=8/p=1; TOTP secrets are AES-256-GCM encrypted under a server key held outside the database. Login attempts share a persistent budget of five per 15 minutes (single-owner deployment). One password hash runs at a time; parallel requests return 429. Successful authentication resets the budget.
2. Server sessions use random 256-bit tokens, stored only as SHA-256 hashes in SQLite, `__Host-` HttpOnly/Secure/SameSite=Strict cookies and a **15-minute absolute lifetime**, not sliding renewal. Login has a cookie-bound HMAC CSRF token, a ten-minute form lifetime, and exact-Origin checks. Logout requires an exact Origin and same-origin custom header, and revokes **all** server sessions. Expired/revoked sessions cannot fetch application assets. No CORS grants, no trusted forwarded IPs, no logging of auth requests.
3. After server sign-in, the **separate vault master password** decrypts the existing browser-local vault. It never goes to the server. Server 2FA does **not** change backup encryption: a copied encrypted backup or local storage is still protected by the master password alone. Someone can run the public local-only app against their own copy of that ciphertext. This is not MFA-protected offline encryption.
4. A loaded browser app polls session status every 30 seconds and locks/redirects on expiry, check failure, sign-out, or a detected revocation. Local expiry has a timer; focus/visibility/BFCache returns recheck. Detection can be delayed by suspended browsers, offline devices and timer throttling. Remote revocation cannot erase previously loaded code, plaintext or a compromised device. Existing local inactivity/manual/navigation locking remains in effect.
5. TOTP can be phished. Keep the authenticator on a different trusted device; prefer phishing-resistant managed identity/WebAuthn for higher-assurance enterprise deployments. Host compromise can bypass server authentication and deliver malicious JavaScript. GitHub/host account MFA, reviewed updates and a trusted dedicated origin remain essential.

## Before first deployment

- Get a **dedicated hostname** (e.g. `vault.example.com`), pointed directly at your host's public IPv4/IPv6. Nothing else may share this origin. Do not put the vault under another app's path. Do not expose the Node port; no direct proxy/CDN path may bypass Caddy. A hostname with a custom external port needs matching origin/proxy configuration beyond this recipe.
- Back up/export your existing browser vault **before changing origins**. Local storage does not migrate between Pages, domains or browser profiles. Test restore with synthetic data before migrating real credentials. The server does not perform migration or hold a copy.
- Secure the host (supported OS, timely patches, SSH keys, firewall with only 80/443 plus restricted operator access, disk encryption/backups, time synchronization). NTP is required for TOTP. Keep Docker and Node patched.
- Protect the source repository, GitHub account, domain/DNS and hosting account with MFA. Configure branch protections/review, restrict who can publish, use protected production approvals. A repository file cannot enforce those account settings.
- This sandbox cannot build Docker images or validate public DNS/TLS. CI builds the container on GitHub. Dockerfile/Compose pin Node/Caddy manifest **digests**, obtained from Docker Official Images metadata ([Node](https://github.com/docker-library/repo-info/blob/master/repos/node/remote/24-bookworm-slim.md), [Caddy](https://github.com/docker-library/repo-info/blob/master/repos/caddy/remote/2-alpine.md)) on 2026-12-06. CI must verify these by pulling/building. Before release, scan the actual images, review outstanding findings, and retain the last known-good images. Digest pins do **not** automatically receive security patches: update and re-review them regularly. Review Dependabot changes; do not blindly merge security-sensitive updates.

## Provision privately

Run on the production host in the reviewed repository checkout. **Never send the generated key, passwords, enrollment secret, codes or DB through chat, Git, CI logs, support tickets or command arguments.** Provisioning is deliberately terminal-only, with no public first-user setup route.

```sh
cp deploy/.env.example deploy/.env
# Edit deploy/.env: set VAULT_DOMAIN to your dedicated hostname.
# Run once; never regenerate/overwrite an existing server key.
install -d -m 700 deploy/secrets deploy/data
(umask 077; openssl rand -hex 32 > deploy/secrets/server-key)
# The runtime uses uid 1000. Ensure only that runtime/operator can read these.
sudo chown 1000:1000 deploy/data deploy/secrets/server-key
chmod 700 deploy/data
chmod 400 deploy/secrets/server-key

docker compose --env-file deploy/.env -f deploy/compose.yml build --pull
# -it interactive Compose run: enrollment and hidden password prompts.
docker compose --env-file deploy/.env -f deploy/compose.yml run --rm --no-deps vault node server/setup.js
```

The setup command asks for a new **server sign-in** password twice, shows a manual authenticator setup key, requires a valid code **before committing enrollment**, then displays ten recovery codes once. Store these codes offline, separate from the sign-in password, server key, and encrypted vault backups. Do not retain a terminal recording. Setup refuses to overwrite an enrolled owner unless explicitly invoked with `--reset-owner`. Wait for the next TOTP time step before signing in (enrollment consumes the confirming code).

```sh
docker compose --env-file deploy/.env -f deploy/compose.yml up -d
```

Caddy obtains/renews TLS certificates and redirects HTTP to HTTPS. Persistent Caddy volumes hold certificates; the Node service has read-only code, drops all capabilities, runs as uid1000, has bounded resources/logs, and writes only the bind-mounted auth data. The Node container is on an internal network; **do not add a `ports:` mapping for it**. Only one gateway instance is supported. SQLite is local durable disk, not a network filesystem or ephemeral/serverless volume. Node 24 LTS is the production target (`node:sqlite` may still emit an experimental warning on Node 22); CI exercises Node 22/24.

No production deployment is performed automatically. The Pages manual workflow still builds the **local-only** variant without server login; deploying that to Pages does not enable backend 2FA. The backend variant must run behind this gateway. Never publish a reverse-proxy static-file fallback that serves `dist/` directly.

## Release acceptance checklist (required on the actual host)

- Run `npm ci`, `npm run check`, `npm run test:e2e`, `npm audit --audit-level=moderate`, `npm run build`. Review CI, dependencies, container scan and image digests. The HTTPS integration test uses synthetic credentials and a temporary self-signed certificate; it does not prove public TLS works.
- Verify `docker compose ... ps`: both services healthy/running, HTTPS certificate valid for the intended hostname, no alternate public origin or Node port. `curl -I https://YOUR-HOST/` must redirect unauthenticated users to `/login`, never serve the app. `/app.js` and `/crypto.js` must also require authentication. An HTTP request must redirect to HTTPS.
- Inspect real HTTPS headers on `/login` and after authentication: HSTS (`max-age=31536000`, no preload/subdomains), CSP with `frame-ancestors 'none'`, DENY framing, nosniff, no-store, restrictive Permissions-Policy and same-origin COOP/CORP. The login page uses `Referrer-Policy: same-origin` so native form POSTs retain a checkable Origin; app pages use `no-referrer`. Do not loosen the Origin check to accept `null`.
- In DevTools, inspect secure cookies (not their values), test correct/incorrect password and TOTP, reuse rejection, one recovery code, logout, session expiration/revocation, local auto-lock, and denied cross-site form submissions. Mobile keyboard/touch and actual authenticator app compatibility still require human testing. Five failed attempts trigger the persistent global delay; verify in staging, not by locking yourself out during an emergency.
- Export a synthetic browser vault and restore it in a clean profile **on the new hostname**. Check that neither a request body nor the server DB contains the vault master password or entries. Once confirmed, migrate your real encrypted backup manually.
- Test auth DB/key recovery and browser backup restore separately. Check disk space, volume permissions, database writability, host time, TLS renewal, container restart behavior and external monitoring. `/healthz` is a minimal DB liveness check, not a complete security or disk-capacity test. Avoid storing cookies, forms, URLs with credentials or backups in monitoring/logs.

**Do not call the deployment production-validated until these checks are complete. Independent review/penetration testing is strongly recommended; use an audited manager for critical accounts.**

## Backups, recovery, maintenance and rollback

The browser vault and server authentication records are **two separate backup responsibilities**:

- **Browser:** export encrypted backups regularly, store them off-device, and periodically restore in a separate test profile. Neither a server snapshot nor a server recovery code recovers a lost vault master password. There is no master-password reset.
- **Server:** make a consistent auth DB snapshot, e.g. `docker compose --env-file deploy/.env -f deploy/compose.yml exec vault node server/backup.js /data/auth-backup-UNIQUE.sqlite`. The destination must be new and end in `.sqlite`. It uses SQLite `VACUUM INTO`, strips all sessions from the snapshot, sets private permissions, and refuses to overwrite a snapshot. Encrypt/copy it off-host through a private operator channel, then remove the local snapshot. Back up `deploy/secrets/server-key` **separately**, encrypted/off-host, and retain the reviewed deployment configuration/image digests. Do not copy a live SQLite DB with `cp`.
- **Restore server:** stop the gateway; restore the auth snapshot to `/data/auth.sqlite` and matching server key with uid1000/private permissions. A DB without its original key cannot decrypt TOTP secrets. Old DB snapshots may resurrect already-used recovery-code hashes: **rotate/re-enroll owner credentials before reopening public access after any restore**. This revokes all sessions and replaces the recovery codes/TOTP secret. Recovered server access does not unlock or restore browser data.
- **Lost authenticator:** use an unused recovery code *plus* the server sign-in password, then arrange enrollment rotation. There is no web-based MFA disable/reset endpoint. If recovery codes or server password are lost, the trusted operator can stop the gateway and run `docker compose ... run --rm --no-deps vault node server/setup.js --reset-owner` through private console access, then restart. This is an administrative authentication reset, **not vault decryption**. The operator controlling server code already has authority to replace its access policy.
- **Rotate:** stop the gateway, make a private snapshot, run the same explicit owner-reset command, and restart. Reset replaces password/TOTP/recovery codes and deletes all sessions. To replace a compromised server key, replace the secret file while the service is stopped, then re-enroll before restart (old DB snapshots require the old key). Keep a recovery plan and do not lose the original key for retained snapshots.
- **Updates:** manually review/merge changes, run gates, take backups, build/pull/scan/pin new images, then `docker compose ... up -d --build`. Verify health and login immediately. For rollback, restore the retained previously reviewed **image**, keeping the DB/key consistent with its schema. No automated schema migrations or rolling/multi-instance deployments are supplied. Never roll back to vulnerable code just for availability; investigate first.
- **Throttling/availability:** the global five-failure budget deliberately resists distributed guessing but a remote attacker can temporarily deny sign-in. Keep private operator access, host-level DDoS protection and monitoring; the app cannot solve volumetric DoS. Do not put IP bans behind unvalidated `X-Forwarded-For`. Successful logins reset the counter; restarting does not bypass it.

The auth server has **zero npm runtime dependencies**, not zero attack surface. Base images/OS, TLS termination, the Node runtime, DNS and operational controls still need patching and review. No independent security audit or reliability SLA is claimed.
