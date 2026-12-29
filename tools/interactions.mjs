// Runs in the document through the same controlled clock as the outline checks.
export async function checkOpening(automatic, action) {
  const $ = s => document.querySelector(s);
  const stage = $('.stage'), canvas = $('canvas');
  const parts = ['.name', '.role', '.switch', 'header', 'footer'].map($);
  const opacity = node => Number(getComputedStyle(node).opacity);
  const controls = document.querySelectorAll('header :is(a,button), footer :is(a,button), .switch');
  function page(visible) {
    for (const node of parts) {
      if (opacity(node) !== +visible || !node.offsetHeight) {
        throw Error('Unexpected visibility of ' + (node.className || node.localName) + ' at ' + performance.now() + ' ms');
      }
    }
    for (const node of controls) {
      if (node.hidden) continue;
      const box = node.getBoundingClientRect();
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      if (node.contains(hit) !== visible) throw Error('Wrong pointer target at ' + (node.className || node.textContent));
    }
  }
  await __clock.rendered();
  await document.fonts.ready;
  // Exercise the narrow landscape grid with text wider than the default button.
  if (action === 'hover button') $('.say').style.letterSpacing = '.12em';
  await __clock.painted();
  // Compare the painted bounds, including transforms, from the very first frame.
  const box = stage.getBoundingClientRect();
  function checkPosition() {
    const rect = stage.getBoundingClientRect();
    if (opacity(stage) !== 1 || ['x', 'y', 'width', 'height'].some(key => rect[key] !== box[key])) {
      throw Error('Greeting moved, resized or faded at ' + performance.now() + ' ms: ' +
        JSON.stringify(box) + ' to ' + JSON.stringify(rect));
    }
  }
  // The spoken label changes at takeoff. Check the actual ink at each landing.
  const [hola, salu] = stage.querySelectorAll('.word');
  const plain = word => canvas.hidden && $('.spoken').textContent === word &&
    $('.next').textContent === (word === 'Hola' ? 'Salü' : 'Hola') &&
    [...(word === 'Hola' ? hola : salu).children, $('.ink rect')].every(node => !node.closest('[hidden]'));
  if (!plain('Hola') || !box.width || opacity(stage) !== 1) throw Error('Expected plain Hola on load');
  page(!automatic);
  if (!automatic) return;
  async function tick(ms) {
    __clock.set(performance.now() + ms);
    __clock.runTimers();
    __clock.runFrame();
    await __clock.rendered();
    checkPosition();
  }
  if (action?.startsWith('.')) {
    $(action).focus();
    if (document.activeElement !== $(action)) throw Error('Cannot focus ' + action);
    page(true);
    for (let i = 0; i < 8; i++) {
      await tick(500);
      if (!plain('Hola')) throw Error('Unexpected autoplay after ' + action);
      page(true);
    }
    return;
  }

  while (performance.now() < 200) await tick(50);
  if (canvas.hidden) throw Error('Opening did not start within 200 ms');
  if (action === 'tap') {
    stage.setPointerCapture = () => {};
    for (const type of ['pointerdown', 'pointerup']) {
      stage.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', pointerId: 1, isPrimary: true,
        clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 }));
    }
    checkPosition();
    await tick(16);
    await tick(600);
    page(true);
    if (!plain('Hola') || __clock.scheduled()) throw Error('Tap did not reverse the opening');
    return;
  }
  const hover = rect => stage.dispatchEvent(new PointerEvent('pointermove', {
    pointerType: 'mouse', isPrimary: true, clientX: rect.x + rect.width / 2, clientY: rect.y + rect.height / 2,
  }));
  hover(box);
  while (performance.now() < 2100 && !plain('Salü')) {
    page(false);
    await tick(50);
  }
  if (!plain('Salü')) throw Error('Expected Salü and Say Hola within 2100 ms');
  const started = [];
  for (let ms = 0; ms <= 600; ms += 20) {
    if (ms) await tick(20);
    if (!plain('Salü')) throw Error('Salü changed during the reveal');
    parts.forEach((node, i) => { if (opacity(node) > 0) started[i] ??= ms; });
  }
  page(true);
  const [name, role, button, header, footer] = started;
  if (!(name < role && role < Math.min(button, header, footer))) throw Error('Wrong reveal order at ' + started + ' ms');
  const width = $('.switch').offsetWidth;

  // A pointer passing over the opening leaves it alone. Once Say Hola is
  // available it should stay put for anyone about to activate it.
  if (action === 'focus after reveal') {
    $('.switch').focus();
    if (document.activeElement !== $('.switch')) throw Error('Cannot focus Say Hola');
  } else if (action === 'hover button') {
    $('.switch').dispatchEvent(new PointerEvent('pointermove', { pointerType: 'mouse', isPrimary: true }));
  }
  for (let ms = 650; ms <= 3300; ms += 50) {
    await tick(50);
    page(true);
    if ($('.switch').offsetWidth !== width) throw Error('Greeting button resized during the return');
    if (action || ms <= 1700) {
      if (!plain('Salü')) throw Error('Salü left early at ' + ms + ' ms after landing');
    } else if (ms >= 1900 && ms <= 3050 && canvas.hidden) throw Error('Missing return at ' + ms + ' ms after landing');
  }
  const finalWord = action ? 'Salü' : 'Hola';
  if (!plain(finalWord)) throw Error('Expected the opening to settle on ' + finalWord);
  await tick(4000);
  if (!plain(finalWord) || __clock.scheduled()) throw Error('Greeting replayed or kept drawing');
  page(true);
  if (action) {
    $('.switch').click();
    await tick(16);
    await tick(1400);
    if (!plain('Hola')) throw Error('Say Hola did not work after cancelling the automatic return');
  }
}

