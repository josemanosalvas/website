// When a change plays: as the page opens, then whenever the word is pointed at or tapped.
import { every, opening, wait } from './timeline.js';
import { next, ready, split } from './change.js';
import { word } from './word.js';

const reduce = matchMedia('(prefers-reduced-motion: reduce)');
let timer = null, toPlay = opening;

function run() {
  timer = null;
  if (!toPlay || reduce.matches || document.hidden) return;
  toPlay--;
  next();
  if (toPlay) timer = setTimeout(run, every);
}

// A tab opened in the background plays the opening when it is first seen.
document.addEventListener('visibilitychange', () => {
  clearTimeout(timer);
  timer = !document.hidden && toPlay ? setTimeout(run, wait) : null;
});

const tap = () => { if (!toPlay && !reduce.matches) next(); };
word.addEventListener('click', tap);
// A touch sends a click too, so only a mouse counts here.
word.addEventListener('pointerenter', ({ pointerType }) => { if (pointerType === 'mouse') tap(); });

// pageReady is made by reveal.js.
if (!reduce.matches) pageReady.then(() => {
  split();   // before the first paint, so nothing moves
  ready().then(() => { if (!document.hidden && toPlay && !timer) timer = setTimeout(run, wait); });
});
