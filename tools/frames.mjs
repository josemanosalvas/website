#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const usage = `usage: ./tools/frames.mjs [REF] [--fast] [--diff DIR] [--page FILE] [--chrome PATH]

Compares index.html with the one in commit REF (default HEAD), frame by frame, in headless
Chrome. It covers the greeting at rest, on opening, on hover and on click, with WebGL and without. It
also fails if the new page logs an error, asks the network for anything, or has a character in
its custom type that falls back to a system font. The full run takes several minutes.

  --device FILE   write an offline device test with browser and 120 Hz workload modes
  --inspect FILE  write a standalone frame inspector using the local index.html
  --interactions exercise the controls, accessibility, reduced motion and WebGL fallback
  --webgpu       require hardware WebGPU, brush the wool and check it settles
  --swiftshader  run the WebGPU test on Chromium’s software adapter for CI
  --cold DIR     hold the release at 16 KiB and check first paint and layout stability
  --profile      measure the live opening on this computer using the system graphics driver
  --letters      check letter outlines and reversals against the resting SVG in this checkout
  --fast         compare pixels at rest only, and the heading's elements in every frame
  --diff DIR     save changed frames in a new or empty DIR. With --fast, save the first of each range.
  --page FILE    check FILE instead of index.html, and skip ./tools/build.py --check
  --chrome PATH  override $CHROME and automatic browser selection

