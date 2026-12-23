// One change, in frames of 1.25 sixtieths of a second, counted from its first frame.
const sixtiethsPerFrame = 1.25;

// A pair is the frame something starts on and the frame it is over on; hops is two starts.
// greetings.json's `act` counts in these frames: its 6 and 53 are animalIn[0] and fling[0].
// The starts come fast and then slower, like the title of Apple's Mac mini page.
export const stepAside = [2, 7];
export const animalIn = [6, 14];
export const model = [8, 58];
export const stepBack = [model[0], 22];
export const lacquer = 16;
export const halo = [18, 78];
export const hops = [21, 36];
export const unbuild = [44, model[1]];
export const poleUp = [52, 62];
export const fling = [poleUp[0] + 1, 67];
export const land = 64;
export const flagOut = [land, 85];
export const flagIn = [107, 112];
export const poleDown = [110, 122];
export const end = poleDown[1] + 4;

// [frame, slot, glyph, classes], sorted by frame; `set` is one of the greeting's two `steps`.
export const cuts = ({ word, tail, slant }, set) => [
  [0, 1, ...set[0]],
  [0, 3, ...tail],
  [stepAside[0], 0, slant, 'i'],
  [4, 1, ...set[1]],
  [8, 1, ...set[2]],
  [model[0], 0, word[0], ''],   // empty classes mark a letter of the new word: layout.js places every other glyph by its ink
  [halo[0], 1, word[1], ''],
  [land, 3, word[3], ''],
];

export const during = (t, start, over) => t >= start && t < over;

// + .25: a quarter of a frame early, so a display at any rate shows each whole frame.
export const frame = (ms) => ms * .06 / sixtiethsPerFrame + .25;

// The opening, in milliseconds: its changes, the wait before the first, and from one's start to the next's.
export const opening = 2, wait = 700, every = 4000;
