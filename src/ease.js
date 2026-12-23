// The curves a change is drawn with.
const clamp = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

// How far t is through a pair of frames, from 0 to 1.
export const span = (t, [start, over]) => clamp((t - start) / (over - start));
export const between = (low, x, high) => Math.max(low, Math.min(high, x));
export const mix = (a, b, x) => a + (b - a) * x;
export const smooth = (x) => x * x * (3 - 2 * x);
export const out = (x) => 1 - (1 - x) ** 3;
export const spring = (x) => 1 - Math.exp(-7 * x) * Math.cos(11 * x);   // its highest value is 1.135: layout.js allows for it
// 3.14 here and in bump is not Math.PI: every frame was tuned with it.
export const drop = (x) => (x < .5 ? (x / .5) ** 2 : 1 - .025 * Math.sin((x - .5) / .5 * 3.14));
export const bump = (x, lasting) => (x > 0 && x < lasting ? Math.sin(x * 3.14 / lasting) : 0);
// x is in frames since a cut, and `depth` is how far below full size the glyph starts.
export const pop = (x, depth) => (x > 3 ? 1 : 1 - depth * Math.exp(-x) * Math.cos(x * 1.2));
