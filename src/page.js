import { railway } from './railway.js';

export const select = selector => document.querySelector(selector);
export let bernTime, motionPreference;
let themeChanged, clockChanged;
export function onTick(callback) { clockChanged = callback; }
export function onThemeChange(callback) { themeChanged = callback; }

export function header() {
  motionPreference = matchMedia('(prefers-reduced-motion: reduce)');

  let reduced = motionPreference.matches;
  const theme = select('.theme');
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const root = document.documentElement;
  function syncTheme(manual = false) {
    theme.setAttribute('aria-pressed', String(root.style.colorScheme ? root.style.colorScheme === 'dark' : dark.matches));
    themeChanged?.(manual);
  }
  syncTheme();
  dark.addEventListener('change', () => syncTheme());
  theme.hidden = false;
  theme.onclick = () => {
    root.style.colorScheme = theme.getAttribute('aria-pressed') === 'true' ? 'light' : 'dark';
    syncTheme(true);
    try { localStorage.setItem('theme', root.style.colorScheme); } catch {}
  };

  const bern = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Zurich', timeStyle: 'medium' });
  const clock = select('.clock');
  const time = select('time'), hands = clock.querySelectorAll('path');
  let tick;
  function cancelSweep() {
    for (const anim of hands[2].getAnimations()) anim.cancel();
  }
  function tellTime() {
    clearTimeout(tick);
    if (document.hidden) return;
    const now = new Date(Date.now()), stamp = bern.format(now);
    const [h, m, s] = stamp.split(':').map(Number);
    bernTime = [h, m, s];
    clockChanged?.();
    time.textContent = reduced ? stamp.slice(0, 5) : stamp;
    time.dateTime = stamp;
    clock.removeAttribute('hidden');
    railway(bernTime).forEach((angle, i) => { hands[i].style.transform = `rotate(${angle}rad)`; });
    // Only the small SVG hand needs a continuous sweep. Re-sync on visibility
    // changes and at each minute, with no JavaScript animation loop.
    if (!reduced && clock.animate && (!s || !hands[2].getAnimations().length)) {
      cancelSweep();
      // The tip moves about one CSS pixel per second. Steps of a tenth of a device pixel
      // look as smooth, and Chrome then presents about 10 frames a second at 1x, not 60.
      const easing = `steps(${Math.ceil(580 * devicePixelRatio)})`;
      hands[2].animate([{ transform: 'rotate(0turn)', easing }, { transform: 'rotate(1turn)', offset: 58 / 60 },
        { transform: 'rotate(1turn)' }], { duration: 60000, delay: -1000 * s - now.getMilliseconds() });
    }
    tick = setTimeout(tellTime, (reduced ? 60 - s : 1) * 1000 - now.getMilliseconds());
  }
  tellTime();

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) cancelSweep();
    tellTime();
  });
  motionPreference.addEventListener('change', e => {
    reduced = e.matches;
    cancelSweep();
    tellTime();
  });
}
