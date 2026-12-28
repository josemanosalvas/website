import { clamp, ease, smooth, tau } from './motion.js';
import material from './materials.json' with { type: 'json' };

export function wordPose(from) {
  return { ink: [from, from, true, from], cuts: [], sparks: [] };
}

export const centres = [-1.01, -.113, .456, 1.075];
// The pigment comes up first. The silhouette moves only once it owns the stroke.
export const travel = lift => smooth(clamp((lift - .42) / .58));
const reach = [.55, .41, .315, .47];

// Lift travels across the word once. Each letter then responds to the hand independently.
export function liftWord(x) {
  return centres.map(centre => ({
    delay: Math.abs(x - centre) * 72, lift: 0, pressure: 0, speed: 0,
  }));
}

// Exact step of a damped spring over dt seconds, including a frame that missed a refresh.
function step(spring, target, dt) {
  const gap = spring.pressure - target;
  const phase = 22 * dt, decay = Math.exp(-17 * dt);
  const c = Math.cos(phase), s = Math.sin(phase);
  const b = (spring.speed + 17 * gap) / 22;
  const offset = decay * (gap * c + b * s);
  spring.speed = 22 * decay * (b * c - gap * s) - 17 * offset;
  spring.pressure = target + offset;
  if ((target || spring.pressure > 0) && (Math.abs(offset) > .002 || Math.abs(spring.speed) > .05)) return true;
  spring.pressure = target;
  spring.speed = 0;
  return false;
}

export function advance(keys, x, held, ms) {
  let moving = false;
  keys.forEach((key, slot) => {
    const dt = held ? Math.max(0, ms - key.delay) : ms;
    key.delay = Math.max(0, key.delay - ms);
    key.lift = clamp(key.lift + dt / (held ? 145 : -230));
    // Keep the active stroke clear of its neighbours, even between two letters.
    const d = (x - centres[slot]) / reach[slot];
    const weight = held ? clamp(1 - d * d) ** 2 : 0;
    if (step(key, weight, dt / 1000) || key.lift !== +held) moving = true;
  });
  return moving;
}

// Once aligned, let the SVG own the whole outline. The shader fades only
// the interior finish over it, so two antialiased edges never add together.
export function letter(draw, pose, slot, word, flat) {
  // Use the same precision as the shader when deciding who draws the edge.
  const opacity = Math.fround(1 - smooth(clamp((flat - .58) / .40)));
  pose.ink[slot] = opacity === 1 ? null : slot === 2 ? true : word;
  if (opacity === 1) return draw;
  if (!opacity) return () => {};
  return (name, paint, swiss, at, size, angle, finish, phase) => {
    if (paint !== material.thread) draw(name, paint, swiss, at, size, angle, finish, phase, opacity);
  };
}

// The outer hoop carries the vertical pins. The middle hoop turns around
// them and carries the horizontal pins for the inner hoop and flywheel.
function gyroscope(draw, y, open, roll, yaw, pitch, fade) {
  const at = [centres[1], y, 0], size = [1, 1, 1];
  function part(name, paint, turn, scale = size) {
    draw(name, paint, false, at, scale, turn, fade, open);
  }
  const tilt = -.43 * open;
  const outer = [0, tilt, roll], middle = [0, yaw + tilt, roll], inner = [pitch, yaw + tilt, roll];
  part('bezel', material.bezel, outer);
  part('gimbal', material.gimbal, middle);
  part('cradle', material.gimbal, inner);
  if (!open) return;
  part('pivot', material.steel, outer);
  part('trunnion', material.steel, middle);
  part('rotor', material.rotor, inner, [open, 1, open]);
}

// The enamel inset stays level while the sun turns around it.
export function sunrise(draw, y, open, lean, fade) {
  const lift = smooth(clamp((open - .28) / .72));
  if (!lift) return;
  // Approach through the hole from behind, already opaque on reaching the rim.
  draw('dot', material.landscape, false, [centres[1], y, -.11 + .20 * lift],
    [1.72, 1.72, .53], [0, lean, 0], fade, 0, smooth(clamp(lift * 2)));
}

// The feet of the H come together when it turns edge-on.
export function ground(draw, x, width, strength, height = 0, feet = 0, bowl = false) {
  const lift = clamp(height * 4);
  const split = smooth(clamp(feet / .24));
  const radius = width * (1 - .4 * split) * (1 + .23 * lift);
  const shade = clamp(strength) * (1 - .43 * lift);
  const foot = (offset, weight) => draw('shadow', material.shadow, false, [x + offset + .04 * lift, .002, -.75],
    [radius, .15 + .23 * lift, 1], [0, 0, 0], 1 - shade * weight, +bowl);
  foot(-feet * split, 1);
  if (split) foot(feet, split);
}

