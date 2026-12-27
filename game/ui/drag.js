/**
 * Drag to reposition. A piece of the interface with a grip can be dragged to
 * any point of the screen, stays where it was put (also after a reload), and
 * returns to its place when its grip is tapped twice.
 *
 * Movement is a translation from where the stylesheet puts the element, so the
 * default layout stays the one designed for each screen size. A drag only
 * begins once the pointer has moved a little: a plain tap still presses the
 * control under it, and a tap that turned into a drag never also presses it.
 */
import { svgIcon } from './icons.js';

/** Movement below this many pixels is a tap, not a drag. */
const THRESHOLD = 6;
const STORE = 'cw.layout.v1.';
const lastTap = { time: 0, handle: null };

function read(key) {
  try {
    const raw = window.localStorage.getItem(STORE + key);
    const value = raw ? JSON.parse(raw) : null;
    return value && Number.isFinite(value.dx) && Number.isFinite(value.dy) ? value : null;
  } catch (error) {
    return null;
  }
}

function write(key, value) {
  try {
    if (value) window.localStorage.setItem(STORE + key, JSON.stringify(value));
    else window.localStorage.removeItem(STORE + key);
  } catch (error) {
    /* storage may be unavailable; the piece still moves for this session */
  }
}

/** The layout is remembered per screen class, because the two are laid out differently. */
function screenClass() {
  return window.innerWidth < 760 ? 'phone' : 'wide';
}

/** A dotted grip that marks what can be dragged. */
export function addGrip(element, where = 'start') {
  if (!element || element.querySelector(':scope > .grip')) return element && element.querySelector('.grip');
  const grip = document.createElement('span');
  grip.className = 'grip';
  grip.setAttribute('aria-hidden', 'true');
  grip.innerHTML = svgIcon('grip', 16);
  if (where === 'end') element.append(grip);
  else element.prepend(grip);
  return grip;
}

/**
 * Make `handle` drag `target`.
 *
 * Options: `key` remembers the position; `canDrag` is asked first; `onDrag`
 * replaces the built-in translation for elements that position themselves
 * (it receives the pointer event); `onStart`, `onDrop` and `onReset` are hooks.
 */
export function makeDraggable(target, { handle = target, key = '', canDrag = null, onDrag = null, onStart = null, onDrop = null, onReset = null, margin = 6 } = {}) {
  const state = { dx: 0, dy: 0, baseX: 0, baseY: 0, pointer: null, startX: 0, startY: 0, dragging: false, suppress: false };
  const storageKey = key ? `${key}.${screenClass()}` : '';

  const apply = () => {
    target.style.transform = state.dx || state.dy ? `translate(${state.dx.toFixed(1)}px, ${state.dy.toFixed(1)}px)` : '';
  };

  /** Keep the whole piece on screen; a piece as wide as the screen can only move up and down. */
  const clampOffset = (dx, dy) => {
    const rect = target.getBoundingClientRect();
    const left = rect.left - state.dx;
    const top = rect.top - state.dy;
    const rangeX = [margin - left, window.innerWidth - margin - (left + rect.width)];
    const rangeY = [margin - top, window.innerHeight - margin - (top + rect.height)];
    return [
      rangeX[0] <= rangeX[1] ? clamp(dx, rangeX[0], rangeX[1]) : (rangeX[0] + rangeX[1]) / 2,
      rangeY[0] <= rangeY[1] ? clamp(dy, rangeY[0], rangeY[1]) : (rangeY[0] + rangeY[1]) / 2,
    ];
  };

  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

  const reset = () => {
    state.dx = 0;
    state.dy = 0;
    if (storageKey) write(storageKey, null);
    apply();
    if (onReset) onReset();
  };

  const begin = (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    // A control inside the handle still works as a control; only the handle itself, its grip or its plain parts start a drag.
    const control = event.target.closest('button, input, select, textarea, a, .info-term');
    if (control && control !== handle && !event.target.closest('.grip')) return;
    if (canDrag && !canDrag()) return;
    state.pointer = event.pointerId;
    state.startX = event.clientX;
    state.startY = event.clientY;
    state.baseX = state.dx;
    state.baseY = state.dy;
    state.dragging = false;
    try {
      handle.setPointerCapture(event.pointerId);
    } catch (error) {
      /* the pointer may not support capture */
    }
  };

  const move = (event) => {
    if (state.pointer === null || event.pointerId !== state.pointer) return;
    const movedX = event.clientX - state.startX;
    const movedY = event.clientY - state.startY;
    if (!state.dragging) {
      if (Math.hypot(movedX, movedY) < THRESHOLD) return;
      state.dragging = true;
      target.classList.add('is-dragging');
      if (onStart) onStart();
    }
    event.preventDefault();
    if (onDrag) {
      onDrag(event);
      return;
    }
    [state.dx, state.dy] = clampOffset(state.baseX + movedX, state.baseY + movedY);
    apply();
  };

  const end = (event) => {
    if (state.pointer === null || event.pointerId !== state.pointer) return;
    state.pointer = null;
    try {
      handle.releasePointerCapture(event.pointerId);
    } catch (error) {
      /* ignore */
    }
    if (state.dragging) {
      state.dragging = false;
      state.suppress = true;
      target.classList.remove('is-dragging');
      if (storageKey) write(storageKey, { dx: state.dx, dy: state.dy });
      if (onDrop) onDrop();
      return;
    }
    const now = performance.now();
    if (lastTap.handle === handle && now - lastTap.time < 340) {
      lastTap.time = 0;
      reset();
      return;
    }
    lastTap.time = now;
    lastTap.handle = handle;
  };

  handle.addEventListener('pointerdown', begin);
  handle.addEventListener('pointermove', move);
  handle.addEventListener('pointerup', end);
  handle.addEventListener('pointercancel', end);
  // The tap at the end of a drag must not also press whatever started the drag.
  handle.addEventListener(
    'click',
    (event) => {
      if (!state.suppress) return;
      state.suppress = false;
      event.stopPropagation();
      event.preventDefault();
    },
    true,
  );

  const saved = storageKey ? read(storageKey) : null;
  if (saved) {
    [state.dx, state.dy] = clampOffset(saved.dx, saved.dy);
    apply();
  }
  const reflow = () => {
    if (state.dx || state.dy) {
      [state.dx, state.dy] = clampOffset(state.dx, state.dy);
      apply();
    }
  };
  window.addEventListener('resize', reflow);
  return {
    reset,
    element: target,
    /** True while the piece is away from the place the stylesheet gave it. */
    get moved() {
      return Boolean(state.dx || state.dy);
    },
  };
}
