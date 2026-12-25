import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { edges, wireframe } from '../src/edges.js';
import { models } from '../src/models.js';

const kernel = readFileSync(new URL('../src/edges.wasm', import.meta.url));

test('Rust SIMD produces exactly the portable indices at all mesh resolutions', () => {
  const build = wireframe(() => kernel);
  for (const width of [680, 1020, 2304, 680]) {
    for (const name of ['o', 'H', 'a', 'S', 'u', 'l', 'dot']) {
      const faces = new Uint16Array(models[name](width).faces);
      assert.deepEqual(build(faces), edges(faces), name + ' at ' + width);
      assert.equal(build.simd(), true);
    }
  }
});

test('padded triangles, opposite winding, repeated vertices and the largest index survive', () => {
  const build = wireframe(() => kernel);
  const fallback = wireframe(() => new Uint8Array());
  for (const list of [[], [1, 0, 65535], [2, 2, 0], [1, 0, 3, 0, 1, 3, 3, 1, 0]]) {
    const faces = new Uint16Array(list);
    assert.deepEqual(build(faces), edges(faces));
    assert.deepEqual(fallback(faces), edges(faces));
    assert.equal(fallback.simd(), false);
  }
  assert.throws(() => build(new Uint16Array(2)), RangeError);
});
