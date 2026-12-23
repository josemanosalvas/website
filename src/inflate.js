// The first letter as a height field: a round tube along every stroke, and the path it is un-built along.
import { sheet } from './measure.js';

export const N = 256;   // the field is N pixels square; liquid.glsl repeats it as e1
const cells = N * N;

// The steps from a pixel to its eight neighbours, and their lengths. 1.414 is not Math.SQRT2: every frame was tuned with it.
const neighbours = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];

// How much of each pixel the letter covers, from 0 to 1.
function coverage(letter) {
  const pen = sheet(N, N);
  pen.font = `800 ${N / 1.25}px Archivo`;
  pen.fillText(letter, 51, 205);   // whole pixels, because a canvas rounds text to them; actors.js repeats 51, 205 and 1.25
  const { data } = pen.getImageData(0, 0, N, N);
  return new Float32Array(cells).map((_, i) => data[i * 4 + 3] / 255);
}

// The squared distance from each pixel to the nearest where `far` is false: Felzenszwalb and Huttenlocher's exact transform, in their names f, v, z.
function distance(far) {
  const g = new Float64Array(cells), f = new Float64Array(N), d = new Float64Array(N), v = new Int32Array(N), z = new Float64Array(N + 1);
  for (let i = 0; i < cells; i++) g[i] = far(i) ? 1e20 : 0;
  const line = (first, step) => {
    for (let q = 0; q < N; q++) f[q] = g[first + q * step];
    let k = 0; v[0] = 0; z[0] = -1e20; z[1] = 1e20;
    for (let q = 1; q < N; q++) {
      let s;
      while ((s = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k])) <= z[k]) k--;
      v[++k] = q; z[k] = s; z[k + 1] = 1e20;
    }
    for (let q = 0, j = 0; q < N; q++) { while (z[j + 1] < q) j++; d[q] = (q - v[j]) ** 2 + f[v[j]]; }
    for (let q = 0; q < N; q++) g[first + q * step] = d[q];
  };
  for (let i = 0; i < N; i++) line(i, N);
  for (let i = 0; i < N; i++) line(i * N, 1);
  return g;
}

function average(from, radius, step) {
  const to = new Float32Array(cells);
  for (let i = 0; i < cells; i++) {
    let sum = 0;
    for (let k = -radius; k <= radius; k++) sum += from[i + k * step] ?? from[i];
    to[i] = sum / (2 * radius + 1);
  }
  return to;
}

const blurred = (from, radius) => average(average(from, radius, 1), radius, N);

// The model's outline: the letter opened by a disc of radius r and softened, so stems end in round caps.
function rounded(edge, r) {
  const core = distance((i) => !(edge[i] > r));
  return blurred(blurred(core.map((d) => r - Math.sqrt(d)), 4), 1);
}

// The model's height: a balloon blown into its outline. The pressure is Poisson's equation by over-relaxation; its square root makes each stroke a round tube.
async function blown(round, breath) {
  const pressure = new Float32Array(cells);
  for (let k = 0; k < 160; k++) {
    if (k % 32 === 0) await breath();
    for (let y = 1; y < N - 1; y++) {
      for (let i = y * N + 1 + ((y + k) & 1); i < y * N + N - 1; i += 2) {
        if (round[i] > 0) pressure[i] += 1.9 * ((pressure[i - 1] + pressure[i + 1] + pressure[i - N] + pressure[i + N] + 2) / 4 - pressure[i]);
      }
    }
  }
  return blurred(pressure.map((p) => Math.sqrt(Math.max(p, 0))), 1);
}