export async function checkInteraction(moving, webgl) {
  const $ = s => document.querySelector(s);
  const check = (ok, message) => { if (!ok) throw new Error(message); };
  const press = (node, key) => node.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  let now = performance.now();
  async function tick(ms = 1000) {
    __clock.set(now += ms);
    __clock.runTimers();
    __clock.runFrame();
    await __clock.rendered();
  }
  const pixels = () => {
    const ctx = new OffscreenCanvas(100, 48).getContext('2d', { willReadFrequently: true });
    ctx.drawImage($('canvas'), 0, 0, 100, 48);
    return ctx.getImageData(0, 0, 100, 48).data;
  };
  const stable = () => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight;
  const button = $('.switch'), mark = $('.explore'), canvas = $('canvas');
  button.focus();
  check(stable() && !button.hidden, 'Greeting outside viewport');
  check(!$('.spoken').hasAttribute('aria-live'), 'Autoplay should be silent');
  check(!$('.notice').textContent, 'Startup announced a view change');
  const area = $('.stage'), rect = area.getBoundingClientRect();
  const mouse = (type, x) => area.dispatchEvent(new PointerEvent(type, {
    isPrimary: true, pointerType: 'mouse', pointerId: 2, button: 0,
    clientX: rect.left + rect.width * x, clientY: rect.top + rect.height * .55,
  }));
  if (!webgl || !moving) {
    mouse('pointermove', .465);
    await tick();
    check(canvas.hidden, 'Static greeting reacted to hover');
    button.click();
    check(canvas.hidden && $('.spoken').textContent === 'Salü', 'Static greeting failed');
    button.click();
    if (!webgl) {
      check(mark.hidden && $('.inspect').hidden, 'Unusable controls exposed without WebGL');
      return;
    }
  } else {
    press(button, 'ArrowRight');
    await tick(16);
    check($('.notice').textContent.includes('letter 1'), 'Missing selected-letter announcement');
    await tick();
    await tick();

    area.setPointerCapture = () => {};
    async function hover(x) {
      mouse('pointermove', x);
      await tick(16);
      await tick(600);
      await tick(1500);
      const data = pixels();
      check(!canvas.hidden && !__clock.scheduled(), 'Hover expired or kept drawing after settling');
      for (const col of [10, 46, 64, 86]) {
        let solid = 0;
        for (let row = 0; row < 46; row++) if (data[4 * (row * 100 + col) + 3] > 200) solid++;
        check(solid > 3, 'Hover missed a letter at column ' + col + ' with the mouse at ' + x);
      }
      return data;
    }
    const left = await hover(.12);
    const right = await hover(.84);
    check(right.some((v, i) => Math.abs(v - left[i]) > 75), 'Letters did not follow the mouse');
    mouse('pointerleave', 1.1);
    await tick(16);
    await tick();
    check(canvas.hidden && !__clock.scheduled(), 'Hover did not return to ink');
    await tick(30001);
    check(canvas.width === 1 && canvas.height === 1, 'Idle greeting retained its full-size bitmap');

    const send = (type, dx = 0) => area.dispatchEvent(new PointerEvent(type, {
      isPrimary: true, pointerType: 'touch', pointerId: 1, button: 0,
      clientX: rect.left + rect.width * .465 + dx, clientY: rect.top + rect.height * .55,
    }));
    async function interruptHold(view) {
      send('pointerdown');
      await tick(180);
      await tick(300);
      const held = pixels();
      await tick(400);
      send('pointerup');
      await tick(204);
      check($('[data-view=' + view + ']').getAttribute('aria-pressed') === 'true', 'Hold missed ' + view);
      press(button, 'Escape');
      await tick(16);
      await tick(122);
      check(!canvas.hidden && __clock.scheduled() && pixels().every((v, i) => v === held[i]),
        'Closing ' + view + ' skipped the lifted word');
      await tick(210);
      check(pixels().every((v, i) => i % 4 !== 3 || v < 40), 'Letters did not fade back to ink');
      await tick(100);
      check(canvas.hidden && !__clock.scheduled(), 'Interrupted hold kept drawing');
    }
    await interruptHold('andes');
    // Exercise all four transitions so the subsequent flag checks start
    // at the first clock again.
    for (let pair = 0; pair < 2; pair++) {
      await hover(.465);
      mouse('pointerdown', .465);
      mouse('pointerup', .465);
      await tick(16);
      await tick(3000);
      check(canvas.hidden && $('.spoken').textContent === 'Salü', 'Click during hover did not change words');
      if (!pair) {
        await interruptHold('engine');
        send('pointerdown');
        await tick(180);
        await tick(300);
        await tick(400);
        send('pointerup');
        await tick(280);
        check(!$('.instrument').hidden && !canvas.hidden && __clock.scheduled(), 'Holding the wool did not open Engine');
        await tick();
        check(/KiB Brotli/.test($('.weight').innerText), 'Missing compressed page size');
        press(button, 'Escape');
        await tick(16);
        await tick(160);
        check(!canvas.hidden && __clock.scheduled(), 'Wool snapped back to the greeting');
        mark.click();
        await tick(16);
        check(!$('.seam').hidden, 'Switching during close replayed the greeting');
        press(button, 'Escape');
        await tick(16);
        await tick();
        check(canvas.hidden && $('.spoken').textContent === 'Salü', 'Wool did not return home');
      }
      await hover(.12);
      mouse('pointerdown', .12);
      mouse('pointermove', .47);
      await tick(16);
      await tick(300);
      check(!canvas.hidden && $('.spoken').textContent === 'Salü', 'Drag skipped the transition');
      mouse('pointerup', .47);
      await tick(16);
      await tick(2000);
      check(canvas.hidden && $('.spoken').textContent === 'Hola', 'Hover blocked scrubbing');
    }

    // Moving away, cancelling or tapping must never trigger the long press.
    for (const slide of [false, true]) {
      send('pointerdown');
      await tick(180);
      if (slide) send('pointermove', 80);
      else send('pointercancel');
      await tick(800);
      check($('.views').hidden, 'Accidental long press');
      if (slide) send('pointerup', 80);
      await tick();
      await tick();
    }
    send('pointerdown');
    await tick(180);
    await tick(270);
    await tick(460);
    await tick();
    check($('[data-view=andes]').getAttribute('aria-pressed') === 'true', 'Holding the sun did not open Ecuador');
    send('pointerup');
    press(button, 'Escape');
    await tick(16);
    await tick();
    check(canvas.hidden && $('.spoken').textContent === 'Hola', 'Sun did not return home');
  }
  // Close the study before the first image comes back from the worker.
  mark.click();
  __clock.runFrame();
  press(document.activeElement, 'Escape');
  await __clock.rendered();
  await tick();
  check(canvas.hidden && !__clock.scheduled(), 'Late study frame replaced the greeting');
  mark.click();
  await tick(16);
  if (moving) {
    await tick(250);
    check(__clock.scheduled() && $('.seam').hidden, 'Letter did not lift before the cut');
  }
  await tick();
  check(!canvas.hidden && stable(), 'Letter inspector did not fit');
  for (const key of document.querySelectorAll('.letters button')) {
    key.click();
    await tick();
    check(key.getAttribute('aria-pressed') === 'true' && /[0-9] triangles/.test($('.caption').textContent), 'Missing mesh');
  }
  const split = $('.split');
  const adjust = async (input, value) => {
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await tick();
  };
  split.focus();
  await tick(16);
  await tick();
  const zoom = () => $('.stage').style.getPropertyValue('--zoom');
  check(zoom() === '1', 'Keyboard focus did not magnify the mesh');
  split.blur();
  await tick(16);
  await tick();
  check(zoom() === '0' && !__clock.scheduled(), 'Magnifier did not settle');
  const box = area.getBoundingClientRect();
  area.setPointerCapture = () => {};
  const gesture = type => area.dispatchEvent(new PointerEvent(type, {
    pointerType: 'touch', isPrimary: true, pointerId: 2, button: 0,
    clientX: box.left + box.width / 2, clientY: box.top + box.height / 2,
  }));
  gesture('pointerdown');
  await tick(16);
  await tick();
  check(zoom() === '1', 'Touch did not magnify the mesh');
  gesture('pointercancel');
  await tick(16);
  await tick();
  check(zoom() === '0' && !__clock.scheduled(), 'Cancelled touch left the magnifier open');
  await adjust(split, 0);
  const painted = pixels();
  await adjust(split, 100);
  check(pixels().some((v, i) => Math.abs(painted[i] - v) > 75), 'The mesh never appeared');
  async function openEngine() {
    $('[data-view=engine]').click();
    // The controlled clock still holds the previous image until the next tick.
    const stats = $('.metrics');
    const height = stats.offsetHeight;
    check(height && getComputedStyle(stats).visibility === 'hidden', 'Stats over the previous view');
    await tick(16);
    check(getComputedStyle(stats).visibility === 'visible' && stats.offsetHeight === height,
      'First Engine frame missing stats or shifting layout');
  }
  await openEngine();
  await tick();
  await tick();
  const readings = document.querySelectorAll('.metrics dd');
  const modes = document.querySelectorAll('.passes button');
  check(stable() && !$('.instrument').hidden, 'Engine outside viewport');
  check(/^(WebGPU|WebGL 2)$/.test(readings[2].textContent) && / ms$/.test(readings[3].textContent), 'No worker round trip');
  const count = i => Number(readings[i].textContent.replaceAll(',', ''));
  check(count(0) > 0 && count(1) === count(0) + 8192, 'Wrong wool counts');
  async function keyboardStroke(button, initial, name) {
    press(button, 'ArrowRight');
    await tick(16);
    await tick(300);
    const ring = getComputedStyle(area, '::after');
    const x = parseFloat(ring.left) / area.offsetWidth;
    check(ring.content !== 'none' && ring.pointerEvents === 'none' && Math.abs(x - .4) < .01,
      'Brush indicator missed the stroke on ' + name);
    check(pixels().some((v, i) => Math.abs(v - initial[i]) > 10), 'No keyboard response on ' + name);
    await tick(600);
    await tick();
    await tick();
    check(getComputedStyle(area, '::after').content === 'none', 'Brush indicator left on ' + name);
    check(!__clock.scheduled() && pixels().every((v, i) => v === initial[i]), name + ' did not return to rest');
  }
  const wool = pixels();
  await keyboardStroke(modes[0], wool, 'Wool');
  modes[1].click();
  await tick();
  const normals = pixels();
  check(normals.some((v, i) => Math.abs(v - wool[i]) > 75), 'Normals did not change the shading');
  modes[2].click();
  await tick();
  check(count(0) === 12448 && count(1) === 8192 && readings[2].textContent === 'Wasm SIMD', 'Wrong wireframe');
  check($('.notice').textContent === modes[2].getAttribute('aria-description'), 'Missing keyboard hint for Mesh');
  const mesh = pixels();
  check(mesh.some((v, i) => Math.abs(v - normals[i]) > 75), 'No wireframe');
  await keyboardStroke(modes[2], mesh, 'Mesh');
  $('[data-view=andes]').click();
  await tick(16);
  await tick();
  const day = $('.daylight input');
  const localMinute = () => 19 * 60 + Math.floor(now / 60000);
  check(day.valueAsNumber === localMinute(), 'Wrong time in Ecuador on entry');
  await tick(60000);
  check(day.valueAsNumber === localMinute(), 'Ecuador did not follow the clock');
  press($('[data-view=andes]'), 'ArrowRight');
  check(day.valueAsNumber === localMinute() + 15 && $('.notice').textContent === day.getAttribute('aria-valuetext'), 'Missing sunlight feedback');
  press(day, 'ArrowLeft');
  check(day.valueAsNumber === localMinute(), 'Slider arrow did not move 15 minutes');
  await adjust(day, 0);
  const midnight = pixels();
  await tick(60000);
  check(day.value === '0' && !__clock.scheduled(), 'Clock took over the manual time');
  await adjust(day, 1440);
  check(pixels().every((v, i) => midnight[i] === v), 'Midnight did not wrap');
  await adjust(day, 720);
  check(pixels().some((v, i) => Math.abs(midnight[i] - v) > 80), 'Night looks like noon');
  await adjust(day, 360);
  const dawn = pixels();
  await adjust(day, 1080);
  const dusk = pixels();
  check(dawn[3] === 0 && dusk[3] === 0 && dusk[4 * 2450 + 3] > 240, 'Landscape silhouette lost');
  check(dusk.some((v, i) => Math.abs(dawn[i] - v) > 50), 'Sun did not move');
  check(stable(), 'Landscape outside viewport');
  await openEngine();
  check(count(0) > 0 && count(1) === count(0) + 8192, 'Stale Mesh stats on return from Ecuador');
  $('[data-view=andes]').click();
  check(day.valueAsNumber === localMinute(), 'Reopening Ecuador did not restore local time');
  $('[data-view=watch]').click();
  await tick(16);
  await tick();
  press($('[data-view=watch]'), 'ArrowRight');
  await tick(16);
  await tick();
  check($('[data-watch="2"]').getAttribute('aria-pressed') === 'true', 'Cannot open movement');
  press($('[data-view=watch]'), 'ArrowUp');
  check($('.notice').textContent === 'Forward one tooth', 'Missing winding feedback');
  check(stable(), 'Watch outside viewport');
  press(document.activeElement, 'Escape');
  await tick(16);
  await tick();
  check(canvas.hidden && document.activeElement === mark, 'Escape did not restore focus and ink');
  check($('.spoken').textContent === 'Hola' && $('.controls').hidden, 'Wrong greeting on return');
  check(!__clock.scheduled(), 'Still rendering at rest');
}

