import { ease, tau } from './motion.js';
import { railway } from './railway.js';
import { wordPose, centres, ground, letter } from './play.js';
import material from './materials.json' with { type: 'json' };

export const pitch = .0053;
export const toothStep = tau / 28;

// The pitch circles touch. At each contact a tooth on the driver meets a gap
// on the follower. Count turns in teeth so the whole train can run backwards.
export function wheels(turn) {
  const train = [{ teeth: 28, x: -.118, y: .074, spin: turn }];
  function mesh(driver, teeth, angle) {
    const d = (driver.teeth + teeth) * pitch;
    const spin = angle + Math.PI + ((angle - driver.spin) * driver.teeth - Math.PI) / teeth;
    train.push({ teeth, x: driver.x + d * Math.cos(angle), y: driver.y + d * Math.sin(angle), spin });
  }
  mesh(train[0], 18, -.44);
  mesh(train[1], 16, -2.17);
  mesh(train[1], 16, 1.37);
  return train;
}

// First the watch comes out of the second letter. Then its three layers
// slide along the axle. One coordinate describes the whole reversible move.
export function inspect(stage, { watch, from, ink, pointer, clock, winding = 0 }) {
  const { draw } = stage;
  const pose = wordPose(from);
  const span = (a, b) => ease(watch, a, b);
  const open = span(1, 2), emerge = span(.18, .97);
  const turn = winding + tau * .39 * open;
  stage.begin(0, 445, pointer, ink, railway(clock));
  const glyphs = from ? ['S', 'a', 'l', 'u'] : ['H', 'o', 'l', 'a'];
  const heights = from ? [.51, .384, .5605, .381] : [.51, .399, .5605, .388];
  const tilts = from ? [.043, -.025, 0, -.048] : [.043, 0, 0, -.04];
  for (let i = 0; i < 4; i++) {
    const delay = [.074, 0, .04, .10][i];
    const out = span(delay + .14, delay + .8);
    const flat = 1 - span(delay, delay + .22);
    const paint = letter(draw, pose, i, from, flat);
    if (out === 1) continue;
    const x = centres[i] * (1 - out);
    const y = heights[i] + (.61 - heights[i]) * out + Math.sin(out * Math.PI) * .088;
    const size = 1 - out;
    const shape = [size, size, size];
    if (i === 2) shape[1] *= 1.121;
    if (glyphs[i] === 'a') { shape[0] *= from ? .99 : 1.02; shape[1] *= from ? 1.01 : 1.015; }
    paint(glyphs[i], i === 2 ? material.ribbed : i === 3 ? material.red : material.mirror,
      from, [x, y, -.23 * out], shape, [0, (i < 2 ? 1 : -1) * out * 2.7, tilts[i]], flat);
    if (from && i === 3) for (const side of [-1, 1]) {
      paint('dot', material.red, true, [x + size * (.026 + side * .141), y + size * .453, -.23 * out],
        shape, [0, 0, 0], flat);
    }
  }
  if (!emerge) return pose;
  const yaw = -.69 * open + .075 * pointer.active * Math.max(-1, Math.min(pointer.x, 1)) * open;
  const tilt = -.10 * open - .28 * pointer.active * Math.max(-.5, Math.min(pointer.y, .5)) * open;
  const scale = emerge * (1.53 - .14 * open);
  const cx = -.113 * (1 - emerge), cy = .399 + .218 * emerge + .08 * Math.sin(emerge * Math.PI);
  // All axes in the movement share the camera tilt. Project their centres
  // with the same two rotations as the vertex shader.
  function part(name, finish, layer, depth, x = 0, y = 0, spin = 0) {
    const z = depth * Math.cos(tilt) + y * Math.sin(tilt);
    const at = [
      cx + layer * open * 1.04 + scale * (x * Math.cos(yaw) - z * Math.sin(yaw)),
      cy + layer * open * .036 + scale * (y * Math.cos(tilt) - depth * Math.sin(tilt)),
      layer * .29 + scale * (z * Math.cos(yaw) + x * Math.sin(yaw)),
    ];
    draw(name, finish, false, at, [scale, scale, scale], [tilt, yaw, spin]);
  }
  for (const side of [-1, 0, 1]) {
    ground(draw, cx + side * open * 1.04, 1.52 - .24 * open, emerge * (side ? .55 * open : .55), .085 + .043 * side * open);
  }
  part('dial', material.dial, 1, 0);
  if (!open) return pose;
  part('case', material.case, -1, 0);
  part('plate', material.plate, 0, 0);
  for (const { teeth, x, y, spin } of wheels(turn)) {
    part('wheel' + teeth, material.brass, 0, .038, x, y, spin);
    part('bearing', material.bearing, 0, .064, x, y);
  }
  return pose;
}
