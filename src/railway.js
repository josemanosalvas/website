import { clamp, tau } from './motion.js';

// Mondaine stop2go. The red hand travels for 58 seconds, waits at twelve,
// then sets off again when the minute hand advances. One turn is 2π.
export function railway([hour, minute, second]) {
  return [(hour + minute / 60) * tau / 12, minute / 60 * tau, clamp(second / 58) * tau];
}
