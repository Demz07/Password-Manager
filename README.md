# Vault

A browser-local password manager built for GitHub Pages. A draggable silver combination dial opens into a searchable credential drawer, framed like a physical safe. The local-only variant has no backend, accounts, analytics, remote fonts, or runtime dependencies. An optional single-owner production gateway adds server-verified two-factor access without uploading the vault.

**Important:** this is a custom, unaudited password manager. For critical credentials, prefer a mature, independently audited manager. No web app can make readable passwords invisible to DevTools **while unlocked**. Encryption protects saved data, not a device or browser that someone else controls.

## Included

- Create and unlock a vault with a master password of at least 12 characters.
- Add, edit, delete, search, sort, and favorite logins; optional URLs and notes.
- Generate random passwords, copy usernames/passwords, and temporarily reveal secrets.
- Flag short/easily patterned and reused passwords (a heuristic, not a breach check).
- Auto-lock after inactivity (2 minutes by default), on navigation, and by default when the tab is hidden. An encrypted preference can keep the current session unlocked across tab switches until inactivity expires.
- Export and restore **encrypted-only** JSON backups. Restores are validated and decrypted before replacing existing data.
- Change the master password with a new salt and key.
- Fail closed on damaged/unavailable storage; failed saves do not mutate the saved vault.
- Serialize writes between tabs using Web Locks and invalidate stale unlocked sessions.
- Responsive layout, visible keyboard focus, native modal dialogs, reduced-motion support, and locally hosted fonts.

## Production with server-verified 2FA

For the dedicated-domain/backend deployment, follow **[the production runbook](deploy/README.md)**. It includes a Node gateway, Caddy automatic HTTPS, server sign-in password + authenticator-app TOTP, single-use recovery codes, persistent throttling, secure short-lived cookies, CSRF defenses, HTTP security headers, private enrollment/rotation, durable SQLite, container isolation, and backup/restore procedures. Server secrets and databases are excluded from Git and static builds. No npm runtime dependencies are added.

**Boundary:** this is a single-owner access gateway, not cloud vault storage or multi-user authentication. The master password and entries stay in the browser. Server 2FA protects hosted access; it does **not** add a second encryption factor to a copied local vault or exported backup, protect an unlocked compromised device, or replace an independent audit. The server sign-in password must be different from the vault master password. TOTP can be phished. Production readiness requires the runbook's real-host TLS, image scanning/pinning, recovery and operational checks; those cannot be inferred from automated tests.

`npm run check` includes backend/security and real HTTPS browser integration tests (OpenSSL and Python 3 required in development/CI); CI tests Node 22/24, audits dependencies, and builds the production container. Deployments stay **manual-only**. Do not host the backend variant on Pages or serve static app files publicly beside the gateway.

## Deploy to GitHub Pages

1. Get these changes onto the repository's `main` branch (for example, by merging a pull request).
2. In the repository, open **Settings → Pages**.
3. Set **Source** to **GitHub Actions**.
4. Open **Actions → Deploy Vault to GitHub Pages**. Choose **Run workflow**, select `main`, and run it when you are ready. Deployment is manual-only; merging does not publish the site.
5. When deployment finishes, open the URL shown by the deployment job. For this repository, the default project URL is `https://demz07.github.io/Password-Manager/` unless you configure a custom domain.
6. Enable/verify **Enforce HTTPS** in Pages settings. Confirm the browser shows HTTPS before creating a real vault.

The deployment workflow runs tests and a dependency audit, then publishes **only the allowlisted `dist/` files**. There is no server to configure and no API key or password to put in GitHub secrets. All asset URLs are relative, so project subpaths and custom domains work.

**This workspace has deployment configuration, not an already-published site.** Publishing still requires pushing/merging the changes and configuring Pages as above. If GitHub's `github-pages` environment restricts deployment branches, allow the intended release branch in that environment.

### Origin isolation matters

GitHub project pages under the same `username.github.io` share an origin and local storage. Host this vault on a **dedicated origin/custom domain**, with no unrelated or untrusted applications on that origin, for stronger isolation. Different project paths are not security boundaries. Protect the GitHub account with 2FA and review changes to deployed code.

## How encryption works

The app uses the browser's Web Crypto API:

- PBKDF2-HMAC-SHA-256, **600,000 iterations**, with a random **16-byte salt**.
- **AES-256-GCM**, fresh random **12-byte IV** on every save, 128-bit authentication tag.
- The derived `CryptoKey` is non-exportable. After derivation, the app clears master-password fields and retains only the key while unlocked; there is no saved master password or separate verifier.
- All entry fields and settings are encrypted together before being written to `localStorage` under `vault.v1`.
- Backups contain the same encrypted envelope: version, salt, fixed algorithm parameters, IV, and ciphertext. Their size reveals approximate vault size.
- Locking closes dialogs, clears sensitive controls and rendered entries, cancels reveal timers, and releases key/plaintext references. **JavaScript cannot guarantee physical memory erasure.**

Inspecting saved local storage or a backup shows ciphertext, not readable logins. The page's JavaScript is public by design; security does not depend on obscuring the code. No production source maps are generated.

See [SECURITY.md](SECURITY.md) for the threat model and hosting limitations.

## Use and backups

1. Choose a long, unique, randomly chosen master passphrase. There is **no password reset**.
2. Add logins and use a different generated password for each site.
3. Choose **Export encrypted backup** regularly. Keep the file somewhere safe, outside this repository.
4. To restore, lock the vault, choose **Import an encrypted backup**, and enter that backup's master password. If a vault already exists, explicitly confirm replacement first. Cancel restore to return to the current vault.

Data exists **only in this browser profile on this origin**. It is not stored in GitHub and is not synchronized. Clearing site data, a private-browsing session ending, a changed domain, or losing the device can lose it. Keep tested backups. Old backups remain protected by their old master password after you change it.

Copying uses the Clipboard API and attempts to clear the clipboard after the configured delay or on lock. Browsers may deny clearing; clipboard history and other applications may retain copies. The timer can also overwrite something copied later. Clear sensitive clipboard contents manually when needed.

## Local development

Use Node.js 22+ and a current Chrome, Edge, Firefox, or Safari. Web Crypto, Web Locks, secure context, local storage, and native `dialog` support are required. Browser automation here runs against Chromium; other engines still need manual compatibility testing.

```sh
npm ci
npm run dev
```

Open `http://localhost:3000`. The preview binds to `0.0.0.0:3000` and accepts preview hosts. Secure APIs work on localhost or HTTPS; a plain HTTP LAN address may not work. Do not open `index.html` directly as a `file:` URL.

```sh
npm run check       # syntax + crypto/schema/generator unit tests
npm run test:e2e    # real Chromium workflows, failure paths, mobile layout and axe checks
npm audit          # development dependencies; no third-party JS ships to the browser
npm run build      # allowlisted static output in dist/
```

The test-only Chromium package targets Linux. On another OS, set `CHROME_PATH` to an installed Chrome/Chromium executable when running the browser tests. Tests use **synthetic credentials only**, and traces/videos are disabled. Do not run diagnostics or take screenshots with real unlocked secrets.

With the dev server running:

```sh
node scripts/audit.js
```

This runs a live Lighthouse Best Practices audit and writes its local report under ignored `.arena/review/`. Lighthouse is a quality check, **not proof of security**. Deployment headers must be checked on the actual published URL, not inferred from the development server.

## Project files

- `index.html`, `styles.css`: interface and enforced meta CSP.
- `crypto.js`: encryption, schema validation, secure random generation.
- `app.js`: vault lifecycle, transactional saves, and text-only rendering.
- `assets/fonts/`: self-hosted Fraunces and DM Sans, with their OFL licenses.
- `.github/workflows/`: pinned GitHub Actions checks and Pages deployment.
- `tests/`: crypto unit tests and Playwright/axe browser tests.
- `DESIGN.md`: visual plan and design review.

### Interaction refinements

Frequent entry actions stay visible; **More** contains less-used actions and supports Escape to return focus. Touch targets are at least 44px. Encryption operations show immediate loading feedback without artificial delays. Pointer-opened dialogs have a short entrance transition, while keyboard interactions, reduced-motion mode, and security cleanup remain immediate. The supplied UX/animation guidance and the intentionally omitted decorative effects are documented in `DESIGN.md`.

### Silver safe theme