// Keep the worker and its real buffer transfer, then fail WebGL on the page too.
export function blockGraphics() {
  const url = URL.createObjectURL.bind(URL);
  URL.createObjectURL = blob => blob.type === 'text/javascript'
    ? url(new Blob(['self.OffscreenCanvas = undefined;', blob], { type: blob.type })) : url(blob);
  const get = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
    if (kind === 'webgl2') {
      window.triedLocalRenderer = true;
      return null;
    }
    return get.call(this, kind, ...args);
  };
}

export async function checkResolution(fixed) {
  const $ = selector => document.querySelector(selector);
  const button = $('.switch'), canvas = $('canvas');
  await __clock.rendered();
  await __clock.painted();
  let now = 0;
  async function frame(cost, step = 32) {
    __clock.set(now += step);
    __clock.runFrame();
    // The worker replies asynchronously. Only its measured cost changes.
    __clock.set(now + cost);
    await __clock.rendered();
  }
  async function greeting(cost = 1) {
    button.click();
    await frame(cost);
    if (canvas.hidden) throw Error('No greeting to measure');
    const width = canvas.width;
    if (cost > 1) for (let i = 0; i < 16; i++) await frame(cost);
    await frame(cost, 3000);
    if (!canvas.hidden) throw Error('Greeting did not settle');
    return width;
  }
  const full = await greeting();
  for (const view of fixed ? [] : ['study', 'andes', 'watch', 'engine']) {
    const tab = $('[data-view=' + view + ']');
    async function visit(cost) {
      $('.explore').click();
      tab.click();
      for (let i = 0; i < 16; i++) {
        tab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        await frame(cost);
      }
      const width = canvas.width;
      button.click();
      await frame(cost);
      await frame(cost, 1000);
      return width;
    }
    const first = await visit(24);
    if (await greeting() !== full) throw Error(view + ' lowered greeting resolution');
    if (view === 'study') continue; // The magnifier has a 1,400 px minimum.
    if (first !== full) throw Error(view + ' inherited another view’s resolution');
    if (await visit(1) >= first) throw Error(view + ' ignored slow frames');
    if (await visit(1) !== first) throw Error(view + ' failed to recover');
  }
  if (!fixed) {
    const andes = $('[data-view=andes]');
    async function repeat(cost, step) {
      andes.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      await frame(cost, step);
      return canvas.width;
    }
    $('.explore').click();
    andes.click();
    for (let i = 0; i < 16; i++) {
      if (await repeat(24) !== full) throw Error('Resolution changed during key repeat');
    }
    $('[data-view=watch]').click();
    await frame(1);
    if (canvas.width !== full) throw Error('Slow Ecuador frames lowered clock resolution');
    andes.click();
    const reduced = await repeat(1);
    if (reduced >= full) throw Error('Tab switch ignored slow frames');
    for (let i = 0; i < 16; i++) {
      if (await repeat(1) !== reduced) throw Error('Recovered during key repeat');
    }
    if (await repeat(1, 500) !== full) throw Error('No recovery between gestures');
    button.click();
    await frame(1);
    await frame(1, 1000);
  }
  await greeting(24);
  const next = await greeting();
  if (fixed && next !== full) throw Error('GPU timing changed benchmark resolution');
  if (!fixed && next >= full) throw Error('Slow greetings no longer lower resolution');
}

