/* The player. The battle engine runs in the browser (in a Web Worker when available); this file drives the views. All drawing lives in ./ui and ./gl. */
import { engine } from './compiled/client/bridge.js';
import { CHARACTERS } from './compiled/content/characters.js';
import { createViewHandle } from './compiled/client/net.js';
import { BoardView } from './gl/board.js';
import { TowerView } from './gl/tower.js';
import { Backdrop } from './ui/backdrop.js';
import { battleCamera } from './gl/world.js';
import { cardModel, createCard, disposeCard, paint, repaintCards } from './ui/card.js';
import { overlay, hideInfoTip, bindInfoTerms } from './ui/overlay.js';
import { fx } from './ui/fx.js';
import { applyIcons, drawCrystal, svgIcon } from './ui/icons.js';
import { addGrip, makeDraggable } from './ui/drag.js';
import { COLORS, FONT, HEX, RARITY, T, clamp, hexRgba, mix, reducedMotion } from './ui/theme.js';

const PLAY_TICKS_PER_SECOND = 8;
const DOUBLE_TAP_MS = 280;
const SWIPE_PLAY_PX = 36;
// While paused, turning the view one radian around the board moves the
// timeline by this many ticks. A full turn is a little over a hundred ticks.
const ROTATE_SCRUB_TICKS_PER_RADIAN = 22;
const MATCH_TICKS_PER_SECOND = 10;
const TAU = Math.PI * 2;
/** The card on the timeline the player is looking at, if any: its line is drawn on the board. */
let inspectedSeq = null;

const $ = (id) => document.getElementById(id);

/** Netcode seams: attach a NetLink here to mirror view actions between browsers. */
const battleHandle = createViewHandle('battle');
const matchHandle = createViewHandle('match');
const viewNetHandles = { battle: battleHandle, match: matchHandle };
if (typeof globalThis === 'object') globalThis.SynthesisNet = viewNetHandles;

function makeEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function fillContainer(container, children) {
  if (!container) return;
  container.innerHTML = '';
  for (const child of children) if (child) container.append(child);
}

/** Fire a dynamic match control on press so a 10Hz re-render cannot swallow the click. */
function bindPress(element, run) {
  let lastPointer = 0;
  const invoke = (event) => {
    if (element.disabled) return;
    if (event && event.type === 'click' && lastPointer > 0 && performance.now() - lastPointer < 700) return;
    if (event && event.type === 'pointerdown') lastPointer = performance.now();
    run(event);
  };
  element.addEventListener('pointerdown', (event) => {
    if (event && typeof event.button === 'number' && event.button > 0) return;
    invoke(event);
  });
  element.addEventListener('click', invoke);
}

/** A small crystal portrait for a fighter, drawn once into a canvas. */
function paintCrystal(canvas, primary, secondary = null, size = 34) {
  const dpr = 2;
  canvas.width = size * dpr;
  canvas.height = size * dpr;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  drawCrystal(ctx, size / 2, size / 2, size * 0.4, HEX[primary] || '#ffffff', secondary ? HEX[secondary] || null : null);
}

const colourName = (colour) => (colour ? colour[0].toUpperCase() + colour.slice(1) : '');

/* ------------------------------------------------------------ foundation --- */

const backdrop = new Backdrop($('sky'), $('worldCanvas'), $('cloudsNear'));
fx.attach($('fxCanvas'));
applyIcons(document);
if (document.fonts) {
  document.fonts.ready.then(() => repaintCards()).catch(() => {});
}

let activeView = 'menu';
const battleBoard = new BoardView($('board'), $('boardOverlay'), $('battleShell'));
const towerView = new TowerView($('towerCanvas'), $('towerOverlay'), $('matchStage'));

/* --------------------------------------------------------------- session --- */

let session = null;
let state = null;
let busy = false;
let baseTops = null;
let terrainApplied = 0;
let frames = null;
let playPos = 0;
let scrubTick = 0;
let selectedCard = null;
let selectedCardVersion = 0;
let lastHudFloor = -1;
let handButtons = new Map();
let battleMarks = { prospective: null, playhead: null, duration: 300 };
let scrubbingTimeline = false;
let statusMessage = '';
let battlePlaying = false;
let scrubbed = false;
let resumeAfterSelect = false;
let playability = new Map();
let playabilityLoaded = false;
let playabilityKey = '';
let playabilityToken = 0;
let playabilityCache = new Map();
let stepResources = null;
let advanceClock = 0;
let advanceInFlight = false;
let battleEpoch = 0;
let scrubRefreshTimer = 0;
let pendingSelection = null;
let battleInMatch = false;
let lockedCards = new Set();
/** Cards the player explicitly unlocked; match-consumable cards lock by default. */
let unlockedCards = new Set();
let completionShown = false;
let completionOpen = false;
let matchId = null;
let matchState = null;
let matchStatusMessage = '';
let matchChain = Promise.resolve();
let matchPending = 0;
let matchTickClock = 0;
let activeDuelBattleId = null;
let matchHoverLotId = null;
let fxFloor = -1;
let scrubTarget = null;
/** How many extra ticks playback loops past a check or checkmate. */
const AFTER_FINISH_TICKS = 6;
let lastGlideFx = 0;
let rewindUntil = 0;
let lastPlayIcon = '';
let hintShown = false;
let matchEndShown = false;

function defaultStatus() {
  if (!state) return '';
  if (state.over) {
    return `Battle over: ${state.winner === null ? 'draw' : `${state.names[state.winner]} wins`} (${state.reason})`;
  }
  if (Array.isArray(state.inCheck) && state.inCheck[state.playerSide]) {
    return 'You are in check. Move the playhead and place a card that gets you out of it; past ticks are allowed.';
  }
  if (state.phase === 'revision') {
    return 'Time has stopped. Move the playhead and place a card to revise the battle.';
  }
  return '';
}

function setStatus(text, tone = '') {
  statusMessage = text || '';
  const element = $('status');
  let next = statusMessage || defaultStatus();
  // The floating card sheet already states whether the selected card can be
  // played; the same sentence is not repeated on the view behind it.
  if (overlay.isOpen && overlay.mode === 'floating' && /^(Not playable at tick|Checking playability at tick)/.test(next)) next = '';
  if (element.textContent !== next) element.textContent = next;
  element.className = `toast ${tone}${state && state.over ? ' over' : ''}`;
}

function menuOpen() {
  return !$('menuPanel').classList.contains('hidden');
}

function updateButtons() {
  const toggle = $('playToggle');
  toggle.disabled = !state || busy;
  const icon = battlePlaying ? 'pause' : 'play';
  if (icon !== lastPlayIcon) {
    lastPlayIcon = icon;
    toggle.innerHTML = svgIcon(icon, 26);
  }
  toggle.setAttribute('aria-label', battlePlaying ? 'Pause' : 'Play');
  toggle.classList.toggle('on', !battlePlaying);
  $('handover').disabled = !state || busy || state.over;
  updateBattleCompletionToggle();
  updateHand();
}

$('start').addEventListener('click', async () => {
  if (busy) return;
  busy = true;
  menuMessage('');
  try {
    if (menuMode === 'tower') {
      await startTowerMatch();
      return;
    }
    const request = { seed: Math.floor(Math.random() * 1_000_000) };
    const you = resolvePick(picks.you);
    const foe = resolveFoe();
    if (you.character) request.character = you.character;
    else if (you.random) request.random = true;
    else request.color = you.color;
    if (foe.character) request.opponentCharacter = foe.character;
    else if (foe.random) request.opponentRandom = true;
    else request.opponent = foe.color;
    const result = await engine.newBattle(request);
    if (result.error) {
      menuMessage(result.error);
      return;
    }
    matchId = null;
    matchState = null;
    matchStatusMessage = '';
    activeDuelBattleId = null;
    battleInMatch = false;
    lockedCards = new Set();
    unlockedCards = new Set();
    fx.clear();
    fx.resetTracking();
    await enterBattleSession(result.session, result.state, false);
  } catch (error) {
    menuMessage(`Could not start battle: ${error}`);
  } finally {
    busy = false;
    updateButtons();
  }
});

/** Initialize the shared battle view for a standalone battle or a match duel. */
async function enterBattleSession(sessionId, initialState, fromMatch) {
  session = sessionId;
  state = initialState;
  battleInMatch = Boolean(fromMatch);
  // Match-consumable cards are locked against bot handover by default. An
  // explicit unlock by the player persists by card id across duels in the match.
  for (const card of Array.isArray(state.hand) ? state.hand : []) {
    if (card.matchConsumable && !unlockedCards.has(card.id)) lockedCards.add(card.id);
  }
  resetBattleCompletion();
  baseTops = Int16Array.from(state.terrain.tops);
  terrainApplied = 0;
  battleBoard.setTerrain(state.terrain);
  $('arenaName').textContent = state.environment?.name ?? '';
  battleBoard.resetTerrain(baseTops);
  selectedCard = null;
  selectedCardVersion++;
  pendingSelection = null;
  clearPendingCardTaps();
  clearScrubRefresh();
  frames = null;
  battlePlaying = true;
  scrubbed = false;
  resumeAfterSelect = false;
  advanceClock = 0;
  advanceInFlight = false;
  battleEpoch++;
  playability = new Map();
  playabilityLoaded = false;
  playabilityKey = '';
  playabilityToken++;
  playabilityCache = new Map();
  stepResources = null;
  fx.resetTracking('b:');
  fxFloor = -1;
  announcedKey = '';
  overlay.hide();
  startBattleClock();
  await refreshBattleFrames();
  playPos = clamp(state.now, 0, frames ? frames.length - 1 : state.now);
  scrubTick = playPos;
  applyBattleTerrainTo(scrubTick);
  await refreshPlayability(scrubTick);
  buildHand();
  buildBattleMarks();
  lastHudFloor = Math.floor(playPos);
  updateBattleMatchBanner();
  updateBattleHud();
  updateBattleScene();
  setStatus('');
  show('battle');
  updateButtons();
  if (!fromMatch && !hintShown) {
    hintShown = true;
    setStatus('Tap a card to read it. Swipe it up, or double-tap it, to play it at the tick under the playhead.', 'info');
    window.setTimeout(() => {
      if (statusMessage.startsWith('Tap a card')) setStatus('');
    }, 8000);
  }
}

function updateBattleCompletionToggle() {
  const toggle = $('battleCompleteToggle');
  if (!toggle) return;
  const show = Boolean(state && state.over && completionShown && !completionOpen);
  toggle.classList.toggle('hidden', !show);
  if (show) toggle.textContent = battleInMatch ? 'Duel result' : 'Battle result';
}

function resetBattleCompletion() {
  completionShown = false;
  completionOpen = false;
  const modal = $('battleComplete');
  if (modal) modal.classList.add('hidden');
  updateBattleCompletionToggle();
}

function hideBattleCompletion() {
  completionOpen = false;
  const modal = $('battleComplete');
  if (modal) modal.classList.add('hidden');
  updateBattleCompletionToggle();
}

function showBattleCompletion() {
  if (!state || !state.over) return;
  if (!completionShown) {
    completionShown = true;
    renderBattleCompletion();
  }
  completionOpen = true;
  const modal = $('battleComplete');
  if (modal) modal.classList.remove('hidden');
  updateBattleCompletionToggle();
}

function maybeShowBattleComplete() {
  if (!state || !state.over) return;
  if (completionShown) return;
  completionShown = true;
  renderBattleCompletion();
  completionOpen = true;
  const modal = $('battleComplete');
  if (modal) modal.classList.remove('hidden');
  updateBattleCompletionToggle();
}

function renderBattleCompletion() {
  if (!state) return;
  const title = $('battleCompleteTitle');
  const head = $('battleCompleteHead');
  const body = $('battleCompleteBody');
  const review = $('battleCompleteReview');
  const proceed = $('battleCompleteContinue');
  if (!head || !body) return;
  const names = Array.isArray(state.names) ? state.names : ['Fighter 1', 'Fighter 2'];
  const winner = state.winner;
  if (title) title.textContent = battleInMatch ? 'Duel complete' : 'Battle complete';
  if (title) title.dataset.text = title.textContent;
  if (review) review.textContent = 'Review timeline';
  if (proceed) proceed.textContent = battleInMatch ? 'Return to Tower' : 'Battle select';

  fillContainer(head, []);
  const winnerName = winner === null || winner === undefined ? null : names[winner];
  const resultText =
    winnerName === null
      ? battleInMatch
        ? 'Draw. The defender advances.'
        : 'Draw'
      : winnerName === 'You'
        ? battleInMatch
          ? 'You win the duel'
          : 'You win the battle'
        : `${winnerName} wins${battleInMatch ? ' the duel' : ' the battle'}`;
  const result = makeEl('div', `result-verdict${winnerName === null ? '' : winner === state.playerSide ? ' win' : ' loss'}`, resultText);
  const reasonLabel =
    state.reason === 'checkmate'
      ? 'Checkmate'
      : state.reason === 'stalemate'
        ? 'Stalemate — timeline exhausted or more health left'
        : state.reason === 'draw'
          ? 'Drawn duel'
          : state.reason
            ? String(state.reason)
            : 'Battle ended';
  head.append(result, makeEl('div', 'result-reason', reasonLabel));

  fillContainer(body, []);
  if (battleInMatch && matchState && matchState.duel) {
    const d = matchState.duel;
    body.append(
      makeEl(
        'div',
        'result-note',
        `Match round ${matchState.round} · ${d.attackerName} vs ${d.defenderName}${d.witnessName ? ` · witness ${d.witnessName}` : ''}`,
      ),
    );
  }
  const fighterSection = makeEl('div', 'result-section');
  fighterSection.append(makeEl('div', 'result-section-title', 'Remaining forces'));
  const fighters = Array.isArray(state.fighters) ? state.fighters : [];
  for (let i = 0; i < fighters.length; i++) {
    const f = fighters[i];
    const row = makeEl('div', 'result-row');
    row.append(makeEl('span', 'who', names[i] ?? `Fighter ${i + 1}`));
    const bits = [`${Math.max(0, f.health)}/${f.maxHealth ?? '?'} hp`];
    if (f.energy !== undefined) bits.push(`${f.energy} energy`);
    if (f.dead) bits.push('down');
    row.append(makeEl('span', '', bits.join(' · ')));
    fighterSection.append(row);
  }
  body.append(fighterSection);

  const played = Array.isArray(state.timeline) ? state.timeline.filter((entry) => entry.cardId !== null) : [];
  const resolved = [];
  if (Array.isArray(frames)) {
    for (const frame of frames) {
      if (Array.isArray(frame.resolved)) {
        for (const entry of frame.resolved) resolved.push(entry);
      }
    }
  }
  const statsSection = makeEl('div', 'result-section');
  statsSection.append(makeEl('div', 'result-section-title', 'Battle summary'));
  const tickRow = makeEl('div', 'result-row');
  tickRow.append(makeEl('span', 'who', 'Ticks'));
  tickRow.append(makeEl('span', '', `${state.now ?? 0} / ${state.durationTicks ?? 300}`));
  statsSection.append(tickRow);
  const cardRow = makeEl('div', 'result-row');
  cardRow.append(makeEl('span', 'who', 'Cards'));
  cardRow.append(makeEl('span', '', `${played.length} placed · ${resolved.length} resolved`));
  statsSection.append(cardRow);
  const last = resolved.slice(-8).reverse();
  if (last.length > 0) {
    const list = makeEl('ul', 'result-list');
    for (const entry of last) {
      const owner = names[entry.owner] ?? `Fighter ${(entry.owner ?? 0) + 1}`;
      const damage = entry.damage ? ` · ${entry.damage} dmg` : '';
      const cause = entry.cause ? ` (${entry.cause})` : '';
      list.append(makeEl('li', '', `${owner}: ${entry.name ?? 'card'} — ${entry.result}${damage}${cause}`));
    }
    statsSection.append(list);
  }
  body.append(statsSection);
  if (battleTimedOut) {
    body.append(makeEl('p', 'result-reason', 'Your time ran out, so the bot finished the battle with the cards you left unlocked.'));
  }
  body.append(
    makeEl(
      'div',
      'result-note',
      battleInMatch
        ? 'Look back through the timeline, then return to the Tower. The next auction waits for you.'
        : 'Look back through the timeline. Battle result reopens this summary.',
    ),
  );
}

async function returnToMatchFromDuel() {
  if (!matchId || !battleInMatch) return;
  const modal = $('battleComplete');
  if (modal) modal.classList.add('hidden');
  completionShown = false;
  completionOpen = false;
  battleInMatch = false;
  activeDuelBattleId = null;
  session = null;
  state = null;
  frames = null;
  stepResources = null;
  baseTops = null;
  updateBattleCompletionToggle();
  const hand = $('hand');
  if (hand) hand.innerHTML = '';
  updateBattleMatchBanner();
  show('match');
  lastEventSeq = -1;
  renderMatch();
  await hostTick();
}

function updateBattleMatchBanner() {
  const banner = $('battleMatchBanner');
  if (!banner) return;
  const duel = matchState && matchState.duel;
  if (!battleInMatch || !duel) {
    banner.classList.add('hidden');
    banner.textContent = '';
    return;
  }
  banner.classList.remove('hidden');
  const role = duel.humanSide === 0 ? 'attacker' : 'defender';
  const witness = duel.witnessName ? ` · witness ${duel.witnessName}` : '';
  banner.textContent = `Match round ${matchState.round} · ${duel.attackerName} vs ${duel.defenderName} — you are the ${role}${witness}`;
}

async function refreshBattleFrames() {
  const result = await engine.frames(session);
  if (result.error) throw new Error(result.error);
  frames = result.frames;
  stepResources = Array.isArray(result.resources) ? result.resources : null;
  playabilityCache = new Map();
  playabilityLoaded = false;
  playabilityToken++;
  battleBoard.resetTerrain(baseTops);
  terrainApplied = 0;
}

function applyBattleTerrainTo(tick) {
  if (!frames || !baseTops) return;
  const target = clamp(Math.floor(tick), 0, frames.length - 1);
  if (target === terrainApplied) return;
  if (target < terrainApplied) {
    battleBoard.resetTerrain(baseTops);
    terrainApplied = 0;
  }
  for (let t = terrainApplied + 1; t <= target; t++) {
    const diff = frames[t] && frames[t].terrainDiff;
    if (diff && diff.length > 0) battleBoard.applyTerrainDiff(diff);
  }
  terrainApplied = target;
}

/** The tick currently shown on the timeline; a play goes to this exact tick. */
function currentPlayTick() {
  const last = frames ? frames.length - 1 : (state ? state.now : 0);
  const raw = Number.isFinite(scrubTick) ? Math.floor(scrubTick) : 0;
  return clamp(raw, 0, Math.max(0, last));
}

