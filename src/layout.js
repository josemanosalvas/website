// Where each of the four slots is on each frame of one change, in em. Numbers only: nothing here reads the page.
// An ink is what measure.js gives for a glyph: [width, shift, start, height].
import * as at from './timeline.js';
import { between, out, smooth, span } from './ease.js';

export const stemTop = .724;   // the top of Archivo's l above the baseline

// How far the pole rises: .42, or less where there is little room above the word. 1.135 is the highest value of spring().
export const poleRise = (room) => Math.min(.42, (room - stemTop) / 1.135);

// A glyph on the way fills the letter it stands in for, but is never set larger than its face's own size.
const fits = (cutList, inks, newInks) => cutList.map(([, slot, , classes], k) => (
  classes ? between(.9, newInks[slot][0] / inks[k][0], 1) : 1
));

// What each cut leaves in its slot: [ink width, shift, x]. A glyph on the way has no x: it is placed by its ink.
const holds = (cutList, inks, scales, newInks, to) => cutList.map(([, slot, , classes], k) => (
  classes ? [inks[k][0] * scales[k], inks[k][1] * scales[k], null] : [newInks[slot][0], 0, to.x[slot]]
));

// `inks`: each cut's glyph's, then the new word's four, then the old word's. `from` and `to`: the words' spacing. `margin`: how far left the first letter may step.
export function solve(cutList, inks, from, to, margin) {
  const newInks = inks.slice(-8, -4), oldInks = inks.slice(-4), scales = fits(cutList, inks, newInks);
  const lefts = newInks.map((ink, n) => to.x[n] - to.cells[n] / 2 + ink[2]);   // where each new letter's ink starts
  const gap = [lefts[1] - lefts[0] - newInks[0][0], lefts[2] - lefts[1] - newInks[1][0]];
  const coming = holds(cutList, inks, scales, newInks, to), held = from.x.map((x, n) => [oldInks[n][0], 0, x]);
  const stride = between(0, margin + lefts[0], .1), eased = from.x.slice();
  let firstStart = from.x[0] - from.cells[0] / 2 + oldInks[0][2], step = 0, then = null;

  const firstEnd = () => firstStart + held[0][0];
  const where = (n) => {
    const [width, , x] = held[n];
    if (n === 0) return (x !== null ? x : lefts[0] + width / 2) - step;
    if (n === 2) return to.x[2];
    if (n === 1 && x === null) {
      const edge = firstEnd() - step, room = lefts[2] - edge - width;
      return edge + room * gap[0] / (gap[0] + gap[1]) + width / 2;
    }
    return x !== null ? x : lefts[n] + width / 2;
  };
  const hold = (k) => {
    const [, slot] = cutList[k];
    held[slot] = coming[k];
    if (!slot) firstStart = lefts[0];
  };
  // The four slots on frame t. Once a frame only: a slot glides to its place from where this last put it.
  const place = (t) => {
    step = stride * out(span(t, at.stepAside)) * (1 - smooth(span(t, at.stepBack)));
    const ease = then === null ? 1 : 1 - Math.exp((then - t) / 3);
    then = t;
    return held.map(([, shift], n) => {
      const x = where(n);
      if (n === 2) return x;
      // The first slot does not glide, nor the second while the first is aside.
      eased[n] = n && !(n === 1 && step) ? eased[n] + (x - eased[n]) * ease : x;
      return (t < at.end ? eased[n] : to.x[n]) + shift;
    });
  };
  // How much a glyph on the way shrinks in the second slot, where there is no room for it and the word's own gaps.
  const squeeze = () => {
    const [width, , x] = held[1];
    return x !== null ? 1 : between(.8, (lefts[2] - firstEnd() + step - gap[0] - gap[1]) / width, 1);
  };
  return [scales, newInks, lefts, hold, place, squeeze];
}
