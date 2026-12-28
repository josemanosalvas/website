// Injected only in the standalone measurement page. Time the actual worker
// replies, including the transfer, without reading pixels back from the GPU.
export function observe() {
  const run = window.probe = { frames: [] };
  const url = URL.createObjectURL.bind(URL);
  // This barrier is deliberately absent from the homepage. Hold the image
  // until all earlier commands finish. Still only one request in flight.
  function fence(forceGL) {
    if (forceGL) Object.defineProperty(navigator, 'gpu', { value: undefined });
    const send = self.postMessage.bind(self);
    const get = OffscreenCanvas.prototype.getContext;
    // A nested timer adds about 4 ms to a poll. Yield a task without waiting for that timer.
    const { port1, port2 } = new MessageChannel();
    function waitForGPU() {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      return new Promise((resolve, reject) => {
        port1.onmessage = () => {
          const status = gl.clientWaitSync(sync, 0, 0);
          if (status === gl.TIMEOUT_EXPIRED) return port2.postMessage(null);
          port1.onmessage = null;
          gl.deleteSync(sync);
          if (status === gl.WAIT_FAILED) reject(Error('GPU fence failed'));
          else resolve();
        };
        port2.postMessage(null);
      });
    }
    let gl, queue;
    OffscreenCanvas.prototype.getContext = function (kind, ...args) {
      const context = get.call(this, kind, ...args);
      if (kind === 'webgl2') gl = context;
      if (kind === 'webgpu' && context) {
        const setup = context.configure.bind(context);
        context.configure = opts => { queue = opts.device.queue; setup(opts); };
      }
      return context;
    };
    self.postMessage = async (data, transfer) => {
      if (data?.image) {
        const start = performance.now();
        if (data.pose.stats?.backend === 'WebGPU') await queue.onSubmittedWorkDone();
        else await waitForGPU();
        data.fenceMs = performance.now() - start;
      }
      send(data, transfer);
    };
  }
  const forceGL = new URLSearchParams(location.search).has('gl');
  URL.createObjectURL = blob => url(blob.type === 'text/javascript' ?
    new Blob(['(' + fence + ')(' + forceGL + ');', blob], { type: blob.type }) : blob);
  window.Worker = class extends Worker {
    constructor(...args) {
      super(...args);
      // Match the original mesh resolution even if waiting for the GPU lowers the page's budget.
      this.pixels = Math.abs(Number(args[1].name));
      this.addEventListener('message', ({ data }) => {
        if (data?.buffers) run.local = true;
        if (data?.fenceMs != null && run.active && run.sent >= run.start) {
          const now = performance.now();
          run.frames.push({
            at: now, cost: now - run.sent, fence: data.fenceMs, input: run.input,
            pipeline: data.pose.stats?.backend ?? 'WebGL 2', take: run.take, pixels: data.image.width,
          });
        }
      });
    }
    postMessage(data, ...args) {
      if (data === 'leave') return super.postMessage(data, ...args);
      // Capture the latest sample consumed by this request. A later event
      // while the GPU is busy belongs to the next image.
      run.take = data.take;
      run.input = run.latest;
      run.latest = undefined;
      run.sent = performance.now();
      super.postMessage({ ...data, width: this.pixels }, ...args);
    }
  };
}