Exit status: 0 the pages match, 1 they do not, 2 they could not be compared.`;

// Leave the opening alone, then point at the word and click it.
const fps = 60, lastFrame = 864;
const click = { button: 'left', clickCount: 1 };
const mouse = { 481: [{ type: 'mouseMoved' }], 673: [{ type: 'mousePressed', ...click }, { type: 'mouseReleased', ...click }] };

const desktop = { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false };
const phone = { width: 390, height: 844, deviceScaleFactor: 3, mobile: true };

// Measured without WebGL: two runs of one page differ by 1/255 in up to 15 pixels of a frame at 3x.
const noise = { pixels: 16, delta: 2 };

const repo = fileURLToPath(new URL('..', import.meta.url));
const flatpakChrome = '/var/lib/flatpak/app/com.google.Chrome/x86_64/stable/active/files/extra/chrome';
const chromeNames = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome'];

const atRest = [desktop, phone].flatMap((view) => ['light', 'dark'].map((scheme) => (
  { name: `${view.width}x${view.height} ${scheme} at rest`, view, scheme, moving: false, webgl: true, last: 0 })));
const inMotion = [[desktop, 'light'], [phone, 'dark']].flatMap(([view, scheme]) => [true, false].map((webgl) => (
  { name: `${view.width}x${view.height} ${scheme} with${webgl ? '' : 'out'} WebGL`, view, scheme, moving: true, webgl, last: lastFrame })));

// ---- run inside the page ----
// Replaces the page's clock before its scripts run. Time then moves only when this tool moves it,
// so a frame is the same however slow the machine.
function takeOverClock(webgl, inspector = false) {
  if (window.__clock) return;
  if (inspector) {
    // No autoplay here. An explicit seek should work with reduced motion too.
    const media = window.matchMedia.bind(window);
    window.matchMedia = query => media(query.includes('prefers-reduced-motion') ? 'not all' : query);
  }
  const real = { timeout: setTimeout.bind(window), raf: requestAnimationFrame.bind(window) };
  const timers = new Map();
  let now = 0, ids = 0, callbacks = [];
  const add = (fn, ms, args, every) => { timers.set(++ids, { id: ids, at: now + Math.max(0, Number(ms) || 0), fn, args, every }); return ids; };
  const attempt = (fn, args) => { try { fn(...args); } catch (error) { console.error(error); } };
  window.setTimeout = (fn, ms, ...args) => add(fn, ms, args, 0);
  window.setInterval = (fn, ms, ...args) => add(fn, ms, args, Math.max(1, Number(ms) || 0));
  window.clearTimeout = window.clearInterval = (id) => { timers.delete(id); };
  window.requestAnimationFrame = (fn) => { callbacks.push({ id: ++ids, fn }); return ids; };
  window.cancelAnimationFrame = (id) => { callbacks = callbacks.filter((callback) => callback.id !== id); };
  performance.now = () => now;
  Date.now = () => 1767225600000 + now;
  if (!webgl) {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
      return /webgl/.test(kind) ? null : getContext.call(this, kind, ...rest);
    };
  }
  // Each request has one reply, including the initial mesh build. Wait for it before sampling.
  let pending = 0;
  window.Worker = !webgl ? undefined : class extends Worker {
    constructor(...args) {
      super(...args);
      pending++;
      this.addEventListener('message', ({ data }) => {
        if (data === 'refresh') return;
        pending--;
        if (!data) console.error('3D renderer failed to start');
      });
      this.addEventListener('error', e => { pending = 0; console.error(e.message); });
    }
    postMessage(...args) { if (args[0] !== 'leave') pending++; super.postMessage(...args); }
  };
  // The second hand uses Web Animations. The invitation fades in via CSS,
  // which bypasses Element.animate and would otherwise follow wall time.
  function sync(animation) {
    animation.pause();
    animation.startAt = now;
    animation.currentTime = 0;
    return animation;
  }
  const animate = Element.prototype.animate;
  Element.prototype.animate = function (...args) {
    return sync(animate.apply(this, args));
  };
  window.__clock = {
    async rendered() {
      for (let i = 0; pending && i < 3000; i++) await this.wait(5);
      if (pending) throw new Error('No reply from the renderer');
    },
    set(ms) {
      now = ms;
      for (const anim of document.getAnimations()) {
        if (anim.startAt !== undefined) anim.currentTime = now - anim.startAt;
        else if (anim.animationName === 'invite') sync(anim);
      }
    },
    runTimers() {
      let ran = 0;
      for (; ran < 10000; ran++) {
        const [due] = [...timers.values()].filter((t) => t.at <= now).sort((a, b) => a.at - b.at || a.id - b.id);
        if (!due) break;
        if (due.every) due.at += due.every; else timers.delete(due.id);
        attempt(due.fn, due.args);
      }
      return ran;
    },
    scheduled: () => callbacks.length,
    runFrame() {
      for (const { fn } of callbacks.splice(0)) attempt(fn, [now]);
      // A frame callback can start the invitation before the next clock tick.
      this.set(now);
    },
    wait: (ms) => new Promise((done) => { real.timeout(done, ms); }),
    // The compositor has drawn the page once two real frames have passed.
    painted: () => new Promise((done) => { real.raf(() => real.raf(done)); }),
  };
}

// One line for each fact, sorted, so that the order a script writes its styles in does not count.
function readHeading() {
  return [...document.querySelectorAll('h1, h1 *, canvas')].flatMap((element, n) => {
    const facts = {
      text: [...element.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => node.data).join(''),
      hidden: element.hidden ? 'yes' : '',
      class: [...element.classList].sort().join(' '),
      canvas: element.localName === 'canvas' ? (element.hidden ? 'hidden' : `${element.width}x${element.height}`) : '',
    };
    for (const property of element.style) facts[property] = element.style.getPropertyValue(property);
    return Object.entries(facts).filter(([, value]) => value)
      .map(([name, value]) => `${element.localName} ${n}, ${name}: ${value}`).sort();
  });
}

function centreOfWord() {
  const { left, top, width, height } = document.querySelector('h1').firstElementChild.getBoundingClientRect();
  return { x: left + width / 2, y: top + height / 2 };
}

async function comparePictures(...pictures) {
  const [a, b] = await Promise.all(pictures.map(async (png) => {
    const blob = await (await fetch(`data:image/png;base64,${png}`)).blob();
    const image = await createImageBitmap(blob, { colorSpaceConversion: 'none' });
    const context = new OffscreenCanvas(image.width, image.height).getContext('2d');
    context.drawImage(image, 0, 0);
    return context.getImageData(0, 0, image.width, image.height);
  }));
  const changed = new Set();
  let delta = 0;
  a.data.forEach((shade, i) => {
    if (shade === b.data[i]) return;
    changed.add(i >> 2);   // four shades to a pixel
    delta = Math.max(delta, Math.abs(shade - b.data[i]));
  });
  return { pixels: changed.size, delta };
}

// ---- Chrome ----
function findChrome(named, webgpu) {
  const dirs = process.env.PATH.split(delimiter);
  const onPath = dirs.flatMap(dir => chromeNames.map(name => join(dir, name)));
  const cache = process.env.XDG_CACHE_HOME || join(homedir(), '.cache');
  const shells = webgpu && process.platform === 'linux' ? [
    join(cache, 'josemanosalvas.ch', 'chrome-headless-shell-linux64', 'chrome-headless-shell'),
    ...dirs.map(dir => join(dir, 'chrome-headless-shell')),
  ] : [];
  const found = (named ? [named] : [...shells, flatpakChrome, ...onPath]).find(existsSync);
  if (!found) throw new Error(named ? `there is no Chrome at ${named}` : 'no Chrome found; name one with --chrome or $CHROME');
  return resolve(found);
}

const chromeFlags = [
  '--headless=new', '--remote-debugging-pipe', '--no-first-run', '--no-default-browser-check',
  // Nothing may reach the network: neither the page nor Chrome's own services.
  '--proxy-server=127.0.0.1:9', '--no-pings',
  '--disable-extensions', '--disable-default-apps', '--disable-sync', '--disable-background-networking',
  '--disable-component-update', '--disable-domain-reliability', '--disable-breakpad', '--disable-crash-reporter',
  '--disable-features=Translate,MediaRouter,OptimizationHints,AutofillServerCommunication,CertificateTransparencyComponentUpdater',
  '--disk-cache-size=1', '--disable-gpu-shader-disk-cache', '--mute-audio', '--hide-scrollbars',
  '--force-color-profile=srgb', '--font-render-hinting=none', '--disable-lcd-text',
  // Type drawn through the GPU path differs by a shade in a few edge pixels from run to run.
  '--disable-gpu-rasterization',
  // Repaint the complete stroke. Skia clips curves differently at dirty tile boundaries.
  '--disable-partial-raster',
  // Use a fixed software rasterizer for pixel comparisons.
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
];

function startChrome(path, folder, { profile: timing, webgpu, swiftshader, cold }) {
  const native = timing || webgpu;
  const profile = join(folder, 'profile');
  mkdirSync(join(profile, 'tmp'), { recursive: true });
  // Use the same Vulkan driver for WebGL and WebGPU in the Linux hardware test.
  const linux = webgpu ? ['--use-angle=vulkan', '--enable-features=Vulkan', '--use-vulkan=native'] : ['--use-angle=gl'];
  const flags = native ? [...chromeFlags.filter(f => !f.startsWith('--use-angle') &&
    !['--disable-gpu-rasterization', '--enable-unsafe-swiftshader', '--disable-gpu-shader-disk-cache',
      '--disable-partial-raster', '--disk-cache-size=1'].includes(f)), '--enable-gpu',
    ...(process.platform === 'linux' ? linux : [])] : swiftshader ?
      [...chromeFlags.filter(f => f !== '--disable-gpu-rasterization'), '--enable-gpu',
        '--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader',
        '--enable-features=Vulkan', '--use-vulkan=swiftshader'] : chromeFlags;
  // Stabilize the dial inscription and finish compositing the moving é before capture.
  const raster = native || cold ? [] : ['--disable-font-subpixel-positioning', '--run-all-compositor-stages-before-draw'];
  const hosts = '--host-resolver-rules=MAP * ~NOTFOUND' + (cold ? ', EXCLUDE 127.0.0.1' : '');
  // Chrome's lock socket goes in TMPDIR and its path must be short, so TMPDIR is relative.
  const chrome = spawn('/bin/sh', ['-c', 'ulimit -c 0; exec "$0" "$@"', path, `--user-data-dir=${profile}`, hosts, ...raster, ...flags], {
    stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'], cwd: profile, detached: true,
    env: { ...process.env, TMPDIR: 'tmp', CHROME_CONFIG_HOME: profile, BREAKPAD_DUMP_LOCATION: join(profile, 'crash') },
  });
  const [, , log, input, output] = chrome.stdio;
  const answers = new Map(), listeners = new Set();
  let calls = 0, lastWords = '', unread = '';

  const send = (method, params = {}, sessionId) => new Promise((ok, fail) => {
    answers.set(++calls, { ok, fail });
    input.write(`${JSON.stringify({ id: calls, method, params, sessionId })}\0`);
  });
  const receive = ({ id, error, result, ...event }) => {
    if (!id) return listeners.forEach((listener) => listener(event));
    const { ok, fail } = answers.get(id);
    answers.delete(id);
    return error ? fail(new Error(`Chrome: ${error.message}`)) : ok(result);
  };
  output.on('data', (chunk) => {
    const messages = (unread + chunk).split('\0');
    unread = messages.pop();
    messages.forEach((message) => receive(JSON.parse(message)));
  }).setEncoding('utf8');
  log.on('data', (chunk) => { lastWords = (lastWords + chunk).slice(-2000); });
  for (const pipe of [input, output]) pipe.on('error', () => {});   // the exit below says more
  chrome.on('exit', () => { for (const { fail } of answers.values()) fail(new Error(`Chrome stopped\n${lastWords}`)); });
  // Its helper processes outlive Chrome for a moment and write to the profile. They share its
  // process group and its pipes, so the group is killed, and 'close' comes once all are gone.
  const closed = new Promise((done) => { chrome.on('close', done); });
  const stop = () => { try { process.kill(-chrome.pid, 'SIGKILL'); } catch { /* already gone */ } return closed; };
  return { send, listen: (listener) => listeners.add(listener), stop };
}

async function openTab(chrome, url, { view, scheme, moving, webgl, instrument, setup, beforeLoad }) {
  const { targetId } = await chrome.send('Target.createTarget', { url: 'about:blank', newWindow: true });
  const { sessionId } = await chrome.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (method, params) => chrome.send(method, params, sessionId);
  const run = async (fn, ...args) => {
    const expression = `(${fn})(${args.map((arg) => JSON.stringify(arg)).join()})`;
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(describe(exceptionDetails.exception));
    return result.value;
  };

  const problems = new Set();
  const load = Promise.withResolvers();
  chrome.listen(({ method, params, sessionId: from }) => {
    if (from !== sessionId) return;
    if (method === 'Page.loadEventFired') load.resolve();
    if (method === 'Runtime.exceptionThrown') problems.add(`page error: ${describe(params.exceptionDetails.exception)}`);
    if (method === 'Runtime.consoleAPICalled' && params.type === 'error') problems.add(`page error: ${params.args.map(describe).join(' ')}`);
    if (method === 'Network.requestWillBeSent' && params.request.url !== url && !/^(data|blob):/.test(params.request.url)) {
      problems.add(`network request: ${params.request.url}`);
    }
  });
  for (const domain of ['Page', 'Runtime', 'Network', 'DOM', 'CSS']) await send(`${domain}.enable`);
  await send('Emulation.setDeviceMetricsOverride', view);
  const media = { 'prefers-color-scheme': scheme, 'prefers-reduced-motion': moving ? 'no-preference' : 'reduce' };
  await send('Emulation.setEmulatedMedia', { features: Object.entries(media).map(([name, value]) => ({ name, value })) });
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `(${instrument || takeOverClock})(${webgl})` });
  if (setup) await send('Page.addScriptToEvaluateOnNewDocument', { source: setup });
  if (instrument) await send('Performance.enable', { timeDomain: 'threadTicks' });
  await send('Page.navigate', { url });
  if (beforeLoad) await beforeLoad(run);
  await load.promise;
  return { send, run, problems, close: () => chrome.send('Target.closeTarget', { targetId }) };
}

// An error's text and the first line of its stack.
const describe = ({ description, value } = {}) => String(description ?? value).split(/\n */, 2).join(' ');

// Without this, a Chrome that has lost WebGL would compare two pages of plain letters and pass.
async function requireWebGL(chrome) {
  const tab = await openTab(chrome, 'about:blank', inMotion[0]);
  const found = await tab.run(() => Boolean(document.createElement('canvas').getContext('webgl2')));
  if (!found) throw new Error('this Chrome has no WebGL 2');
  await tab.close();
}

// ---- one frame ----
// Runs timers until none is due. `quiet` also waits that many real milliseconds with none due,
// for work the replaced clock cannot see: loading fonts and decoding pictures.
async function settle(tab, quiet = 0) {
  for (let idle = 0, rounds = 0; rounds < 4000; rounds++) {
    if (await tab.run(() => __clock.runTimers())) { idle = 0; continue; }
    if (quiet ? idle >= quiet && await tab.run(() => document.fonts.status === 'loaded') : idle) return;
    await tab.run((ms) => __clock.wait(ms), quiet ? 25 : 0);
    idle += 25;
  }
  throw new Error('the page never came to rest');
}

async function useMouse(tab, events) {
  const word = await tab.run(centreOfWord);
  for (const event of events) await tab.send('Input.dispatchMouseEvent', { ...event, ...word });
}

async function showFrame(tab, frame, withPicture) {
  await tab.run((ms) => __clock.set(ms), frame * 1000 / fps);
  if (mouse[frame]) await useMouse(tab, mouse[frame]);
  await settle(tab);
  await tab.run(() => { __clock.runFrame(); return __clock.rendered(); });
  const heading = await tab.run(readHeading);
  return { heading, picture: withPicture ? await screenshot(tab) : undefined };
}

async function screenshot(tab) {
  await tab.run(() => __clock.painted());
  const { data } = await tab.send('Page.captureScreenshot', { format: 'png' });
  return data;
}

// A focus outline can have the correct computed style and still be painted
// underneath the canvas. Check the edge facing the stage on both sides.
async function checkControlFocus({ run, send }) {
  for (const type of ['keyDown', 'keyUp']) {
    await send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: type === 'keyDown' ? '\r' : '' });
  }
  await run(async () => {
    __clock.runFrame();
    await __clock.rendered();
  });
  for (const group of ['views', 'letters']) {
    const clip = await run(async group => {
      if (group === 'letters') document.querySelector('.letters button').focus();
      await __clock.painted();
      const button = document.activeElement;
      if (!button.matches('.' + group + ' button:focus-visible')) throw Error('Missing focus in ' + group);
      const { left, top, bottom, width } = button.getBoundingClientRect();
      const y = group === 'views' ? Math.ceil(bottom) : Math.floor(top) - 9;
      return { x: Math.round(left + width / 2) - 8, y, width: 16, height: 9, scale: 1 };
    }, group);
    const strip = async () => (await send('Page.captureScreenshot', { format: 'png', clip })).data;
    const focused = await strip();
    await run(async () => { document.activeElement.blur(); await __clock.painted(); });
    const { pixels } = await run(comparePictures, focused, await strip());
    if (pixels < clip.width) throw Error('Focus outline clipped by stage in ' + group);
  }
}

async function checkFonts(tab, selector) {
  await tab.run(() => document.body.offsetWidth);   // Chrome names no font for text it has not laid out
  const { root } = await tab.send('DOM.getDocument', { depth: 0 });
  const { nodeIds } = await tab.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector });
  for (const nodeId of nodeIds) {
    const { fonts } = await tab.send('CSS.getPlatformFontsForNode', { nodeId });
    for (const { familyName, glyphCount } of fonts.filter((font) => !font.isCustomFont)) {
      const text = (await tab.send('DOM.getOuterHTML', { nodeId })).outerHTML.replace(/<[^>]*>/g, '');
      tab.problems.add(`font: Chrome fell back to ${familyName} for ${glyphCount} of the characters in "${text}"`);
    }
  }
}

// ---- the comparison ----
async function compareScene(chrome, urls, scene, withPictures, diffFolder) {
  const [oldTab, newTab] = await Promise.all(urls.map((url) => openTab(chrome, url, scene)));
  const inBoth = (action) => Promise.all([oldTab, newTab].map(action));
  await inBoth((tab) => settle(tab, 300));
  await inBoth((tab) => tab.run(() => __clock.rendered()));
  await checkFonts(newTab, 'h1, h1 *, .hello, .elsewhere a');

  // A text edge can round differently for the lifetime of a Chrome tab.
  // Replay the reference once, keeping the original candidate image fixed.
  let replay, cursor = 0;
  async function referenceAt(frame) {
    if (!replay) {
      replay = await openTab(chrome, urls[0], scene);
      await settle(replay, 300);
      await replay.run(() => __clock.rendered());
    }
    while (cursor < frame) await showFrame(replay, cursor++, false);
    const snapshot = await showFrame(replay, cursor++, true);
    if (replay.problems.size) throw Error([...replay.problems].join('\n'));
    return snapshot.picture;
  }

  const differing = [];
  let firstDifference, glyphs;
  for (let frame = 0; frame <= scene.last; frame++) {
    const [before, after] = await inBoth((tab) => showFrame(tab, frame, withPictures));
    const glyphsNow = after.heading.filter((fact) => /, (text|class): /.test(fact)).join();
    if (glyphs !== glyphsNow) await checkFonts(newTab, 'h1, h1 *');
    glyphs = glyphsNow;

    const difference = differenceInHeading(before, after) ??
      await differenceInPicture(newTab, before, after, scene, frame, referenceAt);
    if (!difference) continue;
    if (!withPictures && diffFolder && differing.at(-1) !== frame - 1) {
      [before.picture, after.picture] = await inBoth(screenshot);
    }
    differing.push(frame);
    firstDifference ??= difference;
    if (diffFolder && before.picture !== after.picture) savePictures(join(diffFolder, `${scene.name} ${frame}`.replaceAll(' ', '-')), before, after);
  }
  await inBoth((tab) => tab.close());
  await replay?.close();

  const verdict = differing.length ? `differs in frames ${ranges(differing)}\n  frame ${differing[0]}: ${firstDifference}` : 'the same';
  console.log(`${scene.name}: ${verdict}`);
  return { matches: !differing.length, problems: newTab.problems };
}

function differenceInHeading(before, after) {
  const gone = before.heading.find((fact) => !after.heading.includes(fact));
  const added = after.heading.find((fact) => !before.heading.includes(fact));
  if (gone || added) return `the heading had "${gone ?? 'nothing'}" and has "${added ?? 'nothing'}"`;
}

async function differenceInPicture(tab, before, after, { webgl, name }, frame, referenceAt) {
  if (before.picture === after.picture) return;
  const { pixels, delta } = await tab.run(comparePictures, before.picture, after.picture);
  if (!pixels) return;
  if (!webgl && pixels <= noise.pixels && delta <= noise.delta) return;
  if (webgl && pixels <= noise.pixels && delta === 1 && await referenceAt(frame) === after.picture) {
    console.log(`${name} frame ${frame}: exact match on reference replay (${pixels} pixels varied)`);
    return;
  }
  return `${pixels} pixels differ, by up to ${delta}/255`;
}

function savePictures(path, before, after) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(`${path}-old.png`, before.picture, 'base64');
  writeFileSync(`${path}-new.png`, after.picture, 'base64');
}

function ranges(frames) {
  const starts = frames.filter((frame) => !frames.includes(frame - 1));
  const ends = frames.filter((frame) => !frames.includes(frame + 1));
  return starts.map((start, n) => (start === ends[n] ? start : `${start}-${ends[n]}`)).join(', ');
}

async function comparePages(chrome, urls, { fast, diff }) {
  try {
    await requireWebGL(chrome);
    const results = await Promise.all([
      ...atRest.map((scene) => compareScene(chrome, urls, scene, true, diff)),
      ...inMotion.map((scene) => compareScene(chrome, urls, scene, !fast, diff)),
    ]);
    const problems = new Set(results.flatMap((result) => [...result.problems]));
    problems.forEach((problem) => console.log(problem));
    return results.every((result) => result.matches) && !problems.size;
  } finally {
    await chrome.stop();
  }
}

async function checkOutlines(chrome, folder) {
  const { checkLetters } = await import('./letters.mjs');
  const path = join(folder, 'outlines.html');
  try {
    const build = spawnSync(join(repo, 'tools/build.py'), ['--outlines'], { cwd: repo, stdio: ['ignore', 'pipe', 'inherit'] });
    if (build.status !== 0) throw new Error('could not build outline test page');
    writeFileSync(path, build.stdout);
    await requireWebGL(chrome);
    for (const scene of atRest) {
      const tab = await openTab(chrome, pathToFileURL(path).href, { ...scene, moving: true });
      await checkLetters(tab, scene.name.replace(' at rest', ''));
      await tab.close();
    }
  } finally {
    await chrome.stop();
  }
}

async function checkPage(chrome, { profile, webgpu, swiftshader, page = join(repo, 'index.html') }) {
  const url = pathToFileURL(resolve(page)).href;
  try {
    if (webgpu || swiftshader) {
      const { checkGPU, allowDeviceLoss } = await import('./interactions.mjs');
      for (const direct of [false, true]) {
        const tab = await openTab(chrome, url, { ...inMotion[0], setup: `(${allowDeviceLoss})(${!!swiftshader})` });
        const difference = await tab.run(checkGPU, direct).catch(error => {
          if (webgpu && process.platform === 'linux' && error.message.includes('Expected WebGPU, got')) {
            throw Error(error.message + '\nTry --chrome /path/to/chrome-headless-shell as described in README.md.');
          }
          throw error;
        });
        if (tab.problems.size) throw new Error([...tab.problems].join('\n'));
        console.log('WebGPU ' + (direct ? 'direct' : 'via Letters') + ' passed. Mean colour difference ' + difference + '/255.');
        await tab.close();
      }
      return;
    }
    if (profile) {
      const { instrument, profileOpening } = await import('./profile.mjs');
      for (const scene of inMotion.filter(scene => scene.webgl)) {
        const tab = await openTab(chrome, url, { ...scene, instrument });
        console.log(scene.name, await profileOpening(tab));
        if (tab.problems.size) throw new Error([...tab.problems].join('\n'));
        await tab.close();
      }
      return;
    }
    const { checkOpening, checkInteraction, checkFlags, checkEngineInput, blockGraphics, checkResolution } = await import('./interactions.mjs');
    const { setup } = await import('./letters.mjs');
    const { durations } = await import('../src/timeline.js');
    const { observe } = await import('./device.mjs');
    const landscape = { ...phone, width: 568, height: 320, deviceScaleFactor: 2 };
    const short = { ...inMotion[0], view: landscape, name: '568x320' };
    for (const [scene, action] of [[inMotion[0]], [inMotion[2]], [inMotion[0], '.hello'],
      [inMotion[0], 'focus after reveal'], [short, 'hover button'], [short, 'tap']]) {
      const tab = await openTab(chrome, url, scene);
      await tab.run(checkOpening, true, action);
      if (tab.problems.size) throw new Error([...tab.problems].join('\n'));
      console.log(scene.name, action || 'opening', 'passed');
      await tab.close();
    }
    const small = { ...inMotion[0], view: { ...desktop, width: 390, height: 664 } };
    for (const fixed of [false, true]) {
      const tab = await openTab(chrome, url, { ...small, setup: fixed && `(${observe})();` });
      await tab.run(checkResolution, fixed);
      if (tab.problems.size) throw new Error([...tab.problems].join('\n'));
      await tab.close();
    }
    console.log('Adaptive greeting and fixed benchmark resolution passed');
    const input = await openTab(chrome, url, small);
    await input.run(checkOpening, true, '.explore');
    await checkControlFocus(input);
    await checkEngineInput(input);
    if (input.problems.size) throw new Error([...input.problems].join('\n'));
    await input.close();
    console.log('Control focus, Engine mouse, touch and layout passed');
    const blocked = await openTab(chrome, url, { ...inMotion[0], setup: `(${blockGraphics})();` });
    await blocked.run(checkOpening, false);
    await blocked.run(checkInteraction, true, false);
    if (!await blocked.run(() => window.triedLocalRenderer)) throw Error('Skipped the page WebGL fallback');
    if (blocked.problems.size) throw new Error([...blocked.problems].join('\n'));
    await blocked.close();
    console.log('Worker and page WebGL unavailable at startup passed');
    for (const scene of [inMotion[0], inMotion[1], atRest[3], { ...atRest[0], view: landscape, name: '568x320 reduced motion' }]) {
      const tab = await openTab(chrome, url, scene);
      await tab.run(checkOpening, scene.moving && scene.webgl, '.switch');
      await tab.run(checkInteraction, scene.moving, scene.webgl);
      if (scene.moving && scene.webgl) {
        await tab.run(setup, true);
        await tab.run(checkFlags, durations);
      }
      if (tab.problems.size) throw new Error([...tab.problems].join('\n'));
      console.log(scene.name + ' passed');
      await tab.close();
    }
  } finally {
    await chrome.stop();
  }
}

// ---- the command ----
function preparePages(ref, page, folder) {
  if (page && !existsSync(page)) throw new Error(`there is no page at ${page}`);
  if (!page && spawnSync(join(repo, 'tools/build.py'), ['--check'], { stdio: 'inherit' }).status !== 0) {
    throw new Error('./tools/build.py --check failed, so there is nothing to compare');
  }
  const git = spawnSync('git', ['-C', repo, 'show', `${ref}:index.html`], { maxBuffer: 1e8 });
  if (git.status !== 0) throw new Error(`git has no index.html at ${ref}: ${String(git.stderr).trim()}`);
  const oldPage = join(folder, 'old.html');
  writeFileSync(oldPage, git.stdout);
  return [oldPage, resolve(page ?? join(repo, 'index.html'))].map((path) => pathToFileURL(path).href);
}

async function main() {
  const given = { type: 'boolean' }, value = { type: 'string' };
  const { values: options, positionals: [ref = 'HEAD', ...extra] } = parseArgs({
    allowPositionals: true, options: {
      help: given, cold: value, letters: given, inspect: value, device: value, profile: given,
      webgpu: given, swiftshader: given, interactions: given, fast: given, diff: value, page: value, chrome: value,
    },
  });
  if (options.help) return void console.log(usage);
  if (extra.length) throw new Error(`one commit at a time, not also ${extra.join(' ')}`);
  if (options.diff && existsSync(options.diff) && readdirSync(options.diff).length) {
    throw new Error(`--diff needs a new or empty folder, and ${options.diff} has files`);
  }

  if (options.device) {
    const { observe, measure } = await import('./device.mjs');
    const controls = readFileSync(join(repo, 'tools/device.html'), 'utf8');
    const page = readFileSync(options.page ?? join(repo, 'index.html'), 'utf8');
    const hook = `<script>(${observe})();${measure}</script>`;
    writeFileSync(options.device, page.replace('<script>', () => hook + '<script>') + controls, { flag: 'wx' });
    return;
  }
  if (options.inspect) {
    const { setup } = await import('./letters.mjs');
    const { durations } = await import('../src/timeline.js');
    const controls = readFileSync(join(repo, 'tools/inspector.html'), 'utf8');
    const page = readFileSync(options.page ?? join(repo, 'index.html'), 'utf8');
    const clock = `<script>(${takeOverClock})(true,true);const durations=${JSON.stringify(durations)};${setup}</script>`;
    writeFileSync(options.inspect, page.replace('<script>', () => clock + '<script>') + controls, { flag: 'wx' });
    return;
  }
  const chromePath = findChrome(options.chrome ?? process.env.CHROME, options.webgpu);
  let chrome, interrupted;
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => { interrupted = true; chrome?.stop(); });
  const folder = mkdtempSync(join(tmpdir(), 'frames-'));
  try {
    const native = options.profile || options.webgpu;
    if (native && options.swiftshader) throw new Error('Choose either hardware or software rendering');
    const test = options.cold || options.interactions || native || options.swiftshader;
    const urls = options.letters || test ? null : preparePages(ref, options.page, folder);
    chrome = startChrome(chromePath, folder, options);
    if (options.cold) {
      try {
        const { coldStart } = await import('./cold.mjs');
        return await coldStart(options.cold, [inMotion[0], atRest[3]], (url, scene) => openTab(chrome, url, scene));
      } finally {
        await chrome.stop();
      }
    }
    if (test) return await checkPage(chrome, options);
    if (options.letters) return await checkOutlines(chrome, folder);
    process.exitCode = await comparePages(chrome, urls, options) ? 0 : 1;
  } catch (error) {
    await new Promise(setImmediate);   // a signal that came while build.py --check ran is only seen now
    throw interrupted ? new Error('interrupted') : error;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(`frames.mjs: ${error.message}`);
  process.exit(2);
});
