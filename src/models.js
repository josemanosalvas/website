import { clamp, tau } from './motion.js';
import { condor } from './condor.js';
import { terrain } from './andes.js';
import { pitch } from './watch.js';
import strokes from './geometry.json' with { type: 'json' };

// Coordinates are in capital heights. Each stroke returns the squared depth of its surface.
const { sin, cos, sqrt, hypot, max, min, PI } = Math;
const pathS = strokes.S.path;
const length2 = (x, y) => sqrt(x * x + y * y);
// Round the join in depth only. Extending the blend past the outline bows the
// uprights of the H and fills the square corners as the highlights disappear.
function blend(a, b, k) {
  const depth = max(a, b);
  return depth + min(1, max(0, depth / .007)) * max(0, k - Math.abs(a - b)) ** 2 / (4 * k);
}
const stem = (x, y, height, radius) => radius ** 2 - x * x - max(0, Math.abs(y) - height) ** 2;

function* makeH(resolution) {
  const halfCell = .5 / resolution, inside = strokes.H.span - strokes.H.radius;
  const mesh = yield* inflate((x, y) => {
    const sides = stem(Math.abs(x) - strokes.H.span, y, strokes.H.height, strokes.H.radius);
    return blend(sides, stem(y - strokes.H.bar, x, strokes.H.span, strokes.H.barRadius), .028);
  }, resolution);
  // A cell straddling two strokes averages the corner away. Anchor the rim
  // to both straight edges where the crossbar meets each upright.
  const p = mesh.points;
  for (let i = 0; i < p.length; i += 6) {
    const x = p[i], y = p[i + 1] - strokes.H.bar;
    if (Math.abs(x) > inside + halfCell || Math.abs(p[i + 1]) > strokes.H.height) continue;
    const rim = Math.abs(p[i + 2]) < 1 / resolution;
    const dx = inside - Math.abs(x), dy = Math.abs(y) - strokes.H.barRadius;
    if (rim ? Math.abs(dx) < halfCell : dx > 0 && dx <= dy) p[i] = Math.sign(x) * inside;
    if (rim ? Math.abs(dy) < halfCell : dy > 0 && dy < dx) p[i + 1] = strokes.H.bar + Math.sign(y) * strokes.H.barRadius;
  }
  return mesh;
}

function a(x, y) {
  const ring = strokes.a.radius ** 2 - (length2(x - strokes.a.centre, y) - strokes.a.ring) ** 2;
  return blend(ring, stem(x - strokes.a.stem, y, strokes.a.height, strokes.a.stemRadius), .009);
}

function u(x, y) {
  const ring = strokes.u.radius ** 2 - (length2(x, min(y - strokes.u.arc, 0)) - strokes.u.ring) ** 2 - max(0, y - strokes.u.shoulder) ** 2;
  return blend(ring, stem(x - strokes.u.ring, y - (strokes.u.arc + strokes.u.tail) / 2, (strokes.u.arc - strokes.u.tail) / 2, strokes.u.radius), .004);
}

// Sample the three cubic segments of the SVG S at a constant pen radius.
function makeS() {
  const path = [];
  function curve(x0, y0, x1, y1, x2, y2, x3, y3) {
    for (let i = 0; i <= 80; i++) {
      const t = i / 80, s = 1 - t;
      const point = (a, b, c, d) => s ** 3 * a + 3 * s * t * (s * b + t * c) + t ** 3 * d;
      path.push(point(x0, x1, x2, x3), point(y0, y1, y2, y3));
    }
  }
  for (let i = 1; i < pathS.length; i++) curve(...pathS[i - 1].slice(-2), ...pathS[i]);
  function distanceSquared(samples, x, y) {
    let nearest = 1;
    for (let i = 0; i < samples.length; i += 2) {
      nearest = min(nearest, (x - samples[i]) ** 2 + (y - samples[i + 1]) ** 2);
    }
    return nearest;
  }
  // Tile the square from -1 to 1. From a tile's centre to any corner, the gap
  // between two distances can shrink by at most the tile's diagonal.
  const scale = 16, tiles = [];
  return (x, y) => {
    const i = Math.floor(x * scale), j = Math.floor(y * scale);
    const key = (j + scale) * (2 * scale) + i + scale;
    if (!tiles[key]) {
      const cx = (i + .5) / scale, cy = (j + .5) / scale;
      const limit = (sqrt(distanceSquared(path, cx, cy)) + Math.SQRT2 / scale) ** 2;
      const nearby = tiles[key] = [];
      for (let k = 0; k < path.length; k += 2) {
        if ((cx - path[k]) ** 2 + (cy - path[k + 1]) ** 2 <= limit) nearby.push(path[k], path[k + 1]);
      }
    }
    return strokes.S.radius ** 2 - distanceSquared(tiles[key], x, y);
  };
}

