// Count the time between asking for a frame and receiving it. Ignore the
// first upload, suspended tabs and isolated stalls. Only resize between
// gestures or sequences so a cut can never change the pixel grid mid-stroke.
export function quality() {
  let level = 0, slow = 0, fast = 0, count = 0, samples = 0;
  let interval = 1000 / 60, quickFrames = 0;
  return {
    sample(cost, dt) {
      // A single catch-up frame on a 60 Hz display can arrive in 8 ms.
      quickFrames = dt >= 5 && dt < 12 ? quickFrames + 1 : 0;
      if (quickFrames >= 4) interval = 1000 / 120;
      if (cost <= 0 || cost > 250 || !samples++) return;
      count++;
      if (cost > interval * .88) slow++;
      if (cost < interval * .48) fast++;
    },
    settle() {
      if (count < 12) return;
      if (slow > count * .15) level = Math.min(level + 1, 3);
      else if (fast > count * .94) level = Math.max(level - 1, 0);
      count = slow = fast = 0;
    },
    pixels(width, dpr) {
      const native = Math.min(2304, width * Math.max(2, dpr));
      return Math.max(1, Math.round(Math.max(width, native * [1, .82, .67, .5][level])));
    },
  };
}
