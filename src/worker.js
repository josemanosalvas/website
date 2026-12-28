import { models, advanceMesh } from './models.js';
import { renderer } from './stage.js';
import { openDevice, woolDevice } from './gpu.js';
import { enginePose } from './engine.js';
import { scene } from './timeline.js';

export function work() {
  const canvas = typeof OffscreenCanvas === 'function' && new OffscreenCanvas(1, 1);
  // Keep the same detail through a resize so a scrub always retraces the same fibres.
  const width = Math.abs(Number(self.name)) || 2304;

  // Only the implicit strokes grow dynamically. Grids and fibres are
  // already written directly into their final GPU buffers.
  function pack(mesh) {
    return Array.isArray(mesh.points)
      ? { points: new Float32Array(mesh.points), faces: new Uint16Array(mesh.faces) }
      : mesh;
  }

  // The first upload keeps no copy. Rebuild the fibres one batch at a time,
  // so WebGL can keep drawing until WebGPU takes over.
  async function thread() {
    const job = models.fibres.start(width);
    let mesh;
    while (!(mesh = advanceMesh(job, performance.now() + 2))) await new Promise(next => setTimeout(next));
    return mesh;
  }

  const jobs = {};
  // Negative width means reduced motion. Build only on demand in that case.
  const opening = Number(self.name) < 0 ? [] : ['flag', 'S', 'a', 'wool', 'dot', 'l', 'u',
    'pen', 'clip', 'collar', 'o', 'H', 'condor'];
  let wool;
  const stage = canvas && renderer(canvas, (name, deadline) => {
    const build = models[name];
    const mesh = build.start ? advanceMesh(jobs[name] ??= build.start(width), deadline) : build(width);
    if (!mesh) return;
    delete jobs[name];
    const buffers = pack(mesh);
    if (wool && (name === 'fibres' || name === 'o')) wool[name] = buffers;
    return buffers;
  }, opening);

  if (stage) {
    let gpu, active, retry, resting, lastDraw, queued, since = 0;
    // Engine and the later changes need these. Wait until the greeting has been
    // still for longer than the pause between the two automatic changes.
    const later = Number(self.name) < 0 ? [] : ['fibres', 'disc'];
    function rest() {
      if (stage.prepare(later[0], performance.now() + 4)) later.shift();
      if (later.length) resting = setTimeout(rest);
    }
    // Keep the pipelines and meshes warm. Only the full-size render targets expire.
    function trim() {
      const remaining = 30000 - (performance.now() - lastDraw);
      if (remaining > 0) return setTimeout(trim, remaining);
      stage.fit(1);
      gpu?.trim();
      lastDraw = null;
    }
    function fallback() {
      if (gpu === null) return;
      gpu?.close();
      gpu = null;
      postMessage('refresh');
    }
    // Device discovery can block WebGL. Greeting-only visits never need it.
    let available, upgrade;
    async function upgradeWool() {
      const mesh = wool;
      wool = null;
      try {
        const device = await woolDevice(await (available ??= openDevice()), async () =>
          [mesh.o ?? models.o(width), mesh.fibres ?? await thread()], fallback);
        if (gpu === null) device?.close();
        else if (device) {
          gpu = device;
          postMessage('refresh');
        }
      } catch (error) {
        console.warn('Using WebGL for wool', error);
      }
    }
    canvas.addEventListener('webglcontextlost', () => postMessage(null));
    onmessage = ({ data }) => {
      if (wool) {
        clearTimeout(upgrade);
        if (!data.engine || data.mode === 2) wool = undefined;
      }
      // The page still expects one reply for the cancelled frame.
      if (data === 'leave') {
        if (retry) {
          clearTimeout(retry);
          retry = null;
          postMessage(data);
        }
        return gpu?.trim();
      }
      retry = null;
      // The reply leaves before the GPU has drawn the image. Finish that one before starting
      // the next, or a slow GPU collects old frames while the picture stands still.
      const now = performance.now();
      let late;
      if (queued?.()) {
        // After 3 s draw anyway, in case a browser never reports back.
        if (now - since < 3000) {
          retry = setTimeout(onmessage, 1, { data });
          return;
        }
      } else {
        queued = null;
        late = now - since > 25;
        since = now;
      }
      let image, pose;
      if (data.engine && data.mode !== 2) {
        // Another stroke may have started while the pipelines compiled.
        if (gpu && data.reveal === 1 && (active ||= data.idle)) {
          try {
            image = gpu.draw(data);
            pose = enginePose(stage, data.mode, 'WebGPU');
          } catch {
            fallback();
          }
        } else if (wool !== null && navigator.gpu) {
          // Retain the first upload only until the handoff.
          wool ??= {};
          // A direct visit skips Letters. Wait for a full second of stillness.
          if (data.idle) upgrade = setTimeout(upgradeWool, available ? 0 : 1000);
        }
      }
      if (!image) {
        stage.fit(data.width);
        pose = scene(stage, data);
        image = canvas.transferToImageBitmap();
      }
      postMessage({ image, pose }, [image]);
      if (data.study && data.idle) available ??= openDevice().catch(() => {});
      // Asking can delay this image by a refresh. A healthy GPU is only asked once per gesture,
      // as a slow one keeps every frame after the first late.
      if (late) queued = (pose.stats?.backend === 'WebGPU' ? gpu : stage).queued();
      clearTimeout(resting);
      if (later.length) resting = setTimeout(rest, data.engine ? 0 : 600);
      if (lastDraw == null) setTimeout(trim, 30000);
      lastDraw = performance.now();
    };
    postMessage('ready');

    // Prepare the two automatic changes, yielding to frame requests every few ms.
    function prepare() {
      if (stage.prepare(opening[0], performance.now() + 4)) opening.shift();
      if (opening.length) setTimeout(prepare);
    }
    if (Number(self.name) >= 0) {
      // Some drivers defer pipeline compilation until the first actual draw.
      // Exercise the dial on a tiny surface during the opening pause.
      stage.fit(16);
      scene(stage, { progress: .08, from: 0, take: 0, wind: 0, clock: [0, 0, 0],
        pointer: { x: 0, y: 0, active: 0 }, ink: [0, 0, 0] });
      canvas.transferToImageBitmap().close();
      if (opening.length) setTimeout(prepare);
    }
  } else {
    // Some WebKit builds expose WebGL only on the page. Move the buffers there without a copy.
    const buffers = {};
    for (const [name, build] of Object.entries(models)) buffers[name] = pack(build(width));
    const transfer = Object.values(buffers).flatMap(({ points, faces }) =>
      faces ? [points.buffer, faces.buffer] : [points.buffer]);
    postMessage({ buffers }, transfer);
    close();
  }
}