// Surface nets. Each cube the stroke crosses contributes one vertex, the mean of its edge crossings.
// Adjacent cubes meet in a quad. Sharing those vertices keeps the round joins smooth under chrome.
function* inflate(field, resolution) {
  const n = resolution + 5, slab = n * n, mid = Math.ceil(.2 * resolution);
  const centre = (n - 1) / 2;
  const column = new Float32Array(slab), cells = new Uint16Array(slab * 2);
  const points = [], faces = [], starts = [];
  const stride = [1, n, slab];
  const corners = [0, 1, n, n + 1];
  const samples = new Float32Array(8);
  const inside = new Uint8Array(slab);
  for (let i = 0; i < slab; i++) {
    column[i] = field((i % n - centre) / resolution, (Math.floor(i / n) - centre) / resolution);
    if (i % 512 === 511) yield;
  }
  for (let z = 0; z < 2 * mid; z++) {
    yield;
    layer(z);
  }
  return { points, faces };

  function layer(z) {
    // Each quad touches at most two layers. Alternate their slots and flip
    // the z stride so the same neighbour math works in both directions.
    const offset = (z & 1) * slab;
    stride[2] = offset ? slab : -slab;
    // Mirrored layers visit exactly the same crossing cells in scan order.
    let mirror;
    if (z < mid) starts.push(points.length);
    else mirror = starts.pop();
    const front = ((z - mid) / resolution) ** 2, back = ((z + 1 - mid) / resolution) ** 2;
    // Reuse the previous layer's back as this layer's front. Only crossing
    // cells need the full depth samples for interpolation.
    for (let i = 0; i < slab; i++) inside[i] = (inside[i] >> 4) | (column[i] > back ? 16 : 0);
    for (let y = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) {
      const base = x + y * n, cell = base + offset;
      const mask = inside[base] | inside[base + 1] << 1 | inside[base + n] << 2 | inside[base + n + 1] << 3;
      if (!mask || mask === 255) continue;
      const q = points.length / 6;
      cells[cell] = q;
      for (let d = 0; d < 3; d++) {
        const bit = 1 << d;
        if ((mask ^ (mask >> bit)) & 1) {
          const du = stride[(d + 1) % 3], dv = stride[(d + 2) % 3];
          const b = cells[cell - du], c = cells[cell - du - dv], e = cells[cell - dv];
          if (mask & 1) faces.push(q, b, c, q, c, e);
          else faces.push(q, e, c, q, c, b);
        }
      }
      // Each stroke is symmetric about z = 0. Reuse the matching vertex and
      // reflected normal without changing the triangle order used by the wool.
      if (z >= mid) {
        const k = mirror;
        mirror += 6;
        points.push(points[k], points[k + 1], -points[k + 2], points[k + 3], points[k + 4], -points[k + 5]);
        continue;
      }
      for (let i = 0; i < 4; i++) {
        const h = column[base + corners[i]];
        samples[i] = h - front;
        samples[i + 4] = h - back;
      }
      let px = 0, py = 0, pz = 0, count = 0;
      for (let d = 0; d < 3; d++) {
        const bit = 1 << d;
        for (let i = 0; i < 8; i++) {
          if ((i & bit) || !(((mask >> i) ^ (mask >> (i + bit))) & 1)) continue;
          const t = samples[i] / (samples[i] - samples[i + bit]);
          px += d === 0 ? t : i & 1;
          py += d === 1 ? t : (i >> 1) & 1;
          pz += d === 2 ? t : (i >> 2) & 1;
          count++;
        }
      }
      let X = (x - centre + px / count) / resolution, Y = (y - centre + py / count) / resolution;
      const Z = (z - mid + pz / count) / resolution;
      // The two rows facing the viewer edge-on define the silhouette.
      // Project their cell averages back onto the pen stroke. Two short
      // Newton steps also resolve the tight joins of the S and both bowls.
      if (Math.abs(Z) < .75 / resolution) {
        const e = .0001;
        for (let pass = 0; pass < 2; pass++) {
          const gx = field(X + e, Y) - field(X - e, Y);
          const gy = field(X, Y + e) - field(X, Y - e);
          const distance = 2 * e * field(X, Y) / max(1e-12, gx * gx + gy * gy);
          X -= distance * gx;
          Y -= distance * gy;
        }
      }
      const step = .015;
      const dx = field(X - step, Y) - field(X + step, Y), dy = field(X, Y - step) - field(X, Y + step);
      points.push(X, Y, Z, dx, dy, 4 * Z * step);
    }
  }
}

