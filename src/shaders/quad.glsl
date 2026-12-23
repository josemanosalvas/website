#version 300 es
// Places one rectangle on the canvas. Both programs share it.

uniform vec4 Q;    // the rectangle: left, top, width, height, in canvas pixels from the top left
uniform vec2 S;    // the canvas's size in pixels
uniform float R;   // how far the rectangle is turned about its centre, in radians; never set for the letter, so 0
in vec2 p;         // a corner of the unit square; stage.js binds it to location 0
out vec2 v;        // the same corner, which is also the place in the texture

void main() {
  v = p;
  vec2 d = mat2(cos(R), sin(R), -sin(R), cos(R)) * ((p - .5) * Q.zw),
       c = (Q.xy + Q.zw * .5 + d) / S * 2. - 1.;
  gl_Position = vec4(c.x, -c.y, 0, 1);   // pixels count down the canvas, clip space counts up
}