// A binary heap of pixels by distance, kept in two arrays.
function heap() {
  const keys = new Float64Array(cells * 2), ids = new Int32Array(cells * 2);
  let size = 0;
  const push = (d, i) => {
    let k = size++;
    for (; k > 0; k = (k - 1) >> 1) { const up = (k - 1) >> 1; if (keys[up] <= d) break; keys[k] = keys[up]; ids[k] = ids[up]; }
    keys[k] = d; ids[k] = i;
  };
  // Takes out the nearest pixel and gives [its distance, the pixel], or nothing once the heap is empty.
  const take = () => {
    if (!size) return null;
    const nearest = [keys[0], ids[0]], d = keys[--size], i = ids[size];
    let k = 0;
    for (let c = 1; c < size; c = 2 * k + 1) {
      if (c + 1 < size && keys[c + 1] < keys[c]) c++;
      if (keys[c] >= d) break;
      keys[k] = keys[c]; ids[k] = ids[c]; k = c;
    }
    keys[k] = d; ids[k] = i;
    return nearest;
  };
  return [push, take];
}

// How far each pixel of the letter is along its strokes from the model's lowest leftmost point, by Dijkstra's walk (Infinity outside the letter), and the longest way.
function walk(ink, round) {
  const along = new Float64Array(cells).fill(Infinity), [push, take] = heap();
  let seed = 0, longest = 1;
  for (let i = 0; i < cells; i++) if (ink[i] >= .5 && round[i] > 0 && (i / N | 0) - i % N > (seed / N | 0) - seed % N) seed = i;
  along[seed] = 0; push(0, seed);
  for (let next; (next = take());) {
    const [d, i] = next;
    if (d > along[i]) continue;
    longest = Math.max(longest, d);
    for (const [dx, dy, w] of neighbours) {
      const j = i + dx + dy * N;
      if (ink[j] >= .5 && d + w < along[j]) { along[j] = d + w; push(d + w, j); }
    }
  }
  return [along, longest];
}

// The way along as 0 to 1, averaged inside the letter for about as many passes as cross a stroke, so the front the model is un-built behind stays square to the stroke.
async function squared(along, longest, breath) {
  const way = along.map((d) => (d < Infinity ? d / longest : 0));
  for (let k = 0; k < 72; k++) {
    if (k % 24 === 0) await breath();
    for (let i = N; i < cells - N; i++) {
      if (along[i] === Infinity) continue;
      let sum = 0, count = 0;
      for (const j of [i - 1, i + 1, i - N, i + N]) if (along[j] < Infinity) { sum += way[j]; count++; }
      if (count) way[i] = sum / count;
    }
  }
  return way;
}

// Four numbers a pixel, as liquid.glsl reads them: the letter's outline, the model's outline, the way along, the height.
function packed(outline, round, along, way, height) {
  // Just outside the letter the way along is the nearest value inside, so the edge pixels blend cleanly.
  const reach = blurred(way, 3), weight = blurred(along.map((d) => (d < Infinity ? 1 : 0)), 3);
  const field = new Float32Array(cells * 4);
  // + .6: rounding leaves the model that part of a pixel inside the letter's straight edges.
  for (let i = 0; i < cells; i++) field.set([.5 + outline[i] / 8, .5 + (round[i] + .6) / 8, weight[i] > 0 ? reach[i] / weight[i] : 1, height[i]], i * 4);
  return field;
}

// `breath` is awaited between steps, so the page can answer a tap while this runs.
export async function inflate(letter, breath) {
  const ink = coverage(letter);
  const inside = distance((i) => ink[i] >= .5), outside = distance((i) => ink[i] < .5);
  await breath();
  // The distance to the letter's edge in pixels, positive inside it. An edge pixel's own coverage gives the last half pixel.
  const edge = ink.map((q, i) => (q > 0 && q < 1 ? q - .5 : q >= .5 ? Math.sqrt(inside[i]) - .5 : .5 - Math.sqrt(outside[i])));
  const outline = blurred(edge, 1);
  let halfStroke = 1;
  for (const e of outline) halfStroke = Math.max(halfStroke, e);
  await breath();
  const round = rounded(edge, halfStroke * .6);
  const height = await blown(round, breath);
  await breath();
  const [along, longest] = walk(ink, round);
  const way = await squared(along, longest, breath);
  await breath();
  // The wireframe's rings along the strokes come about as far apart as its lines around them.
  return { field: packed(outline, round, along, way, height), rings: 3 * longest / halfStroke };
}
