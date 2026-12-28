import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { andes } from '../src/andes.js';
import { advance, centres, liftWord, playWord } from '../src/play.js';
import material from '../src/materials.json' with { type: 'json' };

const pointer = { x: centres[1], y: -.1, active: 1 };
const ink = [.09, .09, .09];

function sample(state, render = andes) {
  const parts = [];
  const pose = render({
    begin() {},
    draw(...args) { parts.push(args); },
  }, { from: 0, pointer, ink, ...state });
  return { pose, parts };
}

test('opening from a held o starts at the hand, including the rays and shadows', () => {
  const play = liftWord(pointer.x);
  advance(play, pointer.x, true, 850);
  for (const color of [ink, [.98, .98, .96]]) {
    const held = { play, pointer, from: 0, ink: color };
    assert.deepEqual(sample({ andes: 0, held }), sample(held, playWord));
    assert.deepEqual(sample({ andes: 1, held }), sample({ andes: 1 }));
  }
});

test('the landscape folds back into either greeting along the same path', () => {
  for (const from of [0, 1]) {
    const frame = i => sample({ from, andes: i / 30 });
    const opening = Array.from({ length: 31 }, (_, i) => frame(i));
    assert.deepEqual(opening[0].pose.ink, [from, from, true, from]);
    assert.deepEqual(opening[0].parts, []);
    assert.deepEqual(opening.at(-1).pose.ink, [null, null, null, null]);
    for (let i = 30; i >= 0; i--) assert.deepEqual(frame(i), opening[i]);
  }
});

test('the sun crosses the whole sky with the condor and four plates in place', () => {
  let previous = -Infinity;
  for (let i = 0; i <= 100; i++) {
    const { parts } = sample({ andes: 1, day: i / 100 });
    const names = parts.map(([name]) => name);
    for (const name of ['sky', 'peak', 'valley', 'river', 'condor']) assert.ok(names.includes(name));
    assert.equal(parts.filter(([, paint]) => paint === material.gold).length, 12);
    const [, , , [x, y]] = parts.find(([name, paint]) => name === 'dot' && paint === material.andes);
    assert.ok(x > previous && Math.abs(x) < 1.31 && y > .45 && y < 1.1);
    previous = x;
  }
});

// The open landscape at one hour: what the shader is told, the sun or moon, and every other part.
function sky(day) {
  let light;
  const parts = [];
  andes({
    begin(...args) { light = args[4]; },
    draw(...args) { parts.push(args); },
  }, { andes: 1, day, from: 0, pointer, ink });
  const body = parts.find(([name, paint]) => name === 'dot' && paint === material.andes);
  const [x, y] = body[3], radius = .105 * body[4][0];
  const rays = parts.filter(([, paint]) => paint === material.gold);
  const rest = parts.filter(part => part !== body && !rays.includes(part)).flat(Infinity).filter(Number.isFinite);
  return { light, x, y, radius, rays, rest };
}

// The ridges stand above .5 at both ends of the sky.
const hidden = ({ x, y, radius }) => Math.abs(x) > 1 && y + radius < .5;

test('daylight keeps its sun', () => {
  for (let i = 0; i <= 100; i++) {
    const day = i / 100, t = day * 2 - 1, noon = Math.sqrt(Math.cos(Math.PI * .5 * t));
    const { light, radius, rays } = sky(day);
    assert.deepEqual(light, [day, .11 * (1 - t * t) + 1.025 * t, .58 + .48 * noon + .10 * Math.max(0, -t) * noon]);
    assert.equal(radius, .105 * (2.5 - 1.02));
    assert.ok(rays.every(([, , , , size], n) => size[1] === (n % 2 ? .38 : .54) * (2.5 - 1.02)));
  }
});

test('the night joins dusk to the next dawn without a jump', () => {
  assert.deepEqual(sky(2), sky(0));
  let before = sky(0), swaps = 0;
  for (let i = 1; i <= 4000; i++) {
    const now = sky(i / 2000);
    assert.equal(now.rest.length, before.rest.length);
    assert.ok(now.rest.every((n, k) => Math.abs(n - before.rest[k]) < .01), `the landscape jumps at ${i / 2000}`);
    const length = ({ rays }) => rays[0]?.[4][1] ?? 0;
    assert.ok(Math.abs(now.radius - before.radius) < .002 && Math.abs(length(now) - length(before)) < .03);
    if (Math.hypot(now.x - before.x, now.y - before.y) > .04) {
      // The sun and the moon trade places only while the range hides both.
      assert.ok(hidden(before) && hidden(now), `the light jumps in view at ${i / 2000}`);
      swaps++;
    }
    before = now;
  }
  assert.equal(swaps, 2);
});

test('a smaller moon without rays crosses the night sky', () => {
  let previous = -Infinity, top = 0;
  for (let i = 0; i <= 88; i++) {
    const { x, y, radius, rays, light } = sky(1.06 + i / 100);
    assert.deepEqual([rays.length, radius], [0, .105 * (2.5 - 1.02 - .37)]);
    assert.ok(x > previous && Math.abs(x) <= 1.025 && y < 1);
    assert.ok(Math.abs(x - light[1]) < 1e-9 && Math.abs(y - light[2]) < 1e-9);
    previous = x;
    top = Math.max(top, y);
  }
  assert.ok(top > .95);
  // Midnight puts it where the sun stands at noon, a little lower.
  assert.ok(Math.abs(sky(1.5).x - sky(.5).x) < 1e-9 && sky(1.5).y < sky(.5).y);
});

test('the shader changes light when the moon rises and sets', () => {
  const shader = readFileSync(new URL('../src/shaders/finish.glsl', import.meta.url), 'utf8');
  const [, half] = shader.match(/bool moon = abs\(hands\.x - 1\.5\) < (\.\d+);/);
  const [, across, up] = shader.match(/vec2 sol = moon \? vec2\(sign\(1\.5 - hands\.x\) \* ([\d.]+), (\.\d+)\) : hands\.yz;/);
  for (const side of [-1, 1]) {
    const edge = 1.5 + side * half, sun = sky(edge + side * 1e-6), moon = sky(edge - side * 1e-6);
    assert.ok(hidden(sun) && hidden(moon) && !moon.rays.length);
    // The afterglow stays where the sun went down, and the first light where it will return.
    assert.deepEqual([sun.x, Math.round(sun.y * 1e4) / 1e4], [-side * across, Number(up)]);
    assert.ok(Math.abs(moon.x - side * across) < 1e-4);
    assert.ok(moon.radius < sun.radius);
  }
});