// Inspect the actual coloured cloth, which the monochrome outline test cannot see.
export async function checkFlags(durations) {
  const canvas = document.querySelector('canvas');
  const ctx = new OffscreenCanvas(960, 456).getContext('2d', { willReadFrequently: true });
  async function read(take, ms, x, y, width, height) {
    await window.scrub(ms / durations[take]);
    ctx.clearRect(0, 0, 960, 456);
    ctx.drawImage(canvas, 0, 0, 960, 456);
    return ctx.getImageData(x, y, width, height).data;
  }
  const matches = (a, b) => !a.some((v, i) => Math.abs(v - b[i]) > 2);
  await window.scrub(0);
  // At this scale the Swiss square is 72 px across. The white cross fills
  // (2 × 20 × 6 − 6²) / 32² of the fabric. Allow for folds and antialiasing.
  async function swiss(ms) {
    const flag = await read(0, ms, 661, 35, 72, 92);
    let white = 0, red = 0;
    for (let i = 0; i < flag.length; i += 4) {
      if (flag[i + 3] < 200) continue;
      if (flag[i + 1] > 120 && flag[i + 2] > 120) white++;
      if (flag[i] > 120 && flag[i + 1] < 65 && flag[i + 2] < 65) red++;
    }
    if (Math.abs(white - 1033) > 65 || red < 3600) throw new Error('Incorrect Swiss flag at ' + ms + ' ms');
    return flag;
  }
  const flag = await swiss(1350);
  const hold = [flag, await swiss(1400), await swiss(1600), await swiss(1655)];
  // Probe the top edge just inside each end. A moving highlight alone
  // must not pass for motion, or let the seam wander away from the pole.
  function travel(x) {
    const rows = hold.map(data => {
      for (let y = 0; y < 92; y++) if (data[4 * (72 * y + x) + 3] > 180) return y;
      throw Error('Missing cloth at column ' + x);
    });
    return Math.max(...rows) - Math.min(...rows);
  }
  if (travel(2) > 1 || travel(66) < 2) throw Error('Swiss flag must stay pinned and flutter at the free edge');
  await window.scrub(1740 / durations[0]);
  if (!matches(flag, await swiss(1350))) throw new Error('The Swiss cross drifts when rewinding');
  for (let take = 0; take < 3; take++) {
    await window.scrub(1);
    await window.scrub(0);
  }
  async function ecuador() {
    // The condor is dark against yellow and the green landscape sits over blue.
    // Look inside the central third, clear of both the pole and the letters.
    const data = await read(3, 870, 707, 55, 35, 60);
    let condor = 0, valley = 0;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i], g = data[i + 1], b = data[i + 2];
      if (data[i + 3] < 200) continue;
      if (i < 4 * 35 * 27 && Math.max(r, g, b) < 130) condor++;
      if (g > r + 20 && g > b + 10) valley++;
    }
    if (condor < 3 || valley < 3) throw new Error('Missing Ecuadorian arms on the flag');
    return data;
  }
  const forward = await ecuador();
  await window.scrub(1100 / durations[3]);
  if (!matches(forward, await ecuador())) throw new Error('The arms drift when rewinding');
}

