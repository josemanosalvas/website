import { clamp, smooth, tau } from './motion.js';
import { railway } from './railway.js';
import { engine } from './engine.js';
import { study } from './study.js';
import { andes } from './andes.js';
import { inspect } from './watch.js';
import { wordPose, centres, playWord, sunrise, ground, letter, travel } from './play.js';
import material from './materials.json' with { type: 'json' };

const arc = t => Math.sin(Math.PI * t);
const spring = t => 1 - Math.cos(10 * t) * Math.exp(-6 * t) * (1 - t);
const rest = [0, 0, 0];
const firstJump = 456, secondJump = 578, flightTime = 386;

// The clock has six beats of its own. The return has room for one wing stroke.
const beat = 120;
const flagHold = 2 * beat;
export const durations = [18 * beat + flagHold, 14 * beat, 15 * beat, 12 * beat];

// A change always plays towards its destination. Dragging backwards retraces the same beats.
export function scene(stage, state) {
  const pose = state.engine ? engine(stage, state) : state.study ? study(stage, state) : state.andes ? andes(stage, state) : greeting(stage, state);
  stage.end?.();
  return pose;
}

function greeting(stage, state) {
  if (state.watch) return inspect(stage, state);
  if (state.play) return playWord(stage, state);
  const { progress, from, take, pointer, wind, ink, clock } = state;
  const swiss = !from;
  const elapsed = durations[take] * (from ? 1 - progress : progress);
  // Both Swiss changes start inside the o. On the second visit the other
  // letters start moving sooner, while the hands are still winding.
  // After the dots land, give the open Swiss cross two beats before the
  // final fade. Wind still follows the gesture, including on rewind.
  const time = take === 0 ? elapsed - 6 * beat - Math.min(flagHold, Math.max(0, elapsed - 1860))
    : take === 2 ? (elapsed - 3 * beat) * 7 / 6 : elapsed;
  const span = (start, end) => clamp((time - start) / (end - start));
  const pose = wordPose(from);
  const { draw } = stage;
  stage.begin(wind, time, pointer, ink, swiss ? hands(clock, elapsed) : null);

  function cut(slot, glyph, style, color, scale = 1) {
    pose.ink[slot] = null;
    pose.cuts.push({ slot, x: centres[slot], glyph, style, color, scale });
  }

  function model(slot, name, paint, y, tilt, scale, yaw = 0, offset = 0, finish = 0, z = 0, response = 1) {
    const x = centres[slot] + offset;
    const active = pointer.active * response * (1 - smooth(clamp(finish * 2)));
    const paintLetter = letter(draw, pose, slot, +swiss, finish);
    paintLetter(name, paint, swiss, [x, y, z], scale,
      [pointer.y * .16 * active, yaw + (x - pointer.x) * .13 * active, tilt], finish);
  }

  function shadow(slot, width, strength, lift, feet, offset = 0) {
    ground(draw, centres[slot] + offset, width, strength, lift, feet, slot === (swiss ? 1 : 3));
  }

  const cue = { time, span, pose, model, shadow, cut, draw };
  if (take === 1) sun(cue);
  else if (take === 2) watch(cue);
  else wool(cue, swiss);
  if (swiss && elapsed > 0 && (take === 0 ? time < 20 : time < 400)) {
    const open = smooth(clamp(elapsed / 210));
    // In the steel sequence the dial and the a meet edge-on. A quarter
    // turn ends at the same angular speed the reverse face starts with.
    const steel = take === 2;
    const t = span(230, 400);
    const close = steel ? t * t * (2 - t) : smooth(span(-100, 20));
    const align = steel ? smooth(t) : 0;
    // Keep both radii still until the SVG has given up the entire outline.
    const lift = arc(travel(open));
    const size = (.390 - .068 * align) / .386 + .028 * lift;
    const paint = letter(draw, pose, 1, 0, 1 - open);
    paint('dial', material.dial, false, [centres[1], .399 + .019 * lift - .015 * align, 0],
      [size, size, size], [0, -.14 * lift - (steel ? Math.PI / 2 : .84) * close, steel ? 0 : -.13 * close], 1 - open,
      1 - smooth(clamp((elapsed - 95) / 94)));
  }
  return pose;
}

