import { clamp, ease, smooth } from './motion.js';
import { centres, foldWord, letter } from './play.js';
import material from './materials.json' with { type: 'json' };

// The split is in screen space. Both passes use the very same vertex buffer,
// including the crease at the crossbar and the two independently drawn dots.
export const specimens = [
  ['H', 'Chrome'], ['o', 'Enamel'], ['l', 'Ribbed steel'],
  ['a', 'Lacquer'], ['S', 'Chrome'], ['ü', 'Pearl'],
];
export const splitAt = split => .5 + (split - .5) * .43;

export function study(stage, state) {
  const { specimen, split, ink, pointer, zoom = 0, from, reveal = 1 } = state;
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
  // Carry the initial into the centre before drawing the cut through it.
  if (reveal < .68) {
    const capital = specimen === (from ? 4 : 0);
    const { pose } = foldWord(stage, state, reveal, null, capital);
    const t = ease(reveal, .16, .68), k = 1 - t;
    if (!capital && !t) return pose;
    const flat = 1 - ease(reveal, 0, .22);
    const draw = capital ? letter(stage.draw, pose, 0, from, flat) : stage.draw;
    const lift = Math.sin(Math.PI * t);
    for (const [name, paint, position, size, rotation] of parts) {
      position[0] = position[0] * t + centres[capital ? 0 : 1] * k;
      position[1] = position[1] * t + .51 * k + .09 * lift;
      position[2] += .25 * lift;
      rotation[1] = rotation[1] * t - .52 * lift;
      draw(name, paint, specimen === 2 || specimen >= 4, position, size.map(n => n * t + (capital ? k : 0)), rotation, capital ? flat : 0);
    }
    return pose;
  }
  const at = .24 + (splitAt(split) - .24) * ease(reveal, .68, 1);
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