/** Key for the cached step status; timeline version, current state + viewed tick. */
function playabilityKeyFor(tick) {
  const version = state ? (state.timelineVersion ?? 0) : 0;
  const now = state ? state.now : 0;
  const phase = state ? state.phase : '';
  const over = state && state.over ? 1 : 0;
  return `${version}:${now}:${phase}:${over}:${Math.floor(tick)}`;
}

/** Whether the displayed statuses belong to this exact tick and timeline state. */
function playabilityCurrentFor(tick = currentPlayTick()) {
  return playabilityLoaded && Boolean(state) && playabilityKey === playabilityKeyFor(tick);
}

/** Mark the asked tick changed; show checking until its exact result arrives. */
function invalidatePlayability(tick = currentPlayTick()) {
  if (!state) return;
  const key = playabilityKeyFor(tick);
  if (playabilityKey === key) return;
  playabilityKey = key;
  playabilityToken++;
  const cached = playabilityCache.get(key);
  if (cached) {
    playability = new Map(Object.entries(cached));
    playabilityLoaded = true;
  } else {
    playability = new Map();
    playabilityLoaded = false;
  }
  updateHand();
}

/**
 * Read exact card statuses for one viewed timeline step. The host runs a
 * placement trial for every card that passes its cheap refusal checks, so a
 * card marked playable here is accepted by place() at this same tick.
 */
async function refreshPlayability(tick = currentPlayTick()) {
  if (!session || !state) return;
  const limit = state.durationTicks ?? (frames ? frames.length - 1 : 0);
  const t = clamp(Math.floor(tick), 0, Math.max(0, limit));
  const key = playabilityKeyFor(t);
  const cached = playabilityCache.get(key);
  if (cached) {
    playabilityKey = key;
    playability = new Map(Object.entries(cached));
    playabilityLoaded = true;
    playabilityToken++;
    updateHand();
    return;
  }
  if (playabilityKey !== key || playabilityLoaded) {
    playabilityKey = key;
    playability = new Map();
    playabilityLoaded = false;
    updateHand();
  }
  const token = ++playabilityToken;
  try {
    const result = await engine.playable(session, t);
    if (token !== playabilityToken) return;
    if (!state || !session || playabilityKeyFor(t) !== key) return;
    if (result.error) {
      playabilityLoaded = false;
      updateHand();
      setStatus(result.error);
      return;
    }
    const cards = result.cards ?? {};
    playabilityCache.set(key, cards);
    playability = new Map(Object.entries(cards));
    playabilityKey = key;
    playabilityLoaded = true;
    updateHand();
  } catch (error) {
    if (token === playabilityToken) {
      playabilityLoaded = false;
      updateHand();
      setStatus(`Could not check playability: ${error}`);
    }
  }
}

function cardStatus(card) {
  if (!card) return { playable: false, reason: 'unavailable', checking: false };
  if (!card.usable) return { playable: false, reason: card.reason ?? 'unavailable', checking: false };
  if (state && state.over) return { playable: false, reason: 'the battle is over', checking: false };
  const tick = currentPlayTick();
  if (!playabilityCurrentFor(tick)) return { playable: false, reason: 'checking this tick…', checking: true };
  const info = playability.get(card.id);
  if (!info || !info.playable) return { playable: false, reason: info?.reason ?? 'not playable at this tick', checking: false };
  return { playable: true, reason: null, checking: false };
}

function notPlayableMessage(status, tick) {
  if (status && status.checking) return `Checking playability at tick ${tick}…`;
  if (status && status.reason) return `Not playable at tick ${tick}: ${status.reason}. Scrub the timeline to another tick.`;
  return `Not playable at tick ${tick}.`;
}

function clearPendingCardTaps() {
  for (const entry of handButtons.values()) {
    if (entry.tapTimer) {
      clearTimeout(entry.tapTimer);
      entry.tapTimer = 0;
    }
    entry.lastTapAt = 0;
  }
}

function clearScrubRefresh() {
  if (scrubRefreshTimer) {
    clearTimeout(scrubRefreshTimer);
    scrubRefreshTimer = 0;
  }
}

function buildHand() {
  clearPendingCardTaps();
  const hand = $('hand');
  hand.innerHTML = '';
  handButtons = new Map();
  if (!state) return;
  const playerColour = state.colors[state.playerSide] ?? 'red';
  for (const card of state.hand) {
    const model = cardModel(card, { color: playerColour });
    const ref = createCard(model, {});
    const root = ref.el;
    root.tabIndex = 0;
    root.setAttribute('role', 'button');
    const lockButton = document.createElement('button');
    lockButton.type = 'button';
    lockButton.className = 'card-lock';
    lockButton.addEventListener('pointerdown', (event) => event.stopPropagation());
    lockButton.addEventListener('keydown', (event) => event.stopPropagation());
    lockButton.addEventListener('click', (event) => {
      event.stopPropagation();
      event.preventDefault();
      const locked = !lockedCards.has(card.id);
      if (locked) {
        lockedCards.add(card.id);
        unlockedCards.delete(card.id);
      } else {
        lockedCards.delete(card.id);
        unlockedCards.add(card.id);
      }
      const anchor = root.getBoundingClientRect();
      fx.text(anchor.left + anchor.width / 2, anchor.top + anchor.height * 0.3, locked ? 'LOCKED' : 'UNLOCKED', {
        color: locked ? T.warn : T.good,
        size: 13,
        rise: 40,
        life: 0.9,
      });
      syncMatchLocks();
      updateHand();
    });
    root.append(lockButton);
    const entry = { root, ref, card, lockButton, lastTapAt: 0, tapTimer: 0, pointerId: null, startX: 0, startY: 0, swiping: false, swipeReady: false, suppressClickUntil: 0 };
    root.addEventListener('pointerdown', (event) => {
      event.stopPropagation();
      if (!state || state.over || busy) return;
      if (event.pointerType === 'mouse' && event.button > 0) return;
      entry.pointerId = event.pointerId;
      entry.startX = event.clientX;
      entry.startY = event.clientY;
      entry.swiping = false;
      entry.swipeReady = false;
    });
    root.addEventListener('pointermove', (event) => {
      event.stopPropagation();
      if (entry.pointerId === null) return;
      if (event.pointerId !== entry.pointerId) return;
      const dx = event.clientX - entry.startX;
      const dy = event.clientY - entry.startY;
      if (!entry.swiping && dy <= -8 && Math.abs(dy) > Math.abs(dx) * 1.15) {
        entry.swiping = true;
        root.classList.add('swiping');
        try {
          root.setPointerCapture(entry.pointerId);
        } catch (error) {
          /* ignore */
        }
      }
      if (entry.swiping) {
        entry.swipeReady = dy <= -SWIPE_PLAY_PX && Math.abs(dy) > Math.abs(dx) * 1.05;
        root.classList.toggle('swipe-ready', entry.swipeReady);
        if (dy > 0) {
          entry.swiping = false;
          entry.swipeReady = false;
          root.classList.remove('swiping', 'swipe-ready');
        }
        event.preventDefault();
      } else if (Math.hypot(dx, dy) > 10) {
        // A sideways drag scrolls the hand; it should not also count as a tap.
        entry.suppressClickUntil = performance.now() + 220;
      }
    });
    const endPointer = (event, cancelled) => {
      event.stopPropagation();
      if (entry.pointerId === null || event.pointerId !== entry.pointerId) return;
      const play = !cancelled && entry.swipeReady;
      entry.pointerId = null;
      entry.swiping = false;
      entry.swipeReady = false;
      root.classList.remove('swiping', 'swipe-ready');
      if (play) {
        entry.suppressClickUntil = performance.now() + 300;
        clearPendingCardTaps();
        void playCardByGesture(entry.card);
      }
    };
    root.addEventListener('pointerup', (event) => endPointer(event, false));
    root.addEventListener('pointercancel', (event) => endPointer(event, true));
    root.addEventListener('click', (event) => {
      event.stopPropagation();
      if (performance.now() < entry.suppressClickUntil) return;
      handleCardTap(entry);
    });
    root.addEventListener('keydown', (event) => {
      if (!event || (event.key !== 'Enter' && event.key !== ' ')) return;
      event.preventDefault();
      if (event.shiftKey) void playCardByGesture(entry.card);
      else void selectCard(entry.card);
    });
    hand.append(root);
    handButtons.set(card.id, entry);
  }
  updateHand();
}

/** Mirror the battle hand's explicit locks/unlocks to the match host's bot defence. */
function syncMatchLocks() {
  if (!matchId) return;
  void matchHandle.dispatch('locks', { locked: [...lockedCards], unlocked: [...unlockedCards] });
}

function updateHand() {
  if (!state) {
    syncBattleOverlay();
    return;
  }
  for (const [id, entry] of handButtons) {
    const card = state.hand.find((candidate) => candidate.id === id) ?? entry.card;
    entry.card = card;
    const { playable, checking } = cardStatus(card);
    const selected = selectedCard === id;
    const locked = lockedCards.has(id);
    // An entry card has already done its work before the first tick. It stays
    // in the hand at full colour, marked as spent at entry, and can be read.
    const isEntry = card.reason === 'entry';
    paint(entry.ref, cardModel(card), { off: !playable && !checking && !isEntry, dim: !isEntry && (checking || Boolean(busy) || Boolean(state.over)), locked, selected, entry: isEntry });
    entry.root.setAttribute('aria-disabled', String(isEntry || !playable || busy || Boolean(state.over)));
    const reason = isEntry
      ? 'Entry card: it reshaped the arena before the battle began and is never placed'
      : checking
        ? 'Checking whether this card can be played'
        : playable
          ? 'Ready to play'
          : `Not playable here: ${cardStatus(card).reason ?? 'unknown'}`;
    entry.root.title = `${card.name} — ${reason}${locked ? ' · Locked: the bot will not play this card on handover' : ''}`;
    const lockButton = entry.lockButton;
    // Locking keeps the bot from playing a card on handover; an entry card is never played, so there is nothing to lock.
    lockButton.classList.toggle('hidden', isEntry);
    const lockIcon = locked ? 'lock' : 'unlock';
    if (lockButton.dataset.icon !== lockIcon) {
      lockButton.dataset.icon = lockIcon;
      lockButton.innerHTML = svgIcon(lockIcon, 14);
    }
    lockButton.title = locked ? 'Locked: the bot will not play this card after handover. Tap to unlock.' : 'Lock this card: the bot will not play it after handover.';
    lockButton.setAttribute('aria-label', locked ? `Unlock ${card.name} against bot handover` : `Lock ${card.name} against bot handover`);
    lockButton.setAttribute('aria-pressed', String(locked));
    lockButton.disabled = Boolean(busy);
  }
  syncBattleOverlay();
}

function handleCardTap(entry) {
  if (!state || busy) return;
  const card = state.hand.find((candidate) => candidate.id === entry.card.id) ?? entry.card;
  if (state.over) {
    // After the battle, a tap only inspects the card; there is nothing left to play.
    void selectCard(card);
    return;
  }
  // While an opening lasts, one tap is enough: the card is known playable right now.
  if (openingActive() && playabilityCurrentFor(currentPlayTick()) && cardStatus(card).playable) {
    entry.lastTapAt = 0;
    if (entry.tapTimer) clearTimeout(entry.tapTimer);
    entry.tapTimer = 0;
    void playCardByGesture(card);
    return;
  }
  const now = performance.now();
  if (entry.lastTapAt > 0 && now - entry.lastTapAt <= DOUBLE_TAP_MS) {
    entry.lastTapAt = 0;
    if (entry.tapTimer) {
      clearTimeout(entry.tapTimer);
      entry.tapTimer = 0;
    }
    void playCardByGesture(card);
    return;
  }
  entry.lastTapAt = now;
  if (entry.tapTimer) clearTimeout(entry.tapTimer);
  // A quick tap on another card supersedes an earlier pending single tap.
  for (const other of handButtons.values()) {
    if (other === entry) continue;
    if (other.tapTimer) {
      clearTimeout(other.tapTimer);
      other.tapTimer = 0;
    }
    other.lastTapAt = 0;
  }
  entry.tapTimer = setTimeout(() => {
    entry.tapTimer = 0;
    entry.lastTapAt = 0;
    if (!state || busy) return;
    const current = state.hand.find((candidate) => candidate.id === entry.card.id) ?? entry.card;
    void selectCard(current);
  }, DOUBLE_TAP_MS);
}

function battleCardStatus(card) {
  const tick = currentPlayTick();
  const status = cardStatus(card);
  if (!card.usable) {
    if (card.reason === 'crippled') return { text: 'Crippled: this card is disabled for the rest of the battle.', tone: 'warn' };
    if (card.reason === 'used') return { text: 'Used up: this card has already been played this battle.', tone: 'warn' };
    if (card.reason === 'locked') return { text: `Locked: unlocks at level ${card.lockedUntilLevel ?? card.previewLevel ?? '?'}.`, tone: 'warn' };
    if (card.reason === 'entry') return { text: 'Entry card: it reshaped the arena before the first tick and is never placed.', tone: 'info' };
    return { text: status.reason || 'Unavailable.', tone: 'warn' };
  }
  if (state && state.over) return { text: 'Battle over. This card can no longer be played.', tone: 'warn' };
  let text;
  let tone = 'warn';
  if (status.checking) text = notPlayableMessage(status, tick);
  else if (!status.playable) text = notPlayableMessage(status, tick);
  else {
    tone = 'ok';
    text = `Ready to play at tick ${tick}. Swipe the card up or double-tap it.`;
  }
  if (lockedCards.has(card.id)) text += ' The bot will not play it after handover.';
  return { text, tone };
}

/** Keep the one card overlay on the selected battle card, floating above the hand. */
function syncBattleOverlay() {
  const card = state && selectedCard ? state.hand.find((candidate) => candidate.id === selectedCard) : null;
  if (!card || activeView !== 'battle' || menuOpen()) {
    if (overlay.mode === 'floating') overlay.hide();
    return;
  }
  overlay.show({
    view: card,
    mode: 'floating',
    anchor: $('hand'),
    key: `battle|${battleEpoch}|${card.id}|${card.level}|${card.previewLevel}|${card.usable}|${card.reason}`,
    status: battleCardStatus(card),
    onClose: () => {
      if (selectedCard) cancelSelection(true);
    },
  });
}

function resetViewToNow() {
  clearScrubRefresh();
  scrubbed = false;
  const last = frames ? frames.length - 1 : state.now;
  scrubTick = clamp(state.now, 0, last);
  playPos = scrubTick;
  applyBattleTerrainTo(scrubTick);
  lastHudFloor = scrubTick;
  updateBattleHud();
  updateBattleScene();
  updateProspective();
  updatePlayhead();
  void refreshPlayability(currentPlayTick());
}

function cancelSelection(resume) {
  selectedCard = null;
  selectedCardVersion++;
  pendingSelection = null;
  setStatus('');
  const shouldResume = resume && resumeAfterSelect;
  resumeAfterSelect = false;
  if (shouldResume && state && !state.over && state.phase === 'live') {
    battlePlaying = true;
    resetViewToNow();
  }
  updateHand();
  updateButtons();
}

/** Select a card (or cancel the current selection) and return whether it is selected afterwards. */
function selectCard(card) {
  const promise = runSelectCard(card);
  pendingSelection = { cardId: card.id, promise };
  const clear = () => {
    if (pendingSelection && pendingSelection.promise === promise) pendingSelection = null;
  };
  promise.then(clear, clear);
  return promise;
}

async function runSelectCard(card) {
  if (!state || busy) return false;
  const version = ++selectedCardVersion;
  if (selectedCard === card.id) {
    cancelSelection(true);
    return false;
  }
  selectedCard = card.id;
  if (!state.over && battlePlaying) {
    resumeAfterSelect = true;
    battlePlaying = false;
    advanceClock = 0;
    clearScrubRefresh();
    updateButtons();
  }
  updateHand();
  updateProspective();
  if (state.over && card.usable) {
    setStatus('');
    updateHand();
    return selectedCard === card.id;
  }
  if (!card.usable) {
    const reason =
      card.reason === 'locked'
        ? `This card unlocks at level ${card.lockedUntilLevel ?? card.previewLevel ?? '?'}.`
        : card.reason === 'used'
          ? 'This card has been used.'
          : card.reason === 'crippled'
            ? 'This card is crippled.'
            : card.reason === 'entry'
              ? 'This entry card reshaped the arena before the battle began. It is never placed.'
              : (card.reason ?? 'This card is unavailable.');
    setStatus(reason);
    updateHand();
    return false;
  }
  // Selecting never searches for a playable step and never scrubs the
  // timeline for the player. Statuses are exact for the tick under the
  // playhead, which is also the tick a play attempt would use.
  const tick = currentPlayTick();
  await refreshPlayability(tick);
  if (!state || version !== selectedCardVersion) return false;
  const currentCard = state.hand.find((candidate) => candidate.id === card.id) ?? card;
  const here = cardStatus(currentCard);
  setStatus(here.playable ? '' : notPlayableMessage(here, currentPlayTick()));
  updateHand();
  return selectedCard === card.id;
}

function buildBattleMarks() {
  if (!state) return;
  const container = $('timelineMarks');
  container.innerHTML = '';
  const duration = state.durationTicks || 300;
  const playerSide = state.playerSide ?? 0;
  const foeSide = 1 - playerSide;
  // The player's track sits above the timeline rail and the opponent's below.
  const above = document.createElement('div');
  above.className = 'timeline-lane above';
  const below = document.createElement('div');
  below.className = 'timeline-lane below';
  const rail = document.createElement('div');
  rail.className = 'timeline-rail';
  container.append(above, rail, below);
  for (const placed of state.timeline) {
    if (placed.cardId === null) continue;
    const lane = placed.owner === playerSide ? above : below;
    const colour = HEX[state.colors[placed.owner]] ?? '#888';
    const lead = placed.leadTicks ?? 0;
    if (lead > 0) {
      const start = Math.max(0, placed.tick - lead);
      const bar = document.createElement('div');
      bar.className = 'lead';
      bar.style.left = `${(start / duration) * 100}%`;
      bar.style.width = `${((placed.tick - start) / duration) * 100}%`;
      bar.style.background = colour;
      bar.title = `${placed.name}: lead ${start} -> ${placed.tick}`;
      lane.append(bar);
    }
    const mark = document.createElement('span');
    mark.className = 'mark';
    mark.dataset.seq = String(placed.seq);
    mark.style.left = `${(placed.tick / duration) * 100}%`;
    mark.style.background = colour;
    mark.title = `${placed.name} @ ${placed.tick}`;
    lane.append(mark);
  }
  // A placed card's lead interval is [tick - lead, tick]; the same interval
  // is shown prospectively for the card currently selected.
  const prospective = document.createElement('div');
  prospective.className = 'lead prospective';
  prospective.style.display = 'none';
  above.append(prospective);
  const playhead = document.createElement('div');
  playhead.className = 'playhead';
  container.append(playhead);
  const aboveLegend = $('legendAbove');
  const belowLegend = $('legendBelow');
  if (aboveLegend) {
    aboveLegend.textContent = `${state.names?.[playerSide] ?? 'You'} (you)`;
    aboveLegend.style.color = HEX[state.colors?.[playerSide]] ?? '';
  }
  if (belowLegend) {
    belowLegend.textContent = state.names?.[foeSide] ?? 'Opponent';
    belowLegend.style.color = HEX[state.colors?.[foeSide]] ?? '';
  }
  battleMarks = { prospective, playhead, duration };
  updateProspective();
  updatePlayhead();
}
function updateProspective() {
  const bar = battleMarks.prospective;
  if (!bar) return;
  if (!selectedCard || !state || !frames) {
    bar.style.display = 'none';
    return;
  }
  const card = state.hand.find((candidate) => candidate.id === selectedCard);
  if (!card) {
    bar.style.display = 'none';
    return;
  }
  const lead = card.leadTicks || 0;
  if (lead <= 0 || scrubTick <= 0) {
    bar.style.display = 'none';
    return;
  }
  const start = Math.max(0, scrubTick - lead);
  const duration = battleMarks.duration || 300;
  bar.style.display = 'block';
  bar.style.left = `${(start / duration) * 100}%`;
  bar.style.width = `${((scrubTick - start) / duration) * 100}%`;
  bar.title = `lead interval ${start} -> ${scrubTick}`;
}

