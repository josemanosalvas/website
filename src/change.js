// One change of greeting: first everything the change fixes, then a frame at a time.
import greetings from './greetings.json';
import * as at from './timeline.js';
import { drop, pop, smooth, span, spring } from './ease.js';
import { headroom, inks, margin, spacing } from './measure.js';
import { poleRise, solve } from './layout.js';
import * as word from './word.js';
import * as stage from './stage.js';
import { animal, flag, model } from './actors.js';

let current = 0, busy = false;
const turns = greetings.map(() => 0);   // a greeting's two sets of steps take turns

const plain = (text) => [...text].map((letter) => [letter, '']);
const glyphs = (cutList) => cutList.map(([, , glyph, classes]) => [glyph, classes]);

// Measures every glyph a change can show, one at a time, so that no change stops to measure as it starts.
async function warm() {
  // This order, and that stage.js runs it only with WebGL, decide every ink: see inkOf() in measure.js.
  for (const greeting of greetings) {
    const onTheWay = greeting.steps.flatMap((set) => glyphs(at.cuts(greeting, set)));
    for (const glyph of [...onTheWay, ...plain(greeting.word)]) {
      await stage.breath();
      inks([glyph]);
    }
  }
}

const poleAt = (t) => (t < at.end ? spring(span(t, at.poleUp)) * (1 - drop(span(t, at.poleDown))) : 0);
const haloAt = (t) => (at.during(t, ...at.halo) ? 1 - smooth(span(t, [at.halo[1] - 8, at.halo[1]])) : 0);

// Gives the function that makes the cuts due by frame t and tells the frame each slot was last cut on.
function cutter(cutList, scales, hold) {
  const cutAt = [-99, -99, -99, -99];   // long ago, so a slot that has not been cut is at its full size
  let due = 0;
  return (t) => {
    for (; due < cutList.length && cutList[due][0] <= t; due++) {
      const [frame, slot, glyph, classes] = cutList[due];
      word.cut(slot, glyph, classes, scales[due]);
      hold(due);
      cutAt[slot] = frame;
    }
    return cutAt;
  };
}

// Works out what the change to greeting i fixes, and gives the function that shows frame t.
function prepare(i) {
  const greeting = greetings[i], was = greetings[current], from = spacing(was), to = spacing(greeting);
  const width = Math.max(from.width, to.width);
  word.widen(width);
  const em = word.em(), room = headroom(em), rise = poleRise(room);
  if (stage.live()) stage.fit(width, em);
  const cutList = at.cuts(greeting, greeting.steps[turns[i]++ % 2]);
  const [scales, newInks, lefts, hold, place, squeeze] = solve(cutList, inks([...glyphs(cutList), ...plain(greeting.word + was.word)]), from, to, margin(em));
  const cut = cutter(cutList, scales, hold), props = stage.props[i], glow = word.colour(greeting.glow);
  // In the order they are drawn, which shows where they overlap.
  const actors = stage.live() ? [
    model(props.letter, word.colour(greeting.paint), word.colour('--ink'), to.cells[0]),
    animal(props.poses, greeting.act, newInks[3], lefts[3], lefts[2] + newInks[2][0], room),
    flag(props.banner, greeting.fly, rise),
  ] : [];
  return (t) => {
    const cutAt = cut(t), x = place(t), pole = poleAt(t), on = stage.live();
    word.move(0, x[0], 1);
    word.move(1, x[1], pop(t - cutAt[1], .05) * squeeze());
    word.move(2, x[2]);
    word.move(3, x[3], pop(t - cutAt[3], .1));
    word.glow(haloAt(t), glow);
    word.lift(pole * rise * em);
    // What is on the canvas takes its slot's place, for as long as there is a canvas.
    word.hide(0, on && at.during(t, ...at.model));
    word.hide(3, on && at.during(t, at.animalIn[0], at.land));
    if (on) {
      stage.clear();
      for (const draw of actors) draw(t, x, pole);
    }
  };
}

export const split = () => word.build(greetings[current]);
export const ready = () => stage.ready(warm);

async function play(i) {
  busy = true;
  await ready();
  split();   // main.js skips its own call when the page loads with reduced motion
  const show = prepare(i);
  let first;
  const tick = (now) => {
    const t = at.frame(now - (first ??= now));
    show(t);
    if (t < at.end) requestAnimationFrame(tick);
    else {
      stage.hide();
      current = i;
      busy = false;
    }
  };
  // Asked for in the task that ready() resumes in: a timer before this would start the change a frame late.
  requestAnimationFrame(tick);
}

export const next = () => { if (!busy) play((current + 1) % greetings.length); };
