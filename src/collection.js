import { clamp } from './motion.js';
import { specimens, splitAt } from './study.js';
import { toothStep } from './watch.js';
import { select as find, onTick, motionPreference } from './page.js';

// The exhibits share the greeting's canvas, input and frame scheduler.
// Only one is open at a time. Returning never consumes a greeting.
export function collection(state, { prepare, schedule, announce, shortcuts, aim, releaseLater }) {
  const main = find('main'), area = find('.stage'), seam = find('.seam');
  const mark = find('.explore'), clock = find('.inspect'), back = find('.switch');
  const views = find('.views'), controls = find('.controls'), letters = find('.letters');
  const movement = find('.movement'), daylight = find('.daylight'), sun = daylight.querySelector('input');
  const split = find('.split'), caption = find('.caption');
  const instrument = find('.instrument'), passes = find('.passes');
  const metrics = find('.metrics'), values = metrics.querySelectorAll('dd');
  const formatCount = new Intl.NumberFormat('en-US').format;
  let keyboard = false, live, shift;
  const ecuador = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Guayaquil', timeStyle: 'short' });
  let elapsed = 0, readings = [], pipeline, recorded = 0;
  let view = null, focus, drag, autoOpen, winding = 0, watchTarget = 1;
  Object.assign(state, { day: .5, andes: 0, split: .48, specimen: 0, study: false, reveal: 0, zoom: 0, mode: 0, engine: false });

  const reduced = () => motionPreference.matches;
  // Keep the outgoing view until its last frame, even after its controls disappear.
  const active = () => view || (state.watch ? 'watch' : state.andes ? 'andes' :
    state.study ? 'study' : state.engine ? 'engine' : null);
  function select(group, index) {
    Array.from(group.children).forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
  }
  function chooseLetter(index) {
    state.specimen = index;
    select(letters, index);
    if (letters.contains(document.activeElement)) announce(specimens[index].join(', '));
    split.setAttribute('aria-label', 'Reveal the mesh of ' + specimens[index][0]);
    schedule();
  }
  specimens.forEach(([glyph, finish], i) => {
    const key = document.createElement('button');
    key.textContent = glyph;
    key.setAttribute('aria-label', glyph + ', ' + finish);
    key.onclick = () => chooseLetter(i);
    letters.append(key);
  });
  function setSplit(value) {
    split.value = Math.round(value * 100);
    state.split = split.valueAsNumber / 100;
    split.setAttribute('aria-valuetext', split.value + '% mesh');
    schedule();
  }
  function setDay(minutes, follow = false) {
    live = follow;
    sun.value = Math.round(minutes);
    const m = sun.valueAsNumber;
    // The landscape starts at dawn. The clock and slider start at midnight.
    state.day = (m + 1080) % 1440 / 720;
    sun.style.setProperty('--sun', m / 14.4 + '%');
    const time = [Math.floor(m / 60), m % 60].map(n => String(n).padStart(2, '0')).join(':');
    sun.setAttribute('aria-valuetext', time);
    caption.textContent = 'Chimborazo · Ecuador · ' + time;
    schedule();
  }
  function localTime() {
    const [h, m] = ecuador.format(Date.now()).split(':').map(Number);
    const minutes = h * 60 + m;
    if (!live || minutes !== sun.valueAsNumber) setDay(minutes, true);
  }
  split.onfocus = split.onblur = schedule;
  split.oninput = () => setSplit(split.valueAsNumber / 100);
  sun.oninput = () => setDay(sun.valueAsNumber);
  function setWatch(position) {
    clearTimeout(autoOpen);
    autoOpen = undefined;
    watchTarget = position;
    select(movement, position - 1);
    caption.textContent = position === 1 ? 'Bern · Swiss railway clock' :
      reduced() ? 'Bern · Four interlocking gears' : 'Drag the gears to wind the watch';
    schedule();
  }
  for (const key of movement.children) key.onclick = () => setWatch(+key.dataset.watch);

  const modeHelp = ['Use the arrow keys to brush the wool.',
    'Colour shows the surface direction. Use the arrow keys to brush.',
    'Use the arrow keys to turn the mesh.'];
  function setMode(index) {
    state.mode = index;
    select(passes, index);
    caption.textContent = ['Drag to comb the wool', 'Colour shows the surface direction', 'Drag to turn the mesh'][index];
    pipeline = null;
    elapsed = 500;
    schedule();
  }
  Array.from(passes.children).forEach((key, i) => {
    key.setAttribute('aria-description', modeHelp[i]);
    key.onclick = () => {
      setMode(i);
      announce(modeHelp[i]);
    };
  });

  function open(next, origin, held) {
    if (view === next) return;
    if (!view && next) focus = origin;
    const before = area.getBoundingClientRect();
    shift?.cancel();
    prepare();
    // A closing view can still be on screen when another tab takes over.
    const previous = active();
    const switching = next && previous && previous !== next;
    if (next && previous !== next) state.held = held;
    if (switching && (next === 'watch' || next === 'andes')) state[next] = 1;
    clearTimeout(autoOpen);
    autoOpen = drag = null;
    if (next && next !== 'watch') state.watch = 0;
    if (next && next !== 'andes') state.andes = 0;
    if (next) {
      const study = next === 'study', engine = next === 'engine';
      if (switching) state.reveal = 1;
      else if (study !== state.study || engine !== state.engine) state.reveal = 0;
      state.engine = engine;
      state.study = study;
      if (study && !view && !state.reveal) state.specimen = state.from ? 4 : 0;
    }
    view = next;
    instrument.hidden = view !== 'engine';
    state.zoom = 0;
    const visible = Boolean(next);
    for (const el of [views, controls, find('.back')]) el.hidden = !visible;
    main.classList.toggle('exploring', visible);
    keyboard = false;
    area.classList.remove('slicing', 'aiming');
    area.style.removeProperty('--zoom');
    back.classList.toggle('watching', visible);
    find('.say').hidden = visible;
    mark.setAttribute('aria-expanded', String(visible));
    clock.setAttribute('aria-pressed', String(view === 'watch'));
    for (const key of views.children) key.setAttribute('aria-pressed', String(key.dataset.view === view));
    letters.hidden = split.hidden = view !== 'study';
    daylight.hidden = view !== 'andes';
    movement.hidden = view !== 'watch';
    if (visible || !state.study) seam.hidden = true;
    if (view === 'engine') {
      // Reserve the space while the canvas still shows the previous view.
      metrics.style.visibility = 'hidden';
      setMode(0);
    } else if (view === 'study') {
      chooseLetter(state.specimen);
      setSplit(state.split);
      caption.textContent = 'Drag across the letter';
    } else if (view === 'andes') {
      live = false;
      localTime();
    } else if (view === 'watch') {
      setWatch(reduced() ? 2 : 1);
      if (!reduced()) autoOpen = null;
    }
    // Let the canvas keep its place when the controls change the grid.
    if (!reduced()) {
      const after = area.getBoundingClientRect();
      const dy = before.top - after.top + (before.height - after.height) / 2;
      const dx = before.left - after.left + (before.width - after.width) / 2;
      if (dx || dy || before.width !== after.width) shift = area.animate?.([
        { transform: `translate(${dx}px,${dy}px) scale(${before.width / after.width})` },
        { transform: 'none' },
      ], { duration: 360, easing: 'ease-in-out' });
    }
    shortcuts();
    if (visible) {
      const current = views.querySelector('[aria-pressed=true]');
      if (origin && origin !== area) current.focus({ preventScroll: true });
      announce(state.engine ? 'Rendering engine. ' + modeHelp[0] :
        view === 'andes' ? 'Ecuador. Change the time at Chimborazo.' :
        state.study ? 'Up and down choose a letter. Left and right reveal its mesh.' : 'Bern watch. Left assembles, right opens. Up and down wind the gears.');
    } else {
      if (focus && focus !== area) focus.focus({ preventScroll: true });
      else if (controls.contains(document.activeElement) || views.contains(document.activeElement)) back.focus({ preventScroll: true });
      announce('Back to greeting');
    }
    schedule();
  }
  for (const key of views.children) key.onclick = () => open(key.dataset.view);
  mark.onclick = () => open(view ? null : 'study', mark);
  clock.onclick = () => open(view === 'watch' ? null : 'watch', clock);
  document.addEventListener('keydown', e => {
    if (!view || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Escape') { open(null); return; }
    if (e.target === split || !main.contains(e.target)) return;
    const horizontal = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    const vertical = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0;
    if (!horizontal && !vertical) return;
    e.preventDefault();
    if (state.engine) {
      if (!keyboard || !aim.active) Object.assign(aim, { x: -.4, y: 0, active: 1 });
      keyboard = true;
      aim.x = clamp(aim.x + horizontal * .08, -.6, .6);
      aim.y = clamp(aim.y - vertical * .055, -.4, .4);
      releaseLater();
      schedule();
    } else if (view === 'watch') {
      winding += vertical * toothStep;
      setWatch(horizontal < 0 ? 1 : 2);
      announce(vertical ? (vertical > 0 ? 'Forward' : 'Back') + ' one tooth' :
        horizontal < 0 ? 'Railway clock' : 'Watch movement');
    } else if (state.study) {
      if (vertical) {
        chooseLetter((state.specimen + specimens.length + vertical) % specimens.length);
        letters.children[state.specimen].focus({ preventScroll: true });
      }
      else {
        setSplit(state.split + horizontal * .05);
        announce(split.getAttribute('aria-valuetext'));
      }
    } else {
      setDay(sun.valueAsNumber + (horizontal || vertical) * 15);
      if (e.target !== sun) announce(sun.getAttribute('aria-valuetext'));
    }
  });

  motionPreference.addEventListener('change', () => shift?.cancel());
  onTick(() => {
    if (view === 'andes' && live) localTime();
    if (view !== 'watch' || reduced()) return;
    if (state.watch > 1 && !drag) winding -= toothStep;
    schedule();
  });
  function approach(value, target, distance) {
    const delta = target - value;
    return reduced() || Math.abs(delta) <= distance ? target : value + Math.sign(delta) * distance;
  }
  function step(dt, following) {
    if (state.engine || state.study) {
      state.reveal = approach(state.reveal, view ? 1 : 0, dt / (view ? 580 : 360));
      if (!state.reveal) {
        state.study = state.engine = false;
        seam.hidden = true;
        area.classList.remove('slicing');
        shortcuts();
        return false;
      }
      if (state.reveal < 1) return true;
      state.held = null;
    }
    if (state.engine) {
      // Let the fibre springs settle after the last movement of the brush.
      elapsed = following ? 0 : elapsed + dt;
      const moving = pipeline === 'WebGPU' && !reduced() && elapsed < 500;
      state.seconds = moving ? dt / 1000 : 0;
      return moving;
    }
    if (state.study) {
      const target = drag || document.activeElement === split ? 1 : 0;
      state.zoom = approach(state.zoom, target, dt / 180);
      return state.zoom !== target;
    }
    const key = view || (state.andes ? 'andes' : 'watch');
    const target = !view ? 0 : key === 'watch' ? watchTarget : 1;
    if (!drag || key !== 'watch' || reduced()) state[key] = approach(state[key], target, dt / (target ? 580 : 360));
    if (!active()) shortcuts();
    if (key === 'andes') {
      if (state.andes === 1) state.held = null;
      return state.andes !== target;
    }
    if (state.watch === 1 && autoOpen === null && target === 1 && !drag && !reduced()) {
      autoOpen = setTimeout(() => {
        if (!reduced()) setWatch(2);
      }, 720);
    }
    const diff = winding - state.winding;
    if (reduced() || Math.abs(diff) < .001) state.winding = winding;
    else state.winding += diff * (1 - Math.exp(-dt / (drag?.wind ? 32 : 46)));
    return (!drag && state.watch !== target) || state.winding !== winding;
  }
  function slide(x) {
    if (state.study) setSplit(.5 + (x - .5) / (splitAt(1) - splitAt(0)));
    if (view === 'andes') setDay(1440 * (x - .12) / .76);
  }
  function down(e) {
    if (!view || drag || view === 'watch' && state.watch < 1) return;
    area.setPointerCapture(e.pointerId);
    const box = area.getBoundingClientRect(), x = (e.clientX - box.left) / box.width;
    drag = { id: e.pointerId, start: e.clientX, watch: state.watch, winding,
      wind: state.watch > 1.9 && Math.abs(x - .5) < .16, side: state.watch === 1 ? 0 : x < .5 ? -1 : 1 };
    if (view === 'watch') {
      clearTimeout(autoOpen);
      autoOpen = undefined;
    }
    slide(x);
  }
  function move(e, box) {
    if (drag?.id !== e.pointerId) return;
    slide((e.clientX - box.left) / box.width);
    if (view !== 'watch') return;
    const dx = e.clientX - drag.start;
    if (Math.abs(dx) > 5) drag.moved = true;
    if (drag.wind) winding = drag.winding + dx / box.width * 8;
    else if (!reduced()) state.watch = clamp(drag.watch + (drag.side ? drag.side * dx : Math.abs(dx)) / (.38 * box.width), 1, 2);
    schedule();
  }
  function up(e, cancel = false) {
    if (drag?.id !== e.pointerId) return;
    if (view === 'watch') {
      if (drag.wind && drag.moved && !cancel && !reduced()) winding += clamp(winding - state.winding, -.65, .65);
      setWatch(cancel ? watchTarget : drag.moved ? Math.round(state.watch) : watchTarget === 2 ? 1 : 2);
    }
    drag = null;
  }
  function display(pose, cost, settled) {
    if (view === 'engine' && pose.stats) {
      // Use the position of the delivered frame. The next key may
      // already be in the queue when this image arrives.
      if (keyboard) {
        const { x, y } = state.pointer;
        area.classList.toggle('aiming', !!aim.active);
        area.style.setProperty('--brush-x', (x / 3.2 + .5) * 100 + '%');
        area.style.setProperty('--brush-y', (y + .5) * 100 + '%');
        if (!aim.active) keyboard = false;
      }
      const { strands, triangles, backend, edges } = pose.stats;
      if (backend !== pipeline) {
        values[0].previousElementSibling.textContent = edges ? 'Edges' : 'Fibres';
        values[2].previousElementSibling.textContent = edges ? 'Mesh builder' : 'Renderer';
        values[0].textContent = formatCount(edges ?? strands);
        values[1].textContent = formatCount(triangles);
        values[2].textContent = pipeline = backend;
        readings = [];
        recorded = 0;
        values[3].textContent = '—';
        metrics.style.visibility = '';
        // Measure a steady frame after the first upload. On-page WebGL has no delivery.
        if (cost != null) schedule();
        return;
      }
      if (cost == null) return;
      readings.push(cost);
      if (readings.length > 12) readings.shift();
      const now = performance.now();
      if (!recorded || now - recorded > 150 || settled) {
        const average = readings.reduce((sum, n) => sum + n, 0) / readings.length;
        values[3].textContent = average.toFixed(1) + ' ms';
        recorded = now;
      }
    }
    if (!state.study) return;
    seam.hidden = !pose.glyph;
    area.classList.toggle('slicing', !seam.hidden);
    if (seam.hidden) return;
    area.style.setProperty('--seam', pose.at * 100 + '%');
    area.style.setProperty('--lens-y', pose.y * 100 + '%');
    area.style.setProperty('--zoom', pose.zoom);
    const text = pose.finish + ' · ' + formatCount(pose.triangles) + ' triangles';
    if (caption.textContent !== text) caption.textContent = text;
  }
  return { active, step, down, move, up, display,
    point() {
      if (!keyboard) return;
      keyboard = false;
      area.classList.remove('aiming');
    },
    enter: held => open(held.from ? 'engine' : 'andes', area, held),
    close: () => open(null),
    enable(enabled) {
      mark.hidden = clock.hidden = !enabled;
      if (!enabled) {
        open(null);
        state.watch = state.andes = 0;
        state.study = state.engine = false;
        seam.hidden = true;
      }
    },
  };
}