function updatePlayhead() {
  if (!battleMarks.playhead || !frames || frames.length === 0) return;
  const last = Math.max(1, frames.length - 1);
  battleMarks.playhead.style.left = `${(clamp(playPos, 0, last) / last) * 100}%`;
}

/** Move the viewed tick. `refreshMode` chooses when card playability is rechecked. */
function scrubToPosition(pos, refreshMode = 'now', clearMessage = true, ease = false) {
  if (!frames || !state || frames.length === 0) return;
  const last = frames.length - 1;
  const next = clamp(Number(pos) || 0, 0, last);
  if (ease) {
    // Set where the playhead is headed; the frame loop carries it there smoothly.
    scrubTarget = next;
    scrubbed = true;
    battlePlaying = false;
    advanceClock = 0;
    rewindUntil = performance.now() + 280;
    if (clearMessage) setStatus('');
    updateButtons();
    return;
  }
  scrubTarget = null;
  const floor = clamp(Math.floor(next), 0, last);
  playPos = next;
  scrubTick = floor;
  scrubbed = true;
  battlePlaying = false;
  advanceClock = 0;
  rewindUntil = performance.now() + 280;
  applyBattleTerrainTo(floor);
  lastHudFloor = floor;
  if (clearMessage) setStatus('');
  updateBattleHud();
  updateBattleScene();
  updateProspective();
  updatePlayhead();
  updateButtons();
  if (refreshMode === 'now') {
    clearScrubRefresh();
    void refreshPlayability(scrubTick);
  } else if (refreshMode === 'delay') {
    // Coalesce rapid orbit scrubbing; the exact status is fetched once the
    // playhead settles on a tick, while in-between ticks stay marked checking.
    invalidatePlayability(scrubTick);
    clearScrubRefresh();
    scrubRefreshTimer = setTimeout(() => {
      scrubRefreshTimer = 0;
      if (!state || !frames) return;
      if (scrubbed && scrubTick === floor) void refreshPlayability(floor);
    }, 45);
  }
}

/** While paused, turning the view clockwise moves forward and counterclockwise rewinds. */
function handleBattleOrbit(yawDelta) {
  if (activeView !== 'battle' || !state || !frames || frames.length === 0) return;
  if (battlePlaying || busy) return;
  if (!yawDelta) return;
  const last = frames.length - 1;
  const clockwise = -yawDelta;
  const next = clamp(playPos + clockwise * ROTATE_SCRUB_TICKS_PER_RADIAN, 0, last);
  if (next === playPos) return;
  inspectedSeq = null;
  scrubToPosition(next, 'delay', true, true);
}

/** Draw the timeline under its marks: a neon rail, the ticks and where "now" is. */
function drawTimeline() {
  const canvas = $('timelineCanvas');
  const wrap = $('timelineWrap');
  if (!canvas || !wrap || !state) return;
  const w = wrap.clientWidth;
  const h = wrap.clientHeight;
  if (!w || !h) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const left = 12;
  const right = w - 12;
  const rail = 28;
  const duration = Math.max(1, state.durationTicks || 300);
  const x = (tick) => left + (clamp(tick, 0, duration) / duration) * (right - left);
  const range = battleLoopRange();
  // Outside the stretch the battle loops across, the rail is dim.
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, rail - 1.5, x(range.start) - left, 3);
  ctx.rect(x(range.end), rail - 1.5, right - x(range.end), 3);
  ctx.fillStyle = 'rgba(43,227,255,0.12)';
  ctx.fill();
  ctx.restore();
  // Ticks.
  for (let tick = 0; tick <= duration; tick += 5) {
    const major = tick % 50 === 0;
    ctx.fillStyle = major ? 'rgba(255,255,255,0.5)' : 'rgba(255,255,255,0.2)';
    ctx.fillRect(Math.round(x(tick)), rail - (major ? 6 : 3), 1, major ? 12 : 6);
  }
  const line = ctx.createLinearGradient(left, 0, right, 0);
  line.addColorStop(0, T.cyan);
  line.addColorStop(0.6, T.violet);
  line.addColorStop(1, T.magenta);
  ctx.fillStyle = line;
  ctx.fillRect(left, rail - 1, right - left, 2);
  // "Now": where the battle's own time stands, against the playhead being viewed.
  const nowX = x(state.now);
  ctx.beginPath();
  ctx.moveTo(nowX, rail - 9);
  ctx.lineTo(nowX - 5, rail - 15);
  ctx.lineTo(nowX + 5, rail - 15);
  ctx.closePath();
  ctx.fillStyle = T.cyan;
  ctx.shadowColor = T.cyan;
  ctx.shadowBlur = 8;
  ctx.fill();
  ctx.shadowBlur = 0;
}

function updateBattleHud() {
  if (!state) return;
  const len = frames ? frames.length : 1;
  const floor = clamp(Math.floor(playPos), 0, len - 1);
  const frame = frames ? frames[floor] : null;
  const shown = frame ?? state;
  const cached = stepResources && stepResources[floor] ? stepResources[floor] : null;
  const shownFighters = cached ? shown.fighters.map((fighter, index) => ({ ...fighter, ...cached.fighters[index] })) : shown.fighters;
  $('clock').textContent = String(frame ? frame.tick : state.now);
  $('nowTick').textContent = String(state.now);
  $('timelineWrap').querySelector('.timecore')?.classList.toggle('stopped', !battlePlaying);
  fighterCard($('fighter0'), 0, shownFighters[0], cached ? cached.fighters[0] : null);
  fighterCard($('fighter1'), 1, shownFighters[1], cached ? cached.fighters[1] : null);
  const timeline = $('timeline');
  timeline.max = String(Math.max(0, frames ? frames.length - 1 : state.durationTicks));
  if (!scrubbingTimeline) timeline.value = String(scrubTick);
  $('placeTick').textContent = String(scrubTick);
  drawTimeline();
  renderThreats();
  updateButtons();
  setStatus(statusMessage);
}

/** The fighter plates: name, health with a trailing ghost, and every resource with its change shown. */
function fighterCard(element, index, fighter, cachedStep = null) {
  if (!state || !fighter) return;
  const colour = state.colors[index];
  const name = state.names[index];
  const maxHealth = fighter.maxHealth || 300;
  let plate = element.__plate;
  if (!plate || plate.index !== index) {
    plate = { index, fill: null, ghost: null, hpnum: null, chips: {}, tags: null, lastTags: '' };
    element.innerHTML = `
      <div class="f-name"><i class="dot"></i><span class="f-nm"></span><span class="f-you">you</span></div>
      <div class="f-hp"><div class="f-hpbar"><i class="f-ghost"></i><i class="f-fill"></i></div><span class="f-hpnum"></span></div>
      <div class="f-res"></div>
      <div class="f-tags"></div>`;
    plate.name = element.querySelector('.f-nm');
    plate.youTag = element.querySelector('.f-you');
    plate.fill = element.querySelector('.f-fill');
    plate.ghost = element.querySelector('.f-ghost');
    plate.hpnum = element.querySelector('.f-hpnum');
    plate.res = element.querySelector('.f-res');
    plate.tags = element.querySelector('.f-tags');
    element.__plate = plate;
  }
  // Battles reuse the same plates, so the fighter's name and colour must be refreshed every time.
  if (plate.name.textContent !== name) plate.name.textContent = name;
  plate.youTag.classList.toggle('hidden', index !== state.playerSide);
  element.style.setProperty('--fc', HEX[colour]);
  const hp = Math.max(0, fighter.health);
  const share = clamp((hp / maxHealth) * 100, 0, 100);
  plate.fill.style.width = `${share}%`;
  plate.ghost.style.width = `${share}%`;
  plate.hpnum.textContent = String(hp);
  plate.hpnum.title = `${hp} of ${maxHealth} health`;
  const resources = [
    ['energy', 'bolt', fighter.energy, 'EN', '#ffd23f'],
    ['mass', 'cube', cachedStep ? cachedStep.mass : undefined, 'MA', '#ff8ae6'],
    ['soul', 'drop', cachedStep && cachedStep.maxSoul ? cachedStep.soul : undefined, 'SO', '#b15cff'],
    ['chroma', 'spark', cachedStep && cachedStep.maxChroma ? cachedStep.chroma : undefined, 'CH', '#2be3ff'],
  ];
  for (const [key, icon, value, label, tint] of resources) {
    let chipEl = plate.chips[key];
    if (value === undefined) {
      if (chipEl) chipEl.remove();
      delete plate.chips[key];
      continue;
    }
    if (!chipEl) {
      chipEl = makeEl('span', `res res-${key}`);
      chipEl.innerHTML = `<span class="ri" data-icon="${icon}"></span><b></b><small>${label}</small>`;
      chipEl.style.setProperty('--rc', tint);
      plate.res.append(chipEl);
      plate.chips[key] = chipEl;
    }
    const number = chipEl.querySelector('b');
    if (number.textContent !== String(value)) number.textContent = String(value);
    // Spending and any real change is called out. A steady drip of one or two
    // per tick while time runs is left to the number itself, so it does not
    // become a stream of identical "+1".
    const trackKey = `b:res:${battleEpoch}:${index}:${key}`;
    const before = fx.value(trackKey);
    const change = before === undefined ? 0 : value - before;
    fx.track(trackKey, value, number, {
      silent: battlePlaying && change > 0 && change < 3,
      gain: tint,
      loss: tint,
      gainColor: tint,
      lossColor: tint,
      cooldown: 160,
      size: 13,
      count: 5,
      rise: 20,
      dy: -4,
      life: 0.9,
    });
  }
  const tags = [];
  if (fighter.keyStat) tags.push(`key ${fighter.keyStat}`);
  if (fighter.vulnerability) tags.push(`vulnerability ${fighter.vulnerability}`);
  if (fighter.paradoxExposure) tags.push(`exposure ${fighter.paradoxExposure}`);
  if (fighter.entropyResistance) tags.push(`entropy ${fighter.entropyResistance}%`);
  if (fighter.maxHealthCutPermille) tags.push(`max health −${(fighter.maxHealthCutPermille / 10).toFixed(0)}%`);
  if (fighter.swordStacks) tags.push(`swords ×${fighter.swordStacks}`);
  if (fighter.dashCount) tags.push(`dashes ${fighter.dashCount}`);
  const tagText = tags.join('|');
  if (tagText !== plate.lastTags) {
    plate.lastTags = tagText;
    fillContainer(plate.tags, tags.map((tag) => makeEl('span', '', tag)));
  }
}

/** Reach of the selected card for place mode, around the player's fighter. */
function selectedRange() {
  if (!selectedCard || !state) return null;
  const card = state.hand.find((candidate) => candidate.id === selectedCard);
  if (!card || card.rangeUnits === null || card.rangeUnits === undefined) return null;
  return { owner: state.playerSide, units: card.rangeUnits, color: state.colors[state.playerSide] };
}

/** Resolved-card flashes from this frame and the previous one, with age in ticks. */
function collectBursts(frames, index, alpha) {
  const bursts = [];
  const current = frames[index];
  if (current && current.resolved) for (const event of current.resolved) bursts.push({ event, age: alpha });
  const previous = frames[index - 1];
  if (previous && previous.resolved) for (const event of previous.resolved) bursts.push({ event, age: 1 + alpha });
  return bursts;
}

function updateBattleScene() {
  if (!state || !frames || frames.length === 0) return;
  const last = frames.length - 1;
  const pos = clamp(playPos, 0, last);
  let index = Math.floor(pos);
  if (index >= last) index = last;
  const frac = index < last ? clamp(pos - index, 0, 1) : 0;
  const frame = frames[index];
  const nextFrame = frac > 0 || Math.abs(pos - index) > 0 ? frames[index + 1] ?? null : null;
  const alpha = index < last ? clamp(pos - index, 0, 1) : 0;
  battleBoard.setScene({
    colors: state.colors,
    names: state.names,
    frame,
    nextFrame: frame ? nextFrame : null,
    alpha,
    playerSide: state.playerSide,
    bursts: collectBursts(frames, index, alpha),
    range: selectedRange(),
    // What each card on the timeline will do when it is due, so a card in
    // flight can be drawn with the line it must travel and whether it clears.
    placed: placedById(),
    inspected: inspectedSeq,
  });
}

/** Cards on the timeline keyed by their sequence number. */
function placedById() {
  const map = new Map();
  for (const card of state?.placed ?? []) map.set(card.seq, card);
  return map;
}

/**
 * Effects for the tick that has just come under the playhead: every change of
 * health is called out at its fighter, and every card that resolved there
 * bursts in its own colour. Nothing changes silently.
 */
function emitFrameFx(index, backwards = false) {
  const frame = frames && frames[index];
  if (!frame || !state) return;
  for (let i = 0; i < 2; i++) {
    const fighter = frame.fighters && frame.fighters[i];
    if (!fighter || fighter.dead) continue;
    const foe = HEX[state.colors[1 - i]] || T.bad;
    const hpKey = `b:hp:${battleEpoch}:${i}`;
    const before = fx.value(hpKey);
    const change = before === undefined ? 0 : Math.max(0, fighter.health) - before;
    fx.track(hpKey, Math.max(0, fighter.health), () => battleBoard.fighterAnchor(i), {
      silent: battlePlaying && change > 0 && change < 2,
      gain: T.good,
      loss: '#ffffff',
      lossColor: backwards ? T.cyan : foe,
      gainColor: T.good,
      cooldown: 0,
      burst: true,
      count: 7,
      rise: 62,
    });
  }
  const points = battleBoard.fighterPoints ?? [];
  const world = (side) => (points[side] ? { x: points[side].x, y: points[side].y, z: points[side].z } : null);
  for (const event of frame.resolved ?? []) {
    const target = () => battleBoard.fighterAnchor(event.target);
    const owner = () => battleBoard.fighterAnchor(event.owner);
    const color = event.color || 'red';
    const kinds = event.kinds ?? [];
    const has = (kind) => kinds.includes(kind);
    const at = event.target !== undefined ? target() : owner();
    const from = world(event.owner);
    const to = world(event.target);
    if (event.result === 'resolved') {
      if (at) {
        fx.ring(at.x, at.y, { color: HEX[color] || '#ffffff', r1: event.damage >= 15 ? 74 : 48, width: 3 });
        fx.burst(at.x, at.y, { color: HEX[color] || '#ffffff', count: event.damage >= 15 ? 26 : 14, speed: event.damage >= 15 ? 320 : 220, angle: from && to ? Math.atan2(to.z - from.z, to.x - from.x) : undefined, spread: from && to ? 1.6 : TAU });
      }
      // Marks on the board that show what the card did, by what kind of card it is.
      if (from && to) {
        if (has('push')) {
          battleBoard.addMark({ kind: 'streak', from, to, color, life: 0.4 });
          battleBoard.addMark({ kind: 'ghost', to: from, color, life: 0.45, radius: 7 });
        }
        if (has('teleport') || has('teleport-random')) battleBoard.addMark({ kind: 'portal', from, to: event.target === event.owner ? to : from, color, life: 0.5 });
        if (has('mark') || has('add-marker')) battleBoard.addMark({ kind: 'reticle', to, color, life: 0.8 });
        if (has('drain-energy') || has('drain-mass') || has('harvest-chroma')) battleBoard.addMark({ kind: 'stream', from: to, to: from, color, life: 0.5 });
        if (has('summon-spire') || has('turret') || has('construct') || has('build-structure') || has('build-bridge')) battleBoard.addMark({ kind: 'build', to: event.target === event.owner ? from : to, color, life: 0.6 });
        if (has('field') || has('sinkhole') || has('anti-chroma-field')) battleBoard.addMark({ kind: 'ground', to: event.target === event.owner ? from : to, color, radius: 2.5, life: 0.7 });
      }
      if (event.damage > 0) {
        fx.kick(clamp(event.damage / 40, 0.12, 0.8));
        fx.chromaPulse(clamp(event.damage / 25, 0.3, 1.2));
        if (event.target === state.playerSide) fx.flashScreen(T.bad, clamp(event.damage / 120, 0.06, 0.22));
      }
      if (has('destroy-terrain') || has('sinkhole')) {
        if (at) fx.shards(at.x, at.y + 14, { count: 12, color: '#9a7fc8' });
        fx.glitchScreen(0.25);
      }
      if (has('heal') && at) fx.motes(at.x, at.y, { count: 12, color: T.good });
      if (has('teleport') || has('teleport-random')) {
        fx.glitchScreen(0.5);
        fx.kick(0.25);
      }
    } else {
      // A card that did nothing says why, where the rule failed.
      const why = String(event.cause ?? '');
      const tag = { range: 'OUT OF RANGE', blocked: 'LINE OF SIGHT BLOCKED', hidden: 'TARGET HIDDEN', vision: 'VISION WARPED', interrupted: 'INTERRUPTED', locked: 'LOCKED', 'dead': 'CASTER DOWN', 'no-target': 'NO TARGET', condition: 'CONDITION NOT MET' }[why] ?? 'FIZZLED';
      const spot = why === 'range' && from && to ? battleBoard.arcPoint(from, to, 0.72, 0.5) : why === 'blocked' && from && to ? battleBoard.sightBlock({ x: from.x, y: from.y - 0.84 + 1.5, z: from.z }, { x: to.x, y: to.y - 0.84 + 1.5, z: to.z }) : null;
      let anchor = at;
      if (spot) {
        const rect = $('battleShell').getBoundingClientRect();
        const p = battleBoard.projectPoint(battleBoard.viewProj, spot.x, spot.y, spot.z);
        if (p) anchor = { x: rect.left + p.x, y: rect.top + p.y };
      }
      if (anchor) fx.text(anchor.x, anchor.y - 16, tag, { color: '#b3a3d6', size: 12, rise: 28, life: 0.95 });
      const fromPoint = owner();
      if (fromPoint) fx.text(fromPoint.x, fromPoint.y - 34, event.name ?? '', { color: '#7c6a9e', size: 10.5, rise: 22, life: 0.95 });
      fx.glitchScreen(0.35);
    }
  }
}

