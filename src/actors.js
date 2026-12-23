// What is drawn on the canvas. Each takes what one change fixes and gives the function that draws frame t.
import * as at from './timeline.js';
import { between, bump, mix, out, smooth, span, spring } from './ease.js';
import { stemTop } from './layout.js';
import { base, drawLetter, drawPicture, px, ratio, side } from './stage.js';

// cloth.glsl draws a picture in the middle of a rectangle 1.3 times as tall, which leaves .15 above it.
const clothHeight = 1.3, clothAbove = .15;

// `cell` is the width of the first letter's cell, in em.
export function model(letter, hue, inkColour, cell) {
  const shades = [...hue.map((shade) => shade * .7), ...hue, ...hue.map((shade) => mix(shade, 1, .5))];
  // inflate.js draws the letter 256 / 1.25 px tall at (51, 205) in a field 256 across: .1992 and .8008 are 51 / 256 and 205 / 256.
  const size = 1.25 * px, mid = .1992 * 1.25 + cell / 2;
  return (t, x) => {
    if (!at.during(t, ...at.model)) return;
    const swell = mix(.5, 1, spring(span(t, [at.model[0], at.model[0] + 12]))) * (1 + .1 * bump(t - at.lacquer, 6));
    // 1.32 is 1 + b in liquid.glsl + the .02 it starts before, so the wireframe is gone when the model stops.
    const turn = smooth(span(t, at.model)), front = mix(-.02, 1.32, smooth(span(t, at.unbuild)));
    drawLetter(letter, (x[0] + side) * px - size * mid / 1.25, base - size * .8008, size, swell,
      mix(.22, -.3, turn), mix(.12, -.06, turn), shades, t >= at.lacquer ? 1 : 0, front, inkColour);
  };
}

// `last` is the last letter's ink and `start` where it starts; `post` is the l's right edge, `room` the height above the baseline.
export function animal(poses, act = [], last, start, post, room) {
  // The box that holds the ink of every pose: the animal is placed by it once, so it does not jump.
  const box = [0, 1, 2, 3].map((edge) => Math[edge < 2 ? 'min' : 'max'](...poses.map((pose) => pose.edges[edge])));
  const aspect = (box[2] - box[0]) / (box[3] - box[1]) * poses[0].aspect;
  const height = Math.min(last[3], last[0] / aspect), foot = start + height * aspect / 2;
  const travel = start - post + height * aspect, toss = between(0, room - height - .06, .5);
  return (t) => {
    if (!at.during(t, at.animalIn[0], at.fling[1])) return;
    let pose = 0;
    for (const [frame, index] of act) if (t >= frame) pose = index;
    const picture = poses[pose] ?? poses[0];
    const flung = span(t, at.fling), back = span(t, at.animalIn) - 1, brake = bump(t - at.animalIn[1] + 2, 6);
    const squash = (1 - .1 * bump(t - at.fling[0] + 6, 6)) * (1 - .06 * brake);
    const scale = (1 + .03 * Math.sin(t * .4)) * (1 - smooth(span(flung, [.55, 1])));
    const tall = height / (box[3] - box[1]) * px * scale * squash, w = tall / squash * picture.aspect * (2 - squash);
    // 2.2 - 1.2 = 1: it starts a whole `travel` away.
    const x = (foot - travel * -(2.2 * back * back * back + 1.2 * back * back) + .45 * flung + .2 * flung * flung + side) * px;
    const y = base - (.07 * bump(t - at.hops[0], 5) + .07 * bump(t - at.hops[1], 5) + toss * out(flung) + .18 * flung * flung) * px;
    const left = x - w * (box[0] + box[2]) / 2;
    // Nothing of it shows left of the post, less one CSS pixel that lies under the l's soft edge.
    const hidden = Math.max(0, ((post + side) * px - ratio - left) / w);
    drawPicture(picture, left, y - tall * (picture.edges[3] + clothAbove), w, tall * clothHeight, 3 * smooth(flung), 1, 0, 0, hidden);
  };
}

// `fly` is the flag's height. Where the pole rises too little there is no flag.
export function flag(banner, fly, rise) {
  const [inset, upper, , lower] = banner.edges, tall = Math.min(fly, rise - .06) * px / (lower - upper), w = tall * banner.aspect;
  return (t, x, pole) => {
    const shown = out(span(t, at.flagOut)) * (1 - smooth(span(t, at.flagIn)));
    if (!(rise > .2 && shown > 0)) return;
    // .1045 is from the centre of the l's slot to the right edge of its ink; animal()'s `post` is that edge as measure.js finds it.
    const hoist = (x[2] + .1045 + side) * px, y = base - (stemTop + rise * pole) * px;
    const wave = .065 + .08 * (1 - span(t, [at.flagOut[0], at.flagOut[1] + 10]));
    drawPicture(banner, hoist - w * inset, y - tall * (upper + clothAbove), w, tall * clothHeight, 0, shown, wave, t * .24, inset);
  };
}