The current interface uses black/gunmetal panels, machined-silver controls, and a cool blue status light, based on the supplied physical dial reference. Drag the dial or use its arrow/Home/End/Page keys; it is explicitly visual-only and never substitutes for authentication. Typing turns it through independently randomized clockwise/counterclockwise steps, ranging from small nudges to full spins that do not encode password contents.

A user-gated title cover and a coordinated page transition run with motion enabled. After successful pointer-triggered authentication, only the cleared safe-door panel gently zooms in and fades while the password-manager page zooms in behind it. There is no separate unlock-door overlay. Keyboard-triggered unlocks skip the transition. The outgoing page is inert, hidden from assistive technology, and does not intercept pointers. The animation never delays decryption or blocks the manager controls. Locking cancels it immediately. Reduced motion skips both effects, including when the preference changes at runtime. Full privacy details remain available from **Privacy & security**.

### Startup cover and knob interaction

On each page load, a single silver Vault dial mark (matching the header) gently fades and settles into place once. A subtle ambient light drifts behind it on hover-capable desktops, with a soft glow following your cursor. The logo itself does not wobble, tilt or repel. The cover never enters automatically: tap/click to open, or use Enter/Space. Swipes, wheel gestures and Arrow Up do not open it. No progress line or readiness/security labels are displayed. Local font readiness is bounded; the underlying interface remains inert until entry completes. Reduced motion disables the entrance and background movement; touch gets a static background. Keyboard entry reveals immediately.

Tap the knob (or focus it and press Enter/Space) to focus the current master-password field. Dragging and slider arrow-key controls still work separately. As you type, visual randomness drives a smoothly retargeted bidirectional dial rotation; reduced motion disables interpolation. No password characters are encoded in the artwork. Locking clears the field and cancels the decorative transition immediately. The cover, dial, and animations are presentation, **not authentication or additional security**.


### Authentication details and security panel

Master-password fields use floating labels and accessible eye-icon reveal controls. The strength indicator eases as you type; it is guidance, not a guarantee of password security. Creating a vault shows working feedback and a brief checkmark confirmation only after encrypted storage succeeds, without delaying entry. Locking cancels the decorative feedback immediately.

The header shows lock/unlock and privacy shield icons at desktop and mobile sizes. Privacy & security opens an animated information-card dialog with the full encryption, memory, backup and audit limitations. Focus begins at the heading; Escape closes it and returns focus. Reduced motion disables decorative animations, and keyboard actions remain immediate.

On desktop, Privacy & security uses expanding numbered cards adapted from dovatgabriel’s MIT-licensed Uiverse element (credit retained in source): hover or select a card to expand its explanation. On smaller screens it presents one topic per carousel card. Use the arrows, position dots, keyboard Left/Right/Home/End, or mobile horizontal swipes; there is no autoplay. All seven original explanations remain available, and reopening starts at the first card. The title logo stays still after its simple entrance; only the background glow responds to hover. Password eye controls are borderless with their keyboard focus ring preserved.

The header's lock-status badge is the lock/unlock shortcut (there is no separate Lock vault button): **Locked** focuses the master-password field, while **Unlocked** locks immediately. It does not bypass password authentication.

The safe is centered in the available page space, with a compact two-column tablet layout and a smaller stacked phone layout. Small/short screens scroll without clipping controls; touch targets remain at least 44px. The taller safe-door panel only zooms in uniformly and fades during unlock, while the manager zooms in. There is no door rotation or perspective; its layout dimensions stay fixed during the exit. Rotating or resizing the screen cancels temporary animation positioning cleanly.

## Import one password or a list

Unlock/create the vault, then choose **Import passwords** in the sidebar. Paste data or choose a local file (maximum **2 MiB**):

- **CSV:** headers `site,username,password,url,notes`. Only `site` and `password` are required. Browser export aliases `name`/`title`, `note`, and common `login_*` fields are supported. Quote fields containing commas, quotes or newlines.
- **JSON:** one object or an array of objects, e.g. `{"site":"Example","username":"me","password":"your-password"}`. `url` and `notes` are optional.
- **Password list:** one password per line, including just one password. Temporary site names are assigned; edit them after import. Password spaces are preserved.

Choose **Preview import**, review the masked list/count, then **Import & encrypt**. Existing entries are never replaced. Exact duplicates (same site, username, password, URL and notes) are skipped by default. The whole input must validate, the vault must stay within 2,000 entries and its encrypted size limit, and saving is transactional: a rejected import or failed write does not partially add entries. Changing the source/format requires another preview.

