// The heading's elements: the word as four slots of one glyph each, and the pole. Every change to them is made here.
import { fontSize, heading, spacing } from './measure.js';

export const word = document.querySelector('.word');
let slots = null, mast = null;

export const em = () => fontSize(word);

// One of the page's colours, by its custom property, as [red, green, blue] from 0 to 1.
export const colour = (property) => getComputedStyle(document.documentElement).getPropertyValue(property)
  .match(/\w\w/g).map((pair) => parseInt(pair, 16) / 255);

export const widen = (width) => { word.style.cssText = `width:${width}em;height:1em`; };

// x is in em of the word's size, whatever size the slot's glyph is set at. The l is moved without a scale.
export function move(n, x, scale) {
  slots[n].style.transform = `translateX(calc(var(--hello) * ${x}))${scale ? ` scale(${scale})` : ''}`;
}

// Turns the word's text into slots, once. The l's slot also holds a second l, which is the pole.
export function build(greeting) {
  if (slots) return;
  const { x, width } = spacing(greeting);
  word.textContent = '';
  word.className = 'word live';
  widen(width);
  slots = [...greeting.word].map((letter) => {
    const slot = word.appendChild(document.createElement('span'));
    slot.textContent = letter;
    return slot;
  });
  x.forEach((centre, n) => move(n, centre));
  mast = slots[2].appendChild(document.createElement('span'));
  mast.className = 'mast';
  mast.textContent = greeting.word[2];
}

// `scale` is on top of the size page.css gives the classes i and m, which are the .94 and .9 here.
export function cut(n, glyph, classes, scale) {
  const names = classes.split(' '), size = (names.includes('i') ? .94 : names.includes('m') ? .9 : 1) * scale;
  const slot = slots[n];
  slot.textContent = glyph;
  slot.className = classes;
  slot.style.fontSize = scale !== 1 ? `${size}em` : '';
  // Keeps a glyph of another size on the baseline, .8 down, as page.css does for a scale of 1.
  slot.style.top = scale !== 1 ? `${(.8 * (1 - size)) / size}em` : '';
}

// The second letter's halo, `lit` from 0 to 1. While it is lit the heading is clipped lower than page.css clips it, so the halo fades out whole.
export function glow(lit, shades) {
  const rgb = shades.map((shade) => Math.round(shade * 255));
  slots[1].style.textShadow = lit ? `0 -.015em .03em rgba(${rgb},${.85 * lit}),0 -.03em .09em rgba(${rgb},${.5 * lit})` : '';
  heading.style.clipPath = lit ? 'inset(-1em -1em -.06em -1em)' : '';
}

// Raises the pole by whole device pixels, so its top stays as sharp as the letter's.
export function lift(pixels) {
  const whole = Math.round(pixels * devicePixelRatio) / devicePixelRatio;
  mast.style.transform = `translateY(${-whole}px)`;
  mast.style.visibility = whole > 0 ? 'visible' : '';
}

export const hide = (n, hidden) => { slots[n].style.visibility = hidden ? 'hidden' : ''; };
