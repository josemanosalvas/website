#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { models } from '../src/models.js';
import { edges, wireframe } from '../src/edges.js';
const kernel = readFileSync(new URL('../src/edges.wasm', import.meta.url));

for (const width of [680, 1020, 2304]) {
  const meshes = ['H', 'o', 'l', 'a', 'S', 'u', 'dot'].map(name => new Uint16Array(models[name](width).faces));
  const samples = [[], []];
  for (let i = 0; i < 24; i++) {
    const outputs = [];
    for (const j of i % 2 ? [1, 0] : [0, 1]) {
      const start = performance.now();
      const build = j ? wireframe(() => kernel) : edges;
      outputs[j] = meshes.map(m => build(m).slice());
      samples[j].push(performance.now() - start);
      if (j) assert.ok(build.simd(), 'Wasm SIMD unavailable');
    }
    assert.deepEqual(outputs[0], outputs[1]);
  }
  const median = a => {
    a.sort((a, b) => a - b);
    return ((a[11] + a[12]) / 2).toFixed(2);
  };
  console.log(width + ' px · all letter wireframes · median of 24 runs · JS ' + median(samples[0]) + ' ms · Rust SIMD ' + median(samples[1]) + ' ms');
}
