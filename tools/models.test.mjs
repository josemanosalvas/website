import assert from 'node:assert/strict';
import test from 'node:test';
import { pitch, toothStep, wheels } from '../src/watch.js';
import { models, advanceMesh, closed, dot, ring } from '../src/models.js';
import materials from '../src/materials.json' with { type: 'json' };
import { durations, scene } from '../src/timeline.js';
import { advance, centres, liftWord } from '../src/play.js';
import { elapsedAt } from './letters.mjs';

const finishes = new Set(Object.values(materials));
// Backing width and cells per capital height, one sample of each detail level.
const grids = [[680, 44], [1020, 60], [2304, 80]];

test('every triangle fits its vertex buffer and WebGL index type', () => {
  for (const [width] of grids) for (const [name, build] of Object.entries(models)) {
    const { points, faces } = build(width);
    assert.ok(points.length > 0 && points.length % 6 === 0, name);
    assert.ok(points.every(Number.isFinite), name);
    const vertices = points.length / 6;
    if (faces) {
      assert.equal(faces.length % 3, 0, name);
      assert.ok(faces.every(i => Number.isInteger(i) && i >= 0 && i < vertices && i <= 65535), name);
    } else {
      assert.equal(vertices % 3, 0, name);
    }
  }
});

test('every inflated stroke joins each triangle edge to its opposite', () => {
  for (const [width] of grids) for (const name of ['H', 'S', 'a', 'u']) {
    const { faces } = models[name](width);
    // Reusing a stale row can leave a valid index pointing across the stroke.
    // Multiple quads can meet at a saddle. Count every traversal both ways.
    const balance = new Map();
    for (let i = 0; i < faces.length; i++) {
      const a = faces[i], b = faces[i % 3 === 2 ? i - 2 : i + 1];
      const edge = Math.min(a, b) * 65536 + Math.max(a, b);
      balance.set(edge, (balance.get(edge) ?? 0) + (a < b ? 1 : -1));
    }
    for (const count of balance.values()) assert.equal(count, 0, name);
  }
});

test('every mesh drawn without its far side is closed and faces outwards', () => {
  const names = Object.keys(models).filter(name => closed.test(name));
  assert.equal(names.length, 17);
  for (const [width] of grids) for (const name of names) {
    const { points, faces } = models[name](width);
    // Hard edges and seams repeat a position. Join the copies first.
    const ids = new Map(), balance = new Map();
    const corner = i => {
      const key = [0, 1, 2].map(k => Math.round(points[i * 6 + k] * 1e6)).join();
      if (!ids.has(key)) ids.set(key, ids.size);
      return ids.get(key);
    };
    let volume = 0;
    for (let i = 0; i < faces.length; i += 3) {
      const [a, b, c] = faces.slice(i, i + 3).map(corner);
      if (a === b || b === c || c === a) continue;
      for (const [from, to] of [[a, b], [b, c], [c, a]]) {
        const edge = Math.min(from, to) + ',' + Math.max(from, to);
        balance.set(edge, (balance.get(edge) ?? 0) + (from < to ? 1 : -1));
      }
      const [p, q, r] = [0, 1, 2].map(k => points.slice(faces[i + k] * 6, faces[i + k] * 6 + 3));
      volume += p[0] * (q[1] * r[2] - q[2] * r[1]) + p[1] * (q[2] * r[0] - q[0] * r[2]) + p[2] * (q[0] * r[1] - q[1] * r[0]);
    }
    for (const count of balance.values()) assert.equal(count, 0, `${name} at ${width}px has a hole`);
    assert.ok(volume > 0, `${name} at ${width}px is inside out`);
  }
});

test('every inflated stroke mirrors both positions and normals across its centre', () => {
  for (const [width] of grids) for (const name of ['H', 'S', 'a', 'u']) {
    const { points } = models[name](width);
    // The two halves visit layers in opposite order. Match each vertex
    // by its coordinates and normal, including repeated vertices at seams.
    const balance = new Map();
    for (let i = 0; i < points.length; i += 6) {
      const [x, y, z, nx, ny, nz] = points.slice(i, i + 6);
      const side = Math.sign(z);
      assert.ok(side, name);
      const key = [x, y, side * z, nx, ny, side * nz].join();
      balance.set(key, (balance.get(key) ?? 0) + side);
    }
    for (const [key, count] of balance) assert.equal(count, 0, `${name} at ${width}px, vertex ${key}`);
  }
});

// Check each strip against the design, including the last one. A truncated
// grid can have perfectly valid indices and still be missing a whole part.
function checkStrips(name, groups) {
  const { points, faces } = models[name]();
  let vertex = 0, index = 0;
  for (const [count, cols, rows] of groups) {
    const vertices = (cols + 1) * (rows + 1);
    const seen = new Map();
    for (let strip = 0; strip < count; strip++) {
      // Coincident parts can still have different normals or enamel colours.
      const block = points.subarray(vertex * 6, (vertex + vertices) * 6);
      const positions = block.filter((_, i) => i % 6 < 3).join();
      if (seen.has(positions)) assert.fail(`${name} strip ${strip} duplicates strip ${seen.get(positions)}`);
      seen.set(positions, strip);

      const end = index + cols * rows * 6;
      for (; index < end; index++) {
        assert.ok(faces[index] >= vertex && faces[index] < vertex + vertices, `${name} at index ${index}`);
      }
      vertex += vertices;
    }
  }
  assert.equal(points.length, vertex * 6, name);
  assert.equal(faces.length, index, name);
}