export async function measure(paced, greeting = false) {
  const run = window.probe;
  const next = window.requestAnimationFrame;
  const $ = selector => document.querySelector(selector);
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const stage = $('.stage');
  const ms = 1000 / 120;
  const callbacks = new Map();
  let id = 0, interrupted = false;
  const abort = () => { interrupted = true; };
  const cancel = window.cancelAnimationFrame;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) throw Error('Motion is reduced on this device.');
  if (run.local) throw Error('This browser draws on the page. Worker delivery timing is unavailable.');
  if ($('.explore').hidden) throw Error('The renderer is unavailable or still starting.');
  if ($('.views').hidden) $('.explore').click();
  if (greeting) {
    // Opening Letters cancels autoplay and returns even a half-finished
    // greeting to a known endpoint before the first stroke.
    $('[data-view=study]').click();
    $('.switch').click();
  } else {
    $('[data-view=engine]').click();
    $('.passes button').click();
    // Continuous input would keep a cold visit on WebGL. Bound the wait for fallback devices.
    const backend = $('.metrics div:nth-child(3) dd');
    const deadline = performance.now() + 3000;
    await wait(650);
    if (navigator.gpu && !new URLSearchParams(location.search).has('gl')) {
      while (backend.textContent !== 'WebGPU' && performance.now() < deadline) await wait(50);
    }
  }
  const box = stage.getBoundingClientRect();
  let stroke;
  const drag = (type, progress) => stage.dispatchEvent(new PointerEvent(type, {
    pointerId: 1, isPrimary: true, pointerType: 'mouse', button: 0,
    clientX: box.left + box.width * (.24 + .48 * progress), clientY: box.top + box.height * .45,
  }));
  function finish() {
    if (stroke == null) return;
    drag('pointermove', 1.02);
    drag('pointerup', 1.02);
    stroke = undefined;
  }
  const move = time => {
    if (greeting) {
      // Warm all four takes, then spend 2.5 seconds scrubbing each one.
      const position = time / (time < 0 ? 320 : 2500);
      const take = Math.floor(position);
      if (take !== stroke) {
        finish();
        stroke = take;
        drag('pointerdown', 0);
      }
      run.latest = performance.now();
      drag('pointermove', position - take);
      return;
    }
    const t = time * .004;
    const clientX = box.left + box.width * (.5 + .126 * Math.cos(t));
    const clientY = box.top + box.height * (.5 + .26 * Math.sin(t));
    // Verify the path during warm-up without forcing layout in the timed loop.
    if (time < 0 && !stage.contains(document.elementFromPoint(clientX, clientY))) {
      throw Error('The brush path is obstructed.');
    }
    run.latest = performance.now();
    stage.dispatchEvent(new PointerEvent('pointermove', {
      pointerId: 1, isPrimary: true, pointerType: 'mouse', clientX, clientY,
    }));
  };
  window.addEventListener('resize', abort);
  document.addEventListener('visibilitychange', abort);
  try {
    // Scripted pointer events cannot claim native capture.
    if (greeting) stage.setPointerCapture = () => {};
    // Warm the selected workload. Ignore setup and the first upload.
    for (let i = 0; i < 40 && !interrupted; i++) {
      move(i * 32 - 1280);
      await wait(32);
    }
    finish();
    if (paced) {
      // Separate workload test. The app still coalesces input and permits
      // one outstanding frame. This clock does not emulate a display.
      window.requestAnimationFrame = fn => { callbacks.set(++id, fn); return id; };
      window.cancelAnimationFrame = ticket => callbacks.delete(ticket);
    }
    run.frames = [];
    run.active = true;
    const start = run.start = performance.now();
    let due = start, ticks = 0;
    while (performance.now() - start < 10000 && !interrupted) {
      if (paced) {
        due += ms;
        if (due < performance.now()) due = performance.now();
        await wait(Math.max(0, due - performance.now()));
      } else await new Promise(resolve => next.call(window, resolve));
      const now = performance.now();
      move(Math.min(9999.99, now - start));
      if (paced) {
        const batch = [...callbacks.values()];
        callbacks.clear();
        batch.forEach(fn => fn(now));
      }
      ticks++;
    }
    if (interrupted) throw Error('Interrupted. Keep the window visible and the same size.');
    const duration = performance.now() - start;
    const frames = run.frames;
    if (frames.length < 10) throw Error('Too few images. Keep the test visible and retry.');
    const { pipeline, pixels } = frames[0];
    if (frames.some(f => f.pipeline !== pipeline || f.pixels !== pixels)) throw Error('Renderer changed. Run again.');
    if (greeting && new Set(frames.map(f => f.take)).size !== 4) throw Error('Incomplete greeting sequence.');
    const inputs = frames.filter(f => f.input >= start).map(f => f.at - f.input);
    if (!inputs.length) throw Error('No input samples reached the worker.');
    // At a word boundary the SVG takes over until the new drag has
    // travelled six CSS pixels. Keep those intervals in the overall rate.
    const gaps = [], changes = [];
    for (let i = 1; i < frames.length; i++) {
      const prev = frames[i - 1], frame = frames[i];
      const list = frame.take === prev.take ? gaps : changes;
      list.push(frame.at - prev.at);
    }
    const p95 = values => +values.sort((a, b) => a - b)[Math.floor((values.length - 1) * .95)].toFixed(2);
    return {
      workload: greeting ? 'Greeting' : 'Wool', pipeline, pixels, mode: paced ? '120 Hz workload' : 'Browser clock',
      seconds: +(duration / 1000).toFixed(2), inputsPerSecond: +(ticks * 1000 / duration).toFixed(1),
      imagesPerSecond: +(frames.length * 1000 / duration).toFixed(1),
      p95IntervalMs: p95(gaps), p95DeliveryMs: p95(frames.map(f => f.cost)),
      p95FenceWaitMs: p95(frames.map(f => f.fence)), p95InputToReplyMs: p95(inputs),
      worstIntervalMs: +Math.max(...gaps).toFixed(2),
      longestWordChangeMs: +Math.max(0, ...changes).toFixed(2),
      gapsOverTwoTicks: gaps.filter(gap => gap > 2 * duration / ticks).length,
    };
  } finally {
    run.active = false;
    finish();
    if (greeting) delete stage.setPointerCapture;
    window.requestAnimationFrame = next;
    window.cancelAnimationFrame = cancel;
    for (const fn of callbacks.values()) next.call(window, fn);
    stage.dispatchEvent(new PointerEvent('pointerleave', { pointerId: 1, isPrimary: true }));
    document.removeEventListener('visibilitychange', abort);
    window.removeEventListener('resize', abort);
  }
}
