import assert from 'node:assert/strict';
import test from 'node:test';
import { engine } from '../src/engine.js';
import { advance, centres, liftWord, playWord, wordPose } from '../src/play.js';
import { study, specimens } from '../src/study.js';

const pointer = { x: centres[1], y: -.12, active: 1 };
const ink = [.09, .09, .09];

function frame(render, state) {
  const parts = [];
  const pose = render({
    begin() {}, clip() {}, showNormals() {},
    triangles: () => 8192, lines: () => 12448, simd: () => true,
    draw(...args) { parts.push(args); },
    drawEdges(...args) { parts.push(args); return 8192; },
  }, { pointer, ink, split: .48, ...state });
  return { parts, pose };
}

test('holding the wool keeps the entire lifted word on the first frame of Engine', () => {
  const play = liftWord(pointer.x);
  advance(play, pointer.x, true, 850);
  const held = { pointer, ink, from: 1, play };
  assert.deepEqual(frame(engine, { held, mode: 0, reveal: 0 }), frame(playWord, held));
  assert.deepEqual(frame(engine, { held, mode: 0, reveal: 1 }), frame(engine, { mode: 0 }));
});

test('Letters carries a single capital from its slot to the cut', () => {
  for (const from of [0, 1]) {
    let last = centres[0];
    for (let i = 1; i <= 40; i++) {
      const { parts, pose } = frame(study, { from, specimen: from ? 4 : 0, reveal: i / 40 });
      const initial = parts.filter(([name]) => name === (from ? 'S' : 'H'));
      assert.equal(initial.length, pose.glyph ? 2 : 1);
      const x = initial[0][3][0];
      assert.ok(x >= last && x - last < .08);
      last = x;
    }
    assert.equal(last, 0);
  }
});

test('every letter and rendering mode folds back to either greeting', () => {
  for (const from of [0, 1]) {
    for (const [render, options] of [
      ...specimens.map((_, specimen) => [study, { specimen }]),
      ...[0, 1, 2].map(mode => [engine, { mode }]),
    ]) {
      const draw = i => frame(render, { ...options, from, reveal: i / 30 });
      const opening = Array.from({ length: 31 }, (_, i) => draw(i));
      assert.deepEqual(opening[0], { parts: [], pose: wordPose(from) });
      assert.deepEqual(opening.at(-1), frame(render, { from, ...options }));
      for (let i = 30; i >= 0; i--) assert.deepEqual(draw(i), opening[i]);
    }
  }
});