function announceBattleState() {
  if (!state) return;
  const centre = { x: window.innerWidth / 2, y: window.innerHeight * 0.38 };
  if (state.over) {
    const won = state.winner === state.playerSide;
    fx.glitchScreen(1);
    fx.flashScreen(won ? T.cyan : T.bad, 0.34);
    fx.kick(0.9);
    fx.text(centre.x, centre.y, won ? 'CHECKMATE' : state.winner === null ? 'DRAW' : 'DEFEATED', {
      color: won ? T.cyan : T.bad,
      size: clamp(Math.round(window.innerWidth / 12), 26, 64),
      weight: 900,
      glitch: true,
      rise: 12,
      life: 1.9,
    });
    return;
  }
  const inCheck = Array.isArray(state.inCheck) && state.inCheck[state.playerSide];
  if (inCheck) {
    fx.glitchScreen(0.9);
    fx.flashScreen(T.magenta, 0.22);
    fx.kick(0.5);
    fx.text(centre.x, centre.y, 'CHECK', { color: T.magenta, size: clamp(Math.round(window.innerWidth / 14), 24, 56), weight: 900, glitch: true, rise: 10, life: 1.6 });
  }
}

let announcedKey = '';

function maybeAnnounce() {
  if (!state) return;
  const key = `${battleEpoch}|${state.over ? `over:${state.winner}` : ''}|${Array.isArray(state.inCheck) && state.inCheck[state.playerSide] ? `check:${state.now}` : ''}`;
  if (key === announcedKey) return;
  announcedKey = key;
  announceBattleState();
}

async function afterStateChange(newState, resume = false) {
  battleEpoch++;
  state = newState;
  fx.resetTracking('b:hp:');
  fxFloor = -1;
  selectedCard = null;
  selectedCardVersion++;
  pendingSelection = null;
  clearPendingCardTaps();
  clearScrubRefresh();
  statusMessage = '';
  resumeAfterSelect = false;
  scrubbed = false;
  battlePlaying = resume;
  advanceClock = 0;
  await refreshBattleFrames();
  const last = frames ? frames.length - 1 : state.now;
  playPos = clamp(state.now, 0, last);
  scrubTick = playPos;
  applyBattleTerrainTo(scrubTick);
  playability = new Map();
  playabilityLoaded = false;
  playabilityKey = '';
  playabilityToken++;
  await refreshPlayability(scrubTick);
  buildHand();
  buildBattleMarks();
  lastHudFloor = Math.floor(playPos);
  updateBattleHud();
  updateBattleScene();
  updatePlayhead();
  setStatus('');
  updateButtons();
  if (state && state.over) maybeShowBattleComplete();
}

async function applyRealtimeState(newState, epoch) {
  if (epoch !== battleEpoch || !state) return;
  const oldVersion = state.timelineVersion;
  state = newState;
  const timelineChanged = state.timelineVersion !== oldVersion;
  if (timelineChanged) {
    await refreshBattleFrames();
    if (epoch !== battleEpoch) return;
    buildBattleMarks();
    const floor = clamp(Math.floor(playPos), 0, frames ? frames.length - 1 : state.now);
    applyBattleTerrainTo(floor);
    lastHudFloor = floor;
  }
  if (state.over || state.phase !== 'live') scrubbed = false;
  updateHand();
  updateBattleHud();
  updateBattleScene();
  updatePlayhead();
  const viewTick = currentPlayTick();
  if (scrubbed || selectedCard || !battlePlaying) {
    if (timelineChanged || !playabilityCurrentFor(viewTick)) void refreshPlayability(viewTick);
  } else {
    // Playback is sweeping the playhead between ticks; do not chase every
    // frame with a trial. Pausing or selecting a card loads the exact tick.
    invalidatePlayability(viewTick);
  }
  if (timelineChanged) updateHand();
  updateButtons();
  if (state && state.over) maybeShowBattleComplete();
}

battleHandle.setSnapshotProvider(() => (state ? { battle: session, state } : null));
battleHandle.onAction(async (action, context) => {
  if (!session) return { error: 'no battle session' };
  if (action.kind === 'place') {
    const payload = action.payload;
    const result = await engine.place(session, String(payload.cardId), Number(payload.tick));
    if (result.error) return result;
    await afterStateChange(result.state, Boolean(payload.resume));
    return result;
  }
  if (action.kind === 'advance') {
    const result = await engine.advance(session);
    if (result.error) return result;
    const epoch = payloadNumber(action.payload.epoch, battleEpoch);
    if (epoch === battleEpoch) await applyRealtimeState(result.state, epoch);
    return result;
  }
  if (action.kind === 'handover') {
    const locked = Array.isArray(action.payload.locked) ? action.payload.locked.map(String) : [];
    const result = await engine.handover(session, locked);
    if (result.error) return result;
    await afterStateChange(result.state, false);
    return result;
  }
  void context;
  return { error: `unknown battle action: ${action.kind}` };
});

function payloadNumber(value, fallback) {
  return value === undefined || value === null ? fallback : Number(value);
}

async function autoAdvance() {
  if (advanceInFlight || !session || !state || busy) return;
  if (!battlePlaying || selectedCard || scrubbed || state.phase !== 'live' || state.over) return;
  const epoch = battleEpoch;
  advanceInFlight = true;
  try {
    const result = await battleHandle.dispatch('advance', { epoch });
    if (epoch !== battleEpoch) return;
    if (result && result.error) {
      setStatus(result.error);
      battlePlaying = false;
      updateButtons();
      return;
    }
  } catch (error) {
    if (epoch === battleEpoch) {
      setStatus(`Advance failed: ${error}`);
      battlePlaying = false;
      updateButtons();
    }
  } finally {
    advanceInFlight = false;
  }
}

async function playSelectedCard() {
  if (busy || !state || state.over) return;
  if (!selectedCard) {
    setStatus('Pick a card first.');
    return;
  }
  const cardId = selectedCard;
  // The status shown and the play call must refer to the same tick and the
  // same timeline state. Wait for an in-flight time advance, then require an
  // exact status for the tick under the playhead before dispatching place().
  for (let attempt = 0; attempt < 6; attempt++) {
    if (advanceInFlight) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      continue;
    }
    if (busy || !state || state.over || selectedCard !== cardId) return;
    const tick = currentPlayTick();
    if (!playabilityCurrentFor(tick)) {
      await refreshPlayability(tick);
      continue;
    }
    break;
  }
  if (busy || !state || state.over || selectedCard !== cardId) return;
  const tick = currentPlayTick();
  if (advanceInFlight) {
    setStatus(notPlayableMessage({ checking: true }, tick));
    return;
  }
  const card = state.hand.find((candidate) => candidate.id === cardId);
  const status = cardStatus(card);
  if (!status.playable) {
    setStatus(notPlayableMessage(status, tick));
    updateHand();
    return;
  }
  const resume = resumeAfterSelect;
  resumeAfterSelect = false;
  busy = true;
  battleEpoch++;
  updateButtons();
  setStatus('Playing…');
  try {
    const result = await battleHandle.dispatch('place', { cardId, tick, resume });
    if (result && result.error) {
      setStatus(result.error);
      playabilityCache.delete(playabilityKeyFor(currentPlayTick()));
      playability = new Map();
      playabilityLoaded = false;
      playabilityKey = '';
      playabilityToken++;
      await refreshPlayability(currentPlayTick());
      return;
    }
  } catch (error) {
    setStatus(`Play failed: ${error}`);
  } finally {
    busy = false;
    updateButtons();
  }
}

/** Play a card by up-swipe or fast double tap: prepare it, then place it. */
async function playCardByGesture(card) {
  if (!state || state.over || busy || !card) return;
  const cardId = card.id;
  if (pendingSelection && pendingSelection.cardId === cardId) {
    await pendingSelection.promise;
  } else if (selectedCard !== cardId) {
    const selected = await selectCard(card);
    if (!selected) return;
  }
  if (!state || state.over || busy || selectedCard !== cardId) return;
  if (pendingSelection && pendingSelection.cardId === cardId) {
    await pendingSelection.promise;
    if (selectedCard !== cardId) return;
  }
  // playSelectedCard() only dispatches after confirming the exact status for
  // this tick; an unplayable card stays a preview and never sends place().
  await playSelectedCard();
}

$('timeline').addEventListener('pointerdown', () => {
  scrubbingTimeline = true;
});
window.addEventListener('pointerup', () => {
  scrubbingTimeline = false;
});
$('timeline').addEventListener('input', (event) => {
  if (!frames || !state) return;
  inspectedSeq = null;
  scrubToPosition(Number(event.target.value), 'delay', true, true);
});

/**
 * Hand the battle to the bot, which plays both sides from the current timeline
 * to the end. The player's locked cards stay unplayed.
 */
async function handOverToBot(reason = '') {
  if (busy || !state || state.over) return;
  busy = true;
  battleEpoch++;
  selectedCard = null;
  selectedCardVersion++;
  pendingSelection = null;
  clearPendingCardTaps();
  clearScrubRefresh();
  resumeAfterSelect = false;
  battlePlaying = false;
  advanceClock = 0;
  updateButtons();
  setStatus(reason || 'Handing the timeline to the bot…');
  const epoch = battleEpoch;
  try {
    const result = await battleHandle.dispatch('handover', { locked: [...lockedCards] });
    if (epoch !== battleEpoch) return;
    if (result && result.error) {
      setStatus(result.error);
      await refreshPlayability(currentPlayTick());
      return;
    }
    if (state && state.over && frames && frames.length > 0) {
      const range = battleLoopRange();
      playPos = clamp(range.end, 0, frames.length - 1);
      scrubTick = Math.floor(playPos);
      applyBattleTerrainTo(scrubTick);
      lastHudFloor = scrubTick;
      updateBattleHud();
      updateBattleScene();
      updatePlayhead();
      maybeShowBattleComplete();
    }
  } catch (error) {
    if (epoch === battleEpoch) setStatus(`Handover failed: ${error}`);
  } finally {
    busy = false;
    updateButtons();
  }
}

/**
 * A duel cannot wait on one player. Every battle has this long, measured in
 * real time from its first tick, and the clock keeps running while it is
 * paused, scrubbed, in check or stopped. When it runs out the bot finishes the
 * battle for the player.
 *
 * NETCODE SEAM, battle clock: the host owns this clock for both fighters. A
 * fighter whose time runs out is handed to the bot by the host, in the same
 * way, and every client sees the same result.
 */
const BATTLE_TIME_LIMIT_MS = 120_000;
let battleDeadline = 0;
let battleTimedOut = false;

function battleTimeLeft(now = performance.now()) {
  if (!battleDeadline) return null;
  return Math.max(0, battleDeadline - now);
}

function startBattleClock() {
  battleDeadline = performance.now() + BATTLE_TIME_LIMIT_MS;
  battleTimedOut = false;
}

/** The countdown on the battle view. */
function updateBattleClock() {
  const bar = $('battleTime');
  const left = battleTimeLeft();
  if (!bar || left === null || !state || state.over) {
    if (bar) bar.classList.add('hidden');
    return;
  }
  bar.classList.remove('hidden');
  const seconds = Math.ceil(left / 1000);
  const text = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  const label = bar.querySelector('b');
  if (label.textContent !== text) label.textContent = text;
  bar.querySelector('i').style.transform = `scaleX(${(left / BATTLE_TIME_LIMIT_MS).toFixed(4)})`;
  bar.classList.toggle('low', left <= 20_000);
  bar.classList.toggle('urgent', left <= 10_000);
}

/** Called every frame: when the battle's time is used up, the bot finishes it. */
function enforceBattleTimeLimit() {
  if (!state || state.over || busy || !battleDeadline) return;
  if (battleTimeLeft() > 0) return;
  battleTimedOut = true;
  battleDeadline = 0;
  void handOverToBot('Your time is used up. The bot finishes the battle.');
}

$('handover').addEventListener('click', () => void handOverToBot());

$('playToggle').addEventListener('click', () => {
  if (busy || !state) return;
  clearPendingCardTaps();
  clearScrubRefresh();
  if (selectedCard) {
    selectedCard = null;
    selectedCardVersion++;
    pendingSelection = null;
    resumeAfterSelect = false;
  }
  if (battlePlaying) {
    battlePlaying = false;
    advanceClock = 0;
    clearScrubRefresh();
    void refreshPlayability(currentPlayTick());
    updateButtons();
    return;
  }
  // In check or after the battle, playback loops across the interesting stretch, so it starts at its beginning.
  if (state.over || (Array.isArray(state.inCheck) && state.inCheck.some(Boolean))) startLoopFromRange();
  else {
    battlePlaying = true;
    scrubTarget = null;
    resetViewToNow();
  }
  updateButtons();
});

$('battleCompleteReview').addEventListener('click', () => startReviewLoop());
$('battleCompleteContinue').addEventListener('click', () => {
  if (battleInMatch) void returnToMatchFromDuel();
  else returnToBattleSelect();
});
$('battleCompleteToggle').addEventListener('click', () => {
  if (state && state.over) showBattleCompletion();
});

/* ---------------------------------------------------------------- match --- */

const matchLotNodes = new Map();
const benchCards = new Map();
const rivalNodes = new Map();
let lastEventSeq = -1;
let tickerText = '';
let overlayLotId = null;
let overlayUnitId = null;
let summonCost = 5;
let matchFxFloor = '';

function unitModel(unit, hidden = false) {
  return cardModel(hidden ? UNSEEN_CARD : unit.battleCard, { xp: unit ? unit.xp : null, hidden, id: unit ? `u${unit.id}` : '' });
}

/** What a hidden lot shows: nothing about the card until a bid reveals it. */
const UNSEEN_CARD = { id: 'unseen', name: 'Unseen', color: 'purple', rarity: 'foundational', level: 1, energyCost: 0, effects: [], effectDetails: [] };

function openPopover(id) {
  for (const pop of document.querySelectorAll('.popover')) pop.classList.toggle('hidden', pop.id !== id || !pop.classList.contains('hidden'));
}

function closePopovers() {
  for (const pop of document.querySelectorAll('.popover')) pop.classList.add('hidden');
}

function lotOf(id) {
  return matchState ? (matchState.lots ?? []).find((lot) => lot.id === id) ?? null : null;
}

function lotBidAction(lot) {
  if (!lot || lot.sellerId === matchState.playerId) return null;
  return {
    label: `${lot.yourBid ? 'Raise to' : 'Bid'} $${lot.nextBid}`,
    kind: 'primary',
    disabled: !lot.canBid || Boolean(matchState.duel) || Boolean(matchState.ended),
    title: lot.canBid ? `${lot.yourBid ? 'Raise to' : 'Bid'} $${lot.nextBid} on this lot` : 'Bidding is not available for the next amount right now.',
    run: () => {
      if (!lot.canBid) return;
      const refs = matchLotNodes.get(lot.id);
      if (refs) refs.pausedUntil = performance.now() / 1000 + 1.8;
      matchStatusMessage = '';
      void dispatchMatch('bid', { lotId: lot.id, amount: lot.nextBid });
    },
  };
}

function lotStatus(lot) {
  if (lot.sellerId === matchState.playerId) return { text: `Your listing. ${lot.topBid ? `Top bid $${lot.topBid.amount}.` : 'No bids yet.'}`, tone: 'info' };
  if (!lot.revealed && lot.hidden) return { text: 'Unseen until someone rivals the bid.', tone: 'info' };
  if (lot.topBid) return { text: `Top bid $${lot.topBid.amount} by ${lot.topBid.name}${lot.yourBid ? ' (you)' : ''}. Closes in ${lot.bidGapRemaining} ticks without a higher bid.`, tone: lot.yourBid ? 'ok' : 'info' };
  return { text: 'No bids yet. It leaves the auction unsold when this round closes.', tone: 'info' };
}

/** Open a lot in the shared overlay: its card, what it does, and the one-tap bid. */
function openLotOverlay(lotId, anchor = null) {
  const lot = lotOf(lotId);
  if (!lot) {
    if (overlayLotId === lotId) overlay.hide();
    overlayLotId = null;
    return;
  }
  overlayLotId = lotId;
  overlayUnitId = null;
  const node = matchLotNodes.get(lotId)?.node ?? anchor;
  const hidden = lot.hidden || !lot.unit;
  const unit = hidden ? null : lot.unit;
  const action = lotBidAction(lot);
  overlay.show({
    view: hidden ? UNSEEN_CARD : unit.battleCard,
    extra: { xp: unit ? unit.xp : null, hidden, id: `u${unit ? unit.id : 0}` },
    mode: 'pinned',
    anchor: node,
    key: `lot|${lot.id}|${unit ? `${unit.name}:${unit.xp}` : 'hidden'}|${lot.topBid?.amount ?? 0}|${lot.yourBid ? 1 : 0}|${action?.disabled ? 0 : 1}`,
    status: lotStatus(lot),
    actions: action ? [action] : [],
    onClose: () => {
      overlayLotId = null;
      overlay.hide();
    },
  });
}

const capitalise = (text) => (text ? text[0].toUpperCase() + text.slice(1) : '');

