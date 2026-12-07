# Vault design direction

## Plan and review

A local password vault should feel like opening a personal lockbox, not signing in to a cloud dashboard. The combination dial is the one expressive element; the rest serves reading, finding, and safely copying credentials.

- Palette: deep green ink `#101A17`, drawer `#182420`, bone `#EDE6D6`, sage `#8FA396`, brass `#C8A24A`, warning `#C96A52`.
- Type: locally hosted Fraunces for the lockbox identity and headings; locally hosted DM Sans for instructions and controls. System monospace only for generated secrets.
- Layout: left-aligned forms and ledger; centered dial illustration. A two-column lock screen becomes a single column on phones. The unlocked workspace has a compact tools drawer beside a continuous list, not a grid of cards.

```
[ dial + Vault                          privacy / lock ]

[ combination dial ]  [ Your vault is sealed.          ]
[ privacy reminder ]  [ master password / confirmation ]
                      [ Create vault                  ]
                      [ restore encrypted backup      ]

Unlocked:
[ search + filters ]  [ Ledger                         ]
[ add / tools      ]  [ login / copy / edit             ]
[ lock countdown   ]  [ login / copy / edit             ]
```

Review before the refinement pass: the original all-monospace body made everyday instructions feel like developer tools; switch to a locally hosted humanist sans. Keep the brass dial because it responds to password length without showing characters, rather than adding decorative gradients or unrelated hero images. Remove uppercase micro-label styling, excessive explanatory repetition, and external font requests. Separate buttons by purpose rather than giving every section the same card treatment.

## Principles

- Explain local-only storage and recovery limitations before creation.
- Do not imply encryption prevents DevTools access while unlocked.
- Never use demonstration credentials in the live vault.
- Visible focus, readable mobile forms, reduced-motion support, and native modal keyboard behavior.
- Errors give a next step; storage and backup failures must never look like success.

## UX and motion refinement

Applied the supplied UI/UX Pro Max and UI Animation guidance to the existing vanilla HTML/CSS/JavaScript app. The referenced search database, search script, quick-reference, pro-rules, and examples files are not installed in this repository; these decisions use the supplied rules directly, not fabricated database results. No new animation/runtime dependencies were added.

Plan review: keep the established palette/type and single combination-dial motif. Do not turn a security utility into an animation showcase. Prioritize accessible controls, loading feedback, and fewer choices before motion.

- **Fitts's law / bigger hit areas:** buttons, disclosure summaries, checkbox labels, and range controls have at least 44px hit height; buttons also have 44px minimum width. Entry actions use 8px gaps.
- **Hick's law / frequency of use:** Copy password, Show, and Edit remain visible. Copy username, Open site (when present), Favorite, and Delete are disclosed through a native More control. Only one More group stays expanded; Escape returns focus to its summary. Avoid imposing a literal seven-item limit from Miller's law.
- **Staging / appeal:** the ledger's primary copy action has a brass outline. Less-used and destructive controls no longer compete with it upfront. Long headings balance their line breaks.
- **Feedback / Doherty threshold:** acknowledge slow Web Crypto work immediately with operation-specific disabled button text and an in-form status. Actual encryption time is not faked or artificially delayed. Errors receive focus and are associated with form controls. Favorite updates preserve focused action and expanded state across renders.
- **Pose-to-pose / slow out / timing:** pointer-opened native dialogs enter from 92% scale and 8px offset over 220ms, using an ease-out curve; the backdrop fades over 160ms. No offscreen loops or scroll choreography.
- **Keyboard and reduced motion:** keyboard focus, shortcuts, keyboard-triggered dialogs, and typing-driven meters remain immediate. Touch devices do not get hover transitions. Reduced motion disables animation/transitions and pressed transforms.
- **Performance:** the password meter uses a static transform rather than animating width; motion uses transform/opacity only, apart from simple hover color changes. No layout-property animation or `transition: all`.
- **Security:** locking, secret hiding, closing, and cleanup have no exit animation or delay. Do not animate secrets out while keeping them readable. No change to cryptographic parameters or storage format.
- **Safe areas:** toast and footer account for bottom safe-area insets. No zoom restriction or new horizontal overflow.