// Each strip shares vertices internally. Separate strips let hard edges
// repeat a position with a new normal, or keep whole feathers disconnected.
function surface(cols, rows, vertex, strips = 1) {
  const points = new Float32Array((cols + 1) * (rows + 1) * strips * 6);
  const faces = new Uint16Array(cols * rows * strips * 6);
  let position = 0, face = 0;
  for (let strip = 0; strip < strips; strip++) {
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
      const k = position / 6;
      points.set(vertex(i / cols, j / rows, strip, j), position);
      position += 6;
      if (i && j) {
        faces[face++] = k; faces[face++] = k - 1; faces[face++] = k - cols - 2;
        faces[face++] = k; faces[face++] = k - cols - 2; faces[face++] = k - cols - 1;
      }
    }
  }
  return { points, faces };
}

export function ring(t, p) {
  const radius = strokes.o.ring + strokes.o.core * cos(p);
  return [radius * cos(t), radius * sin(t), strokes.o.core * sin(p), cos(p) * cos(t), cos(p) * sin(t), sin(p)];
}

export function dot(t, p) {
  const x = sin(p * PI) * cos(t * tau), y = cos(p * PI), z = sin(p * PI) * sin(t * tau);
  return [strokes.dot.radius * x, strokes.dot.radius * y, strokes.dot.radius * z, x, y, z];
}

// Pick a random barycentric point in a triangle on the front of the a.
function root({ points, faces }, random) {
  let i;
  do i = Math.floor(random() * (faces.length / 3)) * 3; while (points[faces[i] * 6 + 2] < -.065);
  const a = faces[i] * 6, b = faces[i + 1] * 6, c = faces[i + 2] * 6;
  const s = sqrt(random()), t = random();
  const at = k => points[a + k] * (1 - s) + s * (points[b + k] * t + points[c + k] * (1 - t));
  const nx = at(3), ny = at(4), nz = at(5);
  const size = sqrt(nx * nx + ny * ny + nz * nz) || 1;
  return [at(0), at(1), at(2), nx / size, ny / size, nz / size];
}

// Each fibre has a root on the letter, a comb direction and a little random curl.
function* fibres(width = 2304, mesh) {
  let seed = 43;
  const random = () => (seed = Math.imul(seed, 16807) >>> 0) / 4294967296;
  const count = min(42000, max(8000, Math.round(width * 20)));
  // One thread takes 36 bytes. WebGL normalizes the signed shorts on fetch.
  // Positions and directions fit in [-1, 1]. Shade gets an extra bit of range.
  const points = new Int16Array(count * 18);
  let offset = 0;
  function vertex(x, y, z, nx, ny, shade) {
    points[offset++] = Math.round(x * 32767);
    points[offset++] = Math.round(y * 32767);
    points[offset++] = Math.round(z * 32767);
    points[offset++] = Math.round(nx * 32767);
    points[offset++] = Math.round(ny * 32767);
    points[offset++] = Math.round(shade * 16383.5);
  }
  for (let i = 0; i < count; i++) {
    if (i % 2048 === 0) yield;
    const t = random() * tau, p = random() * tau;
    const [x, y, z, nx, ny, nz] = mesh ? root(mesh, random) : ring(t, p);
    const length = .007 + random() * (mesh ? .025 : .033), sweep = mesh ? .019 * random() : .04 * random() + .028 * sin(5 * t + 3 * p);
    const dx = nx * length - sin(t) * sweep + .023 * (random() - .5);
    const dy = ny * length + cos(t) * sweep + .023 * (random() - .5);
    const dz = nz * length + .023 * (random() - .5);
    const shade = .78 + random() * .35;
    const width = .001 + random() * .0016;
    const wx = width * sin(t + p), wy = width * cos(t + p);
    vertex(x - wx, y - wy, z, nx, ny, shade * .82);
    vertex(x + wx, y + wy, z, nx, ny, shade * .82);
    vertex(x + dx, y + dy, z + dz, nx, ny, shade);
  }
  return { points };
}