/** Open a bench card in the shared overlay, with everything the player may do to it. */
function openUnitOverlay(unitId) {
  const human = (matchState?.players ?? []).find((player) => player.isYou);
  const unit = human?.bench.find((card) => card.id === unitId);
  if (!unit) {
    overlayUnitId = null;
    overlay.hide();
    return;
  }
  overlayUnitId = unitId;
  overlayLotId = null;
  const canAct = Boolean(matchState.human && matchState.human.canAct && !matchState.duel && !matchState.ended);
  const canDelete = !matchState.ended && !matchState.duel;
  const refund = Number(unit.deleteRefund) || 0;
  const xpPool = Number(unit.deleteXpPool) || 0;
  const isAuctioneer = Boolean(human.isAuctioneer);

  // Listing is what the auctioneer's seat is for, so it is the main action.
  // For everyone else it stays on screen, switched off, so the rule can be seen.
  const list = isAuctioneer
    ? {
        label: 'List in the auction',
        kind: 'primary',
        disabled: !canAct,
        title: 'Put this card up for auction. The final bid is paid to you.',
        run: () => {
          overlay.hide();
          overlayUnitId = null;
          void dispatchMatch('list', { unitId });
        },
      }
    : { label: 'List in the auction', kind: '', disabled: true, title: 'Only the auctioneer may list a bench card.', run: () => {} };
  const notes = [
    isAuctioneer
      ? 'The final bid is paid to you. A listed card nobody bids on is lost when the round closes.'
      : 'Only the auctioneer can list a bench card in the auction.',
  ];
  const status = `${capitalise(unit.rarity)} ${unit.color} card · takes ${unit.benchSlots} bench slot${unit.benchSlots === 1 ? '' : 's'} · ${unit.xp} of 100 experience toward level ${unit.level + 1}`;
  overlay.show({
    view: unit.battleCard,
    extra: { xp: unit.xp, id: `u${unit.id}` },
    mode: 'pinned',
    anchor: benchCards.get(unitId)?.ref.el ?? null,
    key: `unit|${unit.id}|${unit.name}|${unit.xp}|${unit.level}|${isAuctioneer ? 1 : 0}|${canAct ? 1 : 0}|${canDelete ? 1 : 0}`,
    status: { text: status, tone: 'info' },
    actions: [list],
    notes,
    // Deleting is final and happens at once. It sits apart from the main action,
    // at the foot of the sheet, where nothing else is reached for.
    danger: {
      label: refund > 0 ? `Delete this card · +$${refund}` : 'Delete this card',
      note: refund > 0 ? `Returns $${refund} to you and gives ${xpPool} experience to your remaining cards.` : `Gives ${xpPool} experience to your remaining cards.`,
      disabled: !canDelete,
      run: () => {
        overlay.hide();
        overlayUnitId = null;
        void dispatchMatch('delete', { unitId });
      },
    },
    onClose: () => {
      overlayUnitId = null;
      overlay.hide();
    },
  });
}

function createLotNode(lot) {
  const node = makeEl('article', 'lot');
  node.dataset.lotId = String(lot.id);
  node.tabIndex = 0;
  const card = createCard(unitModel(lot.unit, lot.hidden), {}, '');
  const status = makeEl('div', 'lot-status');
  const button = makeEl('button', 'btn small lot-bid');
  button.type = 'button';
  bindPress(button, () => {
    const current = lotOf(lot.id);
    if (!current) return;
    const action = lotBidAction(current);
    if (action) action.run();
  });
  node.append(card.el, status, button);
  const refs = {
    node,
    card,
    status,
    button,
    hover: false,
    focus: false,
    key: '',
    angle: allocateOrbitAngle(),
    pausedUntil: 0,
    /** Set when the player has dragged this lot off its ring: where it was put, as a share of the stage. */
    placed: null,
    lastBidFx: 0,
  };
  node.__refs = refs;
  const refresh = () => {
    const active = refs.hover || refs.focus;
    if (active) {
      const current = lotOf(lot.id);
      if (current && overlayLotId === null && overlayUnitId === null) {
        const hidden = current.hidden || !current.unit;
        matchHoverLotId = lot.id;
        overlay.show({
          view: hidden ? UNSEEN_CARD : current.unit.battleCard,
          extra: { xp: hidden ? null : current.unit.xp, hidden, id: `u${hidden ? 0 : current.unit.id}` },
          mode: 'peek',
          anchor: node,
          key: `peek|${current.id}|${hidden ? 'h' : `${current.unit.name}:${current.unit.xp}`}`,
          status: lotStatus(current),
          onClose: () => overlay.hide(),
        });
      }
    } else if (matchHoverLotId === lot.id) {
      matchHoverLotId = null;
      if (overlay.mode === 'peek') overlay.hide();
    }
  };
  node.addEventListener('pointerenter', (event) => {
    if (event.pointerType === 'touch') return;
    refs.hover = true;
    refresh();
  });
  node.addEventListener('pointerleave', (event) => {
    if (event.pointerType === 'touch') return;
    refs.hover = false;
    refresh();
  });
  node.addEventListener('focusin', (event) => {
    // A mouse click gives focus too. Only focus reached by keyboard is a request to read the card.
    let keyboard = true;
    try {
      keyboard = event.target.matches(':focus-visible');
    } catch (error) {
      keyboard = true;
    }
    if (!keyboard) return;
    refs.focus = true;
    refresh();
  });
  node.addEventListener('focusout', (event) => {
    if (event.relatedTarget && node.contains(event.relatedTarget)) return;
    refs.focus = false;
    refresh();
  });
  // Drag to move a lot. It leaves its ring at once and stays where it is put;
  // dropped back on the ring it orbits again from that point.
  let drag = null;
  let swallowClick = false;
  const stageRect = () => $('matchStage').getBoundingClientRect();
  node.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (event.target.closest('button')) return;
    const rect = node.getBoundingClientRect();
    const stage = stageRect();
    drag = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      moved: false,
      // The lot keeps the point it was held by instead of jumping under the finger.
      offX: (rect.left + rect.width / 2 - stage.left) / stage.width - event.clientX / stage.width,
      offY: (rect.top + rect.height / 2 - stage.top) / stage.height - event.clientY / stage.height,
    };
    try {
      node.setPointerCapture(event.pointerId);
    } catch (error) {
      /* the pointer may not support capture */
    }
  });
  node.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    if (!drag.moved) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
      drag.moved = true;
      refs.hover = false;
      refs.focus = false;
      if (overlay.mode === 'peek') overlay.hide();
      node.classList.add('is-dragging');
      node.classList.remove('is-placed');
    }
    const stage = stageRect();
    refs.placed = { fx: event.clientX / stage.width + drag.offX, fy: event.clientY / stage.height + drag.offY };
    event.preventDefault();
    updateMatchOrbit(performance.now() / 1000, 0);
  });
  const endDrag = (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const moved = drag.moved;
    drag = null;
    try {
      node.releasePointerCapture(event.pointerId);
    } catch (error) {
      /* ignore */
    }
    if (!moved) return;
    // This was a drag, not a tap: do not open the card as well.
    swallowClick = true;
    node.classList.remove('is-dragging');
    const stage = stageRect();
    const rect = node.getBoundingClientRect();
    const at = { x: rect.left + rect.width / 2, y: rect.top };
    const onRing = refs.placed ? orbitAngleAt(orbitGeometry(stage.width, stage.height), refs.placed) : null;
    if (onRing !== null) {
      refs.angle = onRing;
      refs.placed = null;
      fx.ring(at.x, at.y + rect.height / 2, { color: T.cyan, r1: 70, squash: 0.6 });
      fx.text(at.x, at.y - 8, 'ORBITING', { color: T.cyan, size: 13, rise: 30, life: 1 });
    } else {
      node.classList.add('is-placed');
      fx.burst(at.x, at.y + rect.height / 2, { color: T.cyan, count: 8, speed: 120 });
      fx.text(at.x, at.y - 8, 'PLACED · DROP ON THE RING TO ORBIT', { color: '#b3a3d6', size: 11, rise: 26, life: 1.4 });
    }
  };
  node.addEventListener('pointerup', endDrag);
  node.addEventListener('pointercancel', endDrag);
  node.addEventListener(
    'click',
    (event) => {
      if (!swallowClick) return;
      swallowClick = false;
      event.stopPropagation();
      event.preventDefault();
    },
    true,
  );
  node.addEventListener('click', (event) => {
    if (event.target.closest('button')) return;
    if (overlayLotId === lot.id) return;
    openLotOverlay(lot.id, node);
  });
  node.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    if (event.target !== node) return;
    event.preventDefault();
    openLotOverlay(lot.id, node);
  });
  return refs;
}

function updateLotNode(refs, lot) {
  const hidden = lot.hidden || !lot.unit;
  const unit = hidden ? null : lot.unit;
  const key = `${hidden ? 'h' : `${unit.name}:${unit.xp}:${unit.level}`}|${lot.hidden ? 1 : 0}`;
  if (key !== refs.key) {
    refs.key = key;
    paint(refs.card, unitModel(unit, hidden), {});
  }
  const yourListing = lot.sellerId === matchState.playerId;
  const text = yourListing ? 'Your listing' : lot.topBid ? `$${lot.topBid.amount} · ${lot.topBid.name}${lot.yourBid ? ' · you lead' : ''}` : hidden ? 'Unseen' : 'No bids';
  if (refs.status.textContent !== text) refs.status.textContent = text;
  refs.status.classList.toggle('quiet', !lot.topBid && !yourListing);
  const action = lotBidAction(lot);
  refs.button.classList.toggle('hidden', !action);
  refs.button.classList.toggle('yours', Boolean(lot.yourBid));
  const label = action ? action.label : '';
  if (refs.button.textContent !== label) refs.button.textContent = label;
  refs.button.disabled = !action || action.disabled;
  refs.button.title = action ? action.title : 'You listed this card; you cannot bid on it.';
  refs.node.title = hidden ? 'Unseen unit' : `${unit.name} · ${unit.rarity} · level ${unit.level}`;
  // A new bid is called out at the lot, in the bidder's colour.
  const top = lot.topBid;
  const node = refs.node;
  const anchor = () => {
    const rect = node.getBoundingClientRect();
    return rect.width ? { x: rect.left + rect.width / 2, y: rect.top - 30 } : null;
  };
  const change = fx.track(`m:lot:${matchId}:${lot.id}:bid`, top ? top.playerId * 100000 + top.amount : 0, null);
  if (change && top) {
    const bidder = (matchState.players ?? []).find((player) => player.id === top.playerId);
    const at = anchor();
    if (at && performance.now() - (refs.lastBidFx || 0) > 420) {
      refs.lastBidFx = performance.now();
      fx.text(at.x, at.y, `${top.name} $${top.amount}`, { color: bidder ? HEX[bidder.primary] : T.warn, size: 15, rise: 40, life: 1, drift: 0 });
      fx.burst(at.x, at.y, { color: T.warn, count: 8, speed: 150 });
    }
  }
  void yourListing;
}

function renderMatchLots() {
  const container = $('matchLots');
  if (!container || !matchState) return;
  const lots = matchState.lots ?? [];
  const live = new Set(lots.map((lot) => lot.id));
  for (const [id, refs] of [...matchLotNodes.entries()]) {
    if (live.has(id)) continue;
    // Remember where an unsold lot stood so its loss can be shown there.
    const rect = refs.node.getBoundingClientRect();
    lastLotPoint.set(id, { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, until: performance.now() + 2500 });
    disposeCard(refs.card);
    refs.node.remove();
    matchLotNodes.delete(id);
    if (overlayLotId === id && overlay.isOpen) overlay.hide();
    if (matchHoverLotId === id) {
      matchHoverLotId = null;
      if (overlay.mode === 'peek') overlay.hide();
    }
  }
  for (const lot of lots) {
    let refs = matchLotNodes.get(lot.id);
    if (!refs) {
      refs = createLotNode(lot);
      matchLotNodes.set(lot.id, refs);
      const rect = $('matchStage').getBoundingClientRect();
      fx.burst(rect.left + rect.width / 2, rect.top + rect.height * 0.5, { color: T.magenta, count: 16, speed: 200 });
      fx.glitchScreen(0.2);
    }
    if (refs.node.parentNode !== container) container.append(refs.node);
    updateLotNode(refs, lot);
  }
  $('matchOrbitEmpty').classList.toggle('hidden', lots.length > 0);
  updateMatchOrbit(performance.now() / 1000, 0);
}

const lastLotPoint = new Map();

/** Pick a fresh orbit angle farthest from the current angles of existing lots. */
function allocateOrbitAngle() {
  const existing = [];
  for (const refs of matchLotNodes.values()) if (Number.isFinite(refs.angle)) existing.push(refs.angle);
  if (existing.length === 0) return -1.05;
  let best = -Math.PI / 2;
  let bestDistance = -1;
  const candidates = 72;
  for (let i = 0; i < candidates; i++) {
    const angle = -Math.PI / 2 + (i / candidates) * Math.PI * 2;
    let nearest = Infinity;
    for (const other of existing) {
      const apart = Math.hypot(Math.cos(angle) - Math.cos(other), (Math.sin(angle) - Math.sin(other)) * 0.56);
      if (apart < nearest) nearest = apart;
    }
    if (nearest > bestDistance + 1e-9) {
      bestDistance = nearest;
      best = angle;
    }
  }
  return best;
}

/** The ring the lots orbit on, and the room a lot needs, for the stage as it is now. */
function orbitGeometry(width, height) {
  const compact = width < 640;
  const lotW = compact ? 124 : 156;
  const lotH = lotW * 1.4 + 52;
  const top = compact ? 168 : 118;
  const bottom = ($('matchBenchTray').classList.contains('open') ? lotH * 0.62 : 0) + 78;
  const mid = (top + (height - bottom)) / 2 + (compact ? 0 : 10);
  const rx = Math.max(90, Math.min(width * 0.4, width / 2 - lotW / 2 - 10));
  const ry = Math.max(56, Math.min((height - bottom - top) * 0.46, (height - bottom - top) / 2 - lotH * 0.42));
  return { width, height, lotW, lotH, mid, rx, ry };
}

/** The angle on the ring nearest to a point of the stage, or null when the point is off the ring. */
function orbitAngleAt(geometry, placed) {
  const ux = ((placed.fx - 0.5) * geometry.width) / geometry.rx;
  const uy = (placed.fy * geometry.height - geometry.mid) / geometry.ry;
  if (Math.abs(Math.hypot(ux, uy) - 1) * Math.min(geometry.rx, geometry.ry) > 34) return null;
  return Math.atan2(uy, ux);
}

/**
 * Each lot keeps its own angle and pause; a lot is never moved because another
 * arrived or left. A lot the player has dragged off the ring stands where it
 * was put until it is dragged back onto the ring.
 */
function updateMatchOrbit(seconds, dt) {
  if (!matchState || activeView !== 'match') return;
  const stage = $('matchStage');
  const lots = matchState.lots ?? [];
  const rect = stage.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  const g = orbitGeometry(rect.width, rect.height);
  for (const lot of lots) {
    const refs = matchLotNodes.get(lot.id);
    if (!refs) continue;
    if (refs.placed) {
      const x = clamp(refs.placed.fx * g.width, g.lotW / 2 + 6, g.width - g.lotW / 2 - 6);
      const y = clamp(refs.placed.fy * g.height, g.lotH / 2 + 6, g.height - g.lotH / 2 - 6);
      refs.node.style.transform = `translate(-50%, -50%) translate(${(x - g.width / 2).toFixed(1)}px, ${(y - g.height / 2).toFixed(1)}px)`;
      refs.node.style.zIndex = '32';
      refs.node.style.opacity = '1';
      refs.node.style.setProperty('--lot-w', `${g.lotW}px`);
      continue;
    }
    const paused = refs.hover || refs.focus || overlayLotId === lot.id || seconds < (refs.pausedUntil || 0);
    if (!reducedMotion() && !paused && dt > 0) refs.angle = (refs.angle + dt * 0.15) % (Math.PI * 2);
    const angle = refs.angle;
    const x = Math.cos(angle) * g.rx;
    const y = Math.sin(angle) * g.ry;
    const front = (Math.sin(angle) + 1) / 2;
    const scale = 0.8 + 0.2 * front;
    const lift = overlayLotId === lot.id ? 1.08 : 1;
    refs.node.style.transform = `translate(-50%, -50%) translate(${x.toFixed(1)}px, ${(y + g.mid - g.height / 2).toFixed(1)}px) scale(${(scale * lift).toFixed(3)})`;
    refs.node.style.zIndex = String(10 + Math.round(front * 10));
    refs.node.style.opacity = (0.74 + 0.26 * front).toFixed(3);
    refs.node.style.setProperty('--lot-w', `${g.lotW}px`);
  }
}

function renderMatchRivals() {
  const container = $('matchPlayers');
  if (!container || !matchState) return;
  const players = matchState.players ?? [];
  const human = players.find((player) => player.isYou);
  const lowestRival = Math.min(...players.filter((player) => !player.eliminated && !player.isYou).map((player) => player.towerLevel), 99);
  const live = new Set(players.map((player) => player.id));
  for (const [id, node] of [...rivalNodes.entries()]) {
    if (!live.has(id)) {
      node.remove();
      rivalNodes.delete(id);
    }
  }
  for (const player of players) {
    let node = rivalNodes.get(player.id);
    if (!node) {
      node = makeEl('button', 'rival');
      node.type = 'button';
      node.innerHTML = `<div class="rival-top"><canvas></canvas><span class="rival-name"></span><span class="rival-lv"></span></div>
        <div class="rival-pips"></div>
        <div class="rival-row"><span class="rival-money"></span><span class="rival-bench"></span></div>
        <span class="rival-risk hidden"></span>`;
      paintCrystal(node.querySelector('canvas'), player.primary, player.secondary, 18);
      const pips = node.querySelector('.rival-pips');
      for (let i = 0; i < Math.max(1, matchState.maxLives); i++) pips.append(makeEl('i'));
      node.addEventListener('click', () => openDrawer('matchTargetsDrawer'));
      rivalNodes.set(player.id, node);
      container.append(node);
    }
    node.classList.toggle('you', Boolean(player.isYou));
    node.classList.toggle('auctioneer', Boolean(player.isAuctioneer) && !player.eliminated);
    node.classList.toggle('gone', Boolean(player.eliminated));
    node.style.setProperty('--rc', HEX[player.primary] ?? '#ffffff');
    node.querySelector('.rival-name').textContent = player.name;
    node.querySelector('.rival-lv').textContent = `L${player.towerLevel}`;
    const pipEls = node.querySelectorAll('.rival-pips i');
    pipEls.forEach((pip, index) => pip.classList.toggle('lost', index >= Math.max(0, player.lives)));
    node.querySelector('.rival-money').textContent = `$${player.money}`;
    node.querySelector('.rival-bench').textContent = `${player.benchLoad}/${player.benchSlots} bench`;
    // The stakes are readable before any duel: when a loss would cost a life.
    const risk = node.querySelector('.rival-risk');
    const atRisk = player.isYou && !player.eliminated && !matchState.ended && (player.bottomLossCostsLife || player.towerLevel > lowestRival);
    risk.classList.toggle('hidden', !atRisk);
    if (atRisk) risk.textContent = player.bottomLossCostsLife ? 'A LOSS COSTS A LIFE' : 'A LOSS BELOW COSTS A LIFE';
    node.title = `${player.characterName}, ${player.characterTitle}. Tower level ${player.towerLevel}, ${player.towerProgress} of ${player.nextAscendCost} paid. ${player.lives} lives.`;
    const marker = () => towerView.markers().get(player.id) ?? null;
    fx.track(`m:${matchId}:p${player.id}:lives`, player.lives, marker, { gain: T.good, loss: T.bad, gainColor: T.good, lossColor: T.bad, glitch: true, size: 20, format: (n) => `LIFE ${n}`, cooldown: 0 });
    fx.track(`m:${matchId}:p${player.id}:level`, player.towerLevel, marker, { gain: T.cyan, loss: T.bad, gainColor: T.cyan, lossColor: T.bad, format: (n) => `TOWER ${n}`, size: 15, cooldown: 0 });
    fx.track(`m:${matchId}:p${player.id}:money`, player.money, player.isYou ? $('wallet') : () => marker(), {
      gain: T.warn,
      loss: '#ffb0c0',
      gainColor: T.warn,
      lossColor: T.bad,
      format: (n) => `$${n}`,
      cooldown: 140,
      size: 15,
    });
  }
}

