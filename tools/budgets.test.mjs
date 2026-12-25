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
  for (const hz of [60, 90, 120, 144]) {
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

test('resolution follows a sustained refresh change, ignoring a single catch-up tick', () => {
  for (const [hz, headroom, overload] of [[90, 9, 10], [120, 7, 8], [144, 6, 7]]) {
    const q = quality();
    function run(cost, rate) {
      for (let i = 0; i < 40; i++) q.sample(cost, 1000 / rate);
      q.settle();
      return q.pixels(960, 2);
    }
    assert.equal(run(headroom, hz), 1920);
    assert.ok(run(overload, hz) < 1920);
    assert.equal(run(1, 60), 1920);
    q.sample(1, 7);
    assert.equal(run(12, 60), 1920);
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
