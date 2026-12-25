import assert from 'node:assert/strict';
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