function renderMatchBench() {
  const container = $('matchBench');
  const human = (matchState?.players ?? []).find((player) => player.isYou);
  if (!container || !human) return;
  const info = $('matchBenchInfo');
  const benchCount = human.bench.length;
  const extra = Math.max(0, (human.benchLoad ?? 0) - benchCount);
  const infoText = `${human.benchLoad}/${human.benchSlots}${extra > 0 ? ` (${extra} extra)` : ''}`;
  if (info.textContent !== infoText) info.textContent = infoText;
  const live = new Set(human.bench.map((unit) => unit.id));
  for (const [id, entry] of [...benchCards.entries()]) {
    if (live.has(id)) continue;
    disposeCard(entry.ref);
    entry.wrap.remove();
    benchCards.delete(id);
  }
  const canAct = Boolean(matchState.human && matchState.human.canAct && !matchState.duel && !matchState.ended);
  for (const unit of human.bench) {
    let entry = benchCards.get(unit.id);
    if (!entry) {
      const ref = createCard(unitModel(unit), {});
      ref.el.classList.add('bench-card');
      ref.el.tabIndex = 0;
      ref.el.setAttribute('role', 'button');
      // A tap on the card opens it: its details, and delete at the foot of the sheet.
      ref.el.addEventListener('click', () => openUnitOverlay(unit.id));
      // The auctioneer lists a card with one tap on the card itself.
      const listButton = makeEl('button', 'btn small card-list');
      listButton.type = 'button';
      listButton.textContent = 'List';
      listButton.title = 'Put this card up for auction with one tap. The final bid is paid to you.';
      listButton.addEventListener('click', (event) => {
        event.stopPropagation();
        void dispatchMatch('list', { unitId: unit.id }).then((result) => {
          if (result && result.error) return;
          const rect = listButton.getBoundingClientRect();
          fx.text(rect.left + rect.width / 2, rect.top - 6, 'LISTED', { color: T.warn, size: 14, rise: 40, life: 1.1 });
          flashMatchStatus(`${unit.name} is up for auction`);
        });
      });
      listButton.addEventListener('keydown', (event) => event.stopPropagation());
      const wrap = makeEl('div', 'bench-item');
      wrap.append(ref.el, listButton);
      container.append(wrap);
      benchCards.set(unit.id, { ref, wrap, listButton, key: '' });
      ref.el.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          openUnitOverlay(unit.id);
        }
      });
      const rect = ref.el.getBoundingClientRect();
      fx.motes(rect.left + rect.width / 2 || window.innerWidth / 2, rect.top || window.innerHeight - 120, { count: 12, color: HEX[unit.color] ?? T.magenta });
    }
    entry = benchCards.get(unit.id);
    entry.listButton.classList.toggle('hidden', !(human.isAuctioneer && canAct));
    const key = `${unit.name}|${unit.xp}|${unit.level}`;
    if (key !== entry.key) {
      entry.key = key;
      paint(entry.ref, unitModel(unit), {});
    }
    entry.ref.el.title = `${unit.name} · ${unit.rarity} · level ${unit.level}${unit.xp ? ` · ${unit.xp}/100 to the next level` : ''}. Tap to read it.`;
    // Experience and levels never change quietly on a card.
    const progress = unit.level * 100 + unit.xp;
    const before = fx.value(`m:${matchId}:u${unit.id}:xp`);
    const anchor = () => entry.ref.el;
    fx.track(`m:${matchId}:u${unit.id}:xp`, progress, null, { silent: true });
    if (before !== undefined && progress !== before) {
      const rect = entry.ref.el.getBoundingClientRect();
      const at = rect.width ? { x: rect.left + rect.width / 2, y: rect.top + 8 } : null;
      if (at) {
        if (Math.floor(progress / 100) > Math.floor(before / 100)) {
          fx.text(at.x, at.y, `LEVEL ${unit.level}`, { color: RARITY[unit.rarity]?.accent ?? T.cyan, size: 17, rise: 54, life: 1.5, glitch: true });
          fx.ring(at.x, at.y + 30, { color: T.cyan, r1: 70 });
          void anchor;
        } else {
          fx.text(at.x, at.y, `+${progress - before} XP`, { color: T.good, size: 13, rise: 44, life: 1.1 });
        }
      }
    }
  }
  if (human.bench.length === 0 && !container.querySelector('.tray-note')) container.append(makeEl('p', 'tray-note', 'Your bench is empty. Win lots in the auction or summon an unseen card.'));
  else if (human.bench.length > 0) container.querySelector('.tray-note')?.remove();
}

function renderMatchPriority() {
  const container = $('matchPriority');
  if (!container || !matchState) return;
  const order = Array.isArray(matchState.priority) ? matchState.priority : [];
  const byId = new Map((matchState.players ?? []).map((player) => [player.id, player]));
  const editable = matchState.phase === 'auction' && !matchState.ended && !matchState.duel;
  const rows = order.map((id, index) => {
    const player = byId.get(id);
    const row = makeEl('div', 'priority-row');
    const portrait = makeEl('canvas');
    if (player) paintCrystal(portrait, player.primary, player.secondary, 18);
    const name = makeEl('div', 'priority-name', player ? player.name : `#${id}`);
    if (player) name.append(makeEl('small', '', `Tower L${player.towerLevel} · ${player.lives} lives${player.towerLevel < (matchState.players ?? []).find((p) => p.isYou)?.towerLevel ? ' · beating you costs you a life' : ''}`));
    const up = makeEl('button', 'icon-btn');
    up.type = 'button';
    up.innerHTML = svgIcon('up', 16);
    up.setAttribute('aria-label', `Attack ${player ? player.name : id} earlier`);
    up.disabled = !editable || index === 0;
    bindPress(up, () => {
      if (index === 0 || up.disabled) return;
      const next = [...order];
      [next[index - 1], next[index]] = [next[index], next[index - 1]];
      void dispatchMatch('priority', { order: next });
    });
    const down = makeEl('button', 'icon-btn');
    down.type = 'button';
    down.innerHTML = svgIcon('down', 16);
    down.setAttribute('aria-label', `Attack ${player ? player.name : id} later`);
    down.disabled = !editable || index === order.length - 1;
    bindPress(down, () => {
      if (index === order.length - 1 || down.disabled) return;
      const next = [...order];
      [next[index], next[index + 1]] = [next[index + 1], next[index]];
      void dispatchMatch('priority', { order: next });
    });
    row.append(portrait, name, up, down);
    return row;
  });
  fillContainer(container, rows);
}

/** Event text is written in the third person. The human is called "You", which takes different verb forms. */
const YOU_VERBS = {
  is: 'are', was: 'were', has: 'have', wins: 'win', loses: 'lose', bids: 'bid', earns: 'earn', pays: 'pay', puts: 'put',
  buys: 'buy', keeps: 'keep', takes: 'take', gives: 'give', goes: 'go', does: 'do', attacks: 'attack', defends: 'defend',
  lists: 'list', leads: 'lead', holds: 'hold', needs: 'need', plays: 'play', summons: 'summon', deletes: 'delete',
  ascends: 'ascend', descends: 'descend', reaches: 'reach', escapes: 'escape', checkmates: 'checkmate', beats: 'beat',
};