// Only the WebGPU tests get a way to destroy the worker's actual GPU device.
// Keep control messages separate from the controlled clock's image requests.
export function allowDeviceLoss(software) {
  function capture(software) {
    if (!self.GPUAdapter) return;
    // Only this test worker may use the software adapter. The actual page
    // must still reject it. Run the packed pipelines all the way to a draw.
    if (software) {
      Object.defineProperty(GPUAdapterInfo.prototype, 'isFallbackAdapter', {
        get() { return this.architecture !== 'swiftshader'; },
      });
    }
    let device, compute, opened, requests = 0;
    const discover = GPU.prototype.requestAdapter;
    GPU.prototype.requestAdapter = function (...args) {
      requests++;
      return discover.apply(this, args);
    };
    const ready = new Promise(resolve => { opened = resolve; });
    // Advance only the idle deadline. The actual WebGL and WebGPU targets
    // must shrink, and the next brush stroke must recreate them.
    const surfaces = new Set();
    const get = OffscreenCanvas.prototype.getContext;
    OffscreenCanvas.prototype.getContext = function (type, ...args) {
      if (type === 'webgl2' || type === 'webgpu') surfaces.add(this);
      if (type === 'webgpu') compute = this;
      return get.call(this, type, ...args);
    };
    // Hold one completion until the page leaves Engine. Signal the test
    // when the *next* frame is waiting for it, before closing the view.
    let blocked, release, waiting;
    const done = GPUQueue.prototype.onSubmittedWorkDone;
    GPUQueue.prototype.onSubmittedWorkDone = function () {
      return blocked ?? done.call(this);
    };
    let idle, offset = 0;
    const timer = self.setTimeout, now = performance.now.bind(performance);
    performance.now = () => now() + offset;
    self.setTimeout = (fn, ms, ...args) => {
      if (waiting && fn === self.onmessage && ms === 1) {
        waiting.postMessage(true);
        waiting = null;
      }
      if (ms !== 30000) return timer(fn, ms, ...args);
      idle = fn;
    };
    const request = GPUAdapter.prototype.requestDevice;
    GPUAdapter.prototype.requestDevice = async function (...args) {
      device = await request.apply(this, args);
      opened();
      return device;
    };
    self.addEventListener('message', e => {
      if (e.data === 'requests') {
        e.stopImmediatePropagation();
        e.ports[0].postMessage(requests);
        return;
      }
      if (e.data === 'warm') {
        e.stopImmediatePropagation();
        ready.then(() => e.ports[0].postMessage(!compute));
        return;
      }
      if (e.data === 'block') {
        e.stopImmediatePropagation();
        offset += 100;
        blocked = new Promise(resolve => { release = resolve; });
        waiting = e.ports[0];
        return;
      }
      if (e.data === 'leave' && blocked) {
        blocked = null;
        release();
      }
      if (e.data === 'surface') {
        e.stopImmediatePropagation();
        e.ports[0].postMessage([compute.width, compute.height]);
        return;
      }
      if (e.data === 'idle') {
        e.stopImmediatePropagation();
        offset += 30001;
        idle?.();
        e.ports[0].postMessage([...surfaces].map(c => [c.width, c.height]));
        return;
      }
      if (e.data !== 'lose-device') return;
      e.stopImmediatePropagation();
      device.destroy();
    });
  }
  const url = URL.createObjectURL.bind(URL);
  URL.createObjectURL = blob => blob.type === 'text/javascript' ?
    url(new Blob(['(' + capture + ')(' + software + ');', blob], { type: blob.type })) : url(blob);
  const send = Worker.prototype.postMessage;
  Worker.prototype.postMessage = function (...args) {
    window.probeWorker = command => new Promise(resolve => {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = e => { port1.close(); resolve(e.data); };
      Object.getPrototypeOf(Worker.prototype).postMessage.call(this, command, [port2]);
    });
    window.loseDevice = () => Object.getPrototypeOf(Worker.prototype).postMessage.call(this, 'lose-device');
    send.apply(this, args);
  };
}