function wool({ time, span, pose, model, shadow, cut, draw }, swiss) {
  // Two cuts on the offbeat, then clay, chrome, mesh and ink.
  if (time >= 78 && time < 163) {
    cut(0, 'H', 'i', '', 1.08);
  } else if (time >= 163 && time < 840) {
    const strike = span(163, 405), peel = span(520, 840);
    const size = .79 + .21 * spring(strike);
    const kick = arc(strike);
    model(0, swiss ? 'S' : 'H', material.chrome, .51 + .076 * kick, .043 - .15 * kick,
      [size, size, 1], .96 * (1 - strike) ** 2, 0, peel);
    shadow(0, 1.25, .59 * (1 - peel), .076 * kick, swiss ? 0 : .296 * size);
  } else if (time >= 840) pose.ink[0] = +swiss;

  // The second letter takes three quick typographic steps, then lands in wool.
  if (time >= 20 && time < 225) {
    const index = time < 68 ? 0 : time < 133 ? 1 : 2;
    const colors = swiss ? ['#ef2d22', '#dc1c32', '#f25440'] : ['#145add', '#f5ac00', '#ed3323'];
    cut(1, index, '', colors[index], (swiss ? [1.08, 1, .91] : [1.08, .91, 1])[index]);
  } else if (time >= 225 && time < 1110) {
    const land = span(225, 510);
    const kick = swiss ? arc(span(secondJump, 816)) : arc(span(755, 982));
    const lift = .09 * (1 - land) ** 2 + .055 * kick;
    const scale = .68 + .32 * spring(land);
    const finish = smooth(span(920, 1110));
    const fit = smooth(span(914, 1024));
    const size = swiss ? [(.942 + .048 * fit) * scale, (.958 + .052 * fit) * scale, .96] : [scale, scale, 1];
    const tilt = (swiss ? -.025 : 0) - .44 * (1 - land) + .14 * kick;
    const y = (swiss ? .384 : .399) + lift;
    for (const [name, paint] of [[swiss ? 'a' : 'o', material.felt], [swiss ? 'wool' : 'fibres', material.thread]]) {
      model(1, name, paint, y, tilt, size, -.74 * (1 - land), 0, finish);
    }
    shadow(1, 1.1, .68 * land * (1 - finish), lift);
  } else if (time >= 1110) pose.ink[1] = +swiss;

  // The l stays planted. Its flag opens after the first burst and snaps shut last.
  if (time >= 296 && time < 1410) {
    const rise = spring(span(296, 565));
    const dip = swiss ? .37 * smooth(span(340, 520)) * (1 - smooth(span(868, 999))) : 0;
    const height = 1.121 + .115 * rise * (1 - smooth(span(1200, 1340))) - dip;
    model(2, 'l', material.ribbed, height / 2, 0, [1, height, 1], 0, 0, smooth(span(1250, 1410)));
    const fly = spring(swiss ? span(923, 1095) : span(450, 800)) * (1 - smooth(span(1165, 1320)));
    if (fly > .001) {
      // Unroll the square from behind the stem. Scaling it horizontally
      // would squeeze the white cross during both the opening and return.
      const side = .24, pole = centres[2] + .142;
      const x = swiss ? pole - side * (1 - clamp(fly)) : pole;
      draw('flag', material.cloth, swiss, [x, height - (swiss ? .27 : .325), -.055],
        swiss ? [side, side, 1] : [.435 * fly, .29, 1], rest);
    }
    shadow(2, .83, .58 * (1 - span(1200, 1410)));
  }

  const settle = smooth(span(1180, 1350));
  // The last letter trails the first by a quarter second. The dots land separately.
  if (time >= 46 && time < 202) {
    cut(3, 'code', '', swiss ? '#e92820' : '#095bd7', .88 + .12 * spring(span(46, 192)));
  } else if (time >= 202 && time < 413) {
    cut(3, 'é', 'm', swiss ? '#e92820' : '#085ac7', 1 + .11 * arc(span(202, 345)));
  } else if (time >= 413 && time < 1350) {
    const fall = span(413, 625);
    const bounce = .085 * arc(span(625, 780)) + .025 * arc(span(780, 880));
    const squash = .12 * arc(span(594, 675));
    const lift = .27 * (1 - fall ** 2) + bounce - .13 * squash;
    const scale = .59 + .41 * spring(span(413, 715));
    const size = [(swiss ? 1 : 1.02) * scale + squash, (swiss ? 1 : 1.015) * scale - squash, 1];
    const tilt = (swiss ? -.048 : -.04) + .24 * (1 - fall);
    model(3, swiss ? 'u' : 'a', material.lacquer, (swiss ? .381 : .388) + lift, tilt, size, -.92 * (1 - fall), 0, settle);
    shadow(3, 1.17, .78 * fall * (1 - span(1170, 1350)), lift);
  } else if (time >= 1350) pose.ink[3] = +swiss;

  // From ä to ü. The stem ducks underneath the crossing dots.
  if (swiss && time >= 230 && time < 1350) {
    const dot = settle ? letter(draw, pose, 3, 1, settle) : draw;
    for (const side of [1, -1]) {
      const launch = side === 1 ? firstJump : secondJump;
      const landing = launch + flightTime;
      const flight = span(launch, landing);
      const bounce = arc(span(landing, landing + 124));
      const radius = spring(span(226, 438));
      const x = -.124 + side * .141 + 1.225 * flight;
      const y = .834 + .397 * 4 * flight * (1 - flight) + .072 * bounce + .088 * (1 - span(236, 405));
      const squash = .144 * arc(span(launch - 87, launch)) + .115 * arc(span(landing - 32, landing + 36));
      dot('dot', material.lacquer, true, [x, y - squash * .105, .206], [radius + squash, radius - squash, radius], rest, settle);
    }
  }

  // A glint crosses the chrome. Three points lift off the ring on the way home.
  const glint = span(301, 555);
  if (glint > 0 && glint < 1) pose.sparks.push([-1.28 + .15 * glint, .93 + .026 * glint, .175 * arc(glint), glint, '#fff']);
  if (!swiss) {
    for (let i = 0; i < 3; i++) {
      const t = span(702 + i * 84, 1090 + i * 84);
      if (t > 0 && t < 1) pose.sparks.push([-.18 + .155 * i - .1 * t, .76 + .49 * t, (.16 - .025 * i) * arc(t),
        1.8 * t, ['#ffb600', '#2061f0', '#f2331b'][i]]);
    }
  }
}