The animation principles in the supplied image are a vocabulary, not a requirement to add all effects: squash/stretch, exaggerated feedback, arcs, anticipation delays, 3D, and follow-through would add noise or delay a password workflow, so they are deliberately not applied literally.

Verification: crypto tests plus Chromium workflows, axe checks, 390px responsive layout, target geometry, progressive disclosure, focus restoration, slow-save feedback, pointer vs keyboard dialog motion, and reduced-motion behavior. Browser diagnostics and screenshots use synthetic credentials only.

## Silver safe revision (current direction)

The user's physical silver combination-lock reference supersedes the green/brass ledger direction above. This is a personal security instrument, not a marketing page.

- Tokens: carbon `#090A0C`, graphite `#15171B`, gunmetal `#25282E`, silver `#C5CAD2`, white `#F0F2F5`, signal blue `#A7C9EB`. Error/caution colors remain semantic and restrained.
- Type: self-hosted DM Sans throughout the instrument; system monospace for dial numerals and secrets. Replace the bookish serif treatment with a compact software identity.
- Layout: framed safe door, hinges and fasteners on the perimeter; large silver dial left and a small recessed authentication panel right. Mobile stacks the mechanism above the form. Inside, the existing controls and credential drawers use the same machined surfaces.
- Material: use gradients only to describe reflected metal and bevels, not decorative background washes. The dial carries the visual richness; instructions remain quiet.
- Motion: one brief power-on/settle on first load. Direct pointer-angle manipulation of the dial without inertial drift; keyboard adjustments are immediate. A decorative door opens after successful pointer-triggered unlock only, never before verification. The overlay has no controls or secrets and never blocks interaction. Locking cancels it synchronously. Reduced motion disables it entirely.
- Copy: one short introduction, visible field labels, one unrecoverability warning, one local-storage/backup reminder. Technical details stay in the privacy dialog.

Review: avoid a generic chrome dashboard with unrelated gradients. Tie every bevel, seam, fastener, and hinge to the lockbox silhouette. Do not add sound, mandatory combination steps, or fake security checks. Keep the existing cryptography, local-only storage, accessible labels, touch targets, and failure behavior unchanged.

## User-gated startup and tactile authentication

Current startup sequence: load the actual interface/fonts → remain on a dedicated logo/title cover → explicitly swipe up (or activate the accessible Open button) → two metal shutters separate from their horizontal center. Loading completion must never navigate or authenticate automatically. The cover is a presentation gate, not a security barrier, and it is shown on every fresh page load without saving a preference.

Logo motion uses concentric security rings and a lock shackle, with one eased settle rather than perpetual decorative spinning. Drag follows the pointer; an insufficient/cancelled swipe returns to rest, while a deliberate upward swipe or a short fast flick completes the opening. Reduced motion and keyboard entry reveal immediately. The underlying app stays inert and hidden from assistive technology until entry finishes. No arbitrary loading delay, fake security scans, or plaintext snapshots.

A tap on the knob focuses the active master-password field; dragging still turns it visually. Enter/Space provide the same focus shortcut, arrow keys retain slider behavior. The user explicitly requested typing-driven knob animation: this overrides the earlier general rule to keep decorative typing feedback immediate. Only the decorative dial has a brief retargetable, eased rotation; actual keystrokes, focus, authentication, and secret cleanup remain immediate. Reduced motion disables this rotation and locking cancels it synchronously.

## Seamless title and bidirectional mechanical motion

The latest brief removes opening-screen prose and punctuation: Vault, Loading/Ready, Swipe up, Encrypted locally. Tap/click/keyboard alternatives remain in the accessible description without extra visible instructions. Both shutters sample the same full-viewport background with no meeting-edge border or inset shadow, so the horizontal split is invisible until operated.

Pointer entry adds a restrained 1.12-to-1 zoom-out/settle of the main surface, synchronized with the 800ms shutter travel. Keyboard entry and reduced motion still skip the choreography. Typing now drives UI-only randomized 24–78° turns; at most two successive turns can share a direction. Angle travel accumulates rather than wrapping at 360°, preserving smooth clockwise and counterclockwise interpolation. No password contents or length determine those random angles. Dragging/arrow keys remain direct and lock cleanup cancels movement immediately.

