import { clamp } from './motion.js';
import { select, bernTime, onThemeChange, motionPreference } from './page.js';
import greetings from './greetings.json';
import { renderer } from './stage.js';
import { collection } from './collection.js';
import { quality } from './quality.js';
import { durations, scene } from './timeline.js';
import { liftWord, advance, centres } from './play.js';

export function start(source) {
  const area = select('.stage'), canvas = select('canvas'), button = select('.switch');
  const words = area.querySelectorAll('.word');
  const cuts = area.querySelectorAll('.cut'), code = select('.code'), sparks = area.querySelectorAll('.spark');
  const stem = select('.ink rect'), notice = select('.notice');
  function announce(text, lang = 'en') {
    notice.lang = lang;
    notice.textContent = text;
  }
  const budget = quality(), views = {};
  const hint = select('.hint'), invitation = hint.textContent;
  const slots = [0, 1, 3];
  let bitmap, local, releaseSurface;
  const state = { watch: 0, winding: 0, progress: 0, from: 0, take: 0, pointer: { x: 0, y: 0, active: 0 }, wind: 0 };
  const aim = { x: 0, y: 0, active: 0 };
  let width = 0, target = 0, shown = 0, drag;
  const root = document.documentElement;
  let opening = false, returnPending = false, timer, entrance, invited = false, turn;
  let hovering = false, holdTimer;
  let holding = false, keySlot = -1, releaseTimer;
  let watchSeen = false, exhibitTimer, sent;
  let reduced = motionPreference.matches;
  let worker, ready = false, frame, last, pending, dirty = false;

  const exhibits = collection(state, { schedule, announce, prepare, shortcuts, aim, releaseLater });
  function prepare() {
    views[exhibits.active()]?.settle();
    // Release the compute surfaces before the return trip on WebGL.
    if (state.engine) worker?.postMessage('leave');
    takeOver();
    resetPlay();
    drag = null;
    aim.active = state.pointer.active = 0;
    last = null;
    if (pending) pending.discard = true;
    readInk();
    if (state.progress !== target || state.from !== target) {
      state.progress = target;
      rest(target);
    }
  }

  // The flat letters and the models share four positions. The third belongs to both words.
  let visibleInk, decorated = true;
  function showInk(letters) {
    if (visibleInk && letters.every((letter, i) => letter === visibleInk[i])) return;
    visibleInk = letters;
    words.forEach((word, i) => {
      word.removeAttribute('hidden');
      slots.forEach((slot, j) => word.children[j].toggleAttribute('hidden', letters[slot] !== i));
    });
    stem.toggleAttribute('hidden', !letters[2]);
  }

  function rest(index) {
    shown = index;
    last = null;
    if (pending) pending.discard = true;
    if (!canvas.hidden) {
      canvas.hidden = true;
      clearTimeout(releaseSurface);
      releaseSurface = setTimeout(() => {
        if (!canvas.hidden) return;
        if (local) local.fit(1);
        else canvas.width = canvas.height = 1;
      }, 30000);
    }
    code.setAttribute('hidden', '');
    for (const node of [...cuts, ...sparks]) node.hidden = true;
    showInk([index, index, true, index]);
    // Advance only when the visitor has completed the crossing, never on a scrub or reversal.
    if (drag) return;
    budget.settle();
    state.clock = null;
    if (index !== state.from) {
      state.take = (state.take + 1) % durations.length;
      state.from = index;
      if (opening) {
        reveal();
        returnPending = true;
      }
      const justSawDial = state.take % 2 === 1 && !watchSeen;
      if (!returnPending && (!invited || justSawDial) && ready && !reduced && !exhibits.active()) {
        hint.textContent = justSawDial ? 'Tap the Bern clock' : invitation;
        if (justSawDial) watchSeen = true;
        // Animate the ellipse itself. A transform also changes how Chrome rasterizes nearby type.
        if (!invited) turn = select('.signature ellipse').animate?.([
          { cx: '9px', rx: '4.7px' },
          { cx: '13px', rx: '.85px', fill: '#eb3425' },
          { cx: '16px', rx: '4.7px', fill: '#eb3425' },
          { cx: '12px', rx: '.85px', fill: '#eb3425' },
          { cx: '9px', rx: '4.7px' },
        ], { delay: 1200, duration: 1080, easing: 'ease-in-out' });
        invited = true;
        button.classList.add('invite');
      }
      introduce();
    }
    if (exhibits.active()) schedule();
    else if (hovering && !opening) lift(true);
  }

  function display(pose, image) {
    shown = pending?.progress ?? state.progress;
    if (image && (canvas.width !== image.width || canvas.height !== image.height)) {
      canvas.width = image.width;
      canvas.height = image.height;
    }
    if (image) bitmap.transferFromImageBitmap(image);
    if (canvas.hidden) canvas.hidden = false;
    exhibits.display(pose, image && performance.now() - sent, !dirty);
    showInk(pose.ink);
    // Only the short typographic cuts and glints need DOM work.
    const detail = pose.cuts.length || pose.sparks.length;
    if (!decorated && !detail) return;
    decorated = detail;
    sparks.forEach((node, i) => {
      const spark = pose.sparks[i];
      node.toggleAttribute('hidden', !spark);
      if (!spark) return;
      const [x, y, size, spin, color] = spark;
      node.style.cssText = `transform:translate(${x * 100}%,${(1.37 - y) * 100}%) rotate(${spin}rad) scale(${size});background:${color}`;
    });
    // Keep a moving cut visible without replacing its text on every frame.
    let activeCuts = 0;
    for (const { slot, x, glyph, style, color, scale } of pose.cuts) {
      const index = glyph === 'code' ? cuts.length : slots.indexOf(slot);
      activeCuts |= 1 << index;
      const node = cuts[index] ?? code;
      if (node !== code) {
        const [letter, face] = slot === 1 ? greetings[1 - state.from].cuts[glyph] : [glyph, style];
        if (node.textContent !== letter) node.textContent = letter;
        if (node.className !== 'cut ' + face) node.className = 'cut ' + face;
      }
      node.style.left = `${(x / 3.2 + .5) * 100}%`;
      node.style.scale = scale;
      node.style.color = color;
    }
    cuts.forEach((node, i) => node.toggleAttribute('hidden', !(activeCuts & (1 << i))));
    code.toggleAttribute('hidden', !(activeCuts & (1 << cuts.length)));
  }

  // At most one frame in flight. Coalesce pointer events while the GPU is still drawing.
  function schedule() {
    if (canvas.hidden && !exhibits.active() && !drag && !state.play && state.progress === target && shown === target) return;
    if (frame || !width || !ready || document.hidden) return;
    if (pending) dirty = true;
    else frame = requestAnimationFrame(render);
  }

  function render(now) {
    frame = null;
    if (!ready || document.hidden) return;
    const view = exhibits.active();
    const meter = view ? (views[view] ??= quality()) : budget;
    // A slider can be still between individual key repeats or pointer events.
    if (view && last == null && now - sent > 150) meter.settle();
    const dt = Math.max(0, now - (last ?? now - 16));
    last = now;
    const lag = reduced ? 0 : Math.exp(-dt / (state.play ? 36 : 76));
    let following = false;
    for (const key in aim) {
      const gap = (aim[key] - state.pointer[key]) * lag;
      if (Math.abs(gap) < .001) state.pointer[key] = aim[key];
      else {
        state.pointer[key] = aim[key] - gap;
        following = true;
      }
    }
    if (state.play) {
      // Keep the lifted pose until a press resolves into a click, scrub or hold.
      const changing = state.from !== target || drag?.direction;
      const raised = holding || (!changing && (hovering || !!drag));
      dirty = advance(state.play, state.pointer.x, raised, changing ? dt * 2.5 : dt);
      if (!raised && !dirty) state.play = null;
    }
    if (view && state.progress === target && state.from === target) {
      state.clock = bernTime;
      dirty = exhibits.step(dt, following);
    } else if (!state.play) {
      const distance = target - state.progress;
      if (!drag) state.progress += Math.sign(distance) * Math.min(Math.abs(distance), dt / durations[state.take]);
      dirty = !drag;
    }
    // An interrupted hold retraces the lift before the letters settle back into ink.
    if (state.held && !exhibits.active()) {
      if (!reduced) {
        state.play = state.held.play;
        state.pointer = state.held.pointer;
        dirty = true;
      }
      state.held = null;
    }
    if ((!exhibits.active() || state.from !== target) && !state.play &&
        (state.progress === 0 || state.progress === 1)) {
      rest(state.progress);
      return;
    }
    if (!state.from) state.clock ??= bernTime;
    state.wind = (state.from ? 1 - state.progress : state.progress) * 16;
    // Resolve down to CSS size once, after the worker has handed off the whole image.
    const limit = budget.pixels(width, devicePixelRatio);
    const pixels = view ? Math.max(state.study ? 1400 : 0, Math.min(limit, meter.pixels(width, devicePixelRatio))) : limit;
    dirty ||= following;
    if (!dirty) last = null;
    sent = performance.now();
    if (local) {
      local.fit(pixels);
      display(scene(local, state));
      meter.sample(performance.now() - sent, dt);
      if (dirty) schedule();
    } else {
      // postMessage takes its own snapshot. Keep only what we need
      // to identify this frame if the visitor moves on before it arrives.
      pending = { progress: state.progress, dt, meter };
      state.width = pixels;
      state.idle = !dirty;
      worker.postMessage(state);
    }
  }

  function readInk() {
    state.ink = getComputedStyle(area).color.match(/[0-9.]+/g).slice(0, 3).map(channel => channel / 255);
  }

  onThemeChange(manual => {
    readInk();
    // A deliberate change lets the visitor see the new light on the same word.
    if (manual && !exhibits.active() && !reduced && ready && !opening && !drag && state.progress === target && shown === target) {
      Object.assign(aim, { x: centres[1], y: -.04, active: 1 });
      lift();
      releaseLater(1130);
    } else schedule();
  });

  function choose(index, automatic = false) {
    readInk();
    drag = null;
    last = null;
    target = index;
    const { word, lang } = greetings[target];
    const spoken = select('.spoken');
    spoken.lang = lang;
    spoken.textContent = word;
    for (const label of select('.choices').children) label.classList.toggle('next', label.lang !== lang);
    if (!automatic) announce(word, lang);
    if (!ready || reduced) state.progress = target;
    if (state.progress === target) {
      state.play = null;
      rest(target);
    }
    else schedule();
  }

  // Salü brings in the page. Give the controls time to settle before
  // returning to Hola, and yield to anyone already using the page.
  function introduce() {
    clearTimeout(timer);
    if ((!opening && !returnPending) || document.hidden || state.from !== target) return;
    timer = setTimeout(() => {
      returnPending = false;
      choose(1 - target, true);
    }, opening ? 90 : 1800);
  }
  function reveal() {
    takeOver();
    entrance = ['.name', '.role', '.switch', 'header', 'footer'].map((selector, i) =>
      select(selector).animate?.([
        { opacity: 0, translate: i < 3 ? '0 12px' : 'none', pointerEvents: 'none' },
        { opacity: 1, translate: 'none', pointerEvents: 'auto' },
      ], { delay: Math.min(i, 3) * 65, duration: 380, fill: 'backwards', easing: 'cubic-bezier(.22,.7,.24,1)' }));
  }
  function cancelAutoplay() {
    clearTimeout(timer);
    opening = returnPending = false;
  }
  function takeOver() {
    cancelAutoplay();
    root.classList.remove('opening', 'waiting');
    entrance?.forEach(anim => anim?.cancel());
    entrance = null;
    turn?.cancel();
    button.classList.remove('invite');
  }
  function lift(hover = false) {
    cancelAutoplay();
    hovering = hover;
    holding = !hover;
    turn?.cancel();
    invited = true;
    button.classList.remove('invite');
    if (!state.play) {
      Object.assign(state.pointer, aim);
      state.clock = bernTime;
      state.play = liftWord(aim.x);
    }
    schedule();
  }
  function release() {
    hovering = holding = false;
    aim.active = 0;
    schedule();
  }
  function releaseLater(delay = 820) {
    clearTimeout(releaseTimer);
    releaseTimer = setTimeout(release, delay);
  }
  function clearHold() {
    clearTimeout(holdTimer);
    clearTimeout(exhibitTimer);
  }
  function resetPlay() {
    hovering = false;
    clearHold();
    clearTimeout(releaseTimer);
    holding = false;
    keySlot = -1;
    state.play = null;
  }
  // Take control from the frame on screen, even when the worker is drawing the next one.
  function grabFrame() {
    resetPlay();
    if (pending) pending.discard = true;
    state.progress = shown;
    last = null;
  }
  function cancelDrag() {
    drag = null;
    aim.active = 0;
    grabFrame();
    if (shown === target) rest(target);
  }
  const letterKeys = 'Use left and right to choose a letter, then up and down to move it.';
  function shortcuts() {
    if (ready && !reduced && !exhibits.active()) {
      button.setAttribute('aria-keyshortcuts', 'ArrowLeft ArrowRight ArrowUp ArrowDown');
      button.setAttribute('aria-description', letterKeys);
    } else {
      button.removeAttribute('aria-keyshortcuts');
      button.removeAttribute('aria-description');
    }
  }

  button.hidden = false;
  document.addEventListener('focusin', takeOver);
  // Keep the action under the pointer from changing before the click.
  button.onpointermove = () => { if (returnPending) cancelAutoplay(); };
  button.onkeydown = e => {
    if (!ready || reduced || exhibits.active() || drag || shown !== target || state.progress !== target || e.altKey || e.ctrlKey || e.metaKey) return;
    const horizontal = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    const vertical = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    if (!horizontal && !vertical) return;
    e.preventDefault();
    if (keySlot < 0) {
      keySlot = horizontal > 0 ? -1 : 0;
      aim.y = 0;
    }
    keySlot = (keySlot + horizontal + 4) % 4;
    if (horizontal || !holding) {
      const word = greetings[state.from].word;
      announce(word[keySlot] + ', letter ' + (keySlot + 1) + ' of ' + word.length);
    }
    aim.x = centres[keySlot];
    aim.y = Math.min(.39, Math.max(-.39, aim.y + vertical * .082));
    aim.active = 1;
    lift();
    releaseLater();
  };
  button.onblur = () => {
    if (keySlot === -1) return;
    clearTimeout(releaseTimer);
    keySlot = -1;
    release();
  };
  button.onclick = () => {
    if (exhibits.active()) return exhibits.close();
    takeOver();
    if (state.play) release();
    else grabFrame();
    choose(1 - target);
  };
  area.classList.add('interactive');
  function point(e, box) {
    if (state.engine) {
      exhibits.point();
      clearTimeout(releaseTimer);
    }
    aim.x = (e.clientX - box.left) / box.width * 3.2 - 1.6;
    aim.y = (e.clientY - box.top) / box.height - .5;
    // On a phone keep the detail visible just above the fingertip.
    if (e.pointerType === 'touch') aim.y -= Math.min(.16, 32 / box.height);
    aim.active = 1;
  }
  area.onpointerdown = e => {
    if (drag || e.button !== 0 || !e.isPrimary) return;
    if (opening) reveal();
    else takeOver();
    readInk();
    if (exhibits.active()) {
      if (!reduced || state.engine) point(e, area.getBoundingClientRect());
      exhibits.down(e);
      schedule();
      return;
    }
    area.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, start: shown };
    if (state.play && shown === target) {
      clearTimeout(releaseTimer);
      keySlot = -1;
      hovering = holding = false;
    } else grabFrame();
    if (ready && !reduced && shown === target) {
      point(e, area.getBoundingClientRect());
      holdTimer = setTimeout(() => {
        lift();
        // Only a stationary hold opens the sun or wool. Sliding still plays the word.
        if ((!state.from && state.ink[0] > .5) || Math.abs(aim.x - centres[1]) > .36) return;
        const start = aim.x, y = aim.y;
        exhibitTimer = setTimeout(() => {
          if (!drag || !holding || Math.hypot(aim.x - start, aim.y - y) > .08) return;
          const held = { play: state.play, pointer: { ...state.pointer }, from: state.from, ink: state.ink };
          if (area.hasPointerCapture(drag.id)) area.releasePointerCapture(drag.id);
          exhibits.enter(held);
        }, 680);
      }, 170);
    }
  };
  area.onpointermove = e => {
    if (!e.isPrimary || (drag && drag.id !== e.pointerId)) return;
    const box = area.getBoundingClientRect();
    if (exhibits.active()) {
      exhibits.move(e, box);
      if ((!reduced || state.engine && e.buttons) && (e.pointerType !== 'touch' || e.buttons)) {
        point(e, box);
        schedule();
      }
      return;
    }
    if (opening || reduced || !ready) return;
    if (drag) {
      const dx = e.clientX - drag.x;
      if (Math.abs(dx) > 6 || Math.abs(e.clientY - drag.y) > 8) clearTimeout(exhibitTimer);
      // Either direction can start a change. Midway, right moves toward Salü and left toward Hola.
      if (!holding && !drag.direction && Math.abs(dx) > 6) {
        clearHold();
        drag.direction = drag.start === 0 ? Math.sign(dx) : drag.start === 1 ? -Math.sign(dx) : 1;
      }
      if (drag.direction) state.progress = clamp(drag.start + drag.direction * dx / (box.width * .48));
    }
    point(e, box);
    if (!drag && !e.buttons && e.pointerType !== 'touch') {
      hovering = true;
      if (state.from === target && state.progress === target && shown === target) {
        clearTimeout(releaseTimer);
        keySlot = -1;
        if (!state.play || holding) lift(true);
      }
    }
    schedule();
  };
  area.onpointerup = e => {
    if (exhibits.active()) {
      aim.active = 0;
      exhibits.up(e);
      schedule();
      return;
    }
    if (drag?.id !== e.pointerId) return;
    clearHold();
    if (holding) {
      drag = null;
      if (e.pointerType === 'mouse') lift(true);
      else release();
    } else choose(drag.direction ? Math.round(state.progress) : 1 - target);
  };
  area.onpointercancel = area.onlostpointercapture = e => {
    if (exhibits.active()) {
      aim.active = 0;
      exhibits.up(e, true);
      schedule();
      return;
    }
    if (drag?.id !== e.pointerId) return;
    cancelDrag();
    schedule();
  };
  area.onpointerleave = () => {
    if (drag || keySlot !== -1) return;
    hovering = false;
    aim.active = 0;
    schedule();
  };
  // The greeting allows vertical scrolling until the long press takes over.
  area.addEventListener('touchmove', e => {
    if (drag && holding && e.touches.length === 1 && e.cancelable) e.preventDefault();
  }, { passive: false });

  function stop() {
    takeOver();
    resetPlay();
    cancelAnimationFrame(frame);
    worker?.terminate();
    worker = local = pending = frame = drag = null;
    ready = false;
    exhibits.enable(false);
    area.classList.remove('draggable');
    button.removeAttribute('aria-keyshortcuts');
    button.removeAttribute('aria-description');
    dirty = false;
    aim.active = 0;
    state.progress = target;
    rest(target);
  }

  function connect(source) {
    if (!window.Worker) return;
    // These two faces may only appear for a few frames. Decode them while the meshes build.
    document.fonts.forEach(face => {
      if (face.status === 'unloaded') face.load().catch(() => {});
    });
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    try {
      const initial = budget.pixels(width || area.offsetWidth, devicePixelRatio);
      worker = new Worker(url, { name: String(reduced ? -initial : initial) });
      worker.onerror = stop;
      worker.onmessage = ({ data }) => {
        if (data === 'refresh') {
          if (state.engine) schedule();
          return;
        }
        if (!data) return stop();
        if (data === 'ready' || data.buffers) {
          if (data.buffers) {
            local = renderer(canvas);
            if (!local) return stop();
            for (const [name, mesh] of Object.entries(data.buffers)) local.upload(name, mesh);
          } else {
            bitmap = canvas.getContext('bitmaprenderer');
            if (!bitmap) return stop();
          }
          readInk();
          area.classList.add('draggable');
          ready = true;
          opening = root.classList.replace('waiting', 'opening');
          shortcuts();
          exhibits.enable(true);
          introduce();
          schedule();
        } else {
          if (!pending || pending.discard) data.image?.close();
          else {
            pending.meter.sample(performance.now() - sent, pending.dt);
            display(data.pose, data.image);
          }
          pending = null;
          if (dirty) schedule();
        }
      };
    } catch {
      stop();
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  document.addEventListener('visibilitychange', () => {
    last = null;
    if (document.hidden && drag) cancelDrag();
    if (document.hidden && hovering) release();
    introduce();
    schedule();
  });
  canvas.addEventListener('webglcontextlost', stop);
  new ResizeObserver(([entry]) => { width = entry.contentRect.width; schedule(); }).observe(area);

  // Static studies stay available when the visitor opts out of animation.
  motionPreference.addEventListener('change', e => {
    reduced = e.matches;
    aim.active = state.pointer.active = 0;
    takeOver();
    resetPlay();
    drag = null;
    if (pending) pending.discard = true;
    state.progress = target;
    if (!exhibits.active()) rest(target);
    else schedule();
    shortcuts();
  });
  if (reduced || document.querySelector(':focus')) takeOver();
  connect(source);
}