test('all 45 condor quills are present and disconnected', () => {
  checkStrips('condor', [[45, 10, 12]]);
});

test('turned profiles and hinge pins keep all their strips', () => {
  const profiles = { bearing: 9, case: 9, plate: 7, disc: 11, dial: 11, rotor: 15 };
  for (const [name, strips] of Object.entries(profiles)) checkStrips(name, [[strips, 80, 1]]);
  for (const name of ['pivot', 'trunnion']) checkStrips(name, [[2, 24, 1]]);
});

test('each wheel has five rim strips and six independent spokes', () => {
  for (const teeth of [16, 18, 28]) checkStrips('wheel' + teeth, [[5, teeth * 8, 1], [6, 8, 1]]);
});

test('scrubbing into a partly built mesh gives the same surface as a fresh build', () => {
  for (const name of ['H', 'S', 'a', 'u', 'wool', 'fibres']) {
    const build = models[name];
    const job = build.start(1020);
    // An expired deadline allows one batch before the worker checks for a frame.
    for (let i = 0; i < 8; i++) assert.equal(advanceMesh(job, 0), undefined);
    assert.deepEqual(advanceMesh(job), build(1020), name);
  }
});

test('smaller screens draw fewer fibres in exactly the same places', () => {
  for (const name of ['wool', 'fibres']) {
    let previous;
    for (const [width] of grids) {
      const { points } = models[name](width);
      if (previous) {
        assert.ok(previous.length < points.length);
        assert.deepEqual(previous, points.subarray(0, previous.length));
      }
      previous = points;
    }
  }
});

for (const [width, cells] of grids) test(`the H follows the SVG, including all four square joins at ${width}px`, () => {
  const { points } = models.H(width);
  const corners = new Set();
  for (let i = 0; i < points.length; i += 6) {
    const x = points[i], y = points[i + 1], z = points[i + 2];
    const side = Math.hypot(Math.abs(x) - .296, Math.max(0, Math.abs(y) - .347)) - .153;
    const bar = Math.hypot(y - .014, Math.max(0, Math.abs(x) - .296)) - .136;
    // A quarter CSS pixel at the maximum greeting width.
    const distance = Math.min(side, bar);
    assert.ok(distance < .0007);
    if (Math.abs(z) < .56 / cells) assert.ok(distance > -.0007);
    if (Math.abs(side) < 1e-8 && Math.abs(bar) < 1e-8) corners.add(Math.sign(x) + ',' + Math.sign(y));
  }
  assert.equal(corners.size, 4);
});

function sample(ms, take, cursor, play, night = false, watch = 0) {
  const from = take % 2, t = ms / durations[take];
  const objects = [];
  let hands;
  const pose = scene({
    begin(wind, time, pointer, ink, angles) {
      hands = angles;
      assert.ok(!hands || hands.every(Number.isFinite));
    },
    draw(name, material, swiss, position, size, rotation, finish = 0, opening = 0, coverage = 1) {
      assert.ok(Object.hasOwn(models, name));
      assert.ok(finishes.has(material), name);
      assert.ok([...position, ...size, ...rotation, finish].every(Number.isFinite));
      assert.ok(size.every(value => value > 0));
      assert.ok(opening >= 0 && opening <= 1);
      assert.ok(coverage > 0 && coverage <= 1);
      objects.push({ name, material, swiss, position, size, rotation, finish, opening, coverage });
    },
  }, {
    progress: from ? 1 - t : t, from, take, watch, clock: [15, 30, 45],
    ink: night ? [.98, .98, .96] : [.09, .09, .09], wind: 0, play,
    pointer: cursor ?? { x: 0, y: 0, active: 0 },
  });
  return { objects, pose, hands };
}

test('ground shadows use one flat quad, even under a flexing letter', () => {
  const { points, faces } = models.shadow();
  assert.equal(faces.length, 6);
  assert.equal(points.length, 4 * 6);
  for (const [take, duration] of durations.entries()) {
    const shadows = sample(duration / 2, take).objects.filter(o => o.material === materials.shadow);
    assert.ok(shadows.length && shadows.every(o => o.name === 'shadow'));
  }
});

test('every change starts and ends in the flat lettering', () => {
  for (const [take, duration] of durations.entries()) {
    const from = take % 2;
    for (const [ms, index] of [[0, from], [duration, 1 - from]]) {
      const { objects, pose } = sample(ms, take);
      assert.deepEqual(objects, []);
      assert.deepEqual(pose.ink, [index, index, true, index]);
      assert.deepEqual(pose.cuts, []);
      assert.deepEqual(pose.sparks, []);
    }
  }
});

