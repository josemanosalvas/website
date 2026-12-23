// WebGL: the one canvas, its two programs and their pictures. Where there is none, the letters still change.
import greetings from './greetings.json';
import quadSource from './shaders/quad.glsl';
import liquidSource from './shaders/liquid.glsl';
import clothSource from './shaders/cloth.glsl';
import { N, inflate } from './inflate.js';
import { banner, poses } from './sprite.js';
import { heading } from './measure.js';

export const side = .4, above = .5;   // em of canvas to the left of the word and above its top
export let ratio, px, base;           // set by fit(): device pixels in a CSS pixel and in an em, and the baseline's y on the canvas
export const props = [];              // for each greeting: { letter, poses, banner }

const canvas = document.createElement('canvas');
let gl, liquid, cloth, building = null;

canvas.addEventListener('webglcontextlost', (lost) => { lost.preventDefault(); gl = null; canvas.hidden = true; });
canvas.addEventListener('webglcontextrestored', () => { building = null; });

// Set-up stops for one of these between steps, so a visitor's first taps are not kept waiting.
export const breath = () => new Promise((go) => { setTimeout(go); });

function compile(type, source) {
  const made = gl.createShader(type);
  gl.shaderSource(made, source);
  gl.compileShader(made);
  if (!gl.getShaderParameter(made, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(made));
  return made;
}

// A program, as `made`, with the place of each of its uniforms under the uniform's letter.
function link(fragmentSource) {
  const made = gl.createProgram(), uniforms = { made };
  gl.attachShader(made, compile(gl.VERTEX_SHADER, quadSource));
  gl.attachShader(made, compile(gl.FRAGMENT_SHADER, fragmentSource));
  gl.bindAttribLocation(made, 0, 'p');
  gl.linkProgram(made);
  if (!gl.getProgramParameter(made, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(made));
  for (let i = gl.getProgramParameter(made, gl.ACTIVE_UNIFORMS); i--;) {
    const { name: uniform } = gl.getActiveUniform(made, i);
    uniforms[uniform[0]] = gl.getUniformLocation(made, uniform);   // [0]: WebGL names the array I[0]
  }
  return uniforms;
}

// `upload` fills the texture, and `smaller` is how it is read when it is drawn smaller than it is.
function texture(smaller, upload) {
  const made = gl.createTexture(), set = (setting, value) => gl.texParameteri(gl.TEXTURE_2D, setting, value);
  gl.bindTexture(gl.TEXTURE_2D, made);
  upload();
  set(gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  set(gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  set(gl.TEXTURE_MIN_FILTER, smaller);
  return made;
}

const fieldTexture = (field) => texture(gl.LINEAR, () => {
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, N, N, 0, gl.RGBA, gl.FLOAT, field);
});

// Colours are multiplied by their alpha on the way in, which is what the blend in connect() expects.
const withTexture = ({ canvas: picture, aspect, edges }) => ({
  aspect,
  edges,
  tex: texture(gl.LINEAR_MIPMAP_LINEAR, () => {
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
  }),
});

// The programs, and the unit square both draw: quad.glsl reads its corners at location 0.
function connect() {
  liquid = link(liquidSource);
  cloth = link(clothSource);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
}

async function dress(greeting) {
  await breath();
  const { field, rings } = await inflate(greeting.word[0], breath);
  const tex = fieldTexture(field);
  await breath();
  return { letter: { tex, rings }, poses: (await poses(greeting)).map(withTexture), banner: withTexture(banner(greeting)) };
}

// `warm` is the caller's own slow work.
async function setUp(warm) {
  gl = canvas.getContext('webgl2', { antialias: false, powerPreference: 'low-power' });
  if (!gl) return;
  await breath();
  connect();
  for (const [i, greeting] of greetings.entries()) props[i] = await dress(greeting);
  await warm();
  canvas.hidden = true;
  canvas.setAttribute('aria-hidden', 'true');
  heading.append(canvas);
}

// Made once, and again after a lost context is restored. A failure leaves no context, so plain letters.
export const ready = (warm) => (building ??= setUp(warm).catch((error) => { console.error(error); gl = null; }));

export const live = () => Boolean(gl);

// Sizes the canvas for a word `width` em wide at `em` pixels, and shows it.
export function fit(width, em) {
  ratio = Math.min(devicePixelRatio, 3);
  px = em * ratio;
  base = (above + .8) * px;   // .8 is the ascent tools/build.py gives every font
  const wide = Math.ceil((width + 2 * side) * px), high = Math.ceil(1.34 * px);   // it ends .04 below the baseline
  if (canvas.width !== wide || canvas.height !== high) {
    canvas.width = wide; canvas.height = high;
    gl.viewport(0, 0, wide, high);
  }
  canvas.style.cssText = `left:${-side}em;top:${-above}em;width:${wide / px}em;height:${high / px}em`;
  canvas.hidden = false;
}

export const hide = () => { canvas.hidden = true; };

export function clear() {
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
}

// x and y are the rectangle's top left corner in canvas pixels; `floats` holds each one-number uniform under its letter.
function draw(program, tex, x, y, w, h, floats) {
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.uniform2f(program.S, canvas.width, canvas.height);
  gl.uniform4f(program.Q, x, y, w, h);
  for (const letter in floats) gl.uniform1f(program[letter], floats[letter]);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}

// The uniforms are explained in liquid.glsl.
export function drawLetter({ tex, rings }, x, y, size, swell, tiltX, tiltY, shades, lacquer, front, inkColour) {
  gl.useProgram(liquid.made);
  gl.uniform2f(liquid.L, tiltX, tiltY);
  gl.uniform3fv(liquid.I, shades);
  gl.uniform3fv(liquid.K, inkColour);
  draw(liquid, tex, x, y, size, size, { P: swell, M: lacquer, F: front, B: rings });
}

// The uniforms are explained in cloth.glsl and quad.glsl.
export function drawPicture({ tex }, x, y, w, h, turn, out, wave, phase, clipLeft) {
  gl.useProgram(cloth.made);
  draw(cloth, tex, x, y, w, h, { R: turn, U: out, A: wave, W: phase, E: clipLeft });
}