function spindle(t, v) {
  const angle = tau * t, y = -.5 * cos(v * PI);
  const r = strokes.l.radius, bevel = strokes.l.bevel, end = max(0, Math.abs(y) - .5 + bevel);
  const edge = sqrt(max(0, bevel ** 2 - end ** 2));
  const radius = v === 0 || v === 1 ? 0 : r - bevel + edge + .0034 * cos(y * 226);
  return [radius * cos(angle), y, radius * sin(angle), edge * cos(angle), Math.sign(y) * end, edge * sin(angle)];
}

// The 849 is turned at the tip and cut into six flats along the barrel.
// The fine rings at the ends also sample the two rounded corners of the l.
function ballpoint() {
  const profile = [[0, -.5], [.004, -.5], [.008, -.499], [.011, -.495], [.016, -.49],
    [.018, -.48], [.018, -.472], [.028, -.472], [.031, -.469], [.035, -.457],
    [.066, -.37], [.076, -.341], [.079, -.333], [.083, -.322], [.087, -.31],
    [.091, -.30], [.091, .436], [.088, .446], [.083, .452], [.078, .455],
    [.071, .457], [.057, .457], [.057, .468], [.057, .478], [.057, .485], [.057, .49],
    [.056, .495], [.054, .497], [.052, .499], [.048, .4998], [.043, .5], [0, .5]];
  return surface(96, profile.length - 1, (u, v, strip, i) => {
    const [radius, y] = profile[i];
    const a = tau * u, face = Math.round(u * 6) * tau / 6;
    const limit = .078 / cos(a - face), r = min(radius, limit);
    const [r0, y0] = profile[max(0, i - 1)], [r1, y1] = profile[min(i + 1, profile.length - 1)];
    const slope = r0 - r1, height = y1 - y0;
    const flat = clamp((radius - limit + .002) / .004) * min(1, 20 * (PI / 6 - Math.abs(a - face)));
    const curve = (1 - flat) / hypot(slope, height);
    return [r * sin(a), y, r * cos(a), height * curve * sin(a) + flat * sin(face),
      slope * curve, height * curve * cos(a) + flat * cos(face)];
  });
}

// A separate sprung tongue arches away from the barrel, then folds under at the toe.
function pocketClip() {
  const rail = [[.047, .087, 0], [.049, .091, .011], [.055, .098, .016], [.067, .102, .017],
    [.094, .103, .017], [.307, .107, .022], [.344, .104, .023], [.36, .094, .022],
    [.369, .078, .021], [.372, .069, 0]];
  return surface(24, rail.length - 1, (u, v, strip, i) => {
    const [y, z, r] = rail[i];
    const [y0, z0] = rail[max(0, i - 1)], [y1, z1] = rail[min(i + 1, rail.length - 1)];
    const a = tau * u, c = cos(a), s = sin(a);
    return [r * c, y, z + r * .67 * s, c, -.8 * s * (z1 - z0) / (y1 - y0), s / .67];
  });
}

function clipCollar() {
  return surface(64, 12, (u, v) => {
    const a = (u - .5) * 3.95, b = v * tau;
    const face = Math.round(a * 6 / tau) * tau / 6;
    const r = (.082 + .006 * cos(b)) / cos(a - face);
    const y = .363 - .042 * Math.abs(a) + .022 * sin(b);
    return [sin(a) * r, y, cos(a) * r, sin(face) * cos(b), sin(b), cos(face) * cos(b)];
  });
}