test('the whole word lifts even when the mouse enters at either edge', () => {
  for (const from of [0, 1]) for (const x of [-1.59, 1.59]) {
    const keys = liftWord(x);
    assert.equal(advance(keys, x, true, 400), false);
    const { objects, pose } = sample(0, from, { x, y: 0, active: 1 }, keys);
    assert.deepEqual(pose.ink, [null, null, null, null]);
    for (const name of from ? ['S', 'wool', 'disc', 'u', 'dot'] : ['H', 'o', 'disc', 'a']) {
      assert.ok(objects.some(o => o.name === name), 'Missing ' + name);
    }
  }
});

test('a hold spreads from the touched letter and settles without changing the greeting', () => {
  for (const from of [0, 1]) {
    const cursor = { x: centres[1], y: 0, active: 1 };
    const keys = liftWord(cursor.x);
    const frame = () => sample(0, from, cursor, keys);
    assert.ok(advance(keys, cursor.x, true, 25));
    const start = frame();
    assert.deepEqual(start.pose.ink, [from, from, true, from]);
    const lifted = start.objects.filter(o => o.material !== materials.shadow);
    assert.ok(lifted.length && lifted.every(o => o.position[0] === centres[1] && o.coverage < 1));
    assert.equal(advance(keys, cursor.x, true, 1200), false);
    assert.deepEqual(frame().pose.ink, [null, null, null, null]);
    const names = frame().objects.map(o => o.name);
    if (from) assert.ok(names.includes('wool') && !names.includes('dial'));
    else {
      const { objects } = frame();
      assert.equal(objects.filter(o => o.material === materials.gold).length, 12);
      assert.equal(objects.filter(o => o.material === materials.landscape).length, 1);
    }
    assert.ok(advance(keys, cursor.x, false, 75));
    const height = keys[1].lift;
    advance(keys, cursor.x, true, 16);
    assert.ok(keys[1].lift > height);
    assert.equal(advance(keys, cursor.x, false, 600), false);
    assert.deepEqual(frame().pose.ink, [from, from, true, from]);
    assert.deepEqual(frame().objects, []);
  }
});

test('springs give the same pose at 30 and 120 Hz, including a missed frame', () => {
  const x = centres[2];
  const sampleAt = steps => {
    const keys = liftWord(x);
    for (let i = 0; i < steps; i++) advance(keys, x, true, 100 / steps);
    return keys[2];
  };
  for (const steps of [1, 3, 6]) {
    const a = sampleAt(steps), b = sampleAt(12);
    assert.ok(Math.abs(a.pressure - b.pressure) < 1e-10);
    assert.ok(Math.abs(a.speed - b.speed) < 1e-10);
  }
});

test('sliding up and down the stem moves its accent from the first disc to the last', () => {
  const x = centres[2], keys = liftWord(x);
  advance(keys, x, true, 1000);
  for (const from of [0, 1]) {
    for (const [y, index] of [[.4, 0], [-.45, 9]]) {
      const { objects } = sample(0, from, { x, y, active: 1 }, keys);
      const discs = objects.filter(o => o.name === 'disc');
      assert.equal(discs.length, 10);
      assert.equal(discs[index].material, from ? materials.red : materials.yellow);
      assert.ok(discs.every((disc, i) => !i || disc.position[1] > discs[i - 1].position[1]));
    }
  }
});

test('the gyroscope nests inside a held o and closes before the SVG takes over', () => {
  const cursor = { x: centres[1], y: 0, active: 1 };
  for (let step = 0; step <= 250; step++) {
    const keys = liftWord(cursor.x);
    keys[1].lift = step / 250;
    keys[1].pressure = 1;
    const { objects, pose } = sample(0, 0, cursor, keys, true);
    const rings = objects.filter(o => ['bezel', 'gimbal', 'cradle'].includes(o.name));
    if (rings.length === 0) {
      assert.equal(pose.ink[1], 0);
      continue;
    }
    const [outer, middle, inner] = rings;
    for (const part of rings) {
      assert.deepEqual(part.position, outer.position);
      assert.equal(part.rotation[2], outer.rotation[2]);
      assert.equal(part.coverage < 1, pose.ink[1] === 0);
      if (pose.ink[1] === 0) {
        assert.equal(part.opening, 0);
        assert.deepEqual(part.position, [centres[1], .399, 0]);
        assert.ok(part.rotation.slice(0, 2).every(a => Math.abs(Math.sin(a)) < 1e-12));
      }
    }
    const axle = name => objects.find(o => o.name === name);
    if (outer.opening) {
      assert.deepEqual(axle('pivot').rotation, outer.rotation);
      assert.deepEqual(axle('trunnion').rotation, middle.rotation);
      assert.deepEqual(axle('rotor').rotation, inner.rotation);
      assert.equal(middle.rotation[1], inner.rotation[1]);
      assert.equal(axle('rotor').size[1], 1);
    } else assert.equal(axle('rotor'), undefined);
  }
});