export function playWord(stage, { play, from, pointer, ink }) {
  const pose = wordPose(from);
  const x = clamp(pointer.x, -1.6, 1.6);
  const y = clamp(.61 - pointer.y * 1.52);
  const dx = slot => clamp(x - centres[slot], -.5, .5);
  const twist = (y - .45) * 2.16 * clamp(play[0].pressure) * travel(play[0].lift);
  stage.begin(0, 440, pointer, ink, null, twist);

  play.forEach(({ lift, pressure, speed }, slot) => {
    if (!lift) return;
    const up = travel(lift);
    const p = clamp(pressure) * up;
    const cx = centres[slot] + [-.032, 0, .008, .042][slot] * up;
    const lean = clamp(dx(slot) * p, -.17, .17);
    const rise = clamp((.04 * up + .14 * p) * (.28 + y) + .003 * speed * up, 0, .225);
    const fade = 1 - smooth(lift);
    const draw = letter(stage.draw, pose, slot, from, 1 - lift);
    const feet = slot === 0 && !from ? .296 * Math.cos(.41 * twist + 1.9 * lean) : 0;
    ground(stage.draw, cx, slot === 2 ? .86 : 1.14, (1 - fade) * .68, slot === 2 ? 0 : rise, feet, slot === (from ? 1 : 3));

    if (slot === 0) {
      // Turn the top and bottom in opposite directions, with light following the bend.
      draw(from ? 'S' : 'H', from ? material.stripes : material.mirror, from, [cx, .51 + rise, 0],
        [1, 1, 1], [(.5 - y) * .36 * p, -1.9 * lean, .043 - .4 * lean], fade);
    } else if (slot === 1) {
      const at = [cx, (from ? .384 : .399) + rise, 0];
      if (from) {
        const size = [.99 - .055 * up + .085 * p, 1.01 - .055 * up - .10 * p, 1], tilt = [0, -1.8 * lean, -.025 - .65 * lean];
        draw('a', material.felt, true, at, size, tilt, fade);
        draw('wool', material.thread, true, at, size, tilt, fade);
      } else if (ink[0] > .5) {
        gyroscope(draw, at[1], up, -.46 * up + lean * 2,
          (1.14 + lean * 8) * p, (.61 + (y - .55) * 3.8) * p, fade);
      } else {
        const radius = 1 + .035 * up - .46 * p;
        draw('o', material.yellow, false, at, [radius, radius, .9], [0, 0, 0], fade);
        sunrise(draw, at[1], p, -2 * lean, fade);
        for (let i = 0; i < 12 && p > .002; i++) {
          const angle = i * tau / 12 + 3 * lean + p * y;
          const length = p * (.76 + .36 * y) * (i % 2 ? .79 : 1);
          // Keep the shorter rays seated even at the bottom of a drag.
          const orbit = Math.min(.26 * radius + .15 * p, .376 * radius + .105 * length - .014);
          draw('dot', material.gold, false, [cx - orbit * Math.sin(angle), at[1] + orbit * Math.cos(angle), -.025],
            [.49 * p, length, .48 * p], [0, 0, angle], fade);
        }
      }
    } else if (slot === 2) {
      // Spread the discs around the contact point. The nearest disc picks up the accent colour.
      const contact = clamp((.554 - pointer.y * 1.52) / (.1121 + .015 * p), 0, 9);
      for (let i = 0; i < 10; i++) {
        const d = i - contact, pull = Math.exp(-.19 * d * d);
        const height = .1121 * (i + .5) + p * (.015 * i + .012 * d * pull);
        const width = 1 - .06 * up - .24 * pull * p;
        const selected = p > .25 && i === Math.round(contact);
        const base = from ? material.steel : material.cobalt;
        const paint = selected ? (from ? material.red : material.yellow) : base;
        draw('disc', paint, from, [cx + lean * pull * .46, height, 0],
          [width, .1121 - .012 * p, width], [0, 0, lean * d * pull], fade);
      }
    } else if (!from) {
      const fan = clamp((p - .3) / .7) * (.35 + .65 * y);
      for (let i = 2; i >= 0; i--) {
        if (i && fan < .005) continue;
        const tilt = -.04 + (.22 * i - .15) * fan + lean;
        draw('a', [material.red, material.yellow, material.blue][i], false,
          [cx + (i - 1) * (.028 + .38 * lean) * fan, .388 + rise + .162 * i * fan, -.17 * i],
          [1.02 - .15 * fan, 1.015 - .15 * fan, .62], [0, 0, tilt], fade);
      }
    } else {
      draw('u', material.pearl, true, [cx, .381 + rise, 0], [1, 1, 1], [0, -lean, -.048 - lean], fade);
      for (const side of [-1, 1]) {
        const angle = side * lean * 3;
        const dy = .834 + rise + p * (.095 + .105 * Math.sin(angle));
        draw('dot', side < 0 ? material.red : material.steel, true,
          [cx + .026 + side * (.141 + .047 * p) + .48 * lean, dy, 0], [1, 1, 1], [0, 0, 0], fade);
      }
    }
  });
  return pose;
}

// Letters carries the capital to the centre while the other views fold it away.
export function foldWord(stage, { held, from, pointer, ink }, amount, light, keepInitial) {
  const { draw } = stage;
  const span = (a, b) => ease(amount, a, b);
  let base = .399, rays = span(.08, .36);
  // Start from the actual lifted letter, even if the hand stopped mid-press.
  const play = held?.play ?? centres.map((x, i) => ({
    lift: keepInitial && !i ? 0 : span(.04 * Math.abs(x), .22), pressure: 0, speed: 0,
  }));
  const pose = playWord({
    begin(wind, ms, hand, color, clock, bend) {
      stage.begin(wind, ms, hand, color, light, bend);
    },
    draw(name, finish, swiss, at, size, angle, ...rest) {
      const [x, y, z] = at;
      if (x === centres[1] && finish !== material.shadow) base = y;
      if (finish === material.gold) rays = span(.19, .36);
      const out = span(.17 + .08 * Math.abs(x), .50 + .08 * Math.abs(x));
      if (!out) return draw(name, finish, swiss, at, size, angle, ...rest);
      const k = 1 - out;
      if (!k) return;
      const side = x < 0 ? 1 : -1;
      if (finish === material.shadow) return draw(name, finish, false,
        [x * k, y, z], [size[0] * k, size[1], 1], angle, 1 - k * (1 - rest[0]), rest[1]);
      draw(name, finish, swiss, [k * x, .54 + k * (y - .54) + .09 * Math.sin(Math.PI * out), k * z - .58 * out],
        size.map(n => n * k), [angle[0], angle[1] + side * 2.45 * out, angle[2]], ...rest);
    },
  }, held ?? { play, from, pointer, ink });
  return { pose, base, rays };
}
