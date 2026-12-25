import { ease } from './motion.js';
import { centres, ground, playWord } from './play.js';
import material from './materials.json' with { type: 'json' };

const { abs, cos, sin, PI, min, max } = Math;

// Four curved plates, with the edges turned back around the silhouette.
// The crown of Chimborazo has two shoulders on a wide volcanic cone.
export function terrain(surface, layer) {
  const width = 1.35 + .038 * layer;
  function ridge(x) {
    const d = abs(x + .39);
    if (layer === 1) return .512 + .035 * sin(9 * x) + .016 * sin(25 * x) +
      max(0, .52 - .44 * d - .23 * max(0, d - .14)) + .008 * sin(50 * x);
    if (layer === 2) return .36 + .17 * abs(x - .12) + .043 * sin(8 * x) + .031 * sin(14 * x);
    return .32 + .073 * x * x + .024 * sin(10 * x);
  }
  function height(x) {
    const round = Math.sqrt(max(0, 1 - (x / width) ** 2));
    if (!layer) return .51 + .725 * round;
    const blend = ease(abs(x), 1.1, width);
    return (.51 + (.59 - .19 * layer) * round) * blend + ridge(x) * (1 - blend);
  }
  const sections = Array.from({ length: 181 }, (_, i) => {
    const a = PI * (i / 180 - .5), x = width * sin(a);
    const low = .51 - (.37 + .042 * layer) * cos(a);
    const high = height(x);
    const slope = (height(x + .001) - height(x - .001)) * 500;
    const e = min(.026, (high - low) / 3);
    return [
      [x, low, -.062, 0, 0, -1], [x, low, -.062, 0, -1, 0],
      [x, low, -.016, 0, -1, 0], [x, low + .3 * e, -.005, 0, -.65, .76],
      [x, low + e, 0, 0, 0, 1], [x, high - e, 0, 0, 0, 1],
      [x, high - .3 * e, -.005, -.65 * slope, .65, .76],
      [x, high, -.016, -slope, 1, 0], [x, high, -.062, -slope, 1, 0],
      [x, high, -.062, 0, 0, -1], [x, low, -.062, 0, 0, -1],
    ];
  });
  return surface(180, 10, (u, v) => sections[Math.round(u * 180)][Math.round(v * 10)]);
}

export function andes(stage, { andes, day = .5, from, pointer, ink, held }) {
  const { draw } = stage;
  const span = (a, b) => ease(andes, a, b);
  const sun = span(.08, .36), rise = span(.25, .82), open = span(.36, .92);
  const t = day * 2 - 1, noon = Math.sqrt(cos(PI * .5 * t));
  const sx = .11 * (1 - t * t) + 1.025 * t, sy = .58 + .48 * noon + .10 * max(0, -t) * noon;
  const bird = .78 - .24 * t;
  const light = [day, sx, sy];
  let base = .399, pose, rays = sun;
  if (andes >= .82) {
    stage.begin(0, 440, pointer, ink, light);
    pose = { ink: [null, null, null, null], cuts: [], sparks: [] };
  } else {
    // Start from the actual lifted letter, even if the hand stopped mid-press.
    const play = held?.play ?? centres.map(x => ({
      lift: span(.04 * abs(x), .22), pressure: 0, speed: 0,
    }));
    pose = playWord({
      begin(wind, ms, hand, color, clock, bend) {
        stage.begin(wind, ms, hand, color, light, bend);
      },
      draw(name, finish, swiss, at, size, angle, ...rest) {
        const [x, y, z] = at;
        if (x === centres[1] && finish !== material.shadow) base = y;
        if (finish === material.gold) rays = span(.19, .36);
        const out = span(.17 + .08 * abs(x), .50 + .08 * abs(x));
        if (!out) return draw(name, finish, swiss, at, size, angle, ...rest);
        const k = 1 - out;
        if (!k) return;
        const side = x < 0 ? 1 : -1;
        if (finish === material.shadow) return draw(name, finish, false,
          [x * k, y, z], [size[0] * k, size[1], 1], angle, 1 - k * (1 - rest[0]), rest[1]);
        draw(name, finish, swiss, [k * x, .54 + k * (y - .54) + .09 * sin(PI * out), k * z - .58 * out],
          size.map(n => n * k), [angle[0], angle[1] + side * 2.45 * out, angle[2]], ...rest);
      },
    }, held ?? { play, from, pointer, ink });
  }
  if (!sun) return pose;

  const cx = centres[1] * (1 - rise) + sx * rise;
  const cy = base + (sy - base) * rise + .035 * sin(PI * rise);
  const cz = .25 - .5 * rise;
  const scale = sun * (2.5 - 1.02 * rise);
  draw('dot', material.andes, false, [cx, cy, cz], [scale, scale, scale * .52], [0, 0, 0], 0, 1);
  for (let i = 0; rays && i < 12; i++) {
    const a = PI * i / 6 + .54 * (1 - rise) + t;
    const r = .12 * scale, length = (i % 2 ? .38 : .54) * rays / sun;
    draw('dot', material.gold, false, [cx - r * sin(a), cy + r * cos(a), cz - .012],
      [.19 * scale, length * scale, .19 * scale], [0, 0, a]);
  }
  if (!open) return pose;
  ground(draw, 0, 3.2 * open, .86 * open);
  const yaw = .16 * t + pointer.active * .065 * max(-1, min(1, pointer.x));
  // Nearest first, so each plate hides the next before it is shaded.
  for (const i of [3, 2, 1, 0]) {
    const name = ['sky', 'peak', 'valley', 'river'][i];
    const depth = [-.45, -.085, .11, .32][i] * open;
    const lift = open * (.75 + .25 * span(.38 + .06 * i, .8 + .06 * i));
    draw(name, material.andes, false,
      [cx * (1 - open) - depth * sin(yaw), .54 * (1 - open), depth * cos(yaw)],
      [open, lift, open], [0, yaw, 0], 0, i / 4);
  }
  const fly = span(.56, 1);
  if (fly) {
    const bank = sin(PI * day * 2 + .26);
    const spread = (.78 + .1 * bank) * fly;
    draw('condor', material.condor, false,
      [bird * fly, .55 + (.29 + .15 * bank) * fly + .15 * sin(PI * fly), .54],
      [spread, spread, spread], [.1, .19 * bank, .42 * (1 - fly) - .16 - .16 * bank],
      0, fly * (.90 + .1 * cos(PI * 4 * day)));
  }
  return pose;
}