test('the hoops clear each other at any angle when open', () => {
  function radii(name) {
    const { points } = models[name]();
    let inner = Infinity, outer = 0;
    for (let i = 0; i < points.length; i += 6) {
      inner = Math.min(inner, Math.hypot(points[i], points[i + 1]));
      outer = Math.max(outer, Math.hypot(points[i], points[i + 1], points[i + 2]));
    }
    return { inner, outer };
  }
  const bezel = radii('bezel'), gimbal = radii('gimbal'), cradle = radii('cradle');
  assert.ok(cradle.outer < gimbal.inner && gimbal.outer < bezel.inner);
  assert.ok(Math.abs(cradle.inner - .13) < 1e-8);
  assert.ok(bezel.outer < .393);
});

test('a hold steers the two axes independently in dark mode', () => {
  function turn(dx, y) {
    const x = centres[1] + dx, keys = liftWord(x);
    advance(keys, x, true, 1000);
    const { objects } = sample(0, 0, { x, y, active: 1 }, keys, true);
    return objects.find(o => o.name === 'rotor').rotation;
  }
  const [pitch, yaw] = turn(0, 0);
  const up = turn(0, -.25);
  assert.equal(up[1], yaw);
  assert.ok(up[0] > pitch);
  assert.ok(turn(.09, 0)[1] > turn(-.09, 0)[1]);
});

test('no letter disappears or doubles up while scrubbing', () => {
  for (const [take, duration] of durations.entries()) {
    const letters = take % 2 ? [['H'], ['o'], ['l', 'pen'], ['a']] : [['S'], ['a', 'dial'], ['l', 'disc'], ['u']];
    for (const night of [false, true]) for (let ms = 0; ms <= duration; ms++) {
      const { objects, pose } = sample(ms, take, null, null, night);
      letters.forEach((names, slot) => {
        const solid = objects.filter(o => names.includes(o.name));
        const cuts = pose.cuts.filter(c => c.slot === slot);
        const ink = pose.ink[slot] !== null;
        const mesh = solid.at(-1);
        // Each slot has exactly one outline. The material can still be
        // fading inside a full-opacity vector letter.
        assert.equal(+ink + Number(mesh?.coverage === 1) + cuts.length, 1, names + ' at ' + ms);
        if (ink && mesh) {
          assert.ok(solid.every(o => o.coverage < 1));
          // The dial grows out of the departing o. Other models land in the next word.
          const word = mesh.name === 'dial' ? 0 : 1 - take % 2;
          assert.equal(pose.ink[slot], slot === 2 ? true : word);
        }
        if (slot === 2) for (const object of solid) assert.equal(object.position[0], .456);
      });
      assert.ok(pose.sparks.length <= 3);
    }
  }
});

test('every landing reaches the SVG before the last frame, even during a drag', () => {
  // Local end times before converting to elapsed milliseconds.
  const ends = [[840, 1110, 1730, 1480], [1300, 1620, 1185, 996],
    [1140, 1520, 1310, 1650], [840, 1110, 1410, 1350]];
  for (const [take, slots] of ends.entries()) for (const [slot, end] of slots.entries()) {
    const time = elapsedAt(take, end - 1);
    for (const night of [false, true]) {
      const { pose, objects } = sample(time, take, { x: 1.55, y: -.5, active: 1 }, null, night);
      assert.equal(pose.ink[slot], slot === 2 ? true : 1 - take % 2);
      assert.ok(!objects.some(o => o.position[0] === centres[slot] && o.material !== materials.shadow));
    }
  }
});

test('a held or released letter never moves while sharing its outline with the SVG', () => {
  for (const from of [0, 1]) for (const night of [false, true]) {
    const cursor = { x: -1.14, y: -.38, active: 1 };
    const draw = (lift, value) => sample(0, from, cursor, centres.map(() =>
      ({ lift, pressure: value, speed: value * 16 })), night);
    for (const lift of [.05, .15, .25, .35, .41]) {
      const { objects, pose } = draw(lift, 1);
      assert.deepEqual(objects, draw(lift, 0).objects);
      assert.deepEqual(pose.ink, [from, from, true, from]);
      for (const object of objects.filter(o => o.material !== materials.shadow)) {
        assert.ok(object.coverage > 0 && object.coverage < 1);
      }
    }
  }
});

function dots(ms) {
  return sample(elapsedAt(0, ms), 0).objects.filter(o => o.name === 'dot');
}

test('both dots leave the ä in turn and land exactly on the ü', () => {
  const [right, left] = dots(420);
  assert.ok(Math.abs(right.position[0] - .017) < 1e-6);
  assert.equal(left.position[0], -.265);
  const [first, second] = dots(558);
  assert.ok(first.position[0] > right.position[0]);
  assert.equal(second.position[0], left.position[0]);
  assert.ok(second.size[1] < 1);
  const landed = dots(1480 - 60);
  for (const [i, x] of [1.242, .96].entries()) {
    assert.ok(Math.abs(landed[i].position[0] - x) < 1e-6);
    assert.equal(landed[i].position[1], .834);
  }
});