// Turn a profile around its axis. Duplicate rings allow crisp changes of slope.
function lathe(profile, vertical) {
  return surface(80, 1, (t, v, j) => {
    const [r, h] = profile[j + v];
    const [r0, h0] = profile[j], [r1, h1] = profile[j + 1];
    const x = Math.cos(t * tau), y = Math.sin(t * tau);
    const dr = r0 - r1, dh = h1 - h0;
    return vertical ? [r * x, h, r * y, dh * x, dr, dh * y] : [r * x, r * y, h, dh * x, dh * y, dr];
  }, profile.length - 1);
}

// Rounded shoulders catch the light even when a hoop is seen edge on.
function hoop(inner, outer) {
  return surface(128, 20, (u, v) => {
    const i = Math.round(20 * v) % 20, corner = Math.floor(i / 5);
    const angle = corner * PI / 2 + i % 5 * PI / 8;
    const x = cos(tau * u), y = sin(tau * u);
    const radial = cos(angle), depth = sin(angle);
    const r = (corner === 0 || corner === 3 ? outer - .012 : inner + .012) + .012 * radial;
    const z = (corner < 2 ? .024 : -.024) + .012 * depth;
    return [r * x, r * y, z, radial * x, radial * y, depth];
  });
}

// Each pair of pins shares its parent's rotation, so it stays on the hinge axis.
function pivots(radius, horizontal) {
  return surface(24, 1, (u, v, side) => {
    const c = cos(u * tau), s = sin(u * tau);
    const y = (side ? radius : -radius) + (v ? .021 : -.021);
    return horizontal ? [y, .02 * c, .02 * s, 0, c, s] : [.02 * c, y, .02 * s, c, 0, s];
  }, 2);
}

// Sweep a bevel around the roots, flanks and tips of each tooth. Duplicate
// the edges of the bevel so the face stays flat as the wheel turns.
function wheel(teeth) {
  const radius = teeth * pitch;
  const tooth = [1, .69, -.14, -1.09, -1.23, -1.09, -.14, .69];
  const inner = radius - .022;
  const rows = [[0, -.011], [1, -.011], [1, -.011], [1, .006],
    [1, .006], [1, .011], [1, .011], [0, .011], [0, .011], [0, -.011]];
  const band = surface(teeth * 8, 1, (t, v, strip) => {
    const i = Math.round(t * teeth * 8) % 8, j = strip * 2 + v;
    const [rim, z] = rows[j];
    const a = t * tau, x = cos(a), y = sin(a);
    if (j >= 8) return [inner * x, inner * y, z, -x, -y, 0];
    const r = rim ? radius + .009 * tooth[i] - (j >= 5 ? .003 : 0) : inner;
    const slope = (tooth[(i + 1) % 8] - tooth[(i + 7) % 8]) * 1.08;
    const edge = j >= 2 && j <= 5 ? 1 : 0;
    return [r * x, r * y, z, edge * (x + slope * y), edge * (y - slope * x),
      j < 2 ? -1 : j < 4 ? 0 : 1];
  }, rows.length / 2);

  // Six bevelled spokes. Bury each end inside the hub or the rim. The
  // sides stay visible through the openings when the movement tips away.
  const spokes = surface(8, 1, (u, v, spoke) => {
    const a = spoke * tau / 6, x = cos(a), y = sin(a);
    const r = v ? inner + .002 : .029;
    const c = cos(tau * (u + 1 / 16)), s = sin(tau * (u + 1 / 16));
    const width = .01 * Math.sign(c) * sqrt(Math.abs(c));
    const z = .01 * Math.sign(s) * sqrt(Math.abs(s));
    return [r * x - width * y, r * y + width * x, z, -y * c ** 3, x * c ** 3, s ** 3];
  }, 6);
  // The wheel is still one indexed draw, with no fragment cutouts.
  const points = new Float32Array(band.points.length + spokes.points.length);
  const faces = new Uint16Array(band.faces.length + spokes.faces.length);
  points.set(band.points);
  points.set(spokes.points, band.points.length);
  faces.set(band.faces);
  faces.set(spokes.faces.map(i => i + band.points.length / 6), band.faces.length);
  return { points, faces };
}

