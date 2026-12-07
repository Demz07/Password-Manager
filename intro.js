// Presentation only. Passing this cover never authenticates or decrypts a vault.
export function startIntro(onEntered) {
  const cover = document.getElementById('introScreen');
  const button = document.getElementById('introOpenBtn');
  const shell = document.getElementById('appShell');
  const top = cover.querySelector('.intro-shutter-top');
  const atmosphere = cover.querySelector('.intro-atmosphere');
  const spotlight = cover.querySelector('.intro-spotlight');
  const finePointer = matchMedia('(hover: hover) and (pointer: fine)');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const events = new AbortController();
  const options = { signal: events.signal };
  let ready = false;
  let opening = false;
  let finished = false;
  let gesture = null;
  let finishTimer;
  let suppressPointerClick = false;

  const resetBackground = () => {
    spotlight.style.removeProperty('transform');
    atmosphere.classList.remove('is-following');
  };
  const finish = () => {
    if (finished) return;
    finished = true;
    clearTimeout(finishTimer);
    events.abort();
    resetBackground();
    cover.hidden = true;
    shell.inert = false;
    shell.removeAttribute('aria-hidden');
    document.body.classList.remove('intro-revealing');
    document.body.classList.add('intro-finished');
    onEntered();
  };
  const enter = (immediate = false) => {
    if (!ready || opening || finished) return;
    opening = true;
    gesture = null;
    cover.dataset.phase = 'opening';
    button.disabled = true;
    document.body.classList.add('intro-revealing');
    resetBackground();
    if (immediate || reduced.matches) { finish(); return; }
    // Transform transitionend is the normal completion; timeout covers interrupted events.
    finishTimer = setTimeout(finish, 950);
  };
  top.addEventListener('transitionend', event => {
    if (opening && event.propertyName === 'transform' && event.target === top) finish();
  }, options);
  cover.addEventListener('click', event => {
    if (event.detail === 0 || !suppressPointerClick) enter(event.detail === 0);
  }, options);
  cover.addEventListener('keydown', event => {
    if (['Enter', ' '].includes(event.key)) {
      event.preventDefault();
      enter(true);
    }
  }, options);
  // Swipes and wheel gestures never open the title. Track travel only to
  // suppress the compatibility click browsers may emit after a drag.
  cover.addEventListener('pointerdown', event => {
    if (!event.isPrimary) return;
    if (event.pointerType === 'touch') resetBackground();
    suppressPointerClick = false;
    gesture = { id: event.pointerId, x: event.clientX, y: event.clientY };
  }, options);
  cover.addEventListener('pointermove', event => {
    if (gesture?.id === event.pointerId && Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 8) suppressPointerClick = true;
    if (opening || reduced.matches || !finePointer.matches || event.pointerType === 'touch') return;
    // Only the decorative light follows the pointer; the logo remains still.
    // Transform an existing gradient rather than repainting its position.
    const x = (event.clientX - innerWidth / 2) * .75;
    const y = (event.clientY - innerHeight / 2) * .75;
    spotlight.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    atmosphere.classList.add('is-following');
  }, options);
  cover.addEventListener('pointerup', event => {
    if (gesture?.id === event.pointerId) {
      if (Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 8) suppressPointerClick = true;
      gesture = null;
      // Mobile browsers can suppress compatibility clicks after a prior swipe.
      // A stationary primary touch release is itself an explicit tap.
      if (event.pointerType === 'touch' && !suppressPointerClick) enter();
    }
  }, options);
  cover.addEventListener('pointercancel', () => { gesture = null; suppressPointerClick = true; resetBackground(); }, options);
  cover.addEventListener('pointerleave', resetBackground, options);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { gesture = null; resetBackground(); } }, options);
  finePointer.addEventListener('change', event => { if (!event.matches) resetBackground(); }, options);
  reduced.addEventListener('change', event => {
    if (event.matches) { resetBackground(); if (opening) finish(); }
  }, options);

  // Wait on real local-font readiness, bounded so a stalled font cannot trap entry.
  // There is no artificial security scan, percentage, or minimum loading duration.
  cover.focus({ preventScroll: true });
  let fontTimer;
  Promise.race([
    document.fonts?.ready || Promise.resolve(),
    new Promise(resolve => { fontTimer = setTimeout(resolve, 2500); }),
  ]).catch(() => {}).then(() => {
    clearTimeout(fontTimer);
    ready = true;
    cover.dataset.phase = 'ready';
    button.disabled = false;
    if (document.activeElement === cover || document.activeElement === document.body) button.focus({ preventScroll: true });
  });
}

export function skipIntro() {
  document.getElementById('introScreen').hidden = true;
  const shell = document.getElementById('appShell');
  shell.inert = false;
  shell.removeAttribute('aria-hidden');
  document.body.classList.add('intro-finished');
}