test('the dots clear the stem, each other and the edge of the canvas', () => {
  for (let ms = 420; ms < 1320; ms += 2) {
    const { objects } = sample(elapsedAt(0, ms), 0);
    const stem = objects.find(o => o.name === 'l');
    const pair = objects.filter(o => o.name === 'dot');
    assert.equal(pair.length, 2);
    assert.ok(pair[0].position[0] - pair[1].position[0] > .21);
    for (const { position: [x, y], size } of pair) {
      const r = .105 * size[1];
      assert.ok(y + r < 1.37);
      if (Math.abs(x - stem.position[0]) < .143 + .105 * size[0]) {
        assert.ok(y - r > stem.size[1], 'collision at ' + ms);
      }
    }
  }
});

test('repeat visits change the models, and dragging back restores the same pose', () => {
  for (const [take, signature] of ['wool', 'pen', 'dial', 'fibres'].entries()) {
    const ms = take === 0 ? 990 : 620;
    const before = sample(ms, take);
    assert.ok(before.objects.some(o => o.name === signature));
    sample(1210, take);
    assert.deepEqual(sample(ms, take), before);
  }
});

test('the Swiss flag stays fully open for 310 ms and slides away without stretching the cross', () => {
  for (const night of [false, true]) for (let ms = 1207; ms <= 1780; ms++) {
    const { objects } = sample(ms, 0, null, null, night);
    const flag = objects.find(o => o.material === materials.cloth);
    if (!flag) {
      assert.ok(ms > 1775);
      continue;
    }
    const pole = objects.find(o => o.name === 'l');
    const [width, height] = flag.size;
    assert.ok(flag.swiss);
    assert.equal(width, height);
    assert.equal(width, .24);
    const edge = pole.position[0] + .142;
    assert.ok(flag.position[0] <= edge && flag.position[0] + width > edge);
    if (ms >= 1345 && ms <= 1655) assert.equal(flag.position[0], edge);
  }
});

test('the Ecuadorian flag waits for the a to land and keeps its proportions as it rolls up', () => {
  for (const night of [false, true]) for (const ms of [520, 625, 710, 800, 870, 1100, 1165, 1240]) {
    const { objects } = sample(ms, 3, null, null, night);
    const flag = objects.find(o => o.material === materials.cloth);
    if (ms <= 625) {
      assert.equal(flag, undefined);
      continue;
    }
    assert.equal(flag.swiss, false);
    if (ms < 800 || ms > 1165) assert.ok(flag.opening > 0 && flag.opening < 1);
    else assert.equal(flag.opening, 1);
    assert.ok(Math.abs(flag.size[0] / flag.size[1] - 1.5) < 1e-8);
  }
});

test('the CFF dial opens inside the o before the rest of Hola moves', () => {
  for (const night of [false, true]) for (const take of [0, 2]) {
    const at = ms => sample(ms, take, null, null, night);
    const start = at(55);
    assert.deepEqual(start.pose.ink, [0, 0, true, 0]);
    assert.equal(start.objects[0].opening, 1);
    const { pose, objects } = at(165);
    assert.deepEqual(pose.ink, [0, null, true, 0]);
    assert.deepEqual(objects.map(o => o.name), ['dial']);
    const [dial] = at(230).objects;
    assert.deepEqual(dial.position, [centres[1], .399, 0]);
    assert.equal(dial.opening, 0);
    assert.ok(Math.abs(.386 * dial.size[0] - .39) < 1e-12);
    assert.deepEqual(at(420).hands, [15.5 / 12 * Math.PI * 2, Math.PI, 45 / 58 * Math.PI * 2]);
  }
});

test('the typographic cuts leave at least three frames at 60 Hz between changes', () => {
  for (const [take, sequence] of [[0, ['H', 'code', 0, 1, 'é', 2]], [1, [2, 'H']], [3, ['H', 0, 1, 2]]]) {
    const last = [], seen = [];
    let previous = -Infinity;
    for (let ms = 0; ms <= 1200; ms++) {
      const { pose } = sample(ms, take);
      for (const slot of [0, 1, 3]) {
        const glyph = pose.cuts.find(c => c.slot === slot)?.glyph;
        if (glyph === last[slot]) continue;
        assert.ok(ms - previous >= 50, `take ${take} changed at ${previous} and ${ms} ms`);
        if (glyph !== undefined) seen.push(glyph);
        last[slot] = glyph;
        previous = ms;
      }
    }
    assert.deepEqual(seen, sequence);
  }
});

test('the second Salü starts during the wind and saves the ü until the dial has turned', () => {
  const names = ms => sample(ms, 2).objects.map(o => o.name);
  assert.ok(names(360).includes('S'));
  assert.ok(names(520).includes('disc'));
  assert.ok(names(680).includes('dial'));
  assert.ok(names(760).includes('a'));
  assert.ok(!names(760).includes('u'));
  assert.ok(names(870).includes('u'));
});

