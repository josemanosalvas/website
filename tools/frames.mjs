#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, freemem, tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const usage = `usage: ./tools/frames.mjs [REF] [--fast] [--diff DIR] [--page FILE] [--chrome PATH]

Compares index.html with the one in commit REF (default HEAD), frame by frame, in headless
Chrome. It covers the page at rest and four changes of greeting, with WebGL and without. It
also fails if the new page logs an error, asks the network for anything, or has a character in
its text that none of its own fonts has; it does not check the fonts a canvas draws with. The
full run takes a minute or more, --fast some seconds.

  --fast         compare pixels at rest only, and the heading's elements in every frame
  --diff DIR     save both pictures of every frame whose pixels differ, in a new or empty DIR
  --page FILE    check FILE instead of index.html, and skip ./tools/build.py --check
  --chrome PATH  the Chrome to use (default: $CHROME, then the Flatpak, then the PATH)

Exit status: 0 the pages match, 1 they do not, 2 they could not be compared.`;

// The page plays two changes by itself. Pointing at the word plays a third, and a click a fourth.
const fps = 60, lastFrame = 864;
const click = { button: 'left', clickCount: 1 };
const mouse = { 481: [{ type: 'mouseMoved' }], 673: [{ type: 'mousePressed', ...click }, { type: 'mouseReleased', ...click }] };

const desktop = { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false };
const phone = { width: 390, height: 844, deviceScaleFactor: 3, mobile: true };

// A full run cuts a moving scene into parts this long, and compares them at the same time.
const partLength = 217;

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
function takeOverClock(webgl) {
  if (window.__clock) return;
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
  window.__clock = {
    set: (ms) => { now = ms; },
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
    // Runs timers until none is due, and says if that ever came. `quiet` also waits that many real
    // milliseconds with none due, for work this clock cannot see: loading fonts and decoding pictures.
    async settle(quiet = 0) {
      for (let idle = 0, rounds = 0; rounds < 4000; rounds++) {
        const ran = this.runTimers();
        if (!ran && (quiet ? idle >= quiet && document.fonts.status === 'loaded' : idle)) return true;
        await this.wait(quiet && !ran ? 25 : 0);
        idle = ran ? 0 : idle + 25;
      }
      return false;
    },
    async runFrame() {
      for (const { fn } of callbacks.splice(0)) attempt(fn, [now]);
      await this.wait(0);
    },
    // With no time to wait, lets everything that is ready run first. A real timer would add 4 ms.
    wait: (ms) => (ms ? new Promise((done) => { real.timeout(done, ms); }) : scheduler.postTask(() => {}, { priority: 'background' })),
    drawn: () => new Promise((done) => { real.raf(() => real.timeout(done)); }),   // one real frame
    // The compositor has drawn the page once two real frames have passed.
    painted: () => new Promise((done) => { real.raf(() => real.raf(done)); }),
  };
}

// One line for each fact, sorted, so that the order a script writes its styles in does not count.
function readHeading() {
  return [...document.querySelectorAll('h1, h1 *, canvas')].flatMap((element, n) => {
    const facts = {
      text: [...element.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => node.data).join(''),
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
function findChrome(named) {
  const onPath = process.env.PATH.split(delimiter).flatMap((dir) => chromeNames.map((name) => join(dir, name)));
  const found = (named ? [named] : [flatpakChrome, ...onPath]).find(existsSync);
  if (!found) throw new Error(named ? `there is no Chrome at ${named}` : 'no Chrome found; name one with --chrome or $CHROME');
  return resolve(found);
}

const chromeFlags = [
  '--headless=new', '--remote-debugging-pipe', '--no-first-run', '--no-default-browser-check',
  // Nothing may reach the network: neither the page nor Chrome's own services.
  '--proxy-server=127.0.0.1:9', '--host-resolver-rules=MAP * ~NOTFOUND', '--no-pings',
  '--disable-extensions', '--disable-default-apps', '--disable-sync', '--disable-background-networking',
  '--disable-component-update', '--disable-domain-reliability', '--disable-breakpad', '--disable-crash-reporter',
  '--disable-features=Translate,MediaRouter,OptimizationHints,AutofillServerCommunication,CertificateTransparencyComponentUpdater',
  '--disk-cache-size=1', '--disable-gpu-shader-disk-cache', '--mute-audio', '--hide-scrollbars',
  '--force-color-profile=srgb', '--font-render-hinting=none', '--disable-lcd-text',
  // Through the GPU path a few edge pixels differ by a shade from run to run: of type drawn there,
  // and on a busy machine of layers put together there. The second also takes twice as long.
  '--disable-gpu-rasterization', '--disable-gpu-compositing',
  // Headless Chrome has WebGL only in software.
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
];

// How many Chromes this machine has room for: each keeps up to two cores busy and takes under 1 GB.
const howMany = () => Math.max(1, Math.min(8, Math.floor(availableParallelism() / 2), Math.floor(freemem() / 2 ** 30)));

function startChrome(path, profile) {
  mkdirSync(join(profile, 'tmp'), { recursive: true });
  // Chrome's lock socket goes in TMPDIR and its path must be short, so TMPDIR is relative.
  // The other settings keep crash reports and core files out of the home folder.
  const chrome = spawn('/bin/sh', ['-c', 'ulimit -c 0; exec "$0" "$@"', path, `--user-data-dir=${profile}`, ...chromeFlags], {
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

async function openTab(chrome, url, { view, scheme, moving, webgl }) {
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
    if (method === 'Network.requestWillBeSent' && ![url, 'data:'].some((own) => params.request.url.startsWith(own))) {
      problems.add(`network request: ${params.request.url}`);
    }
  });
  for (const domain of ['Page', 'Runtime', 'Network', 'DOM', 'CSS']) await send(`${domain}.enable`);
  await send('Emulation.setDeviceMetricsOverride', view);
  const media = { 'prefers-color-scheme': scheme, 'prefers-reduced-motion': moving ? 'no-preference' : 'reduce' };
  await send('Emulation.setEmulatedMedia', { features: Object.entries(media).map(([name, value]) => ({ name, value })) });
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `(${takeOverClock})(${webgl})` });
  await send('Page.navigate', { url });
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
async function settle(tab, quiet) {
  if (!await tab.run((ms) => __clock.settle(ms), quiet)) throw new Error('the page never came to rest');
}

// Plays the frames from first to last in one call. Only the first may be one that uses the mouse.
async function play(tab, first, last, draw = false) {
  if (mouse[first]) {
    await tab.run((ms) => __clock.set(ms), first * 1000 / fps);
    const word = await tab.run(centreOfWord);
    for (const event of mouse[first]) await tab.send('Input.dispatchMouseEvent', { ...event, ...word });
  }
  const settled = await tab.run(async (from, to, rate, drawn) => {
    for (let frame = from; frame <= to; frame++) {
      __clock.set(frame * 1000 / rate);
      if (!await __clock.settle()) return false;
      await __clock.runFrame();
      if (drawn) await __clock.drawn();
    }
    return true;
  }, first, last, fps, draw);
  if (!settled) throw new Error('the page never came to rest');
}

// Brings a page that has just opened to where the frame before `first` leaves it. Every frame is
// drawn on the way, because how Chrome draws a letter depends on the frames it has drawn before.
async function catchUp(tab, first) {
  const stops = [0, ...Object.keys(mouse).map(Number).filter((frame) => frame < first), first];
  for (let n = 1; n < stops.length; n++) await play(tab, stops[n - 1], stops[n] - 1, true);
  await tab.run(() => __clock.painted());
}

async function showFrame(tab, frame, withPicture) {
  await play(tab, frame, frame);
  const heading = await tab.run(readHeading);
  if (!withPicture) return { heading };
  await tab.run(() => __clock.painted());
  const { data } = await tab.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true });
  return { heading, picture: data };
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
function inParts(scene, fast) {
  const withPictures = !fast || !scene.moving, length = fast ? scene.last + 1 : partLength;
  return Array.from({ length: Math.ceil((scene.last + 1) / length) }, (_, n) => (
    { scene, withPictures, first: n * length, last: Math.min((n + 1) * length - 1, scene.last), ...Promise.withResolvers() }));
}

async function comparePart(chrome, urls, { scene, withPictures, first, last }, diffFolder) {
  const [oldTab, newTab] = await Promise.all(urls.map((url) => openTab(chrome, url, scene)));
  const inBoth = (action) => Promise.all([oldTab, newTab].map(action));
  await inBoth((tab) => settle(tab, 300));
  if (!first) await checkFonts(newTab, 'body, body *');
  await inBoth((tab) => catchUp(tab, first));

  const differing = [];
  let glyphs;
  for (let frame = first; frame <= last; frame++) {
    const [before, after] = await inBoth((tab) => showFrame(tab, frame, withPictures));
    const glyphsNow = after.heading.filter((fact) => /, (text|class): /.test(fact)).join();
    if (glyphs !== glyphsNow) await checkFonts(newTab, 'h1, h1 *');
    glyphs = glyphsNow;

    const difference = differenceInHeading(before, after) ?? await differenceInPicture(newTab, before, after, scene);
    if (!difference) continue;
    differing.push({ frame, difference });
    if (diffFolder && before.picture !== after.picture) savePictures(join(diffFolder, `${scene.name} ${frame}`.replaceAll(' ', '-')), before, after);
  }
  await inBoth((tab) => tab.close());
  return { differing, problems: [...newTab.problems] };
}

// Prints a scene's verdict once all its parts are compared.
async function report({ name }, parts) {
  const results = await Promise.all(parts.map((part) => part.promise));
  const differing = results.flatMap((result) => result.differing), [first] = differing;
  const frames = ranges(differing.map(({ frame }) => frame));
  const verdict = first ? `differs in frames ${frames}\n  frame ${first.frame}: ${first.difference}` : 'the same';
  console.log(`${name}: ${verdict}`);
  return { matches: !first, problems: results.flatMap((result) => result.problems) };
}

function differenceInHeading(before, after) {
  const gone = before.heading.find((fact) => !after.heading.includes(fact));
  const added = after.heading.find((fact) => !before.heading.includes(fact));
  if (gone || added) return `the heading had "${gone ?? 'nothing'}" and has "${added ?? 'nothing'}"`;
}

async function differenceInPicture(tab, before, after, { webgl }) {
  if (before.picture === after.picture) return;
  const { pixels, delta } = await tab.run(comparePictures, before.picture, after.picture);
  if (!webgl && pixels <= noise.pixels && delta <= noise.delta) return;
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

async function comparePages(chromes, urls, { fast, diff }) {
  const scenes = [...atRest, ...inMotion].map((scene) => ({ scene, parts: inParts(scene, fast) }));
  const queue = scenes.toReversed().flatMap(({ parts }) => parts);   // the longest first
  const work = async (chrome) => {
    for (let part; part = queue.shift();) part.resolve(await comparePart(chrome, urls, part, diff));
  };
  const [results] = await Promise.all([
    Promise.all(scenes.map(({ scene, parts }) => report(scene, parts))),
    ...chromes.map(async (chrome) => {
      await requireWebGL(chrome);
      await Promise.all([work(chrome), work(chrome)]);   // one fills the other's waits
    }),
  ]);
  const problems = new Set(results.flatMap((result) => result.problems));
  problems.forEach((problem) => console.log(problem));
  return results.every((result) => result.matches) && !problems.size;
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
    allowPositionals: true, options: { help: given, fast: given, diff: value, page: value, chrome: value },
  });
  if (options.help) return void console.log(usage);
  if (extra.length) throw new Error(`one commit at a time, not also ${extra.join(' ')}`);
  if (options.diff && existsSync(options.diff) && readdirSync(options.diff).length) {
    throw new Error(`--diff needs a new or empty folder, and ${options.diff} has files`);
  }

  const chromePath = findChrome(options.chrome ?? process.env.CHROME);
  let chromes = [], interrupted;
  const stop = () => Promise.all(chromes.map((chrome) => chrome.stop()));
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => { interrupted = true; stop(); });
  const folder = mkdtempSync(join(tmpdir(), 'frames-'));
  try {
    const urls = preparePages(ref, options.page, folder);
    chromes = Array.from({ length: howMany() }, (_, n) => startChrome(chromePath, join(folder, `profile${n}`)));
    process.exitCode = await comparePages(chromes, urls, options) ? 0 : 1;
  } catch (error) {
    await new Promise(setImmediate);   // a signal that came while build.py --check ran is only seen now
    throw interrupted ? new Error('interrupted') : error;
  } finally {
    await stop();
    rmSync(folder, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(`frames.mjs: ${error.message}`);
  process.exit(2);
});
