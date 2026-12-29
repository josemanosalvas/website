// Drive the real drag handler. Only the clock is synthetic. Leave enough time
// between samples for the pointer's smoothing to settle in either direction.
import { durations } from '../src/timeline.js';

export function setup(inspector = false) {
  const style = document.createElement('style');
  style.textContent = '.spark { display: none !important } .cut, .code { color: var(--ink) !important }';
  if (!inspector) document.head.append(style);
  const stage = document.querySelector('.stage');
  (document.querySelector('.dock select') || document.querySelector('.switch')).focus();
  const rect = stage.getBoundingClientRect();
  stage.setPointerCapture = () => {}; // Synthetic pointers cannot be captured.
  const send = (type, t) => stage.dispatchEvent(new PointerEvent(type, {
    pointerId: 1, isPrimary: true, pointerType: 'mouse', button: 0,
    clientX: rect.left + .24 * rect.width + .48 * t * stage.getBoundingClientRect().width, clientY: rect.top + .45 * rect.height,
  }));
  let clock = 0;
  window.scrub = async (t, hold = false) => {
    if (t === 0) {
      send('pointerdown', 0);
      send('pointermove', .08); // Clear the dead zone before sampling the first frame.
    }
    send('pointermove', t === 1 ? 1.02 : t);
    if (t === 1 && !hold) send('pointerup', t);
    // The first tick after sleep always uses 16 ms. Allow a second tick to settle.
    for (let i = 0; i < 2; i++) {
      __clock.set(clock += 2000);
      __clock.runFrame();
      await __clock.rendered();
    }
    return !stage.querySelector('canvas').hidden;
  };
  return { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width),
    height: Math.round(rect.height), scale: 1 };
}

// Compare silhouettes, including counters and dots. Slight differences in
// antialiasing shades on either side of the midpoint are immaterial.
async function outline(png, key, compare, slot, flag = false) {
  const bitmap = await createImageBitmap(await (await fetch('data:image/png;base64,' + png)).blob());
  const { width, height } = bitmap;
  const ctx = new OffscreenCanvas(width, height).getContext('2d');
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const pixels = ctx.getImageData(0, 0, width, height).data;
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < mask.length; i++) mask[i] = pixels[i * 4] > 135;
  const cache = window.masks ??= new Map();
  if (key !== null) cache.set(key, mask);
  if (compare === null) return 0;
  const other = cache.get(compare);
  if (!other || other.length !== mask.length) throw new Error('Missing or resized reference frame');
  // Leave the retracting flag with the stem, clear of the last letter.
  const stops = [0, .33, .592, .72, 1];
  const left = slot === null ? 0 : Math.round(width * stops[slot]);
  const right = slot === null ? width : Math.round(width * stops[slot + 1]);
  let diff = 0;
  for (let y = 0; y < height; y++) for (let x = left; x < right; x++) {
    // The cross still flies above and to the left of both settled dots.
    if (flag && x < .765 * width && y < .28 * height) continue;
    const i = y * width + x;
    diff += mask[i] !== other[i];
  }
  return diff;
}

// Convert a choreography cue to the scrubber's clock, including each dial lead-in.
export function elapsedAt(take, cue) {
  if (take === 0) return (cue + 585) / 1.25;
  if (take === 1) return cue / 1.2;
  return take === 2 ? 360 + cue * 6 / 7 : cue;
}

// Start and end of the material fade, in the local time of each transition.
const fades = [
  [[520, 840], [920, 1110], [1570, 1730], [1180, 1480]],
  [[1150, 1300], [1480, 1620], [1000, 1185], [894, 996]],
  [[910, 1140], [1180, 1520], [1130, 1310], [1420, 1650]],
  [[520, 840], [920, 1110], [1250, 1410], [1180, 1350]],
];

export async function checkLetters(tab, name) {
  await tab.run(async () => {
    await __clock.rendered();
    await document.fonts.ready;
    await __clock.painted();
  });
  const clip = await tab.run(setup);
  const shot = async () => (await tab.send('Page.captureScreenshot', { format: 'png', clip })).data;
  let checked = 0;
  for (const [take, duration] of durations.entries()) {
    const word = take % 2 ? 'Hola' : 'Salü';
    await tab.run(() => window.scrub(0));
    await tab.run(outline, await shot(), 'source', null, null);
    const samples = new Map();
    for (const [slot, [begin, end]] of fades[take].entries()) {
      for (const k of [.60, .73, .999]) {
        const t = begin + k * (end - begin);
        samples.set(elapsedAt(take, t), slot);
      }
    }
    // Keep the é and both ends of the flag hold covered as the duration changes.
    const accents = take === 0 ? [775, 1360, 1640] : [];
    const times = [...samples.keys(), ...accents, ...(take % 2 ? [] : [50]),
      ...[.15, .32, .52].map(k => k * duration)].sort((a, b) => a - b);
    for (const reverse of [false, true]) {
      for (const ms of reverse ? times.toReversed() : times) {
        const visible = await tab.run(t => window.scrub(t), ms / duration);
        if (!visible) throw new Error(name + ': expected a WebGL frame at ' + ms);
        const png = await shot();
        const diff = await tab.run(outline, png, reverse ? null : ms, reverse ? ms : null, null);
        if (diff) throw new Error(name + ': ' + word + ' reversed at ' + ms + ' ms differs by ' + diff + ' pixels');
        checked++;
      }
    }
    if (take % 2 === 0) {
      const diff = await tab.run(outline, await shot(), null, 'source', 1);
      if (diff) throw new Error(name + ': opening clock differs from o by ' + diff + ' pixels');
    }
    await tab.run(() => window.scrub(1));
    const rest = await shot();
    if (!await tab.run(outline, rest, null, 'source', null)) throw new Error(name + ': greeting never changed');
    for (const [ms, slot] of samples) {
      const diff = await tab.run(outline, rest, null, ms, slot, take === 0 && slot === 3);
      if (diff) throw new Error(name + ': ' + word + '[' + slot + '] at ' + ms + ' ms differs by ' + diff + ' pixels');
    }
    await tab.run(() => window.masks.clear());
  }
  if (tab.problems.size) throw new Error([...tab.problems].join('\n'));
  console.log(name + ': ' + checked + ' frames, all four letters aligned in both directions');
}