A successful pointer-triggered unlock shows a dial that winds back, releases forward, and settles as the door opens. This extends only a non-interactive decorative overlay (not authentication or storage work); it contains no secrets, never intercepts input, and is removed synchronously by locking. Invalid passwords never trigger it.

## Tap-only title and layered repelling Vault logo

Current brief supersedes the swipe invitation: tapping/clicking the cover is the only pointer entry action, with Enter/Space retained as accessible equivalents. Dragging, swiping, wheel input and Arrow Up do not open it. Remove the progress line, Ready label and Encrypted locally footer entirely. Retain seamless split shutters and main zoom-out.

Adapt Thomas-Cabrit’s supplied MIT Uiverse layered card using three copies of the existing Vault lock emblem instead of a numeral. Keep its blue holographic appearance, 6.2s wobble, -70/-34/0px layer depth, translucent plate and glow; scope all selectors to intro-logo. A separate transform wrapper repels fine hover pointers within 200px (42px maximum displacement) without competing with the 3D animation or moving the hit target. Reset on leave, hidden page, reduced motion and entry. Touch never repels. The logo remains decorative; the title and labeled entry button supply accessible context.

Dial motion now independently randomizes sign on every input event, with mixed travel bands from 18° nudges through 540° spins. Remove the forced reversal cadence: no relationship to password characters, length or authentication. Direct manipulation and security cleanup remain immediate.

## Silver identity and premium authentication details

Use the existing header dial SVG in all three startup logo layers, with a silver/steel palette in place of blue; retain the credited Uiverse depth and hover repulsion. Remove the visible sealed indicator, dial instruction and hardware captions; retain an offscreen slider description for keyboard/screen-reader use.

Master/confirmation inputs have persistent associated labels that float inside the field on focus or nonempty value. CSS placeholder state keeps autofill/programmatic clearing correct without retaining another copy of secrets. Eye buttons use inline SVG, an animated slash/pupil for pointer actions and explicit Show/Hide accessible labels. Keyboard and reduced-motion responses stay immediate. Smooth transform-based strength-meter feedback is explicitly requested while typing.

The create button has a transform-only working shimmer. Successful persistence—not validation or merely completed key derivation—triggers a short, non-interactive checkmark badge at the button's former position while the vault opens immediately. The badge contains no secrets; locking cancels it synchronously, keyboard and reduced motion skip it entirely. No extra authentication delay or secret screenshots/clones.

Locked/Unlocked status uses an opening shackle, not a dot, visible alongside the shield-marked privacy button at mobile widths as well. Privacy & security opens a silver information-card dialog with restrained pointer-only entrance motion. Focus starts on its heading so long content does not open scrolled to the bottom. All prior security caveats remain intact, especially readable unlocked memory and lack of independent audit.

## Borderless eyes, security carousel and cursor-facing logo

Reveal buttons now have no border, fill or shadow, including hover/press; keep their 44px target and focus-visible outline. Privacy content is now a manual, one-card-at-a-time carousel rather than a grid. Preserve all seven original explanations and warnings, with previous/next, direct-position dots, a live position/topic label, keyboard arrows/Home/End and horizontal touch swipes. No autoplay. Inactive slides are invisible, inert and excluded from accessibility; overlapping grid cells reserve the longest card's height without animated layout. Clip the directional transform/opacity entrance to prevent mobile overflow. Each open resets to the first card and heading focus; Escape and focus return remain native dialog behavior. Reduced-motion and keyboard navigation skip slide animation.

A separate 3D aim wrapper now points the title logo toward the cursor across the cover, independently of the near-field repelling wrapper and the original continuous layered wobble. Tilt is bounded to 20° vertically/24° horizontally. Leave, cancel, hidden page, reduced motion and entry reset both interactive transforms; touch stays stable.

## Simpler title mark, cursor-reactive background

Latest direction replaces the layered/wobbling/repelling logo entirely. Use one copy of the header's silver dial SVG with a single 650ms, 6px fade-and-settle entrance; it then remains still. Remove the old depth, aim and repulsion wrappers/styles/listeners. Retain the original Uiverse attribution comment for the earlier treatment's provenance.