test('the clock and steel a meet edge-on and keep turning at the same speed', () => {
  for (const x of [-1.6, 0, 1.6]) {
    const part = t => sample(360 + (400 + t) * 6 / 7, 2, { x, y: .48, active: 1 }, null)
      .objects.find(o => o.name === (t < 0 ? 'dial' : 'a'));
    const before = part(-.001), after = part(.001);
    const entering = before.rotation[1] + Math.PI / 2;
    const leaving = Math.PI / 2 - after.rotation[1];
    assert.ok(entering > 0 && entering < .00001);
    assert.ok(Math.abs(entering - leaving) < 1e-9);
    assert.ok(Math.abs(before.position[1] - after.position[1]) < .00001);
    for (const axis of [0, 2]) assert.ok(Math.abs(before.rotation[axis] - after.rotation[axis]) < 1e-9);
  }
});

test('each millisecond retraces the same letter geometry, clock hands and cuts', () => {
  const cursor = { x: -.92, y: .3, active: 1 };
  for (const [take, duration] of durations.entries()) {
    const at = ms => sample(ms, take, cursor, null, true);
    const forward = Array.from({ length: duration + 1 }, (_, ms) => at(ms));
    for (let ms = duration; ms >= 0; ms--) assert.deepEqual(at(ms), forward[ms]);
  }
});

test('the return opens the sun and spreads the condor’s wings without a hold in either theme', () => {
  for (const night of [false, true]) {
    const at = cue => sample(elapsedAt(1, cue), 1, null, null, night).objects;
    const crest = at(950);
    assert.equal(crest.filter(o => o.material === materials.gold).length, 12);
    assert.ok(crest.some(o => o.material === materials.landscape));
    assert.ok(!crest.some(o => o.name === 'dial'));
    const wings = ms => at(ms).find(o => o.name === 'condor')?.opening;
    assert.ok(wings(800) < 1);
    assert.equal(wings(885), 1);
    assert.equal(wings(1125), 1);
    assert.ok(wings(1200) < 1);
    assert.equal(wings(1380), undefined);
  }
});

test('the Bern watch opens from both greetings and returns along the same path', () => {
  for (let take = 0; take < 4; take++) {
    const at = watch => sample(0, take, null, null, false, watch);
    const rest = at(0);
    const closed = at(1);
    const open = at(2);
    assert.deepEqual(at(.001).pose.ink, rest.pose.ink);
    assert.deepEqual(closed.pose.ink, [null, null, null, null]);
    assert.deepEqual(open.hands, closed.hands);
    const expected = [15.5 * Math.PI / 6, Math.PI, 45 / 58 * Math.PI * 2];
    closed.hands.forEach((angle, i) => assert.ok(Math.abs(angle - expected[i]) < 1e-12));
    assert.equal(closed.objects.filter(o => o.name === 'dial').length, 1);
    assert.ok(!closed.objects.some(o => o.name === 'plate'));
    for (const name of ['case', 'plate', 'dial']) assert.ok(open.objects.some(o => o.name === name));
    assert.equal(open.objects.filter(o => o.name === 'bearing').length, 4);
    assert.equal(open.objects.filter(o => o.material === materials.brass).length, 4);
    for (let i = 1; i < 200; i++) at(i / 100);
    assert.deepEqual(at(1), closed);
    assert.deepEqual(at(0), rest);
  }
});

test('six solid spokes bridge each open wheel from the hub to the rim', () => {
  for (const teeth of [16, 18, 28]) {
    const { points, faces } = models['wheel' + teeth]();
    const inner = teeth * pitch - .022;
    const mid = (inner + .033) / 2;
    const spokes = new Set();
    for (let i = 0; i < faces.length; i += 3) {
      const tri = Array.from(faces.subarray(i, i + 3), j => points.subarray(6 * j, 6 * j + 3));
      const radii = tri.map(([x, y]) => Math.hypot(x, y));
      if (Math.min(...radii) >= mid || Math.max(...radii) <= mid) continue;
      // A flat disc or a disconnected spoke cannot satisfy these bounds.
      assert.ok(Math.min(...radii) < .033 && Math.max(...radii) > inner);
      for (const [x, y, z] of tri) {
        const k = Math.round(Math.atan2(y, x) * 3 / Math.PI);
        const a = k * Math.PI / 3;
        assert.ok(Math.abs(y * Math.cos(a) - x * Math.sin(a)) < .011);
        spokes.add((k + 6) % 6 + ':' + Math.sign(z));
      }
    }
    assert.equal(spokes.size, 12);
  }
});

