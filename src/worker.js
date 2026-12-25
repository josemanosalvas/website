import { models, advanceMesh } from './models.js';
import { renderer } from './stage.js';
import { woolDevice } from './gpu.js';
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

  const jobs = {};
  let wool;
  const stage = canvas && renderer(canvas, (name, deadline) => {
    const build = models[name];
    const mesh = build.start ? advanceMesh(jobs[name] ??= build.start(width), deadline) : build(width);
    if (!mesh) return;
    delete jobs[name];
    const buffers = pack(mesh);
    if (wool && (name === 'fibres' || name === 'o')) wool[name] = buffers;
    return buffers;
  });

  if (stage) {
    let gpu, queued, since = 0;
    function fallback() {
      if (gpu === null) return;
      gpu?.close();
      gpu = null;
      postMessage('refresh');
    }
    canvas.addEventListener('webglcontextlost', () => postMessage(null));
    onmessage = ({ data }) => {
      // The reply leaves before the GPU has drawn the image. Finish that one before starting
      // the next, or a slow GPU collects old frames while the picture stands still.
      const now = performance.now();
      let late;
      if (queued?.()) {
        // After 3 s draw anyway, in case a browser never reports back.
        if (now - since < 3000) return setTimeout(onmessage, 1, { data });
      } else {
        queued = null;
        late = now - since > 25;
        since = now;
      }
      let image, pose;
      if (data.engine && data.mode !== 2) {
        if (gpu) {
          try {
            image = gpu.draw(data);
            pose = enginePose(stage, data.mode, 'WebGPU');
          } catch {
            fallback();
          }
        } else if (wool === undefined && navigator.gpu) {
          // Share the first upload, without retaining CPU copies during the greeting.
          wool = {};
          stage.prepare('o');
          stage.prepare('fibres');
          woolDevice(() => [wool.o ?? models.o(width), wool.fibres ?? models.fibres(width)], fallback).then(device => {
            if (gpu === null) device?.close();
            else if (device) {
              gpu = device;
              postMessage('refresh');
            }
          }).catch(error => console.warn('Using WebGL for wool', error)).finally(() => {
            wool = null;
          });
        }
      }
      if (!image) {
        stage.fit(data.width);
        pose = scene(stage, data);
        image = canvas.transferToImageBitmap();
      }
      postMessage({ image, pose }, [image]);
      // Asking can delay this image by a refresh. A healthy GPU is only asked once per gesture,
      // as a slow one keeps every frame after the first late.
      if (late) queued = (pose.stats?.backend === 'WebGPU' ? gpu : stage).queued();
    };
    postMessage('ready');

    // Prepare the two automatic changes, yielding to frame requests every few ms.
    // A negative width means reduced motion. In that case build only on demand.
    const opening = ['flag', 'S', 'a', 'wool', 'dot', 'l', 'u',
      'pen', 'clip', 'collar', 'o', 'H', 'condor'];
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
      setTimeout(prepare);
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
