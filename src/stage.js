import { pitch } from './watch.js';
import { closed } from './models.js';
import finishes from './materials.json' with { type: 'json' };
import { arms, palette } from './ecuador.palette';
import shape from './shaders/shape.glsl';
import finish from './shaders/finish.glsl';
import { wireframe } from './edges.js';
import kernel from './edges.wasm';

// Undo the neighbour's three rotations and scale, once for the whole reflection.
function inverse(size, rotation) {
  const [cx, cy, cz] = rotation.map(Math.cos), [sx, sy, sz] = rotation.map(Math.sin);
  return [
    cy * cz, -cx * sz - sx * sy * cz, sx * sz - cx * sy * cz,
    cy * sz, cx * cz - sx * sy * sz, -sx * cz - cx * sy * sz,
    sy, sx * cy, cx * cy,
  ].map((v, i) => v / size[i % 3]);
}

// Rasterize the dial inscription once. Mipmaps keep it stable as the
// clock turns edge-on or moves from the large inspection view to the o.
function dialPrint(gl) {
  const plate = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(384, 128) : document.createElement('canvas');
  plate.width = 384;
  plate.height = 128;
  const ctx = plate.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, 384, 128);
  ctx.fillStyle = '#141518';
  ctx.textAlign = 'center';
  ctx.font = '54px sans-serif';
  for (const [i, letter] of [...'MONDAINE'].entries()) ctx.fillText(letter, 38 + 44 * i, 53);
  ctx.font = 'bold 33px sans-serif';
  ctx.fillText('SBB CFF FFS', 242, 106, 210);
  ctx.fillStyle = '#d51b24';
  ctx.fillRect(38, 76, 89, 35);
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 5;
  ctx.stroke(new Path2D('M82 80V107M57 93H107M70 80L57 93L70 106M94 80L107 93L94 106'));
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, plate);
  gl.generateMipmap(gl.TEXTURE_2D);
}

const decode = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

// The build maps each palette index to one printable ASCII character.
function flagPrint(gl, program) {
  const colors = new Uint32Array(decode(palette).buffer);
  const pixels = new Uint32Array(4320);
  for (let i = 0; i < 4320; i++) pixels[i] = colors[arms.charCodeAt(i) - 39];
  gl.activeTexture(gl.TEXTURE1);
  gl.uniform1i(gl.getUniformLocation(program, 'arms'), 1);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 60, 72, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(pixels.buffer));
  gl.generateMipmap(gl.TEXTURE_2D);
}