test('one tick moves every wheel exactly one tooth, with working clearance', () => {
  const start = wheels(0), tick = wheels(toothStep);
  for (const [i, wheel] of start.entries()) {
    const change = (tick[i].spin - wheel.spin) * wheel.teeth;
    assert.ok(Math.abs(Math.abs(change) - 2 * Math.PI) < 1e-10);
    assert.ok(Math.hypot(wheel.x, wheel.y) + wheel.teeth * pitch + .009 < .317);
  }
  // Read the actual outside edge from the wheel mesh. Check both sides
  // of each contact as a tooth passes through the neighbouring gap.
  const profiles = start.map(({ teeth }) => {
    const { points } = models['wheel' + teeth]();
    return Array.from({ length: 8 }, (_, i) => {
      const k = (teeth * 8 + 1 + i) * 6;
      return Math.hypot(points[k], points[k + 1]);
    });
  });
  for (let step = -40; step <= 40; step++) {
    const train = wheels(toothStep * step / 40);
    for (const [i, j] of [[0, 1], [1, 0], [1, 2], [2, 1], [1, 3], [3, 1]]) {
      const a = train[i], b = train[j];
      for (let k = 0; k < a.teeth * 8; k++) {
        const angle = a.spin + k * Math.PI / (4 * a.teeth);
        const x = a.x - b.x + profiles[i][k % 8] * Math.cos(angle);
        const y = a.y - b.y + profiles[i][k % 8] * Math.sin(angle);
        const phase = (Math.atan2(y, x) - b.spin) * b.teeth * 4 / Math.PI;
        const index = Math.floor(phase), f = phase - index;
        const radius = profiles[j][index & 7] * (1 - f) + profiles[j][(index + 1) & 7] * f;
        assert.ok(Math.hypot(x, y) > radius);
      }
    }
  }
});

// Measure the projected rim against the SVG pen strokes in capital heights.
// These tests use the artwork's dimensions, independent of the mesh fields.
function checkRim(name, distance) {
  for (const [width, cells] of grids) {
    const { points } = models[name](width);
    let tested = 0;
    for (let i = 0; i < points.length; i += 6) {
      if (Math.abs(points[i + 2]) >= .72 / cells) continue;
      const error = distance(points[i], points[i + 1]);
      assert.ok(Math.abs(error) < .0002, `${name} rim at ${width}px, vertex ${i / 6} differs by ${error}`);
      tested++;
    }
    assert.ok(tested > 500 * cells / 80);
  }
}

test('the S follows all three cubic strokes through the two tight turns', () => {
  const path = [];
  for (const [x, y, a, b, c, d, endX, endY] of [
    [.265, .27, .137, .43, -.263, .411, -.263, .19],
    [-.263, .19, -.263, -.052, .286, .103, .286, -.173],
    [.286, -.173, .286, -.413, -.16, -.432, -.283, -.239],
  ]) {
    for (let i = 0; i <= 320; i++) {
      const t = i / 320, s = 1 - t;
      const cubic = (p, q, r, u) => s ** 3 * p + 3 * t * s ** 2 * q + 3 * t ** 2 * s * r + t ** 3 * u;
      path.push([cubic(x, a, c, endX), cubic(y, b, d, endY)]);
    }
  }
  checkRim('S', (x, y) => {
    let d = Infinity;
    for (const [u, v] of path) d = Math.min(d, (u - x) ** 2 + (v - y) ** 2);
    return Math.sqrt(d) - .138;
  });
});

test('both a outlines meet the stem without filling either corner', () => {
  checkRim('a', (x, y) => Math.min(Math.abs(Math.hypot(x + .047, y) - .247) - .117,
    Math.hypot(x - .238, Math.max(0, Math.abs(y) - .254)) - .125));
});

// Check the analytical surface at full precision and every component
// of the packed GPU grid, including the normals and the closing seam.
function checkSurface(build, cols, sample, check) {
  const { points } = build();
  assert.ok(points instanceof Float32Array);
  let i = 0;
  for (let j = 0; j <= 32; j++) for (let k = 0; k <= cols; k++) {
    const vertex = sample(k / cols, j / 32);
    check(...vertex);
    for (const value of vertex) assert.equal(points[i++], Math.fround(value));
  }
  assert.equal(i, points.length);
}

test('the ü has level shoulders, a longer right leg and two round dots', () => {
  checkRim('u', (x, y) => {
    const u = Math.hypot(Math.hypot(x, Math.min(y + .026, 0)) - .23, Math.max(0, y - .198));
    const leg = Math.hypot(x - .23, Math.max(0, Math.abs(y + .1355) - .1095));
    return Math.min(u, leg) - .127;
  });
  checkSurface(models.dot, 64, dot, (x, y, z) => {
    assert.ok(Math.abs(Math.hypot(x, y, z) - .105) < 1e-9);
  });
});

test('the o expands to the SVG pen width on both sides of the ring', () => {
  const tau = 2 * Math.PI;
  checkSurface(models.o, 128, (t, p) => ring(t * tau, p * tau), (x, y, z, nx, ny) => {
    if (Math.abs(z) > 1e-8) return;
    const radius = Math.hypot(x + .014 * nx, y + .014 * ny);
    assert.ok(Math.abs(Math.abs(radius - .26) - .13) < 1e-8);
  });
});