// A working WebGL fallback would mask a broken compute shader in the regular suite.
export async function checkGPU(direct) {
  const $ = s => document.querySelector(s);
  let now = 0;
  async function frame(ms = 16) {
    __clock.set(now += ms);
    __clock.runTimers();
    __clock.runFrame();
    await __clock.rendered();
  }
  const canvas = $('canvas');
  const ctx = new OffscreenCanvas(192, 96).getContext('2d', { willReadFrequently: true });
  function snapshot() {
    ctx.clearRect(0, 0, 192, 96);
    ctx.drawImage(canvas, 0, 0, 192, 96);
    return ctx.getImageData(0, 0, 192, 96).data;
  }
  await __clock.rendered();
  await document.fonts.ready;
  await __clock.painted();
  async function checkRequests(count, phase) {
    const n = await Promise.race([window.probeWorker('requests'), __clock.wait(3000)]);
    if (n == null) throw Error('Expected WebGPU, got no reply from the worker');
    if (n !== count) throw Error('WebGPU requests ' + phase + ': expected ' + count + ', got ' + n);
  }
  if (!direct) {
    for (const ms of [100, 2000, 1900, 1500]) await frame(ms);
    await __clock.wait(700);
    if (!canvas.hidden || $('.spoken').textContent !== 'Hola') throw Error('Greeting did not return to Hola');
    await checkRequests(0, 'after autoplay');
  }
  $('.explore').click();
  if (!direct) {
    await frame();
    await checkRequests(0, 'during the Letters reveal');
    await frame(650);
    const warm = await Promise.race([window.probeWorker('warm'), __clock.wait(5000)]);
    if (warm == null) throw Error('Expected WebGPU, got no device in Letters');
    if (!warm) throw Error('Letters allocated the Engine surface');
  }
  $('[data-view=engine]').click();
  if (direct) {
    await frame();
    await frame();
    $('.switch').click();
    // Hold the return animation so only the leave message can cancel discovery.
    await __clock.wait(1100);
    await checkRequests(0, 'after leaving early');
    await frame();
    await frame(400);
    $('.explore').click();
    $('[data-view=engine]').click();
  }
  const renderer = () => $('.metrics div:nth-child(3) dd').textContent;
  const area = $('.stage');
  // A second stroke should cancel a cold start or defer an in-progress handoff.
  for (let stroke = 0; stroke < 2; stroke++) {
    for (let i = 0; i < 16; i++) {
      const box = area.getBoundingClientRect();
      area.dispatchEvent(new PointerEvent('pointermove', {
        pointerType: 'mouse', isPrimary: true,
        clientX: box.left + box.width * (.37 + .01 * i), clientY: box.top + box.height * .5,
      }));
      await frame();
      if (renderer() !== 'WebGL 2') throw Error('Changed renderer during stroke ' + (stroke + 1));
      await __clock.wait(16);
    }
    if (direct && stroke) await __clock.wait(1100);
    await checkRequests(direct ? 0 : 1, 'during the brush stroke');
    area.dispatchEvent(new PointerEvent('pointerleave'));
    await frame(1000);
  }
  for (let i = 0; i < 300 && renderer() !== 'WebGPU'; i++) {
    await __clock.wait(20);
    await frame();
  }
  if (renderer() !== 'WebGPU') throw Error('Expected WebGPU, got ' + renderer());
  await checkRequests(1, 'after the handoff');
  await frame();
  const before = snapshot();
  if (!before.some(v => v)) throw Error('Empty WebGPU image');
  const box = area.getBoundingClientRect();
  const clientX = box.left + .37 * box.width, clientY = box.top + .5 * box.height;
  document.elementFromPoint(clientX, clientY).dispatchEvent(new PointerEvent('pointermove', {
    pointerType: 'mouse', isPrimary: true, clientX, clientY, bubbles: true,
  }));
  for (let i = 0; i < 16; i++) await frame();
  if (!snapshot().some((v, i) => Math.abs(v - before[i]) > 60)) throw Error('No brush response');
  area.dispatchEvent(new PointerEvent('pointerleave'));
  async function checkRest() {
    for (let i = 0; i < 100 && __clock.scheduled(); i++) await frame();
    if (__clock.scheduled() || renderer() !== 'WebGPU' || snapshot().some((v, i) => v !== before[i])) {
      throw Error('WebGPU wool did not return to rest');
    }
  }
  await checkRest();
  const surfaces = await Promise.race([window.probeWorker('idle'), __clock.wait(5000)]);
  if (!surfaces) throw Error('Idle renderer did not reply');
  if (surfaces.length !== 2 || surfaces.flat().some(size => size !== 1)) throw Error('Idle renderer kept ' + surfaces);
  if (snapshot().some((v, i) => v !== before[i])) throw Error('Idle cleanup blanked the visible wool');
  $('.passes button').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  await frame();
  await frame(300);
  if (!snapshot().some((v, i) => Math.abs(v - before[i]) > 10)) throw Error('No keyboard brush response');
  await frame(600);
  await checkRest();
  // Interrupt a frame waiting on the GPU. Its cancellation must unblock
  // the page without recreating the surface that leave just released.
  const waiting = window.probeWorker('block');
  $('.passes button').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  await frame();
  __clock.set(now += 16);
  __clock.runFrame();
  if (!await Promise.race([waiting, __clock.wait(3000)])) throw Error('No frame queued behind the brush');
  $('.switch').click();
  await __clock.rendered();
  const size = await Promise.race([window.probeWorker('surface'), __clock.wait(5000)]);
  if (!size) throw Error('No reply after leaving Engine');
  if (size.some(n => n !== 1)) throw Error('Queued frame reopened Engine at ' + size);
  await frame();
  await frame(400);
  if (!canvas.hidden) throw Error('Engine did not close');
  $('.explore').click();
  $('[data-view=engine]').click();
  await frame();
  await checkRest();
  window.loseDevice();
  for (let i = 0; i < 200 && renderer() !== 'WebGL 2'; i++) {
    await __clock.wait(10);
    await frame();
  }
  await frame();
  const fallback = snapshot();
  if (renderer() !== 'WebGL 2' || !fallback.some(v => v)) throw Error('No fallback after device loss');
  // Both renderers use identical geometry and dye. A few edge pixels can
  // differ by rasterizer. A visible jump across the whole surface cannot.
  let error = 0, count = 0;
  for (let i = 0; i < before.length; i += 4) {
    if (before[i+3] < 250 || fallback[i+3] < 250) continue;
    for (let c = i; c < i+3; c++) error += Math.abs(before[c] - fallback[c]);
    count += 3;
  }
  if (!count || error / count > 3) throw Error('Wool colour jump of ' + error / count + ' levels');
  return (error / count).toFixed(2);
}