Move interaction into the atmosphere: two low-opacity silver radial gradients behind the title, a slow 16s drifting ambient glow and a smoothly following pointer light. Animate existing layers using only transform/opacity, not gradient coordinates or layout; no canvas, network, library or secret snapshots. Fine hover pointers only: touch gets a static backdrop, reduced motion disables all movement. Reset pointer light on leave, cancellation, visibility change, hover-capability loss and entry. The effect fades with the existing opening shutters, preserving the seamless resting surface and explicit tap-only gate.

## Lock-status shortcut

The header's Locked/Unlocked icon badge is now a native 44px-minimum button. Locked focuses the current master-password field (creation on first visit, authentication on return); it never submits or bypasses authentication. Unlocked locks immediately through the existing secret-clearing path. The icon, visible state, accessible action label and tooltip stay synchronized. Disable the shortcut when storage failure leaves no usable authentication form. Keep the separate Lock vault action available.

## Actual-page opening and manager zoom-in

Latest direction removes the redundant Lock vault button and the synthetic full-screen unlock-door overlay/wheel animation entirely. The header's existing Locked/Unlocked button is the sole header lock/authentication shortcut.

After successful creation/unlock/import, move the actual, already-cleared authentication section into a temporary fixed-position presentation at its current viewport coordinates. Its safe-door panel pivots away over 600ms while the manager zooms from .94 to 1 over 640ms. Do not clone or screenshot either page; all master-password fields have been cleared before this handoff. Outgoing controls are inert, aria-hidden and pointer-transparent. Render, focus and autolock begin immediately; no authentication waits on motion. Animation end or a 720ms fallback fully hides the outgoing page and clears temporary positioning.

Locking hides the manager and clears secrets synchronously, with only the newly visible safe page getting a brief 320ms settle-in. Keyboard input, reduced-motion changes, pagehide and rapid re-lock cancel page effects and their timers. No outgoing private page is retained for a crossfade. Invalid authentication never starts the opening. Keep the independent create-success checkmark requested earlier.

## Expanding privacy cards and safe-panel-only opening

Adapt the supplied dovatgabriel Uiverse card (MIT credit retained at the top of the added HTML/CSS) to the existing privacy content. On desktop, seven numbered panels share a flex rail: inactive panels have flex 1, selected/hovered panel flex 6, 10px gap, 16px radius, .3s ease expansion and silver-grey background feedback. The larger selected proportion makes the real explanations readable. Scope all selectors to security cards and explicitly transition only flex-grow/background-color, not all properties. This requested expansion is an intentional layout-animation exception. Keep the 390px desktop rail stable during reflow; the active explanation can scroll if necessary. Keyboard selection skips motion; reduced motion disables it. Touch/mobile retain the one-card carousel, arrows, dots and swipe controls. All seven warnings remain intact. Expanded/collapsed triggers expose their state; only the current explanation is visible and accessible.

Unlock now freezes only the actual cleared `.lock-panel.safe-door` at its panel bounds. The outer authentication section uses display:contents during presentation; it is not positioned, rotated or scaled. The safe panel pivots to -72° while scaling down to .72 and fading, as the manager independently zooms .94→1. Header/background never participate. Continue to clear secrets first, disable outgoing controls and cancel everything synchronously on lock/keyboard/reduced-motion changes.

## Centered compact safe and smoother panel-only motion

Center the locked safe horizontally and vertically within the flexible space between header/footer. Constrain desktop width to 1000px, use two compact columns at 640–1000px, and stack below 640px with a 128px dial, reduced frame/form padding and tighter text spacing. Keep form inputs at 16px to avoid mobile browser zoom and all actions at least 44px. Short/small screens scroll normally rather than shrinking or cropping controls. The narrow header wraps only when needed.

Opening remains restricted to `.lock-panel.safe-door` (the outer section, main, header and background have no transform). Capture panel geometry immediately before clearing transient form UI so the panel does not jump when feedback is removed. Its 760ms eased pivot/scale has an intermediate 40% pose for a gentler mechanical release; the manager zooms in over 800ms. A 940ms fallback replaces the earlier timings. Resize/orientation changes cancel temporary fixed positioning; locking, keyboard input and reduced motion still cancel immediately. Reset the empty strength guidance when clearing secrets.

Reviewed desktop, tablet, phone, 320px phone and short landscape captures. Added geometry/target-size regressions for six viewports plus animation-target and resize-cleanup checks.

## Entire authentication section centered in the screen