// A stack of ink colours fans open from the right. The pen touches down,
// the o blossoms, then the H catches up and straightens out.
function sun({ time, span, pose, model, shadow, cut, draw }) {
  if (time >= 32 && time < 996) {
    const fan = smooth(span(32, 280)) * (1 - smooth(span(548, 840)));
    const turn = span(32, 315);
    for (let i = 2; i >= 0; i--) {
      if (i && !fan) continue;
      const y = .388 + .116 * i * fan + .12 * arc(turn);
      model(3, 'a', [material.red, material.yellow, material.blue][i], y, -.04 + (.17 * i - .12) * fan,
        [1.02 - .14 * fan, 1.015 - .14 * fan, .58], -.94 * (1 - turn), .065 * (i - 1) * fan,
        smooth(span(894, 996)), -.16 * i);
    }
    shadow(3, 1.16, .65 * (1 - span(880, 996)));
  } else if (time >= 996) pose.ink[3] = 0;

  if (time >= 104 && time < 1185) {
    const land = span(104, 388), spin = smooth(span(392, 850));
    const snap = spring(span(865, 1090));
    const tilt = (.239 - .408 * spin) * (1 - snap);
    const lift = .165 * (1 - land ** 2) + .04 * arc(span(388, 535));
    // Turn the clip into the light. Sink it into the barrel before the ink takes over.
    const roll = -1.53 * (1 - smooth(span(110, 515))) + .38 * arc(span(515, 950));
    const y = .5605 * Math.cos(tilt) + lift;
    const fade = smooth(span(1000, 1185));
    const width = .8 + .11 * smooth(span(963, 1100));
    model(2, 'pen', material.pen, y, tilt, [width, 1.121, width], roll, 0, fade);
    const clip = width * (1 - .52 * smooth(span(955, 1030)));
    if (time < 1030) for (const name of ['clip', 'collar']) {
      model(2, name, material.steel, y, tilt, [clip, 1.121, clip], roll, 0, fade);
    }
    shadow(2, .52, .65 * land * (1 - snap), lift, 0, .5605 * Math.sin(tilt));
  }
  if (time >= 180 && time < 312) {
    cut(1, 2, '', '#ff9814', 1.04);
  } else if (time >= 312 && time < 1620) {
    const y = .399 + .087 * arc(span(312, 1480));
    const fade = smooth(span(1480, 1620));
    const unfurl = span(312, 700), close = smooth(span(1270, 1480));
    const bloom = spring(unfurl) * (1 - close);
    const twist = 1.14 * (1 - unfurl) ** 2 - close * .6;
    const radius = 1.035 - .407 * bloom - .035 * close;
    const yaw = Math.PI * (1 - unfurl) ** 3;
    model(1, 'o', material.yellow, y, twist, [radius, radius, .84], yaw, 0, fade);
    sunrise(draw, y, smooth(span(440, 620)) * (1 - smooth(span(1240, 1440))), yaw, fade);
    for (let i = 0; i < 12; i++) {
      const open = spring(span(320 + 11 * i, 605 + 11 * i)) * (1 - smooth(span(1190 + 10 * i, 1370 + 10 * i)));
      if (open <= .001) continue;
      const angle = i * tau / 12 + twist + .26 * unfurl;
      const reach = radius * .214 + .151 * open;
      model(1, 'dot', material.gold, y + reach * Math.cos(angle), angle, [.5 * open, (i % 2 ? .86 : 1.13) * open, .49 * open],
        0, -reach * Math.sin(angle), fade, -.022);
    }
    // One broad stroke above Chimborazo replaces the three glints.
    const rise = smooth(span(594, 865)) * (1 - smooth(span(1110, 1365)));
    if (rise > 0) {
      const wings = smooth(span(664, 947)) * (1 - smooth(span(1050, 1300)));
      const size = .46 + .54 * rise;
      const bank = .095 * Math.sin(2 * Math.PI * span(638, 1320));
      draw('condor', material.condor, false,
        [centres[1], y + .14 + .427 * rise + .024 * arc(span(865, 1110)), -.225],
        [size, size, size], [.12 * (1 - wings), bank * 2, bank], 0, wings);
    }
    shadow(1, 1.05, .64 * (1 - fade), y - .399);
  } else if (time >= 1620) pose.ink[1] = 0;

  if (time >= 302 && time < 390) {
    cut(0, 'H', 'i', '#1856ff', 1.02);
  } else if (time >= 390 && time < 1300) {
    const flip = span(390, 687), ease = smooth(span(1150, 1300));
    const tilt = .043 + .105 * arc(flip);
    model(0, 'H', material.blue, .51 + .125 * arc(flip), tilt, [.88 + .12 * spring(flip), 1, 1],
      Math.PI * (1 - smooth(flip)), 0, ease);
    shadow(0, 1.24, .62 * (1 - ease), .125 * arc(flip),
      .296 * Math.abs(Math.cos(Math.PI * smooth(flip))), .35 * Math.sin(tilt));
  } else if (time >= 1300) pose.ink[0] = 0;
}

