// Count the time between asking for a frame and receiving it. Ignore the
// first upload, suspended tabs and isolated stalls. Only resize between
// gestures or sequences so a cut can never change the pixel grid mid-stroke.
export function quality() {
  let level = 0, slow = 0, fast = 0, count = 0, samples = 0;
  let interval = 1000 / 60, quickFrames = 0;
  let late = 0, prompt = 0, before, calm = 0, patience = .5;
  return {
    // dt is null on the first frame of a gesture.
    sample(cost, dt) {
      // Some phones hold 30 Hz to save power, which is not a slow GPU. A faster screen
      // shows up in the second frame, before the GPU has a queue, or in later ones.
      if (before === null && dt && dt < 20) prompt = Infinity;
      if (dt > 12 && dt < 20) prompt++;
      before = dt;
      // A single catch-up frame on a 60 Hz display can arrive in 8 ms.
      quickFrames = dt >= 5 && dt < 12 ? quickFrames + 1 : 0;
      if (quickFrames >= 4) interval = 1000 / 120;
      if (cost <= 0 || cost > 250 || !samples++) return;
      count++;
      if (cost > interval * .88) slow++;
      if (cost < interval * .48) fast++;
      // The reply leaves out the GPU. When that falls behind, frames start further
      // apart. Measure against 60 Hz, as a wrong guess of 120 Hz would make all late.
      if (dt > 25 && cost <= interval * .88) late++;
    },
    settle() {
      // Forgive three stalls. A very slow machine may only manage a few frames a take.
      const behind = late > 3 && prompt * 4 > late;
      if (count < 12 && !behind) return;
      if (slow + (behind && late) > count * .15) {
        // Smooth frames cannot tell how much more the GPU could take, so going back
        // up is a trial. Each step down doubles the smooth takes to wait for it.
        if (level < 3) {
          level++;
          patience *= 2;
        }
        calm = 0;
      } else if (fast - late <= count * .94) calm = 0;
      else if (++calm >= patience) level = Math.max(level - 1, 0);
      count = slow = fast = late = prompt = 0;
    },
    pixels(width, dpr) {
      const native = Math.min(2304, width * Math.max(2, dpr));
      return Math.max(1, Math.round(Math.max(width, native * [1, .82, .67, .5][level])));
    },
  };
}