The locked app shell now uses equal flexible outer grid tracks around the main content. The header anchors to the top and the footer to the bottom, while the whole `#lockScreen` section—not just its internal safe/form—lands at the viewport's horizontal/vertical center whenever it fits. Intrinsic track minimums allow small/short screens to scroll without clipping. Remove default footer paragraph margins to avoid unnecessary phone overflow. This is static layout only: the section still has no opening transform; animation remains scoped to the safe panel.

## Plain zoom-out, stable dimensions, taller safe

Latest direction removes the opening hinge/perspective animation completely. Only the safe panel has a 600ms uniform 1→.9 scale and fade, centered on itself; `#lockScreen` still has no animation or transform. Returning to the locked page is now immediate, with no settle animation. Keep the independently requested manager zoom-in, dial typing interaction and field controls.

Reserve a taller safe (up to 660px on desktop/phones, 600px on tablets), with viewport-relative caps so short screens do not acquire unnecessary empty height. Capture the form card's height alongside the safe bounds before clearing transient feedback; hold both during exit so hiding status text cannot resize/recenter the visible form card. Child animations/transitions are disabled only during the safe's exit. No secret snapshot or clone is introduced. Continue to clear password values before presentation, keep outgoing controls inert/aria-hidden and cancel immediately on lock, keyboard, resize or reduced motion.

New regression checks sample start/mid/end matrices and layout bounds: uniform scaling, zero rotation/perspective, fixed panel/form dimensions, unchanged center, taller desktop safe and no return animation.

## Unlock zoom-in on both layers

Latest refinement reverses the safe panel's exit scaling: 1→1.06 over the existing 600ms fade, centered and uniform, without rotation/perspective or layout resizing. The incoming manager keeps its .94→1 zoom-in. Preserve the taller responsive safe, fixed panel/form geometry, immediate password clearing, inert outgoing controls and cancellation/reduced-motion behavior. This supersedes the preceding zoom-out direction only.

## Single/list password import and modal continuity

Add a distinct sidebar Import passwords action, never repurpose encrypted-backup restore. Use the existing silver modal/form components, labeled CSV/JSON/list selection, local file input or textarea, concise examples and a plaintext-file warning. Stage in memory, preview only site/username plus fixed password bullets (up to ten rows/counts), then explicitly confirm encrypted append. Default exact-duplicate skipping; source/format changes invalidate the preview. Preserve all existing entries, enforce byte/entry/field/URL/schema bounds, use fresh IDs, and reuse transactional encryption. File readiness gets genuine status/disabled preview, versioned reads prevent late callbacks from restoring cleared secrets, and close/lock clear all staging. Never include sensitive input in error messages.

Smooth transitions use the already coordinated title/authentication/manager motion and common modal entrances, tightened from .92 to .98 scale to reduce visual bulk. Add 180ms discrete modal close transitions with opacity/transform as progressive enhancement, not a JS timer that delays security work. All dialogs get consistent pointer opening/closing, keyboard/reduced-motion paths remain immediate. Security closes add instant-close before closing, bypassing exit effects and clearing plaintext synchronously; beforetoggle resets that class on reopening. Preview appears with a short transform/opacity entrance. No screenshots/clones of private content.

Regression scope: quoted CSV edge cases, one/list JSON, whitespace-preserving line lists, bounds, malicious URLs, XSS-safe masked preview, append/dedup/reload, denied-storage rollback, close/lock cleanup, delayed-file races, mobile/axe, and all primary modal entrance/exit behavior.

## Autofill-safe password reveal controls

Move authentication-field borders/backgrounds onto the shared floating-field wrapper and reserve a dedicated 60px desktop / 52px phone reveal-button lane outside the input's own box. Native saved-credential decorations remain within the input and cannot paint beneath the app's eye control. Keep the borderless 44px eye hit target, accessible Show/Hide names, keyboard outline and field heights. Style standard/WebKit autofill states with the existing dark background/light text; float the label even if an autofill provider changes the value without an input event. No polling, password copying, event simulation or changes to autocomplete/security behavior.

Regression uses Chromium's forced native autofill pseudo-state plus direct value assignment (not a real saved-credential profile) at desktop/390px/320px widths, checking separate geometry, icon visibility, contrast, labels, reveal/remask, and normal authenticated unlock/clearing. Browser-owned dropdowns and third-party extension UI remain controlled by their respective providers.