export function renderer(canvas, build, opening) {
  const gl = canvas.getContext('webgl2', { antialias: false, powerPreference: 'low-power' });
  if (!gl) return null;
  const program = gl.createProgram();
  const parallel = opening?.length && gl.getExtension('KHR_parallel_shader_compile');
  const meshes = new Map(), edges = wireframe(() => decode(kernel));
  for (const [type, source] of [[gl.VERTEX_SHADER, shape], [gl.FRAGMENT_SHADER, finish]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  // Give the driver the shader work before rasterizing the dial lettering.
  gl.flush();
  dialPrint(gl);
  // Fill the link wait with bounded batches. Never spin waiting for the driver.
  while (parallel && opening.length && !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) {
    if (prepare(opening[0], performance.now() + 2)) opening.shift();
  }
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn(gl.getProgramInfoLog(program));
    for (const shader of gl.getAttachedShaders(program)) console.warn(gl.getShaderInfoLog(shader));
    return null;
  }
  gl.useProgram(program);
  flagPrint(gl, program);
  const location = (name) => gl.getUniformLocation(program, name);
  const normals = location('normals');
  const origin = location('origin'), scale = location('scale'), angle = location('angle');
  const material = location('finish'), swiss = location('swiss'), wave = location('wave'), wire = location('construction');
  const hands = location('hands'), cursor = location('cursor'), time = location('time'), ink = location('ink');
  const twist = location('twist'), lens = location('lens');
  const morph = location('morph'), coverage = location('coverage');
  const wheelRadius = location('wheelRadius');
  const neighbour = location('neighbour'), toLocal = location('toLocal'), dye = location('dye');
  let capital, adjacent;

  function indices(data) {
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data, gl.STATIC_DRAW);
    return buffer;
  }

  function upload(name, { points, faces }) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW);
    const packed = points instanceof Int16Array, stride = points.BYTES_PER_ELEMENT * 6;
    for (let i = 0; i < 2; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 3, packed ? gl.SHORT : gl.FLOAT, packed, stride, i * stride / 2);
    }
    const mesh = { vao, closed: closed.test(name), count: faces?.length ?? points.length / 6, triangles: faces && indices(faces) };
    if (name === 'dot' || /^[HSolau]$/.test(name)) mesh.faces = faces;
    if (name.startsWith('wheel')) mesh.radius = pitch * Number(name.slice(5));
    meshes.set(name, mesh);
    return mesh;
  }

  // A scrub can reach a mesh before its background job finishes. A draw
  // omits the deadline to finish that same job immediately.
  function prepare(name, deadline) {
    const mesh = meshes.get(name);
    if (mesh) return mesh;
    const data = build(name, deadline);
    if (data) return upload(name, data);
  }

  // A row of discs or a fan of rays shares the same depth and blend state.
  let blending = false;
  function shadows(on) {
    if (on === blending) return;
    blending = on;
    if (on) gl.enable(gl.BLEND);
    else gl.disable(gl.BLEND);
    gl.depthMask(!on);
  }

  function solid(name, paint, country, position, size, rotation, construction, opening, opacity) {
    const mesh = prepare(name);
    gl.bindVertexArray(mesh.vao);
    if (mesh.radius) gl.uniform1f(wheelRadius, mesh.radius);
    shadows(paint === finishes.shadow);
    // The near side covers the far side. Only an opening dial shows both.
    if (mesh.closed && !(opening && name === 'dial')) gl.enable(gl.CULL_FACE);
    else gl.disable(gl.CULL_FACE);
    gl.uniform1i(material, paint);
    gl.uniform1i(swiss, country);
    gl.uniform3fv(origin, position);
    gl.uniform3fv(scale, size);
    gl.uniform3fv(angle, rotation);
    gl.uniform1f(wire, construction);
    gl.uniform1f(coverage, opacity);
    const stem = name === 'disc' || name === 'pen' || name === 'l';
    gl.uniform3f(morph, opening, name === 'o' ? construction : 0, stem ? construction : 0);
    if (mesh.triangles) gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
    else gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    return mesh;
  }

  // Draw the polished capital last. Its reflection then follows the current
  // frame even on the first frame of a drag or when scrubbing backwards.
  function end() {
    if (capital) {
      if (adjacent) {
        const { position, size, rotation, strength, paint } = adjacent;
        gl.uniform4f(neighbour, ...position, strength);
        gl.uniformMatrix3fv(toLocal, false, inverse(size, rotation));
        gl.uniform1i(dye, paint);
      } else gl.uniform4f(neighbour, 0, 0, 0, 0);
      solid(...capital);
    }
    capital = adjacent = null;
  }

  gl.enable(gl.DEPTH_TEST);
  gl.polygonOffset(1, 1);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  return {
    upload,
    prepare,
    end,
    triangles: name => meshes.get(name).count / 3,
    lines: name => meshes.get(name).lineCount / 2,
    simd: edges.simd,
    fit(width) {
      if (canvas.width === width) return;
      canvas.width = width;
      canvas.height = Math.max(1, Math.round(width * 1.52 / 3.2));
      gl.viewport(0, 0, width, canvas.height);
    },
    // Returns a check that stays true until the GPU has drawn everything sent so far.
    queued() {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      return () => {
        // A lost context has no fence to wait for.
        if (sync && gl.getSyncParameter(sync, gl.SYNC_STATUS) === gl.UNSIGNALED) return true;
        gl.deleteSync(sync);
      };
    },
    begin(wind, ms, pointer, color, clock, bend = 0, glass) {
      gl.uniform1i(normals, false);
      if (glass) gl.uniform3fv(lens, glass);
      else gl.uniform3f(lens, 0, 0, 0);
      if (clock) gl.uniform3fv(hands, clock);
      gl.disable(gl.SCISSOR_TEST);
      shadows(false);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform1f(wave, wind);
      gl.uniform1f(time, ms);
      gl.uniform1f(twist, bend);
      gl.uniform3fv(ink, color);
      gl.uniform3f(cursor, pointer.x, .61 - pointer.y * 1.52, pointer.active);
    },
    showNormals() {
      end();
      gl.uniform1i(normals, true);
    },
    clip(left, right) {
      end();
      if (left === undefined) return gl.disable(gl.SCISSOR_TEST);
      const x = Math.round(left * canvas.width);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(x, 0, Math.round(right * canvas.width) - x, canvas.height);
    },
    draw(name, paint, country, position, size, rotation, construction = 0, opening = 0, opacity = 1) {
      if (paint === finishes.chrome || paint === finishes.mirror) {
        if (name === 'H' || name === 'S') {
          capital = [name, paint, country, position, size, rotation, construction, opening, opacity];
          return;
        }
        gl.uniform4f(neighbour, 0, 0, 0, 0);
      }
      if (name === 'o' || name === 'bezel' || name === 'dial' || (name === 'a' && position[0] < .25)) {
        adjacent = { position, size, rotation, paint, strength: (1 - construction) * opacity };
      }
      solid(name, paint, country, position, size, rotation, construction, opening, opacity);
    },
    drawEdges(name, position, size, rotation, dark) {
      end();
      // Nudge the solid back a fraction of a pixel so the front edges
      // survive depth testing. Restore the triangle binding on its VAO.
      gl.enable(gl.POLYGON_OFFSET_FILL);
      const mesh = solid(name, -1, dark, position, size, rotation, 0, 0, 1);
      gl.disable(gl.POLYGON_OFFSET_FILL);
      if (!mesh.lines) {
        const lines = edges(mesh.faces);
        mesh.lines = indices(lines);
        mesh.lineCount = lines.length;
        mesh.faces = null;
      } else gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.lines);
      gl.uniform1f(wire, 1);
      gl.drawElements(gl.LINES, mesh.lineCount, gl.UNSIGNED_SHORT, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.triangles);
      return mesh.count / 3;
    },
  };
}