// Fewer samples suffice at small sizes. All three grids hit the four corners of the H.
const resolution = width => width <= 720 ? 44 : width <= 1200 ? 60 : 80;

// The worker can pause between layers or batches of fibres. Without a deadline,
// a draw that arrives early finishes the same job in this turn.
export function advanceMesh(job, deadline = Infinity) {
  do {
    const step = job.next();
    if (step.done) return step.value;
  } while (performance.now() < deadline);
}

function staged(start) {
  const build = width => advanceMesh(start(width));
  build.start = start;
  return build;
}

// Draw only the outside of these. The others are open, fold as they move,
// or show a stray pixel at a sharp edge for little gain.
export const closed = /^([HSoaul]|dot|dial|case|plate|bezel|gimbal|cradle|sky|peak|valley|river)$/;

const plane = (x, y) => [x, y, 0, 0, 0, 1];

export const models = {
  sky: () => terrain(surface, 0),
  peak: () => terrain(surface, 1),
  valley: () => terrain(surface, 2),
  river: () => terrain(surface, 3),
  condor: () => condor(surface),
  wheel28: () => wheel(28),
  wheel18: () => wheel(18),
  wheel16: () => wheel(16),
  bearing: () => lathe([[0, -.037], [.033, -.037], [.033, -.016], [.031, -.013], [.031, -.009], [.027, -.004],
    [.021, -.004], [.018, 0], [.012, .005], [0, .006]], false),
  case: () => lathe([[0, -.063], [.352, -.063], [.372, -.056], [.38, -.042],
    [.38, .025], [.368, .045], [.349, .054], [.333, .054], [.318, .039], [0, .039]], false),
  plate: () => lathe([[0, -.046], [.335, -.046], [.354, -.033], [.354, -.002],
    [.347, .013], [.326, .013], [.317, .002], [0, .002]], false),
  // Extra rings near the ends trace the rounded corners when the stack closes.
  disc: () => lathe([[0, -.5], [.136, -.5], [.138, -.49], [.143, -.42], [.143, -.28], [.143, -.1],
    [.143, .1], [.143, .28], [.143, .42], [.138, .49], [.136, .5], [0, .5]], true),
  pen: ballpoint,
  clip: pocketClip,
  collar: clipCollar,
  dial: () => lathe([[0, -.072], [.359, -.072], [.378, -.057], [.386, -.03], [.386, .033],
    [.378, .055], [.366, .068], [.352, .072], [.344, .068], [.338, .053], [.338, .049], [0, .049]], false),
  H: staged(width => makeH(resolution(width))),
  o: () => surface(128, 32, (t, p) => ring(t * tau, p * tau)),
  fibres: staged(fibres),
  wool: staged(function* (width) {
    const roots = yield* inflate(a, 48);
    return yield* fibres(width, roots);
  }),
  l: width => {
    const mesh = surface(width <= 1200 ? 32 : 56, 224, spindle);
    // The spindle turns the other way. Make its triangles face outwards too.
    mesh.faces.reverse();
    return mesh;
  },
  a: staged(width => inflate(a, resolution(width))),
  S: staged(width => inflate(makeS(), resolution(width))),
  u: staged(width => inflate(u, resolution(width))),
  dot: width => surface(width <= 1200 ? 40 : 64, 32, dot),
  bezel: () => hoop(.315, .39),
  gimbal: () => hoop(.22, .29),
  cradle: () => hoop(.13, .195),
  pivot: () => pivots(.303, false),
  trunnion: () => pivots(.207, true),
  rotor: () => lathe([[0, -.145], [.014, -.145], [.014, -.082], [.051, -.082],
    [.061, -.071], [.061, -.055], [.091, -.055], [.103, -.042], [.103, .042],
    [.091, .055], [.061, .055], [.061, .071], [.051, .082], [.014, .082], [.014, .145], [0, .145]], true),
  flag: () => surface(48, 12, plane),
  shadow: () => surface(1, 1, plane),
};