test('the Ecuadorian landscape stays centred and clears the o before the ink returns', () => {
  const inset = ms => sample(ms, 1).objects.find(o => o.material === materials.landscape);
  const peak = inset(820);
  assert.ok(peak.size[0] > 1.5);
  assert.equal(peak.size[0], peak.size[1]);
  for (let t = 312; t < 1440; t += 6) {
    const scene = sample(t, 1);
    const badge = scene.objects.find(o => o.material === materials.landscape);
    if (!badge) continue;
    const ring = scene.objects.find(o => o.name === 'o');
    assert.deepEqual(badge.position.slice(0, 2), ring.position.slice(0, 2));
    assert.equal(badge.rotation[2], 0);
    assert.equal(scene.pose.ink[1], null);
    assert.equal(ring.finish, 0);
  }
  assert.ok(sample(820, 1, null, null, true).objects.some(o => o.material === materials.landscape));
});

test('both lengths of gold ray stay seated in the sun throughout a vertical drag', () => {
  const x = centres[1], keys = liftWord(x);
  advance(keys, x, true, 1000);
  for (const y of [-.5, 0, .5]) {
    const { objects } = sample(0, 0, { x, y, active: 1 }, keys);
    const ring = objects.find(o => o.name === 'o');
    const rays = objects.filter(o => o.material === materials.gold);
    assert.equal(new Set(rays.map(o => o.size[1])).size, 2);
    for (const ray of rays) {
      const distance = Math.hypot(ray.position[0] - x, ray.position[1] - ring.position[1]);
      const rim = .376 * ring.size[0];
      assert.ok(distance - .105 * ray.size[1] < rim && distance + .105 * ray.size[1] > rim);
    }
  }
});

test('the 849 has six flats and lands on its point with the clip attached', () => {
  const { points } = models.pen();
  const faces = new Set();
  let tip = Infinity, cap = -Infinity;
  for (let i = 0; i < points.length; i += 6) {
    const x = points[i], y = points[i + 1], z = points[i + 2];
    tip = Math.min(tip, y);
    cap = Math.max(cap, y);
    if (y < Math.fround(-.49)) assert.ok(Math.hypot(x, z) < .016);
    if (y > .42 && y < .44) {
      const side = Math.round(3 * Math.atan2(x, z) / Math.PI);
      const angle = side * Math.PI / 3;
      assert.ok(Math.abs(x * Math.sin(angle) + z * Math.cos(angle) - .078) < 1e-8);
      faces.add((side + 6) % 6);
    }
  }
  assert.equal(faces.size, 6);
  const pen = cue => sample(elapsedAt(1, cue), 1).objects.find(o => o.name === 'pen');
  assert.ok(Math.abs(pen(110).rotation[1]) > 1.4);
  assert.ok(Math.abs(pen(515).rotation[1]) < 1e-12);
  for (const t of [388, 540, 750, 910, 970, 1135]) {
    const { position, size, rotation } = pen(t);
    assert.ok(Math.abs(position[1] + tip * size[1] * Math.cos(rotation[2])) < 1e-8);
    const hardware = sample(elapsedAt(1, t), 1).objects.filter(o => o.name === 'clip' || o.name === 'collar');
    assert.equal(hardware.length, t === 1135 ? 0 : 2);
    for (const part of hardware) {
      assert.deepEqual(part.position, position);
      assert.deepEqual(part.rotation, rotation);
    }
    if (t === 1135) {
      assert.ok(rotation.every(a => Math.abs(a) < 1e-12));
      assert.equal(position[1] + cap * size[1], 1.121);
    }
  }
});

test('both spellings of a and every form of l register in their own slot', () => {
  const drag = { x: 1.48, y: -.43, active: 1 };
  for (const [take, ms, name, x, y, sx, sy] of [
    [0, elapsedAt(0, 1040), 'a', -.113, .384, .99, 1.01], [2, 1600, 'a', -.113, .384, .99, 1.01],
    [1, elapsedAt(1, 968), 'a', 1.075, .388, 1.02, 1.015], [3, 1300, 'a', 1.075, .388, 1.02, 1.015],
    [0, elapsedAt(0, 1680), 'l', .456, .5605, 1, 1.121], [3, 1360, 'l', .456, .5605, 1, 1.121],
    [1, elapsedAt(1, 1135), 'pen', .456, .5605, .91, 1.121],
  ]) {
    const { objects } = sample(ms, take, drag, null);
    const glyph = objects.find(o => o.name === name);
    assert.ok(glyph && glyph.coverage < 1);
    const actual = [...glyph.position.slice(0, 2), ...glyph.size.slice(0, 2)];
    [x, y, sx, sy].forEach((expected, i) => assert.ok(Math.abs(actual[i] - expected) < 1e-8));
    assert.equal(Math.abs(glyph.rotation[0]), 0);
  }
  const discs = sample(1440, 2, drag, null).objects.filter(o => o.name === 'disc');
  assert.equal(discs.length, 10);
  discs.forEach(({ position, size }, i) => {
    assert.equal(position[0], .456);
    assert.ok(Math.abs(position[1] - size[1] / 2 - .1121 * i) < 1e-8);
    assert.ok(Math.abs(size[1] - .1121) < 1e-8);
  });
});
