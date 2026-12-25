import assert from 'node:assert/strict';
import test from 'node:test';
import { models } from '../src/models.js';
import { quality } from '../src/quality.js';
import { railway } from '../src/railway.js';
import { study, specimens } from '../src/study.js';

test('vertex and triangle buffers fit the phone and desktop budgets', t => {
  for (const [width, limit] of [[680, 3.6], [1020, 4.7], [2304, 7.5]]) {
    let bytes = 0;
    for (const build of Object.values(models)) {
      const { points, faces } = build(width);
      bytes += points.length * (points instanceof Int16Array ? 2 : 4) + (faces?.length ?? 0) * 2;
    }
    t.diagnostic(width + ' px, ' + bytes.toLocaleString('en-US') + ' bytes of geometry');
    assert.ok(bytes <= limit * 1e6, width + ' px used ' + bytes + ' bytes');
  }
});

test('slow frames lower detail only between takes, fast runs recover it', () => {
  for (const hz of [60, 120]) {
    const q = quality(), frame = 1000 / hz;
    const pixels = () => q.pixels(960, 2);
    const initial = pixels();
    for (let i = 0; i < 40; i++) q.sample(frame, frame);
    assert.equal(pixels(), initial);
    q.settle();
    assert.ok(pixels() < initial);
    for (let i = 0; i < 40; i++) q.sample(1, frame);
    q.settle();
    assert.equal(pixels(), initial);
    for (let i = 0; i < 20; i++) {
      for (let k = 0; k < 20; k++) q.sample(frame + 2, frame);
      q.settle();
    }
    assert.ok(pixels() >= 960);
    assert.ok(q.pixels(1088, 4) <= 2304);
  }
});

test('the railway hand waits at twelve, then the minute jumps, including at midnight', () => {
  const tau = 2 * Math.PI;
  assert.equal(railway([12, 0, 29])[2], Math.PI);
  for (const second of [58, 58.5, 59, 59.999]) {
    const [, m, s] = railway([23, 59, second]);
    assert.equal(s, tau);
    assert.equal(m, 59 / 60 * tau);
  }
  assert.deepEqual(railway([0, 0, 0]), [0, 0, 0]);
});

test('the inspection plane cuts both halves at the same coordinate and orientation', () => {
  for (const specimen of specimens.keys()) for (const split of [0, .031, .5, .99, 1]) {
    const passes = [], solid = [], edges = [];
    const frame = study({
      begin() {},
      clip(...bounds) { passes.push(bounds); },
      draw(name, _paint, _country, ...transform) { solid.push([name, ...transform]); },
      drawEdges(name, at, size, angle) { edges.push([name, at, size, angle]); return 123; },
    }, { specimen, split, pointer: { active: 1, x: 1, y: -.35 }, ink: [.09, .09, .09] });
    assert.deepEqual(passes, [[frame.at, 1], [0, frame.at], []]);
    assert.deepEqual(edges, solid);
    assert.equal(frame.triangles, 123 * (frame.glyph === 'ü' ? 3 : 1));
  }
});

// Replies are quick throughout, as they are when only the GPU is slow. A take starts with null.
function visit() {
  const q = quality(), pixels = () => q.pixels(960, 2);
  return { pixels, take(...intervals) {
    for (const dt of [null, ...intervals]) q.sample(1, dt);
    q.settle();
    return pixels();
  } };
}
const run = (length, dt) => Array(length).fill(dt);

test('late frames lower detail even when the worker replies quickly', () => {
  const { take, pixels } = visit(), initial = pixels();
  // Seven frames in a whole take still have to count.
  assert.ok(take(17, 117, 450, 17, 83, 133) < initial);
  assert.ok(visit().take(50, 17, 233, 383, 17, 183, 90) < initial);
  const steady = visit();
  assert.ok(steady.take(17, ...run(40, 33.3)) < initial);
});

test('a healthy screen never loses detail', () => {
  for (const hz of [30, 48, 60, 90, 120, 144]) {
    const { take, pixels } = visit(), initial = pixels(), frame = 1000 / hz;
    const jitter = Array.from({ length: hz }, (_, i) => frame + [0, 2.5, -2.5, 1, -1][i % 5]);
    for (const intervals of [
      jitter,
      [...run(9, frame), 180, 7, 7, 7, 7, 7, ...jitter],
      [frame, frame, 60000, ...run(9, frame)],
      [frame, 60, frame, 60, ...run(9, frame), 60],
      run(3, frame),
    ]) for (let i = 0; i < 20; i++) assert.equal(take(...intervals), initial, hz + ' Hz');
  }
});

test('detail returns after a slow spell, and failed attempts grow rare', () => {
  const smooth = run(60, 16.7), late = [17, ...run(20, 70)];
  const spell = visit(), initial = spell.pixels();
  for (let i = 0; i < 3; i++) spell.take(...late);
  assert.equal(spell.pixels(), 960);
  for (let i = 0; i < 8; i++) spell.take(...smooth);
  assert.equal(spell.pixels(), initial);

  // This GPU copes with one step down, but never with full detail.
  const limited = visit(), attempts = [];
  for (let i = 0; i < 100; i++) if (limited.pixels() === initial) {
    attempts.push(i);
    limited.take(...late);
  } else limited.take(...smooth);
  assert.ok(attempts.length <= 7, 'tried full detail in takes ' + attempts);
});