// Freeze Bern time at the start so scrubbing retraces the hands exactly.
function hands(clock, elapsed) {
  const wind = (1 - smooth(clamp(elapsed / 375))) ** 2;
  const [h, m, s] = railway(clock);
  return [h - .29 * wind * tau, m - .63 * wind * tau, s - 1.18 * wind * tau];
}

function watch({ time, span, pose, model, shadow }) {
  if (time >= 400 && time < 1520) {
    const turn = span(400, 740);
    const size = .84 + .16 * spring(turn);
    const lift = .12 * arc(turn), close = smooth(span(1180, 1520));
    const face = smooth(turn);
    model(1, 'a', material.steel, .384 + lift, -.025 * face, [.99 * size, 1.01 * size, size - .36 * (1 - face)],
      Math.PI / 2 * (1 - turn) ** 2, 0, close, 0, face);
    shadow(1, 1.14, .66 * face * (1 - close), lift);
  } else if (time >= 1520) pose.ink[1] = 1;

  if (time >= 130 && time < 1140) {
    const unwind = span(130, 603), fade = smooth(span(910, 1140));
    const bounce = arc(unwind);
    model(0, 'S', material.stripes, .51 + .105 * bounce, .043 + .39 * (1 - unwind), [1, 1, 1],
      -.97 * (1 - unwind) ** 2, 0, fade);
    shadow(0, 1.22, .62 * (1 - fade), .105 * bounce);
  } else if (time >= 1140) pose.ink[0] = 1;

  // A column of individual brushed steel discs compresses into the shared stroke.
  if (time >= 236 && time < 1310) {
    const lock = smooth(span(891, 1210)), fade = smooth(span(1130, 1310));
    const pitch = .1121 + .021 * smooth(span(236, 385)) * (1 - lock);
    for (let i = 0; i < 10; i++) {
      const pulse = arc(span(236 + i * 37, 615 + i * 37));
      const y = .05605 + i * pitch - .035 * pulse * Math.min(1, i);
      model(2, 'disc', i === 7 ? material.red : material.steel, y, 0, [1 - .42 * pulse, .105 + .0071 * lock, 1], 0, 0, fade);
    }
    shadow(2, .88, .52 * (1 - fade));
  }
  if (time >= 358 && time < 1650) {
    const flip = span(358, 734), fade = smooth(span(1420, 1650));
    const size = .9 + .1 * spring(flip);
    model(3, 'u', material.pearl, .381 + .136 * arc(flip), -.048 - Math.PI * (1 - smooth(flip)), [size, size, 1],
      -.48 * arc(flip), 0, fade);
    shadow(3, 1.12, .62 * (1 - fade), .136 * arc(flip));
    for (const side of [-1, 1]) {
      const t = span(476 + side * 85, 1040 + side * 85);
      if (!t) continue;
      const angle = (1 - smooth(t)) * Math.PI;
      const x = .026 + side * (.141 + .13 * (1 - t)) * Math.cos(angle);
      const y = .834 + .29 * (1 - t) + .12 * side * Math.sin(angle) + .118 * arc(span(391, 745));
      const r = spring(span(476 + side * 85, 715 + side * 85));
      model(3, 'dot', side < 0 ? material.red : material.steel, y, 0, [r, r, r], 0, x, fade, side * Math.sin(angle) * .19);
    }
  } else if (time >= 1650) pose.ink[3] = 1;
}