function humanText(text) {
  return String(text)
    .replace(/\bYou's\b/g, 'Your')
    .replace(/\bYou (\w+)\b/g, (match, verb) => (YOU_VERBS[verb] ? `You ${YOU_VERBS[verb]}` : match));
}

function renderMatchEvents() {
  const container = $('matchEvents');
  if (!container || !matchState) return;
  const events = (matchState.events ?? []).slice(-40).reverse();
  const items = events.map((event) => {
    const item = makeEl('li', `ev-${event.type}`);
    item.append(makeEl('span', 'ev-round', `R${event.round}`), document.createTextNode(humanText(event.text)));
    return item;
  });
  fillContainer(container, items);
}

/** Turn what just happened into effects: where it happened and what it cost. */
function emitMatchEvents() {
  if (!matchState) return;
  const events = (matchState.events ?? []).slice(-60);
  const fresh = lastEventSeq < 0 ? [] : events.filter((event) => event.seq > lastEventSeq);
  const last = events[events.length - 1];
  if (last) lastEventSeq = last.seq;
  if (!fresh.length) return;
  const centre = { x: window.innerWidth / 2, y: window.innerHeight * 0.42 };
  const marker = (id) => towerView.markers().get(id) ?? null;
  for (const event of fresh) {
    const at = event.data.player !== undefined ? marker(event.data.player) : null;
    switch (event.type) {
      case 'life-lost':
      case 'eliminated': {
        fx.glitchScreen(0.8);
        fx.flashScreen(T.bad, 0.2);
        fx.kick(0.6);
        if (at) {
          fx.shards(at.x, at.y + 10, { count: 16, color: '#ffb0c0', speed: 1.2 });
          fx.text(at.x, at.y - 6, event.type === 'eliminated' ? 'ELIMINATED' : 'LIFE LOST', { color: T.bad, size: 18, glitch: true, rise: 40, life: 1.5 });
        }
        break;
      }
      case 'ascend': {
        if (at) {
          fx.ring(at.x, at.y, { color: T.cyan, r1: 90 });
          fx.motes(at.x, at.y, { count: 22, color: T.cyan, speed: 1.4 });
          fx.text(at.x, at.y - 10, 'ASCENDED', { color: T.cyan, size: 17, rise: 60, life: 1.5 });
        }
        fx.chromaPulse(0.8);
        break;
      }
      case 'descend':
      case 'descent-shielded': {
        if (at) fx.shards(at.x, at.y, { count: 10, color: '#c9a7e8' });
        break;
      }
      case 'tower-collapse': {
        fx.kick(1.1);
        fx.glitchScreen(0.9);
        fx.shards(centre.x, window.innerHeight * 0.7, { count: 34, color: '#e9b7d3', speed: 1.6 });
        fx.text(centre.x, centre.y, 'THE TOWER COLLAPSES', { color: T.magenta, size: clamp(Math.round(window.innerWidth / 16), 20, 44), weight: 900, glitch: true, rise: 10, life: 2 });
        break;
      }
      case 'sold': {
        const buyer = marker(event.data.buyer);
        if (buyer) {
          fx.motes(buyer.x, buyer.y, { count: 14, color: T.warn });
          fx.text(buyer.x, buyer.y - 8, `WON $${event.data.amount}`, { color: T.warn, size: 14, rise: 48, life: 1.3 });
        }
        break;
      }
      case 'unit-destroyed': {
        const point = lastLotPoint.get(event.data.lot);
        if (point && performance.now() < point.until) {
          fx.shards(point.x, point.y, { count: 16, color: '#9a7fc8' });
          fx.text(point.x, point.y, 'UNSOLD', { color: T.muted, size: 14, rise: 36, life: 1.2 });
          fx.glitchScreen(0.3);
        }
        lastLotPoint.delete(event.data.lot);
        break;
      }
      case 'duel': {
        fx.kick(0.5);
        fx.chromaPulse(0.9);
        fx.text(centre.x, centre.y, 'DUEL', { color: '#ffffff', size: clamp(Math.round(window.innerWidth / 18), 18, 40), weight: 900, glitch: true, rise: 8, life: 1.3 });
        break;
      }
      case 'victory-reward': {
        const winner = marker(event.data.player);
        if (winner) fx.text(winner.x, winner.y - 4, `+$${event.data.money} · +${event.data.ascension} ASCENT`, { color: T.good, size: 14, rise: 52, life: 1.4 });
        break;
      }
      case 'round-winner': {
        if (at) {
          fx.burst(at.x, at.y, { color: T.warn, count: 26, speed: 300 });
          fx.text(at.x, at.y - 10, 'ROUND WON', { color: T.warn, size: 16, rise: 50, life: 1.5 });
        }
        break;
      }
      case 'escaped': {
        fx.glitchScreen(1);
        fx.flashScreen(T.cyan, 0.3);
        break;
      }
      default:
        break;
    }
  }
}

function defaultMatchStatus() {
  if (!matchState) return '';
  if (matchState.ended) {
    if (matchState.winnerName) return humanText(`${matchState.winnerName} escapes the Tower.`);
    return 'The match has ended.';
  }
  if (matchState.duel) return matchState.duel.over ? 'Duel ended. Returning to the Tower…' : 'Your duel is being fought.';
  if (matchState.phase === 'combat') return 'Combat: the duels of this round are being fought.';
  return matchStatusMessage;
}

function setMatchStatus(text, tone = '') {
  matchStatusMessage = text || '';
  const element = $('matchStatus');
  const next = defaultMatchStatus();
  if (element.textContent !== next) element.textContent = next;
  element.className = `toast ${tone}`;
}

function renderMatch() {
  if (!matchState) return;
  const phaseLabel =
    matchState.phase === 'auction'
      ? matchState.auctionOpen
        ? `Auction ${matchState.auctionTick}/${matchState.auctionTicks}`
        : 'Auction closed'
      : matchState.phase === 'combat'
        ? 'Combat'
        : 'Ended';
  const round = `Round ${matchState.round}`;
  if ($('matchRound').textContent !== round) $('matchRound').textContent = round;
  if ($('matchPhase').textContent !== phaseLabel) $('matchPhase').textContent = phaseLabel;
  const progress = matchState.phase === 'auction' && matchState.auctionOpen && matchState.auctionTicks > 0 ? clamp(matchState.auctionTick / matchState.auctionTicks, 0, 1) : 0;
  $('matchClock').style.transform = `scaleX(${(matchState.phase === 'auction' ? progress : 1 - progress).toFixed(3)})`;
  const human = (matchState.players ?? []).find((player) => player.isYou) ?? null;
  const canAct = Boolean(matchState.human && matchState.human.canAct && !matchState.duel && !matchState.ended);
  const ascend = $('matchAscend');
  const ascendLabel = `Ascend the Tower · ${human ? human.towerProgress : 0}/${human ? human.nextAscendCost : 0}`;
  if (ascend.textContent !== ascendLabel) ascend.textContent = ascendLabel;
  ascend.disabled = !(matchState.human && matchState.human.canAscend) || Boolean(matchState.duel) || matchState.ended;
  const points = Number(matchState.human?.buyAscensionPoints) || 0;
  const cost = Number(matchState.human?.buyAscensionCost) || 0;
  const buy = $('matchBuyAscension');
  const buyLabel = human && human.towerLevel >= matchState.maxTowerLevel ? 'Top of the Tower' : `Buy ${points} ascension point${points === 1 ? '' : 's'} · $${cost}`;
  if (buy.textContent !== buyLabel) buy.textContent = buyLabel;
  buy.disabled = !canAct || points <= 0;
  const summon = $('summonButton');
  summon.disabled = !canAct || !(matchState.human && matchState.human.freeBench > 0);
  summon.title = 'Pay to summon a card nobody has seen';
  if ($('summonAmount').textContent !== String(summonCost)) $('summonAmount').textContent = String(summonCost);
  $('matchAutoDefend').checked = Boolean(matchState.autoDefend);
  $('matchAutoDefend').disabled = matchState.ended || Boolean(matchState.duel);
  $('matchAutoAttack').checked = Boolean(matchState.autoAttack);
  $('matchAutoAttack').disabled = matchState.ended || Boolean(matchState.duel);
  const wallet = $('walletValue');
  const money = human ? Math.max(0, human.money) - (human.committed || 0) : 0;
  const held = $('walletHeld');
  const heldText = human && human.committed ? `${human.committed} on bids` : '';
  if (held.textContent !== heldText) held.textContent = heldText;
  if (wallet.textContent !== String(money)) {
    wallet.textContent = String(money);
    const plate = $('wallet');
    plate.classList.remove('bump');
    void plate.offsetWidth;
    plate.classList.add('bump');
  }
  $('wallet').title = human ? `$${human.money}${human.committed ? ` · $${human.committed} committed to bids` : ''}` : '';
  const tray = $('matchBenchTray');
  // Phones start with the bench folded so the players on the Tower stay in view.
  if (tray.dataset.user !== '1') tray.classList.toggle('open', window.innerWidth >= 760);
  towerView.setState(matchState);
  renderMatchRivals();
  renderMatchLots();
  renderMatchBench();
  if (!$('matchTargetsDrawer').classList.contains('hidden')) renderMatchPriority();
  if (!$('matchLogDrawer').classList.contains('hidden')) renderMatchEvents();
  emitMatchEvents();
  const latest = (matchState.events ?? [])[((matchState.events ?? []).length ?? 1) - 1];
  if (latest && latest.text !== tickerText) {
    tickerText = latest.text;
    $('matchTicker').textContent = humanText(tickerText);
  }
  if (!overlay.isOpen && sheetHome && sheetHome.moved) sheetHome.reset();
  // The pinned card overlay follows the match until it is closed.
  if (overlay.isOpen && overlay.mode === 'pinned') {
    if (overlayLotId !== null) openLotOverlay(overlayLotId);
    else if (overlayUnitId !== null) openUnitOverlay(overlayUnitId);
  }
  setMatchStatus(matchStatusMessage);
  if (matchState.ended) showMatchEnd();
}

function showMatchEnd() {
  if (matchEndShown || !matchState) return;
  matchEndShown = true;
  closePopovers();
  overlay.hide();
  const youWon = matchState.winnerId !== null && (matchState.players ?? []).find((player) => player.isYou)?.id === matchState.winnerId;
  const title = $('matchEndTitle');
  title.textContent = youWon ? 'You escape' : `${matchState.winnerName ?? 'Nobody'} escapes`;
  title.dataset.text = title.textContent;
  const body = $('matchEndBody');
  fillContainer(body, []);
  body.append(makeEl('p', 'result-reason', matchState.endReason === 'stalemate' ? 'The round limit was reached. The player highest on the Tower wins.' : 'The repeating eternity is left behind.'));
  const table = makeEl('div', 'result-section');
  table.append(makeEl('div', 'result-section-title', 'Final standings'));
  for (const player of matchState.players ?? []) {
    const row = makeEl('div', 'result-row');
    row.append(makeEl('span', 'who', `${player.name}${player.isYou ? ' (you)' : ''}`));
    row.append(makeEl('span', '', `Tower L${player.towerLevel} · ${Math.max(0, player.lives)} lives · $${player.money}`));
    table.append(row);
  }
  body.append(table);
  $('matchEnd').classList.remove('hidden');
  fx.glitchScreen(1);
  fx.flashScreen(youWon ? T.cyan : T.violet, 0.3);
}

function openDrawer(id) {
  closePopovers();
  if (id === 'matchTargetsDrawer') renderMatchPriority();
  if (id === 'matchLogDrawer') renderMatchEvents();
  for (const drawer of ['matchTargetsDrawer', 'matchLogDrawer']) $(drawer).classList.toggle('hidden', drawer !== id);
}

function closeDrawers() {
  for (const drawer of ['matchTargetsDrawer', 'matchLogDrawer']) $(drawer).classList.add('hidden');
  $('help').classList.add('hidden');
}

function runMatchCommand(task) {
  matchPending += 1;
  const next = matchChain.then(task, task);
  matchChain = next.then(
    () => {},
    () => {},
  );
  return next
    .catch((error) => {
      matchStatusMessage = `Match action failed: ${error}`;
      if (activeView === 'match') renderMatch();
      return { error: String(error) };
    })
    .finally(() => {
      matchPending -= 1;
    });
}

/** NETCODE SEAM, player action: a player only asks; the host decides and answers with state. */
function dispatchMatch(kind, payload = {}) {
  return runMatchCommand(() => matchHandle.dispatch(kind, payload));
}

async function openMatchBattle(duel) {
  if (!duel || !duel.battleId) return;
  activeDuelBattleId = duel.battleId;
  const result = await engine.state(duel.battleId);
  if (result.error) {
    activeDuelBattleId = null;
    matchStatusMessage = result.error;
    show('match');
    renderMatch();
    return;
  }
  await enterBattleSession(duel.battleId, result.state, true);
  updateBattleMatchBanner();
}

async function applyMatchState(nextState) {
  if (!nextState) return;
  matchState = nextState;
  updateMenuAvailability();
  if (matchState.ended) {
    if (activeView === 'match') renderMatch();
    return;
  }
  const duel = matchState.duel;
  if (duel && duel.battleId && duel.battleId !== activeDuelBattleId) {
    if (activeView === 'match') renderMatch();
    await openMatchBattle(duel);
    return;
  }
  if (activeView === 'match') renderMatch();
  if (duel && activeDuelBattleId === duel.battleId && activeView === 'battle' && state && state.over) {
    maybeShowBattleComplete();
  }
  if (!duel && activeDuelBattleId !== null && !battleInMatch) activeDuelBattleId = null;
}

matchHandle.setSnapshotProvider(() => (matchState ? { state: matchState } : null));
/**
 * Netcode seams for the match.
 *
 * The match is host-authoritative. One host runs the rules and tells every
 * player what happened; players only send actions. Against computer rivals
 * this browser is the host as well as a player, so each seam below has a local
 * stand-in. Networking replaces the stand-ins, not the flow around them:
 *
 *   Seam           Local stand-in (now)                   Networked (later)
 *   match clock    `hostTick` on this page's timer         the host's own timer; a player never ticks
 *   match state    the result of the local step           a snapshot from the host, received below
 *   player action  `dispatchMatch` to the local host      `dispatchMatch` over the link to the host
 *   other players  bots; remote actions are refused       map the sender to a seat and act for that seat
 *   human duel     `openMatchBattle` from the local queue the host names the fighters and the witness; each runs the same session
 */
const matchIsHostedHere = true;

/** NETCODE SEAM, match clock: the host steps the match. A joining client never calls this. */
function hostTick() {
  if (!matchIsHostedHere || !matchId || !matchState) return Promise.resolve({ error: 'this browser does not host the match' });
  return runMatchCommand(async () => {
    const result = await engine.matchAdvance(matchId, 1);
    if (result.error) {
      matchStatusMessage = result.error;
      if (activeView === 'match') renderMatch();
      return result;
    }
    matchStatusMessage = '';
    if (result.state) await applyMatchState(result.state);
    return result;
  });
}

matchHandle.onAction(async (action, context) => {
  if (!matchId) return { error: 'no match' };
  // Ticks come from the clock above. A player, local or remote, cannot step or hold the match.
  if (action.kind === 'advance') return { error: 'only the host may advance the match' };
  if (context.origin === 'remote') {
    // NETCODE SEAM, other players: a linked player's action arrives here with `context.from`.
    // Seat that player, then apply the action for that seat instead of the human's.
    return { error: 'remote players are not seated yet' };
  }
  const result = await engine.matchAct(matchId, { type: action.kind, ...action.payload });
  if (result && result.error) {
    matchStatusMessage = result.error;
    if (activeView === 'match') renderMatch();
    return result;
  }
  matchStatusMessage = '';
  if (result && result.state) await applyMatchState(result.state);
  return result;
});

/** NETCODE SEAM, match state: a player that does not host shows what the host sends, instead of ticking. */
matchHandle.onSnapshot((snapshot) => {
  if (matchIsHostedHere) return;
  const next = snapshot && typeof snapshot === 'object' ? snapshot.state : null;
  if (next) void applyMatchState(next);
});

/**
 * NETCODE SEAM, human duel: the match has reached a duel this player fights.
 * The local host has already built the battle session and registered it under
 * `battleId`. A networked host sends the same battle id, seed and sides to the
 * two fighters and the witness, and each of them runs this identical session.
 */
async function startTowerMatch() {
  const request = { seed: Math.floor(Math.random() * 1_000_000), players: rivalCount };
  const you = resolvePick(picks.you);
  if (you.character) request.character = you.character;
  else if (you.random) request.random = true;
  else request.archetype = you.color;
  const result = await engine.newMatch(request);
  if (result.error) {
    menuMessage(result.error);
    return;
  }
  matchId = result.match;
  matchState = result.state;
  matchStatusMessage = '';
  lockedCards = new Set();
  unlockedCards = new Set();
  matchChain = Promise.resolve();
  matchPending = 0;
  matchTickClock = 0;
  activeDuelBattleId = null;
  battleInMatch = false;
  session = null;
  state = null;
  frames = null;
  baseTops = null;
  stepResources = null;
  matchEndShown = false;
  lastEventSeq = -1;
  tickerText = '';
  summonCost = Number(result.state.minBid) || 5;
  for (const [id, refs] of matchLotNodes) {
    disposeCard(refs.card);
    refs.node.remove();
  }
  matchLotNodes.clear();
  for (const entry of benchCards.values()) {
    disposeCard(entry.ref);
    entry.wrap.remove();
  }
  benchCards.clear();
  fx.clear();
  fx.resetTracking();
  $('matchEnd').classList.add('hidden');
  $('matchBenchTray').dataset.user = '';
  renderMatch();
  show('match');
}

$('modeDuel').addEventListener('click', () => setMenuMode('duel'));
$('modeMatch').addEventListener('click', () => setMenuMode('tower'));

// Either side of the human's duels can be left to the bot.
$('matchAutoDefend').addEventListener('change', () => {
  if (!matchState) return;
  void dispatchMatch('autoDefend', { value: Boolean($('matchAutoDefend').checked) });
});
$('matchAutoAttack').addEventListener('change', () => {
  if (!matchState) return;
  void dispatchMatch('autoAttack', { value: Boolean($('matchAutoAttack').checked) });
});

$('matchAscend').addEventListener('click', () => {
  if (!matchState || matchState.ended || matchState.duel) return;
  closePopovers();
  void dispatchMatch('ascend', {});
});

$('matchBuyAscension').addEventListener('click', () => {
  if (!matchState || matchState.ended || matchState.duel) return;
  const points = Number(matchState.human?.buyAscensionPoints) || 0;
  if (points <= 0) return;
  void dispatchMatch('buyAscension', { points });
});

/**
 * Everything that floats in the auction view can be moved by its grip and
 * remembers where it was put. A double-tap on a grip puts the piece back.
 */
function flashMatchStatus(text, tone = 'good', duration = 1800) {
  matchStatusMessage = text;
  if (activeView === 'match') renderMatch();
  window.setTimeout(() => {
    if (matchStatusMessage === text) {
      matchStatusMessage = '';
      if (activeView === 'match') renderMatch();
    }
  }, duration);
}

const resetPiece = (name) => () => flashMatchStatus(`${name} put back`);
const movable = [
  { target: document.querySelector('.view-match .match-top'), gripOn: document.querySelector('.view-match .ribbon'), name: 'Rivals', key: 'rivals' },
  { target: $('matchBenchTray'), handle: $('benchToggle'), gripAt: 'end', name: 'Bench', key: 'bench' },
  { target: document.querySelector('.view-match .match-bar'), grip: $('wallet'), name: 'Actions', key: 'actions' },
  { target: overlay.frame, handle: overlay.head, name: 'Card', key: '', canDrag: () => overlay.mode === 'pinned' },
];
const pieces = [];
for (const piece of movable) {
  if (!piece.target) continue;
  const options = { handle: piece.handle ?? piece.grip ?? piece.target, key: piece.key, canDrag: piece.canDrag ?? null, onReset: resetPiece(piece.name) };
  // `grip` is both the handle and where the dots go; `gripOn` only takes the dots.
  if (piece.gripOn) addGrip(piece.gripOn);
  if (piece.grip) addGrip(piece.grip);
  if (piece.gripAt) addGrip(piece.target.querySelector('.tray-handle'), piece.gripAt);
  pieces.push(makeDraggable(piece.target, options));
}
// A card sheet opens in the middle again each time; its moved position is not kept.
const sheetHome = pieces.find((piece) => piece.element === overlay.frame) ?? null;

// Summoning is one tap: the buttons beside it only choose how much to pay.
$('matchMore').addEventListener('click', () => openPopover('matchMorePanel'));
function stepSummonAmount(change) {
  const min = Number(matchState?.minBid) || 5;
  summonCost = Math.max(min, summonCost + change);
  $('summonAmount').textContent = String(summonCost);
}
$('summonLess').addEventListener('click', () => stepSummonAmount(-1));
$('summonMore').addEventListener('click', () => stepSummonAmount(1));
$('summonButton').addEventListener('click', () => {
  if (!matchState || matchState.ended || matchState.duel) return;
  void dispatchMatch('summon', { amount: summonCost });
});

$('matchTargets').addEventListener('click', () => openDrawer('matchTargetsDrawer'));
$('matchLog').addEventListener('click', () => openDrawer('matchLogDrawer'));
$('matchEndClose').addEventListener('click', () => {
  $('matchEnd').classList.add('hidden');
  show('menu');
});
$('benchToggle').addEventListener('click', () => {
  const tray = $('matchBenchTray');
  tray.dataset.user = '1';
  tray.classList.toggle('open');
  tray.classList.contains('open');
  $('benchToggle').setAttribute('aria-expanded', String(tray.classList.contains('open')));
});
for (const cover of document.querySelectorAll('.cover')) {
  cover.addEventListener('click', (event) => {
    if (event.target === cover || event.target.closest('[data-close]')) {
      if (cover.id === 'battleComplete') {
        if (battleInMatch) void returnToMatchFromDuel();
        else hideBattleCompletion();
        return;
      }
      cover.classList.add('hidden');
    }
  });
}

/* ---------------------------------------------------------- fighter pick --- */

let menuMode = 'duel';
let rivalCount = 4;
let pickedSlot = 'you';
/** `archetype` (one colour), `named` (one of the sixteen) or `random` (uncoloured). */
const picks = { you: { kind: 'archetype', color: 'red' }, foe: { kind: 'archetype', color: 'yellow' } };

function resolvePick(pick) {
  if (pick.kind === 'named') return { character: pick.id };
  if (pick.kind === 'random') return { random: true };
  return { color: pick.color };
}

function namedPrimary(id) {
  return CHARACTERS.find((character) => character.id === id)?.primary ?? 'red';
}

/**
 * The opponent actually fought. A pick that is literally the same fighter as
 * yours (the same colour archetype, or the same named character) becomes the
 * first colour archetype that differs, so the two sides of a duel are never
 * identical. Any other pairing is kept exactly as picked.
 */
function resolveFoe() {
  const you = picks.you;
  const foe = picks.foe;
  if (you.kind === 'archetype' && foe.kind === 'archetype' && you.color === foe.color) {
    return { kind: 'archetype', color: COLORS.find((color) => color !== you.color) ?? 'yellow' };
  }
  if (you.kind === 'named' && foe.kind === 'named' && you.id === foe.id) {
    const primary = namedPrimary(you.id);
    return { kind: 'archetype', color: COLORS.find((color) => color !== primary) ?? 'yellow' };
  }
  return foe;
}

function menuMessage(text) {
  $('menuStatus').textContent = text || '';
}

function pickName(pick) {
  if (pick.kind === 'named') return CHARACTERS.find((character) => character.id === pick.id)?.name ?? 'Fighter';
  if (pick.kind === 'random') return 'Uncoloured';
  return `${colourName(pick.color)} archetype`;
}

function setMenuMode(mode) {
  menuMode = mode;
  for (const [id, name] of [['modeDuel', 'duel'], ['modeMatch', 'tower']]) {
    $(id).classList.toggle('on', name === mode);
    $(id).setAttribute('aria-selected', String(name === mode));
  }
  $('pickVs').classList.toggle('hidden', mode !== 'duel');
  $('slotFoe').classList.toggle('hidden', mode !== 'duel');
  $('rivalStep').classList.toggle('hidden', mode !== 'tower');
  $('start').textContent = mode === 'duel' ? 'Begin duel' : 'Enter the Tower';
  if (mode !== 'duel' && pickedSlot === 'foe') pickedSlot = 'you';
  renderMenu();
}

function renderSlot(id, pick, role) {
  const el = $(id);
  const named = pick.kind === 'named' ? CHARACTERS.find((character) => character.id === pick.id) : null;
  const primary = named ? named.primary : pick.kind === 'random' ? 'purple' : pick.color;
  const secondary = named ? named.secondary ?? null : null;
  const meta = named
    ? `${named.title} · ${named.body ? `${named.body.health ?? 300} hp · ${named.body.energy ?? 100} en · ${named.body.speed ?? 12} spd` : colourName(primary)}`
    : pick.kind === 'random'
      ? 'No colour identity · a fighter drawn at random'
      : `A fighter of pure ${colourName(primary)}`;
  const name = pick.kind === 'random' ? 'Uncoloured' : (named?.name ?? `${colourName(primary)}`);
  el.innerHTML = `<canvas aria-hidden="true"></canvas><span class="slot-role">${role}</span><span class="slot-name"></span><span class="slot-meta"></span>`;
  el.querySelector('.slot-name').textContent = name;
  el.querySelector('.slot-meta').textContent = meta;
  paintCrystal(el.querySelector('canvas'), primary, secondary, 30);
  el.classList.toggle('on', pickedSlot === (id === 'slotYou' ? 'you' : 'foe'));
}

function renderMenu() {
  renderSlot('slotYou', picks.you, menuMode === 'duel' ? 'You' : 'Your fighter');
  if (menuMode === 'duel') renderSlot('slotFoe', resolveFoe(), 'Opponent');
  $('rivalCount').textContent = String(rivalCount);
  for (const button of $('rivalStep').querySelectorAll('[data-step]')) button.disabled = Number(button.dataset.step) < 0 ? rivalCount <= 3 : rivalCount >= 8;
  const active = picks[pickedSlot];
  for (const orb of $('identityRow').children) {
    const kind = orb.dataset.kind;
    const on = kind === 'random' ? active.kind === 'random' : active.kind === 'archetype' && active.color === kind;
    orb.classList.toggle('on', on);
  }
  for (const tile of $('roster').children) tile.classList.toggle('on', active.kind === 'named' && active.id === tile.dataset.id);
}

function buildMenu() {
  const row = $('identityRow');
  for (const color of COLORS) {
    const orb = makeEl('button', 'orb');
    orb.type = 'button';
    orb.dataset.kind = color;
    orb.title = `A ${colourName(color)} archetype: a plain fighter of one colour`;
    const canvas = makeEl('canvas');
    paintCrystal(canvas, color, null, 30);
    orb.append(canvas, makeEl('span', '', colourName(color)));
    orb.addEventListener('click', () => {
      picks[pickedSlot] = { kind: 'archetype', color };
      renderMenu();
    });
    row.append(orb);
  }
  const any = makeEl('button', 'orb');
  any.type = 'button';
  any.dataset.kind = 'random';
  any.title = 'An uncoloured fighter drawn at random, with no colour identity';
  const anyCanvas = makeEl('canvas');
  paintCrystal(anyCanvas, 'purple', 'cyan', 30);
  any.append(anyCanvas, makeEl('span', '', 'Any'));
  any.addEventListener('click', () => {
    picks[pickedSlot] = { kind: 'random' };
    renderMenu();
  });
  row.append(any);

  const roster = $('roster');
  for (const character of CHARACTERS) {
    const tile = makeEl('button', 'fighter');
    tile.type = 'button';
    tile.dataset.id = character.id;
    tile.title = `${character.name}, ${character.title}. ${character.secondary ? `${colourName(character.primary)} and ${colourName(character.secondary)}.` : `${colourName(character.primary)}.`}`;
    const canvas = makeEl('canvas');
    paintCrystal(canvas, character.primary, character.secondary ?? null, 34);
    const name = makeEl('span', 'fighter-name', character.name);
    const title = makeEl('span', 'fighter-title', character.title);
    const ids = makeEl('span', 'fighter-id');
    for (const color of [character.primary, character.secondary].filter(Boolean)) {
      const bar = makeEl('i');
      bar.style.setProperty('--ic', HEX[color]);
      ids.append(bar);
    }
    tile.append(canvas, name, title, ids);
    tile.addEventListener('click', () => {
      picks[pickedSlot] = { kind: 'named', id: character.id };
      renderMenu();
    });
    roster.append(tile);
  }
  $('slotYou').addEventListener('click', () => {
    pickedSlot = 'you';
    renderMenu();
  });
  $('slotFoe').addEventListener('click', () => {
    pickedSlot = 'foe';
    renderMenu();
  });
  for (const button of $('rivalStep').querySelectorAll('[data-step]')) {
    button.addEventListener('click', () => {
      rivalCount = clamp(rivalCount + Number(button.dataset.step), 3, 8);
      renderMenu();
    });
  }
  renderMenu();
}

buildMenu();

/* --------------------------------------------------------------- views --- */

const menuPanel = $('menuPanel');
const menuButton = $('menuButton');

function updateMenuAvailability() {
  $('navResume').classList.toggle('hidden', !session);
  $('navMatch').classList.toggle('hidden', !matchId);
}

function setMenuOpen(open) {
  menuPanel.classList.toggle('hidden', !open);
  menuButton.classList.toggle('open', open);
  menuButton.setAttribute('aria-expanded', String(open));
  if (open) {
    hideInfoTip();
    updateMenuAvailability();
  }
}

let towerHintShown = false;

function show(view) {
  activeView = view;
  document.body.dataset.view = view;
  backdrop.setView(view);
  setMenuOpen(false);
  closePopovers();
  closeDrawers();
  overlay.hide();
  overlayLotId = null;
  overlayUnitId = null;
  hideInfoTip();
  for (const name of ['menu', 'battle', 'match']) $(name).classList.toggle('hidden', name !== view);
  if (view !== 'battle') clearPendingCardTaps();
  if (view === 'match') {
    towerView.resize();
    renderMatch();
    if (!towerHintShown && matchState && !matchState.ended) {
      towerHintShown = true;
      flashMatchStatus('Drag a lot to move it, and drop it back on its ring to orbit again. Drag a dotted grip to move a panel; tap a grip twice to put it back.', 'good', 9000);
    }
  }
  updateMenuAvailability();
}

menuButton.addEventListener('click', () => setMenuOpen(menuPanel.classList.contains('hidden')));
$('navResume').addEventListener('click', () => {
  if (session) show('battle');
  else setMenuOpen(false);
});
$('navMatch').addEventListener('click', () => {
  if (matchId && matchState) show('match');
  else setMenuOpen(false);
});
$('navHelp').addEventListener('click', () => {
  setMenuOpen(false);
  $('help').classList.remove('hidden');
});
$('navMenu').addEventListener('click', () => {
  show('menu');
});
if (typeof document.addEventListener === 'function') {
  document.addEventListener('pointerdown', (event) => {
    if (menuPanel.classList.contains('hidden')) return;
    const target = event.target;
    if (target === menuButton || target === menuPanel) return;
    if (menuButton.contains && menuButton.contains(target)) return;
    if (menuPanel.contains && menuPanel.contains(target)) return;
    setMenuOpen(false);
  }, true);
  document.addEventListener('pointerdown', (event) => {
    if (!event.target.closest || event.target.closest('.popover') || event.target.closest('#matchMore') || event.target.closest('#summonButton')) return;
    closePopovers();
  }, true);
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (!menuPanel.classList.contains('hidden')) {
      setMenuOpen(false);
      return;
    }
    if (overlay.isOpen) {
      overlay.requestClose();
      return;
    }
    if (cardTipOpen()) {
      hideInfoTip();
      return;
    }
    const openCover = document.querySelector('.cover:not(.hidden)');
    if (openCover) {
      if (openCover.id === 'battleComplete') {
        if (battleInMatch) void returnToMatchFromDuel();
        else hideBattleCompletion();
      } else openCover.classList.add('hidden');
      return;
    }
    if (selectedCard) cancelSelection(true);
  });
}

