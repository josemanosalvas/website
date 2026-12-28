#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { models } from '../src/models.js';
import { edges, wireframe } from '../src/edges.js';

// The renderer already has the triangles when the visitor first asks for lines.
function sample(width, name, rustFirst) {
  const faces = new Uint16Array(models[name](width).faces);
  const kernel = readFileSync(new URL('../src/edges.wasm', import.meta.url), 'base64');
  const rust = wireframe(() => Uint8Array.from(atob(kernel), c => c.charCodeAt(0)));
  const timings = {}, results = {};
  for (const build of rustFirst ? [rust, edges] : [edges, rust]) {
    const language = build === rust ? 'rust' : 'js';
    const start = performance.now();
    const lines = build(faces);
    timings[language] = performance.now() - start;
    results[language] = lines;
  }
  assert.ok(rust.simd(), 'Wasm SIMD unavailable');
  assert.deepEqual(results.rust, results.js);
  return timings;
}

if (process.argv[2] === '--sample') {
  console.log(JSON.stringify(sample(+process.argv[3], process.argv[4], process.argv[5] === 'rust')));
} else {
  // A new process per pair avoids V8's module cache and hot JS loops.
  const runs = 20;
  const median = a => {
    a.sort((a, b) => a - b);
    return ((a[runs / 2 - 1] + a[runs / 2]) / 2).toFixed(3);
  };
  console.log('First wireframe · median of ' + runs + ' fresh Node processes · milliseconds');
  for (const width of [680, 1020, 1890, 2304]) {
    for (const name of ['H', 'o']) {
      const js = [], rust = [];
      for (let i = 0; i < runs; i++) {
        const args = [process.argv[1], '--sample', String(width), name, i % 2 ? 'rust' : 'js'];
        const result = JSON.parse(execFileSync(process.execPath, args));
        js.push(result.js);
        rust.push(result.rust);
      }
      console.log(width + ' px · ' + name + ' · JS ' + median(js) + ' · Rust SIMD ' + median(rust));
    }
  }
}
