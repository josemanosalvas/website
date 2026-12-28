import { ease } from './motion.js';
import { centres, foldWord } from './play.js';
import material from './materials.json' with { type: 'json' };

export function enginePose(stage, mode, backend) {
  const strands = mode === 2 ? 0 : stage.triangles('fibres');
  return { ink: [null, null, null, null], cuts: [], sparks: [],
    stats: { backend, strands, triangles: stage.triangles('o') + strands } };
}

// The portable renderer uses the same packed fibres as the compute pipeline.
// The mesh view always exposes the actual indexed surface underneath the nap.
export function engine(stage, state) {
  const { pointer, ink, mode, reveal = 1 } = state;
  const t = ease(reveal, .18, .95), k = 1 - t;
  const at = [centres[1] * k, .61 - .21 * k + .09 * Math.sin(Math.PI * t), 0];
  const scale = [1.52 * t, 1.52 * t, 1.52 * t], angle = [0, -.74 * k, -.44 * k];
  let word;
  if (reveal < .64) {
    word = foldWord(stage, state, reveal).pose;
    if (!t) return word;
  } else stage.begin(0, 440, pointer, ink);
  if (mode === 1) stage.showNormals();
  if (mode === 2) {
    angle[0] = pointer.active * pointer.y * 1.25;
    angle[1] = pointer.active * pointer.x * .56;
    stage.drawEdges('o', at, scale, angle, ink[0] > .5);
    if (word) return word;
    const pose = enginePose(stage, mode, stage.simd() ? 'Wasm SIMD' : 'JavaScript');
    pose.stats.edges = stage.lines('o');
    return pose;
  }
  stage.draw('o', material.felt, false, at, scale, angle);
  stage.draw('fibres', material.thread, false, at, scale, angle);
  return word ?? enginePose(stage, mode, 'WebGL 2');
}
