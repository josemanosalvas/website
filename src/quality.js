// Count the time between asking for a frame and receiving it. Ignore the
// first upload, suspended tabs and isolated stalls. Only resize between
// gestures or sequences so a cut can never change the pixel grid mid-stroke.
export function quality() {
  let level = 0, slow = 0, fast = 0, count = 0, samples = 0;
  let interval = 1000 / 60, candidate, streak = 0;
  return {
    sample(cost, dt) {
      if (cost <= 0 || cost > 250 || !samples++) return;
      // Four consistent ticks reject catch-up frames. A late reply can skip a
      // refresh, so only infer a slower display when the worker has headroom.
      const hz = dt < 7.6 ? 144 : dt < 9.7 ? 120 : dt < 13.8 ? 90 : 60;
      if (dt < 5 || dt > 19 || (dt > interval * 1.15 && cost > interval * .8)) streak = 0;
      else {
        streak = candidate === hz ? streak + 1 : 1;
        candidate = hz;
        if (streak === 4) interval = 1000 / hz;
      }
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
