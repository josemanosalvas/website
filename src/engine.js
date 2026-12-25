import material from './materials.json' with { type: 'json' };

export function enginePose(stage, mode, backend) {
  const strands = mode === 2 ? 0 : stage.triangles('fibres');
  return { ink: [null, null, null, null], cuts: [], sparks: [],
    stats: { backend, strands, triangles: stage.triangles('o') + strands } };
}

// The portable renderer uses the same packed fibres as the compute pipeline.
// The mesh view always exposes the actual indexed surface underneath the nap.
export function engine(stage, { pointer, ink, mode }) {
  const at = [0, .61, 0], scale = [1.52, 1.52, 1.52], angle = [0, 0, 0];
  stage.begin(0, 440, pointer, ink, null, 0, null, mode === 1);
  if (mode === 2) {
    angle[0] = pointer.active * pointer.y * 1.25;
    angle[1] = pointer.active * pointer.x * .56;
    stage.drawEdges('o', at, scale, angle, ink[0] > .5);
    const pose = enginePose(stage, mode, stage.simd() ? 'Wasm SIMD' : 'JavaScript');
    pose.stats.edges = stage.lines('o');
    return pose;
  }
  stage.draw('o', material.felt, false, at, scale, angle);
  stage.draw('fibres', material.thread, false, at, scale, angle);
  return enginePose(stage, mode, 'WebGL 2');
}
