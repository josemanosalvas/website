// A shared edge has two directions. Sort by the smaller index first so
// both triangles agree on one line, including at an open seam.
export function edges(faces) {
  const pairs = new Uint32Array(faces.length);
  for (let i = 0; i < faces.length; i++) {
    const a = faces[i], b = faces[i % 3 === 2 ? i - 2 : i + 1];
    pairs[i] = Math.min(a, b) << 16 | Math.max(a, b);
  }
  pairs.sort();
  // A line takes exactly one packed pair. Compact in place, always
  // writing at or behind the last pair read.
  const lines = new Uint16Array(pairs.buffer);
  let count = 0, last = -1;
  for (const pair of pairs) {
    if (pair === last) continue;
    lines[count++] = pair >>> 16;
    lines[count++] = pair;
    last = pair;
  }
  return lines.subarray(0, count);
}

// One workspace per renderer. WebGL copies these indices before the next
// mesh reuses the same memory. Keep the portable path for restricted CSPs.
export function wireframe(binary) {
  let wasm;
  function build(faces) {
    if (faces.length % 3) throw new RangeError('Incomplete triangle');
    if (wasm === undefined) {
      try {
        wasm = new WebAssembly.Instance(new WebAssembly.Module(binary())).exports;
      } catch {
        wasm = null;
      }
    }
    if (!wasm || !faces.length) return edges(faces);
    const { memory, __heap_base: heap } = wasm;
    const count = faces.length + faces.length % 6;
    const size = Number(heap) + 8 * (count + 2);
    if (size > memory.buffer.byteLength) memory.grow(Math.ceil((size - memory.buffer.byteLength) / 65536));
    const indices = new Uint16Array(memory.buffer, Number(heap), count * 2);
    indices.set(faces);
    if (count > faces.length) indices.set(faces.subarray(-3), faces.length);
    return indices.subarray(0, wasm.edges(Number(heap), count));
  }
  build.simd = () => Boolean(wasm);
  return build;
}