### Stable modal entrances during form entry

Snapshot pointer/keyboard entrance modality in `openModal()` before showing a dialog, rather than binding entrance animations to the body's live input modality. Clicking another field after typing must not replay the modal or backdrop entrance. Normal pointer entrances/exits, immediate keyboard openings, reduced motion, and immediate security closes remain intact. Regression coverage alternates real typing, clicks and Tab across entry fields, then checks a delayed encrypted save for animation restarts and confirms secret-field cleanup.

### Compact settings and entry stepper

Settings uses three mutually exclusive, keyboard-operable tabs: Preferences, Password, and Danger zone. Use roving tabindex, Left/Right/Home/End navigation, and labelled tab panels. Only the active section's action can be submitted. Switching sections clears abandoned master-password fields and DELETE approval; closing or locking clears all secrets. Preference saves and rekeying retain transactional encryption and persistence checks. Rekeying does not silently save unsaved preference selections.

The entry editor (including editing) uses Account → Password → Details. Validate name/HTTP(S) URL before leaving Account and require a password before Details. Continue and Enter advance; Back preserves fields; only the final Save entry persists encrypted data. Hidden sections are removed from keyboard/accessibility navigation. Announce progress and focus the first active field without scrolling. Moving away from Password masks it again. Do not clone secrets into a review screen. Generator-seeded entries start at Account with the generated password retained in its original input. Cancel, Escape, lock and pagehide discard the draft/reset the step. Security cleanup stays synchronous.

Settings and entry modals fit without internal scrolling at 1440×900, 390×844, 320×568 and 667×375 in regression checks. Compact landscape layouts place related fields side by side; normal layouts retain a readable single column. Scrollbar chrome is removed, but overflow remains scrollable for zoom, a virtual keyboard, long validation feedback, or smaller windows rather than clipping controls. Step and tab changes are immediate—no replayed entrance animation or layout-size animation. Tests cover per-step validation, Back persistence, generated values, final-save-only encryption, destructive-action isolation, abandoned-secret cleanup, all-step lock cleanup, responsive geometry, axe, and the prior flicker regression.

### Privacy dialog without scrollbar chrome

Remove visible scrollbar chrome from both `#helpDialog` and `.security-card-content`, using standard `scrollbar-width` plus WebKit's scrollbar selector. Keep the desktop expanding rail's fixed geometry; switching from collapsed to expanded must not temporarily stretch the dialog to the narrow card's text height. Tighten desktop dialog padding from 32px to 24px so the full rail/footer fits 1024×768. Do not remove any of the seven privacy warnings or use overflow hidden to mask unreadable text. Native overflow scrolling remains available on short screens, with large text, and during browser zoom. Regression coverage visits every card across desktop, tablet-sized desktop, phone and landscape viewports, checks no scrollbar chrome, verifies normal desktop copy fits, and confirms overflow still scrolls with deliberately enlarged text. Existing keyboard, swipe, reduced-motion, axe and stable-height rail checks remain in place.

### Optional tab-switch locking and stationary unlocked header

The user explicitly chose an option to stay unlocked across tabs, not password storage or automatic decryption. Add checked-by-default “Lock when switching tabs” to Preferences, with a persistent warning about keeping the decrypted vault in memory. Save only through the existing encrypted, transactional settings path. `lockOnHide` accepts booleans only; absent legacy values normalize to true. Schema/envelope version stays v1. Password changes preserve the preference. Sidebar and privacy-card copy reflect the configurable trigger rather than claiming all tab switches always lock.

When disabled, visibility hiding alone retains the current session; it does not unlock an already locked vault. Authentication-in-progress without an unlocked session is still cancelled by hiding. Inactivity, manual lock, pagehide, and storage invalidation remain active. Check wall-clock expiry on visibility return and in `ensureCurrent()` before writes, so suspended background timers cannot renew or commit expired sessions. No key or master password is persisted. Default-mode security cleanup remains immediate.

The unlocked app shell fills the dynamic viewport using flex, with header and footer as non-scrolling siblings of `#main`. The main vault region alone scrolls and keeps scrollbar chrome hidden, with no fixed pixel header offset or overlap. Its min-height is zero so long ledgers shrink the available flex region rather than growing the document. Authentication retains its original centered/scrollable shell. Make main programmatically focusable for the skip link. No new animations.

