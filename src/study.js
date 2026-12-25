import { clamp, smooth } from './motion.js';
import material from './materials.json' with { type: 'json' };

// The split is in screen space. Both passes use the very same vertex buffer,
// including the crease at the crossbar and the two independently drawn dots.
export const specimens = [
  ['H', 'Chrome'], ['o', 'Enamel'], ['l', 'Ribbed steel'],
  ['a', 'Lacquer'], ['S', 'Chrome'], ['ü', 'Pearl'],
];
export const splitAt = split => .5 + (split - .5) * .43;

export function study(stage, { specimen, split, ink, pointer, zoom = 0 }) {
  const [glyph, finish] = specimens[specimen];
  // The same pitch and yaw act on the centre of each dot and on its
  // local surface. Keep the umlaut attached while the viewer moves.
  const pitch = pointer.active * pointer.y * .6;
  const yaw = pointer.active * clamp(pointer.x * .46, -.42, .42);
  const parts = [];
  function add(name, metal, width, height, tilt = 0, x = 0, y = .61) {
    const z = (y - .61) * Math.sin(pitch);
    const at = [x * Math.cos(yaw) - z * Math.sin(yaw), .61 + (y - .61) * Math.cos(pitch),
      x * Math.sin(yaw) + z * Math.cos(yaw)];
    parts.push([name, metal, at, [width, height, width], [pitch, yaw, tilt]]);
  }
  switch (glyph) {
    case 'H': case 'S': add(glyph, material.mirror, 1.16, 1.16, .043); break;
    case 'o': add('o', material.yellow, 1.49, 1.49); break;
    case 'l': add('l', material.ribbed, 1.04, 1.121 * 1.04); break;
    case 'a': add('a', material.lacquer, 1.49, 1.48, -.04); break;
    case 'ü':
      add('u', material.pearl, 1.22, 1.22, -.048, 0, .50);
      add('dot', material.red, 1.22, 1.22, 0, -.115 * 1.22, 1.053);
      add('dot', material.steel, 1.22, 1.22, 0, .167 * 1.22, 1.053);
  }
  const at = splitAt(split);
  const y = .5 + clamp(pointer.y * pointer.active, -.22, .22);
  const lens = [(at - .5) * 3.2, 1.37 - y * 1.52, smooth(zoom)];
  stage.begin(0, 440, pointer, ink, null, 0, lens);
  stage.clip(at, 1);
  for (const [name, paint, ...transform] of parts) stage.draw(name, paint, specimen === 2 || specimen >= 4, ...transform);
  stage.clip(0, at);
  let triangles = 0;
  for (const [name, , position, size, rotation] of parts) {
    triangles += stage.drawEdges(name, position, size, rotation, ink[0] > .5);
  }
  stage.clip();
  return { ink: [null, null, null, null], cuts: [], sparks: [], at, triangles, finish, glyph, y, zoom };
}
