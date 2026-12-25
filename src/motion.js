export const tau = 2 * Math.PI;
export const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(value, high));
export const smooth = t => t * t * (3 - 2 * t);
export const ease = (value, start, end) => smooth(clamp((value - start) / (end - start)));
