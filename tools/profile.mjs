// Real monotonic timestamps, with no replacement clock or changes to production.
export function instrument() {
  const run = window.metrics = { frames: [], longTasks: [] };
  if (PerformanceObserver.supportedEntryTypes.includes('longtask')) {
    new PerformanceObserver(list => run.longTasks.push(...list.getEntries().map(e => e.duration))).observe({ type: 'longtask' });
  }
  const startup = Promise.withResolvers();
  run.started = startup.promise;
  window.Worker = class extends Worker {
    constructor(...args) {
      super(...args);
      run.start = performance.now();
      this.addEventListener('message', ({ data }) => {
        if (data === 'ready' || data?.buffers) {
          run.ready = performance.now();
          startup.resolve();
        } else if (data?.image) run.frames.push([this.take, performance.now(), performance.now() - this.sent, this.progress]);
      });
    }
    postMessage(data, transfer) {
      this.take = data.take;
      this.progress = data.progress;
      this.sent = performance.now();
      super.postMessage(data, transfer);
    }
  };
}

// Collect only at the boundaries. Repeated debugger calls perturb frame timing.
// Chrome's thread clock counts main-thread CPU, excluding worker and GPU time.
export async function profileOpening({ run, send }) {
  await run(() => {
    const timeout = new Promise((_, reject) => setTimeout(() => reject(Error('Worker failed to start')), 20000));
    return Promise.race([window.metrics.started, timeout]);
  });
  const { metrics } = await send('Performance.getMetrics');
  const cpu = metrics.find(m => m.name === 'TaskDuration');
  const ready = await send('Runtime.getHeapUsage');
  const opening = await run(report);
  const idle = await send('Runtime.getHeapUsage');
  return {
    ...opening,
    startupMainThreadCpuMs: +(cpu.value * 1000).toFixed(1),
    pageHeapReadyBytes: ready.usedSize,
    pageHeapIdleBytes: idle.usedSize,
  };
}

async function report() {
  const run = window.metrics;
  const deadline = performance.now() + 20000;
  while (performance.now() < deadline) {
    const last = run.frames.at(-1);
    if (last?.[0] === 1 && document.querySelector('canvas').hidden && performance.now() - last[1] > 300) break;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  if (!run.ready || run.frames.at(-1)?.[0] !== 1 || !document.querySelector('canvas').hidden) {
    throw new Error('The worker did not finish both greetings');
  }
  const percentile = (values, fraction) =>
    +values.sort((a, b) => a - b)[Math.floor((values.length - 1) * fraction)].toFixed(1);
  const intervals = run.frames.slice(1).flatMap(([take, time], i) =>
    take === run.frames[i][0] ? [time - run.frames[i][1]] : []);
  const pauses = run.frames.flatMap(([take, time, cost, progress], i) => {
    const previous = run.frames[i - 1];
    if (!previous || previous[0] !== take || time - previous[1] < 50) return [];
    return [{ take, progress: +progress.toFixed(3), intervalMs: Math.round(time - previous[1]), workerMs: Math.round(cost) }];
  });
  return {
    pauses,
    firstPaintMs: Math.round(performance.getEntriesByName('first-paint')[0]?.startTime),
    firstContentfulPaintMs: Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime),
    workerReadyMs: Math.round(run.ready - run.start),
    firstFrameMs: Math.round(run.frames[0][1]),
    frames: run.frames.length,
    medianIntervalMs: percentile(intervals, .5),
    p95IntervalMs: percentile(intervals, .95),
    worstIntervalMs: percentile(intervals, 1),
    p95WorkerMs: percentile(run.frames.map(f => f[2]), .95),
    longTasks: run.longTasks.length,
  };
}