**CSV/JSON/text exports are plaintext.** Pasted data is visible in the import field while the dialog is open. The preview masks passwords, but unlocked/typed data remains inspectable. No import is uploaded or written to storage unencrypted. Closing or locking clears staging references/fields, but JavaScript cannot guarantee memory erasure; delete the original export yourself when finished. **Restore encrypted backup** remains separate and uses the existing encrypted-backup workflow.

Pointer-opened modals share a restrained entrance and brief close transition on browsers with discrete-transition support. Older browsers close immediately. Keyboard/reduced-motion actions and security-triggered closes stay immediate; locking never retains a private screenshot for animation.

Authentication fields reserve a separate area for the eye button so browser autofill decorations do not overlap it. Autofilled fields retain dark-theme contrast and floating labels. If you choose to save the master password in your browser's password manager, that separate browser feature manages the saved copy; this app neither stores nor deletes that browser-managed credential.

### Organized settings and guided entry

**Vault settings** has separate Preferences, Password, and Danger zone tabs instead of one long form. Arrow keys/Home/End navigate the tabs. Changing sections clears unfinished master-password fields and deletion confirmation. The compact layout removes scrollbar chrome while retaining scrolling if zoom, a keyboard, or a very small window needs it.

**Add entry** and **Edit entry** guide you through Account → Password → Details. Continue validates the current step; Back keeps your draft. Nothing is saved until **Save entry** on the last step. Cancel/Escape or locking discards the draft. Passwords are masked again when you leave the Password step.

The **Privacy & security → Private by design** dialog also hides scrollbar chrome, including inside expanded desktop cards. All seven explanations remain available. Scrolling still works when a small window or larger text needs extra room; nothing is truncated to hide a scrollbar.


### Tab switching and a stationary header

In **Vault settings → Preferences**, **Lock when switching tabs** is on by default. Turn it off and save to keep the current unlocked session when using another tab/app. This retains the decrypted vault and key in memory while away; use it only on a trusted device. It does **not** save the master password, automatically unlock a locked vault, or restore a session after reload. Inactivity, manual locking, navigation/pagehide, and cross-tab storage changes still lock. Expiry is checked when a tab returns and before pending writes commit, even if background timers were suspended. Older vaults/backups without the preference retain the secure default.

While unlocked, the header stays at the top and only the vault's main region scrolls. The footer stays outside that scroll region, the header height can adapt without overlap, and the locked safe retains its existing responsive page layout.

### Entry views and icon actions

Use the **Card view / List view** icons beside the entry count to choose spacious cards or compact rows. The choice lasts for this page session and does not write to the vault. Search/filter/sort still apply; switching views masks any revealed passwords again. List view omits the updated-date line for density; cards and the editor retain the full entry information.

Entry actions are icon-only: copy password, show/hide password, edit, and the **More actions** ellipsis. More opens a floating icon dropdown containing copy username, open website (when available), favorite, and delete. It stays within the viewport without expanding the entry, closes on outside click/Escape or action selection, and returns keyboard focus to its trigger after selection. Arrow keys/Home/End navigate the open dropdown; Tab can leave it. All retain 44px targets and screen-reader names. Tooltips appear on hover or keyboard focus, can be hovered, and dismiss with Escape. Touch actions do not require a hover step. Reveal icon/labels track the current mask state; delete still requires confirmation.

On phones, the unlocked interface uses a single-row header, a compact vault-control toolbar, tighter entry spacing, and a smaller footer so entries appear sooner. Generator, import, export and settings use labelled icon buttons with tooltips; desktop/tablet controls keep their text labels. Touch targets remain at least 44px and inputs keep 16px text. Very narrow phones wrap the primary Add entry action onto its own row rather than shrinking controls.

On phones, **Privacy & security** uses a compact topic selector in place of wrapping dots. Previous/Next, the topic selector, and **Got it** stay visible; only the card area scrolls when the text needs more space. A “Scroll to read more” hint appears when needed without showing scrollbar chrome. All seven explanations remain intact, with touch swipes, keyboard navigation, and a focusable reading area. Desktop expanding cards/dots are unchanged.
