// Where letters sit, measured in the page; every length is in em of the word's size.
export const heading = document.querySelector('h1');

export const fontSize = (element) => parseFloat(getComputedStyle(element).fontSize);

// Sets glyphs as the word sets them, out of sight, and gives what `read` makes of them and their em in pixels.
function probe(html, read) {
  const hidden = document.createElement('span');
  hidden.className = 'word';
  hidden.style.cssText = 'position:absolute;visibility:hidden';
  hidden.innerHTML = html;
  heading.append(hidden);
  const found = read(hidden, fontSize(hidden));
  hidden.remove();
  return found;
}

// A word at rest: the centre of each letter, the width of each letter's cell, and the word's width.
export function spacing({ word, nudge }) {
  const html = [...word].map((letter) => `<span>${letter}</span>`).join('');
  return probe(html, (hidden, em) => {
    const box = hidden.getBoundingClientRect(), cells = [...hidden.children].map((cell) => cell.getBoundingClientRect());
    return {
      x: cells.map((cell, n) => (cell.left + cell.width / 2 - box.left) / em + nudge[n]),
      cells: cells.map((cell) => cell.width / em),
      width: box.width / em + Math.max(...nudge),
    };
  });
}

// A canvas to draw on and read back, as its 2D context.
export function sheet(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  return canvas.getContext('2d', { willReadFrequently: true });
}

const pen = sheet(400, 260), known = new Map();

// One glyph's ink, drawn because a font's own bounds are looser: [width, how far to move the glyph to centre its ink, where the ink starts, height].
function inkOf(glyph, style, em) {
  const k = 160 / parseFloat(style.fontSize);
  pen.clearRect(0, 0, 400, 260);
  pen.font = `${style.fontStyle} ${style.fontWeight} 160px ${style.fontFamily}`;
  pen.fillText(glyph, 100, 200);
  // A canvas ignores a width of 0 and keeps the one before: 1 px until the + is measured, the +'s .047em after it, so an ink depends on what was measured before it.
  pen.lineWidth = (parseFloat(style.webkitTextStrokeWidth) || 0) * k;
  pen.strokeText(glyph, 100, 200);
  const { data } = pen.getImageData(0, 0, 400, 260);
  let first = 400, last = 100, high = 200;
  for (let p = 3; p < data.length; p += 4) {
    if (data[p] < 96) continue;
    const x = (p >> 2) % 400;
    if (x < first) first = x;
    if (x >= last) last = x + 1;
    high = Math.min(high, (p >> 2) / 400 | 0);
  }
  const left = (100 - first) / k, right = (last - 100) / k;
  const box = pen.measureText(glyph).width / k + (parseFloat(style.letterSpacing) || 0);   // the box the slot centres
  return [(left + right) / em, (box / 2 - (right - left) / 2) / em, -left / em, (200 - high) / k / em];
}

// The ink of each [glyph, classes] in a list. A list with a glyph not yet known is measured whole.
export function inks(list) {
  const kept = list.map((glyph) => known.get(glyph.join('')));
  if (kept.every(Boolean)) return kept;
  const html = list.map(([glyph, classes]) => `<span class="${classes}">${glyph}</span>`).join('');
  return probe(html, (hidden, em) => [...hidden.children].map((set, n) => {
    const ink = inkOf(list[n][0], getComputedStyle(set), em);
    known.set(list[n].join(''), ink);
    return ink;
  }));
}

// The room above the word's baseline, up to the padding of the page's top half.
export const headroom = (em) => (heading.getBoundingClientRect().top - parseFloat(getComputedStyle(heading.parentNode).paddingTop)) / em + .8;

// From the heading's left edge to a line 16 px inside the window's.
export const margin = (em) => (heading.getBoundingClientRect().left - 16) / em;
