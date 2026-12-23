// The animal and the flag as pictures, each with a clear margin and a note of where its ink is.
import shepherd from './shepherd.avif';
import { sheet } from './measure.js';

const margin = 12;   // pixels

function emoji(text) {
  const pen = sheet(320, 320);
  // 256px is the largest size Apple draws, so no system enlarges a smaller drawing.
  pen.font = `256px 'Apple Color Emoji','Segoe UI Emoji','Noto Color Emoji',sans-serif`;
  pen.textAlign = 'center';
  pen.fillText(text, 160, 250);
  return pen;
}

// Where a sheet has ink, as [x, y, width, height], and how far from grey its strongest colour is.
function inked(pen) {
  const { width, height } = pen.canvas, { data } = pen.getImageData(0, 0, width, height);
  let minX = width, maxX = 0, minY = height, maxY = 0, colour = 0;
  for (let i = 0; i < width * height; i++) {
    if (data[i * 4 + 3] < 16) continue;
    const x = i % width, y = i / width | 0;
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    colour = Math.max(colour, Math.abs(data[i * 4] - data[i * 4 + 2]));
  }
  return [minX, minY, maxX - minX + 1, maxY - minY + 1, colour];
}

// `inkBox` is [x, y, width, height] in the w by h that `paint` draws; `edges` is its ink's four edges as fractions of the whole picture.
function picture(w, h, [x, y, inkWidth, inkHeight], paint) {
  const canvas = document.createElement('canvas'), pen = canvas.getContext('2d');
  canvas.width = w + 2 * margin; canvas.height = h + 2 * margin;
  paint(pen);
  const edges = [margin + x, margin + y, margin + x + inkWidth, margin + y + inkHeight];
  return { canvas, aspect: canvas.width / canvas.height, edges: edges.map((edge, k) => edge / (k % 2 ? canvas.height : canvas.width)) };
}

const copy = (pen, x, y, w, h) => (to) => { to.drawImage(pen.canvas, x, y, w, h, margin, margin, w, h); };

// Cropped to its ink, an emoji is the same size and in the same place whichever system drew it.
const cropped = (pen, [x, y, w, h]) => picture(w, h, [0, 0, w, h], copy(pen, x, y, w, h));

// One cell of the strip, kept whole so that the animal does not jump from one pose to the next.
function pose(strip, k, count) {
  const width = strip.width / count, { height } = strip, cell = sheet(width, height);
  cell.drawImage(strip, k * width, 0, width, height, 0, 0, width, height);
  // A second copy, as the old page made: nothing here can test that the picture is the same without it.
  const read = sheet(cell.canvas.width, height);
  read.drawImage(cell.canvas, 0, 0);
  return picture(read.canvas.width, height, inked(read), copy(read, 0, 0, read.canvas.width, height));
}

const decoded = (source) => {
  const image = new Image();
  image.src = source;
  return image.decode().then(() => image, () => null);
};

// A greeting with `poses` is drawn from the strip in shepherd.avif, and from its `mark` only if the strip cannot be decoded.
export async function poses({ mark, poses: count }) {
  const strip = count && await decoded(shepherd);
  if (strip) return Array.from({ length: count }, (_, k) => pose(strip, k, count));
  const pen = emoji(mark);
  return [cropped(pen, inked(pen))];
}

// Windows draws a flag as two letters, which have no colour. There the flag is made of the greeting's `rects`, 50 px to the unit.
export function banner({ flag, rects }) {
  const pen = emoji(flag), box = inked(pen), [[, , w, h]] = rects;
  if (box[4] >= 32) return cropped(pen, box);
  return picture(50 * w, 50 * h, [0, 0, 50 * w, 50 * h], (to) => {
    for (const [x, y, wide, tall, fill] of rects) {
      to.fillStyle = fill;
      to.fillRect(margin + x * 50, margin + y * 50, wide * 50, tall * 50);
    }
  });
}
