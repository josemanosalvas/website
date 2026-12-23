#version 300 es
// The word's first letter as a 3D model: in clay, then in lacquer, then un-built into ink.
precision highp float;

uniform sampler2D T;   // the letter: r its outline, g the model's outline, b how far along its strokes, a the model's height. Never set: texture unit 0.
uniform float
  P,                   // how far the model is blown up: it scales the slope
  M,                   // the material: 0 clay, 1 lacquer
  F,                   // how far along the strokes the model is un-built
  B;                   // how many rings the wireframe has along the strokes
uniform vec2 L;        // a tilt added to the slope, so the lights move across the model
uniform vec3
  I[3],                // the letter's colour: darker, as it is, lighter
  K;                   // the ink the un-built letter is left in
in vec2 v;
out vec4 o;

// A light at d seen in the mirror: 1 where the reflected ray r points at it, falling off faster as s grows.
float l(vec3 r, vec3 d, float s) {
  return pow(max(dot(r, normalize(d)), 0.), s);
}

// A line about a pixel wide wherever x is a whole number.
float grid(float x) {
  float f = abs(fract(x) - .5),
        w = fwidth(x);
  return smoothstep(.5 - w * 1.4, .5 - w * .3, f);
}

// Inside an outline, which the texture stores as .5 at the edge. The edge is a pixel soft.
float cover(float x) {
  float w = fwidth(x) * .5;
  return smoothstep(.5 - w, .5 + w, x);
}

void main() {
  vec4 t = texture(T, v);
  const float e1 = 1. / 256.;   // one texel: inflate.js makes the texture 256 wide
  // The model's slope, from its height a texel to either side.
  vec2 g = clamp(vec2(texture(T, v - vec2(e1, 0)).a - texture(T, v + vec2(e1, 0)).a,
                      texture(T, v - vec2(0, e1)).a - texture(T, v + vec2(0, e1)).a) * .5, -6., 6.);
  vec3 n = normalize(vec3((g + L) * P, 1.)),
       r = reflect(vec3(0, 0, -1), n);
  float y = -r.y,               // how far up the mirrored view looks
        x = (y + .3) / .12;

  // Lacquer mirrors a room in the letter's own colour: darker low down, with a lighter floor and a faint dark band.
  vec3 c = mix(I[0], I[1], smoothstep(-.55, .75, y));
  c = mix(c, I[0] * 1.8, smoothstep(0., .9, -y) * .55);
  c *= 1. - .12 * exp(-x * x);
  c = mix(c, I[2], pow(1. - n.z, 2.6) * .85);   // the lighter shade where the surface turns away
  // Its lights: a sharp one at the upper left with a soft halo, one at the right, one above.
  c += 1.1 * l(r, vec3(-.32, -.42, .85), 110.) + .18 * l(r, vec3(-.32, -.42, .85), 10.) + .45 * l(r, vec3(.75, -.1, .5), 40.) + .5 * l(r, vec3(.1, -.75, .6), 70.);

  // Clay is matte, a pastel of the colour, lit from the upper left.
  float d = max(dot(n, normalize(vec3(-.35, -.55, .76))), 0.);
  vec3 p = mix(I[1], vec3(1), .55),
       m = p * (.64 + .44 * d) + .1 * l(r, vec3(-.32, -.42, .85), 9.);
  c = mix(mix(m, p * .8, pow(1. - n.z, 2.) * .3), min(c, vec3(1)), M);

  // The wireframe: rings along the strokes, and lines every 30 degrees around the tube.
  float s = t.b,
        e = fwidth(s) + .002,
        b = .3,                 // how far behind the front the wireframe lasts
        h = acos(normalize(vec3(g, 1.)).z);
  vec3 f = mix(vec3(.93, .93, .94) * (.8 + .22 * d), vec3(.42, .42, .46), max(grid(s * B), grid(h * 1.9 + .5)) * .9) * mix(.74, 1., smoothstep(0., .7, n.z));
  float on = smoothstep(F - e, F + e, s),                      // the model, ahead of the front
        wire = smoothstep(F - b, F - b * .35, s) * (1. - on),  // the wireframe, just behind it
        at = cover(t.g) * (on + wire),
        ai = cover(t.r) * (1. - on);                           // the ink, behind the front
  c = (on * c + wire * f) / max(on + wire, 1e-4);
  o = vec4(min(c, vec3(1)) * at + K * ai * (1. - at), at + ai * (1. - at));
}
