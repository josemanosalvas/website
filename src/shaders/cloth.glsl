#version 300 es
// A picture drawn flat or as waving cloth: the animal, and the flag.
precision highp float;

uniform sampler2D T;   // the picture, with its colours already multiplied by its alpha. Never set: texture unit 0.
uniform float
  U,                   // how much of the picture is out from behind the pole, 0 to 1
  A,                   // the height of its wave; 0 draws it flat
  W,                   // where the wave is in its cycle
  E;                   // where the pole is across the rectangle: nothing is drawn left of it
in vec2 v;
out vec4 o;

void main() {
  float x = v.x + 1. - U,
        s = v.x * 7. - W,
        e = pow(max(v.x, 0.), 1.2),                   // the wave grows away from the pole
        y = (v.y - .5) * 1.3 + .5 + A * e * sin(s);   // actors.js draws the rectangle 1.3 pictures tall, as room for the wave
  vec4 c = texture(T, vec2(x, y));
  c.rgb *= 1. + A * 2.4 * e * cos(s);                 // light and shade on the wave's slopes
  // Nothing past the picture's own edges, where its last row of pixels would smear.
  o = c * step(0., y) * step(y, 1.) * step(x, 1.) * step(E, v.x);
}