Coverage: default/legacy preference validation, encrypted false roundtrip, persistence/re-enabling, failed policy writes, simulated hide/return, suspended-timer expiry, rejected expired background saves, manual/pagehide/storage locks, and real wheel scrolling with pinned header controls at 1440×900, 390×844, 320×568, 667×375. Existing compact-dialog geometry, accessibility, lock transitions, and modal/flicker tests pass. Simulated browser lifecycle events are not a claim of device/browser integration testing.

### Icon-only ledger tools and display choice

Replace ledger action text with a consistent 19px outline SVG family, created through namespace-aware DOM calls using static path data—no parsed markup, HTML sinks, third-party icon scripts, or entry-supplied SVG. Keep primary copy, reveal, edit and the native More disclosure visible as 44×44 controls. More's secondary actions are icons too, with danger coloring for delete and an explicit pressed/filled-star favorite state. Existing handlers, ten-second reveal timeout, confirmation, focus restoration and encrypted persistence stay intact. Reveal/remask replaces only the decorative SVG and updates its accessible name/tooltip; it must not replace the button or lose focus.

A two-button, labelled display group switches between bordered cards and compact list rows via aria-pressed. Retain list semantics, search/filter/sort and native Notes disclosure in both modes. Compact rows omit the date and align the mask beside account information on wide screens; smaller viewports stack without shrinking targets. The display choice is page-session UI state only, not stored; changing it re-renders/remasks exposed secrets and does not write ciphertext. Break long site/notes strings safely to prevent overflow.

One fixed-position role=tooltip uses short static action labels only, never entry content or passwords. Connect it to the active control with aria-describedby, clamp to the viewport, and keep it outside the scrolling ledger to avoid clipping. Support hover and keyboard focus, allow pointer entry into the tooltip with a brief crossing grace period, keep focused labels synchronized, and dismiss immediately on Escape, modal opening, locking, resize, or hidden tabs. Hover-only tooltips dismiss on scroll; focused tooltips track scrolling into view and disappear when their anchor is out of the manager region. Touch taps trigger actions without sticky hover labels. No tooltip entrance/exit animation.

Validation: 13 unit tests and 63 browser tests, including new icon-only/name/SVG checks, hover/focus/hoverable/Escape tooltips, favorite/reveal states, both display modes, no-write switching with filters intact, remasking, icon copy/visit/delete confirmation, touch behavior, long text wrapping, axe in both views, 44px targets and tooltip viewport bounds at 1440×900, 390×844, 320×568 and 667×375. Synthetic-only desktop cards/list and mobile list screenshots reviewed with no runtime errors. Lighthouse Best Practices 100 is not a security audit.

### More actions as a floating dropdown

Supersedes the in-flow/native-details More disclosure above. The icon-only ellipsis is now a real button with aria-expanded/aria-controls opening a labelled group of ordinary action buttons. Keep icon-only actions and tooltips as requested. Use a manual Popover API top layer (fixed-position fallback without it), positioned beside the trigger with viewport clamping and above/below flipping. It must not change the entry/neighbor geometry in either card or list display. A narrow vertical dropdown keeps the existing 44px targets; overflow can scroll on very short viewports rather than clipping actions.

Only one dropdown opens. Outside pointer/focus, Tab leaving, Escape, action selection, actual anchor movement during scroll, resize, view/filter/render changes, modals, hiding the tab and locking close it. Enter/Space toggle; Up/Down from the trigger opens at the last/first action; arrows/Home/End navigate; Escape and action selection restore trigger focus. Favorite changes re-render into the closed state with focus restored to the replacement trigger. Avoid closing on a delayed focus-scroll event when the anchor has not moved since positioning. No menu animations or delayed security cleanup.

Tooltips use a manual popover top layer too, so they stay visible above an open dropdown rather than disappearing underneath it; retain the same fallback, label-only content and immediate cleanup. Nothing is cloned or persisted. Regression checks cover unchanged row/neighbor geometry, keyboard traversal and dismissal, selection focus, single-open behavior, both views, viewport flipping/clamping at desktop/phone/landscape sizes, native API fallback, scroll/resize/lock cleanup, and the prior icon/accessibility/CRUD tests. Repeated mobile-focus checks exercise delayed scroll events.