function cardTipOpen() {
  return !$('infoTip').classList.contains('hidden');
}

$('resetBattleView').addEventListener('click', () => battleBoard.resetView());
battleBoard.onOrbit = (yawDelta) => handleBattleOrbit(yawDelta);

/* ------------------------------------------------------ reading the fight --- */

/**
 * An opening. Time in the battle itself never slows: its clock belongs to the
 * host and to both fighters. What slows is this player's picture of it. When a
 * card that could not be played a tick ago can be played now, the picture
 * nearly stands still for a moment, long enough to tap the card and play it,
 * and then catches up with the battle.
 */
const OPENING_BASE_MS = 220;
const OPENING_PER_CARD_MS = 110;
const OPENING_MAX_MS = 900;
const OPENING_SPEED = 0.06;
const CATCH_UP_SPEED = 1.6;
let openUntil = 0;
let openingTotal = 1;
const openingCards = new Set();
/** Cards the cheap precheck allowed on each of the last few ticks. */
const quickPlayableByTick = new Map();

function openingActive(now = performance.now()) {
  return now < openUntil;
}

function viewSpeed(now) {
  if (openingActive(now)) return OPENING_SPEED;
  if (state && playPos < state.now - 0.75) return CATCH_UP_SPEED;
  return 1;
}

/**
 * Called as playback enters a tick. A cheap precheck compares this tick with
 * the one before; only when a card newly passes it is the exact check paid
 * for, and only a card that is exactly playable opens an opening.
 */
async function openingAt(floor) {
  const epoch = battleEpoch;
  const sessionAtStart = session;
  let quick = null;
  try {
    quick = await engine.mayPlay(sessionAtStart, floor);
  } catch (error) {
    return;
  }
  if (epoch !== battleEpoch || !quick || quick.error || !state || !battlePlaying || selectedCard) return;
  const allowed = new Set(Object.entries(quick.cards ?? {}).filter(([, info]) => info && info.playable).map(([id]) => id));
  const before = quickPlayableByTick.get(floor - 1);
  for (const tick of [...quickPlayableByTick.keys()]) if (tick < floor - 2) quickPlayableByTick.delete(tick);
  quickPlayableByTick.set(floor, allowed);
  if (!before) return;
  const gained = [...allowed].filter((id) => !before.has(id));
  if (gained.length === 0) return;
  await refreshPlayability(floor);
  if (epoch !== battleEpoch || !state || !battlePlaying || selectedCard || !playabilityCurrentFor(floor)) return;
  const newly = gained.filter((id) => playability.get(id)?.playable);
  if (newly.length === 0) return;
  const now = performance.now();
  const duration = Math.min(OPENING_MAX_MS, OPENING_BASE_MS + OPENING_PER_CARD_MS * newly.length);
  if (now >= openUntil) {
    openingCards.clear();
    openingTotal = duration;
    const first = handButtons.get(newly[0]);
    const rect = first ? first.root.getBoundingClientRect() : null;
    if (rect) fx.ring(rect.left + rect.width / 2, rect.top + rect.height / 2, { color: T.cyan, r1: 64, squash: 1.3 });
  }
  openingTotal = Math.max(openingTotal, duration);
  openUntil = Math.max(openUntil, now + duration);
  for (const id of newly) openingCards.add(id);
}

/** The bar that shows how much of the opening is left, and the cards it is for. */
function updateOpening(now) {
  const bar = $('opening');
  if (!bar) return;
  const active = openingActive(now) && activeView === 'battle';
  bar.classList.toggle('hidden', !active);
  if (active) bar.querySelector('i').style.transform = `scaleX(${clamp((openUntil - now) / openingTotal, 0, 1).toFixed(3)})`;
  for (const [id, entry] of handButtons) entry.root.classList.toggle('is-opening', active && openingCards.has(id));
}

/* -------------------------------------------------------- incoming cards --- */

function isYou(side) {
  return state !== null && side === state.playerSide;
}

/** What a card on the timeline will do to the fighter it acts on, in a word or two. */
function cardStanding(card) {
  if (card.target === card.owner) return { tone: 'self', text: 'on its own fighter' };
  if (card.withinReach === false) return { tone: 'miss', text: 'out of range' };
  if (card.sight === 'blocked') return { tone: 'miss', text: 'sight blocked' };
  if (card.sight === 'hidden') return { tone: 'miss', text: 'target hidden' };
  if (card.sight === 'warped') return { tone: 'miss', text: 'vision warped' };
  return { tone: 'hits', text: isYou(card.target) ? 'will hit you' : 'will hit' };
}

let threatsKey = '';

/** The strip of cards still due on the timeline: the other fighter's threats first in the eye, each with whether it will connect. */
function renderThreats() {
  const box = $('threats');
  if (!box || !state || !Array.isArray(state.placed) || !frames) return;
  const floor = clamp(Math.floor(playPos), 0, frames.length - 1);
  const upcoming = state.placed.filter((card) => card.tick > floor).sort((a, b) => a.tick - b.tick || a.seq - b.seq).slice(0, 4);
  const key = `${state.timelineVersion}|${floor}|${inspectedSeq}|${upcoming.length}`;
  if (key === threatsKey) return;
  threatsKey = key;
  const chips = upcoming.map((card) => {
    const standing = cardStanding(card);
    const foe = !isYou(card.owner);
    const chip = makeEl('button', `threat ${foe ? 'foe' : 'mine'} ${standing.tone}${inspectedSeq === card.seq ? ' inspected' : ''}`);
    chip.type = 'button';
    chip.style.setProperty('--tc', HEX[card.color] ?? '#ffffff');
    const aim = card.target === card.owner ? '' : ` → ${isYou(card.target) ? 'you' : state.names[card.target]}`;
    chip.append(
      makeEl('i', 't-dot'),
      makeEl('span', 't-who', `${isYou(card.owner) ? 'you' : state.names[card.owner]}${aim}`),
      makeEl('span', 't-name', card.name),
      makeEl('span', 't-when', `t+${card.tick - floor}`),
      makeEl('span', 't-state', standing.text),
    );
    chip.title = `${card.name}, ${card.leadTicks ?? 0} ticks of lead, due on tick ${card.tick}. Tap to look at it.`;
    chip.addEventListener('click', () => inspectCard(card.seq));
    return chip;
  });
  fillContainer(box, chips.length > 0 ? chips : [makeEl('span', 'threats-empty', 'Nothing due yet')]);
  decorateMarks(upcoming);
}

/** Timeline marks say whether each card will connect, and pulse on the next one aimed at you. */
function decorateMarks(upcoming) {
  const bySeq = new Map((state.placed ?? []).map((card) => [card.seq, card]));
  const nextFoe = upcoming.find((card) => !isYou(card.owner) && card.target !== card.owner && cardStanding(card).tone === 'hits');
  for (const mark of $('timelineMarks').querySelectorAll('.mark[data-seq]')) {
    const card = bySeq.get(Number(mark.dataset.seq));
    if (!card) continue;
    const standing = cardStanding(card);
    mark.classList.toggle('will-hit', standing.tone === 'hits' && !isYou(card.owner));
    mark.classList.toggle('will-miss', standing.tone === 'miss');
    mark.classList.toggle('inspected', inspectedSeq === card.seq);
    mark.classList.toggle('next', nextFoe !== undefined && nextFoe.seq === card.seq);
    const aim = card.target === card.owner ? '' : ` on ${isYou(card.target) ? 'you' : state.names[card.target]}`;
    mark.title = `${state.names[card.owner]}: ${card.name} on tick ${card.tick}${aim}, ${standing.text}. ${isYou(card.owner) ? '' : 'Tap a card in the strip above to look at its line.'}`;
  }
}

/** Look at one card of the timeline: the view goes to its tick and its line is drawn on the board. */
function inspectCard(seq) {
  const card = (state?.placed ?? []).find((candidate) => candidate.seq === seq);
  if (!card || !frames) return;
  inspectedSeq = seq;
  clearPendingCardTaps();
  clearScrubRefresh();
  if (selectedCard) cancelSelection(false);
  threatsKey = '';
  scrubToPosition(Math.min(card.tick, frames.length - 1), 'delay', true);
  const standing = cardStanding(card);
  const aim = card.target === card.owner ? '' : ` on ${isYou(card.target) ? 'you' : state.names[card.target]}`;
  setStatus(`${state.names[card.owner]}: ${card.name}, tick ${card.tick}${aim}: ${standing.text}.`, standing.tone === 'hits' && !isYou(card.owner) ? 'bad' : '');
}

/** Start looping playback at the first tick of the stretch worth watching. */
function startLoopFromRange() {
  if (!frames || !state) return;
  const range = battleLoopRange();
  clearScrubRefresh();
  clearPendingCardTaps();
  battlePlaying = true;
  scrubTarget = null;
  scrubbed = false;
  advanceClock = 0;
  rewindUntil = 0;
  const from = clamp(range.start, 0, frames.length - 1);
  playPos = from;
  scrubTick = Math.floor(from);
  applyBattleTerrainTo(scrubTick);
  lastHudFloor = scrubTick;
  fxFloor = -1;
  fx.resetTracking('b:hp:');
  updateBattleHud();
  updateBattleScene();
  updateProspective();
  updatePlayhead();
  updateButtons();
}

/** Review the finished timeline: close the result sheet and loop the battle from its opening. */
function startReviewLoop() {
  hideBattleCompletion();
  startLoopFromRange();
}

/** Leave a finished battle for the fighter-select screen. */
function returnToBattleSelect() {
  hideBattleCompletion();
  battleInMatch = false;
  activeDuelBattleId = null;
  battlePlaying = false;
  battleDeadline = 0;
  session = null;
  state = null;
  frames = null;
  baseTops = null;
  stepResources = null;
  scrubTarget = null;
  selectedCard = null;
  selectedCardVersion++;
  pendingSelection = null;
  clearPendingCardTaps();
  clearScrubRefresh();
  handButtons.clear();
  const hand = $('hand');
  if (hand) hand.innerHTML = '';
  overlay.hide();
  $('handover').disabled = true;
  updateBattleMatchBanner();
  show('menu');
  updateButtons();
  renderMenu();
}

/* ----------------------------------------------------------- main loop --- */

/** When a check or checkmate is on the board, loop only across the played cards. */
function battleLoopRange() {
  const last = frames ? frames.length - 1 : 0;
  if (!state) return { start: 0, end: last };
  const checkmate = state.over && state.reason === 'checkmate';
  const checked =
    checkmate || (Array.isArray(state.inCheck) && state.inCheck.some(Boolean));
  if (!checked) return { start: 0, end: last };

  let start = 0;
  let end = last;
  if (Array.isArray(state.timeline)) {
    const played = state.timeline.filter((entry) => entry.cardId !== null);
    if (played.length > 0) {
      let first = last;
      let lastPlayed = 0;
      for (const entry of played) {
        const lead = entry.leadTicks || 0;
        first = Math.min(first, Math.max(0, entry.tick - lead));
        lastPlayed = Math.max(lastPlayed, entry.tick);
      }
      start = clamp(first, 0, last);
      end = clamp(lastPlayed, start, last);
    }
  }
  // A card's effect appears on the frame after the tick it was due on, and the
  // consequences can take a moment longer. Run a few steps past the deciding
  // card (and past a checkmate's fall) so the loop shows what the check or
  // mate actually did, instead of cutting off on the hit.
  if (checkmate) {
    // The last step at which both fighters are still standing.
    let living = last;
    while (living > 0) {
      const fighters = frames && frames[living] ? frames[living].fighters : null;
      if (!Array.isArray(fighters) || fighters.length === 0) break;
      if (fighters.every((fighter) => !fighter.dead && (fighter.health === undefined || fighter.health > 0))) break;
      living -= 1;
    }
    end = clamp(living + AFTER_FINISH_TICKS, start, last);
    start = Math.min(start, end);
    return { start, end };
  }
  end = clamp(end + AFTER_FINISH_TICKS, start, last);
  return { start, end };
}

let lastRaf = performance.now();
let lastFlash = -1;

function screenState() {
  return {
    time: lastRaf / 1000,
    glitch: fx.glitch,
    chroma: fx.chroma * 1.4 + fx.shake * 0.8,
    flash: fx.flash * 0.55,
    flashColor: fx.flashColor.map((c) => c / 255),
    rewind: fx.rewind,
    shiftX: fx.sx,
    shiftY: fx.sy,
  };
}

function syncScreenCss() {
  const flash = Math.round(fx.flash * 50) / 50;
  if (flash !== lastFlash) {
    lastFlash = flash;
    const root = document.documentElement.style;
    root.setProperty('--fx-flash', String(flash));
    root.setProperty('--fx-flash-color', fx.flashColor.join(', '));
  }
}

function tickLoop(now) {
  const dt = Math.min(0.1, Math.max(0, (now - lastRaf) / 1000));
  lastRaf = now;
  fx.rewind = now < rewindUntil ? 1 : 0;
  fx.update(dt);
  // In a duel the sky is seen from the battle board's own camera, so the Tower
  // and its clouds stay where they are in the world when the board is turned.
  backdrop.render(
    now / 1000,
    { time: now / 1000, glitch: fx.glitch, chroma: fx.chroma, flash: 0, rewind: fx.rewind },
    activeView === 'battle' && state ? battleCamera(battleBoard) : null,
  );
  if (activeView === 'battle' && state && frames && frames.length > 0) {
    const inCheck = Array.isArray(state.inCheck) && state.inCheck.some(Boolean);
    const livePlaying = battlePlaying && !selectedCard && state.phase === 'live' && !state.over && !inCheck;
    if (livePlaying) {
      advanceClock += dt;
      const interval = 1 / PLAY_TICKS_PER_SECOND;
      if (advanceClock >= interval) {
        advanceClock = Math.min(advanceClock - interval, interval);
        if (!advanceInFlight && !busy) void autoAdvance();
      }
    } else {
      advanceClock = 0;
    }
    if (scrubTarget !== null) {
      // Scrubbing glides: the playhead eases to where it was put, and the ticks
      // it passes on the way show what happened in them.
      const gap = scrubTarget - playPos;
      playPos += gap * Math.min(1, dt * 14);
      // Arrive exactly on the tick that was asked for, rather than a hair short of it.
      if (Math.abs(scrubTarget - playPos) < 0.02) {
        playPos = scrubTarget;
        scrubTarget = null;
      }
      const passed = clamp(Math.floor(playPos), 0, frames.length - 1);
      if (passed !== lastHudFloor) {
        scrubTick = passed;
        applyBattleTerrainTo(passed);
        lastHudFloor = passed;
        updateBattleHud();
        updateProspective();
      }
    }
    const looping = battlePlaying && !selectedCard && scrubTarget === null;
    if (looping) {
      const range = battleLoopRange();
      const upper = Math.min(frames.length - 1, range.end);
      // The view runs at the battle's pace, slows to nearly still for an
      // opening, and runs a little faster afterwards to catch up again.
      let next = playPos + dt * PLAY_TICKS_PER_SECOND * viewSpeed(now);
      if (upper <= range.start) next = range.start;
      else if (next < range.start || next >= upper + 1) next = range.start;
      playPos = next;
      const floor = clamp(Math.floor(playPos), range.start, upper);
      if (floor !== lastHudFloor) {
        const before = lastHudFloor;
        scrubTick = floor;
        applyBattleTerrainTo(floor);
        lastHudFloor = floor;
        updateBattleHud();
        updateProspective();
        if (floor === before + 1) void openingAt(floor);
      }
    }
    updateOpening(now);
    const floor = clamp(Math.floor(playPos), 0, frames.length - 1);
    if (floor !== fxFloor) {
      // Gliding across many ticks calls out only some of them, so the screen is not buried.
      if (scrubTarget === null || now - lastGlideFx >= 45) {
        lastGlideFx = now;
        emitFrameFx(floor, floor < fxFloor);
      }
      fxFloor = floor;
      maybeAnnounce();
    }
    updatePlayhead();
    updateBattleScene();
    updateBattleClock();
    enforceBattleTimeLimit();
    battleBoard.render(screenState());
  } else if (activeView === 'match' && matchState) {
    const seconds = now / 1000;
    towerView.setState(matchState);
    towerView.render(screenState());
    updateMatchOrbit(seconds, dt);
  }
  // The match never waits for this player. It keeps running whichever view is
  // open, and it runs out of each phase on its own clock.
  if (matchId && matchState && !matchState.ended && matchState.duel === null && matchPending === 0) {
    matchTickClock += dt;
    const interval = 1 / MATCH_TICKS_PER_SECOND;
    if (matchTickClock >= interval) {
      // Keep the ten-ticks-a-second pace despite the time each step takes.
      matchTickClock = Math.min(matchTickClock - interval, interval);
      void hostTick();
    }
  }
  syncScreenCss();
  fx.draw();
  requestAnimationFrame(tickLoop);
}

requestAnimationFrame(tickLoop);