// Send input through Chrome. Dispatching events on the stage directly skips
// hit testing and the browser's decision to take over a drag for scrolling.
export async function checkEngineInput({ run, send }) {
  await run(async () => {
    document.querySelector('[data-view=engine]').click();
    __clock.set(performance.now() + 600);
    __clock.runFrame();
    await __clock.rendered();
    window.stroke = [];
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
      document.querySelector('.stage').addEventListener(type, e => {
        if (e.isTrusted) stroke.push(type);
      });
    }
  });
  const sizes = [[1440, 900], [1440, 720], [1280, 720], [1280, 701], [1024, 600], [768, 1024],
    [620, 520], [600, 511], [500, 900], [499, 786], [499, 666], [499, 660], [480, 641],
    [480, 568], [390, 844], [320, 568], [390, 480], [320, 480]];
  for (const [width, height] of sizes) {
    const mobile = width < 500;
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    await send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: 2 });
    const { x, y } = await run(async () => {
      await __clock.painted();
      const stats = document.querySelector('.metrics');
      const modes = document.querySelectorAll('.passes button');
      const wool = stats.getBoundingClientRect();
      for (const mode of [2, 0]) {
        modes[mode].click();
        __clock.runFrame();
        await __clock.rendered();
        const box = stats.getBoundingClientRect();
        const value = stats.querySelector('div:nth-child(3) dd');
        if (mode === 2 && value.textContent !== 'Wasm SIMD') throw Error('Mesh failed to render');
        if (box.top !== wool.top || box.height !== wool.height || value.scrollWidth > value.clientWidth) {
          throw Error('Engine stats moved or overflowed at ' + innerWidth + 'x' + innerHeight);
        }
      }
      const stage = document.querySelector('.stage');
      const { left, top, width, height } = stage.getBoundingClientRect();
      const page = document.scrollingElement;
      if (page.scrollHeight > innerHeight || page.scrollWidth > innerWidth) {
        throw Error('Engine overflow at ' + innerWidth + 'x' + innerHeight);
      }
      const timing = document.querySelector('.metrics [title]');
      const label = timing.getBoundingClientRect();
      if (!timing.contains(document.elementFromPoint(label.left + 5, label.top + 5))) {
        throw Error('Timing tooltip blocked at ' + innerWidth);
      }
      for (const u of [.37, .5, .63]) for (const v of [.3, .5, .7]) {
        if (!stage.contains(document.elementFromPoint(left + width * u, top + height * v))) {
          throw Error('Obstructed brush at ' + innerWidth + 'x' + innerHeight);
        }
      }
      stroke.length = 0;
      return { x: left + width * .37, y: top + height * .4 };
    });
    if (!mobile) {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      if (!await run(() => stroke.includes('pointermove'))) throw Error('Mouse missed the wool at ' + width);
      continue;
    }
    for (const vertical of [true, false]) {
      await run(() => { stroke.length = 0; });
      const touch = (type, ...touchPoints) => send('Input.dispatchTouchEvent', { type, touchPoints });
      await touch('touchStart', { x, y });
      for (let d = 5; d <= 60; d += 5) await touch('touchMove', vertical ? { x, y: y + d } : { x: x + d, y });
      await touch('touchEnd');
      const events = await run(() => stroke);
      if (events[0] !== 'pointerdown' || !events.includes('pointermove') || events.at(-1) !== 'pointerup' || events.includes('pointercancel')) {
        throw Error('Incomplete ' + (vertical ? 'vertical' : 'horizontal') + ' stroke at ' + width + ': ' + events);
      }
    }
  }
  // On very short screens scrolling is preferable to losing the model.
  for (const [width, height] of [[620, 520], [600, 511], [320, 480], [320, 320]]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 });
    await run(async () => {
      await __clock.painted();
      for (const tab of document.querySelectorAll('[data-view]')) {
        tab.click();
        const stage = document.querySelector('.stage');
        if (!stage.offsetWidth || !stage.offsetHeight) throw Error('Collapsed ' + tab.dataset.view);
        if (innerHeight >= 480 && document.scrollingElement.scrollHeight > innerHeight) {
          throw Error(tab.dataset.view + ' overflow at ' + innerWidth + 'x' + innerHeight);
        }
      }
    });
  }
}