### Compact mobile vault controls

At unlocked widths up to 767px, prioritize entries over the control panel: one-row 61px header with the existing lock state plus an icon-only privacy button, 12px panel padding/section gaps, a programmatically labelled search field without a duplicate visible label, compact filter labels/counts, and a small two-line footer. Keep all controls and summary information available—no hidden tool drawer or extra navigation step. Give the privacy icon an explicit accessible name/title.

Secondary generator/import/export/settings tools get static outline SVGs through the existing DOM-only icon helper and retain full accessible names and hover/focus tooltips. Their text labels return above the mobile breakpoint. From 330px width, Add entry and four 44px tool buttons share one row; narrower phones wrap Add entry rather than reduce tap sizes. Keep search/select text at 16px to avoid iOS focus zoom. The ledger heading/count and display switch share a compact grid; trim card/list padding and supporting copy sizes without changing reveal, dropdown, lock, modal or encryption behavior. Authentication-specific layout is unchanged.

Geometry regression at 320×568, 348×789 (the supplied screenshot's width), 390×844, 430×932 checks header ≤64px, controls ≤270px (≤320px at 320px width), footer ≤44px, first-entry placement, no horizontal overflow, labelled SVG controls, and 44px targets. Also check mobile axe, each compact tool's dialog, and restoration of full text buttons on desktop. Existing keyboard, touch, dropdown, fixed-header, modal-size, and security checks remain required. Visual review uses synthetic accounts only.

### Mobile privacy reader

At ≤767px, turn the privacy dialog into a bounded flex-column reader, with a compact 40px emblem/22px heading, readable 14px card copy, and fixed-in-dialog navigation/close actions. Replace wrapped dot hit areas with a native 16px topic selector flanked by 44px arrows. All seven full topics remain selectable, while the live card/topic status stays available to assistive technology. The native selector keeps its own keyboard behavior rather than having Home/End/arrow keys intercepted by the carousel. Desktop dots/credited expanding cards remain unchanged.

Only `#securitySlides` scrolls on short windows, landscape or larger text; keep its scrollbar chrome hidden, text unclipped and buttons visible. It is a labelled, focusable reading group so keyboard users can PageDown. Reserve a small hint row to avoid layout shifts, and show “Scroll to read more” only while the active content extends below the visible reading area. ResizeObserver and passive scroll/resize updates keep that hint/description accurate; switching topics resets the reading position. Inactive content remains inert/hidden from accessibility, no autoplay, no warnings removed. Existing reduced-motion and immediate security-close behavior stays intact.

Regression: all seven topics at 320×568, 348×789, 390×844, 667×375 verify bounded dialog geometry, reachable full copy, a single active content panel, always-visible ≥44px navigation/close, scroll reset, focus restoration and no scrollbar chrome. Also exercise keyboard scrolling/hint visibility, mobile axe, touch swipes, native topic selection, and restoration of desktop dots.


### Optional single-owner production gateway

Keep local-only Pages behavior and encrypted-vault formats unchanged. The dedicated-host Node service authenticates **before serving app assets**, using a separate sign-in password and server-verified TOTP or single-use recovery code. A minimal server-rendered, responsive, no-JavaScript login screen follows the silver/black palette and ≥44px controls. Enrollment is private-terminal-only; no public registration/reset. The production HTML alone permits same-origin session checks and injects `gateway-client.js`; static Pages does not run that client. A footer sign-out button revokes all server sessions, locks local UI immediately, and reports retry when server revocation fails. Session checks fail closed, use bounded requests, lock before redirecting and retain encrypted local storage. Production privacy text explicitly describes the backend and backup limitations rather than claiming no requests/accounts. Existing security-close, epoch invalidation and local crypto remain authoritative for plaintext cleanup.

See `deploy/README.md` and `SECURITY.md` for threat model, single-owner limits, persistent throttling/SQLite, private configuration, recovery, container isolation, dedicated-origin headers and operational release gates. CI exercises Node 22/24, backend HTTP/crypto tests, a real-HTTPS synthetic browser flow and container builds. Never label these checks an independent audit or imply that gateway TOTP independently encrypts offline backups.
