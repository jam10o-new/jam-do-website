/**
 * The one card overlay. The battle hand, the match bench and the auction lots
 * all open the same sheet: the card face at reading size beside everything the
 * card does, with the passive first when the card has one.
 *
 * Modes:
 * - `floating`: battle selection. No backdrop; the sheet floats above the hand
 *   so gestures on the other cards keep working.
 * - `peek`: match hover and focus. Nothing is blocked; the sheet follows the
 *   card that raised it.
 * - `pinned`: a tap in the match. A backdrop closes it, and it carries the
 *   actions for that card (bid, list). A final action such as deleting can be
 *   given as `danger`: it is placed apart at the foot and acts on one press.
 */
import { describeCard, TOOLTIPS } from '../card-info.js';
import { cardModel, createCard, paint } from './card.js';
import { applyIcons, svgIcon } from './icons.js';
import { CARD_CLIP, HEX, RARITY, clamp, hexRgba } from './theme.js';

function seg(text) {
  return String(text ?? '');
}

function renderSegment(segment) {
  if (segment === null || segment === undefined) return '';
  if (typeof segment === 'string') return escape(segment);
  const text = escape(segment.text ?? '');
  if (segment.term) return `<button type="button" class="info-term" data-info-term="${escape(segment.term)}">${text}</button>`;
  return text;
}

function renderValue(value) {
  return Array.isArray(value) ? value.map(renderSegment).join('') : renderSegment(value);
}

function renderEntry(entry) {
  const label = entry.term
    ? `<button type="button" class="info-term" data-info-term="${escape(entry.term)}">${escape(entry.label)}</button>`
    : escape(entry.label);
  const value = renderValue(entry.value);
  return `<div class="info-row"><span class="info-label">${label}</span>${value ? `<span class="info-value">${value}</span>` : ''}</div>`;
}

export function escape(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
}

function capital(text) {
  const value = String(text ?? '');
  return value ? value[0].toUpperCase() + value.slice(1) : '';
}

/** The effect sheet for a hand view: passive first, then effects, costs and burn. */
export function sheetHtml(card) {
  const info = describeCard(card);
  const sections = [...info.sections].sort((a, b) => (a.id === 'passive' ? -1 : b.id === 'passive' ? 1 : 0));
  let html = '';
  for (const section of sections) {
    if (section.id === 'passive') {
      html += `<section class="info-section info-passive" aria-label="Passive"><h3 class="info-section-title">Passive · always on</h3>${section.entries.map(renderEntry).join('')}</section>`;
      continue;
    }
    if (section.id === 'effects' && info.kind === 'passive' && section.entries.every((entry) => !entry.label)) continue;
    html += `<section class="info-section" aria-label="${escape(section.title)}"><h3 class="info-section-title">${escape(section.title)}</h3>${section.entries.map(renderEntry).join('')}</section>`;
  }
  return html;
}

let tipTerm = null;
let tipPinned = false;

export function hideInfoTip() {
  const tip = document.getElementById('infoTip');
  if (tip) tip.classList.add('hidden');
  tipTerm = null;
  tipPinned = false;
}

export function showInfoTip(term, anchor, pinned) {
  const tip = document.getElementById('infoTip');
  if (!tip || !anchor) return;
  const help = TOOLTIPS[term];
  if (!help) return;
  tip.textContent = help;
  tip.classList.remove('hidden');
  tipTerm = term;
  tipPinned = Boolean(pinned);
  if (typeof anchor.getBoundingClientRect !== 'function') return;
  const rect = anchor.getBoundingClientRect();
  const tipRect = tip.getBoundingClientRect();
  const viewW = window.innerWidth || 360;
  const viewH = window.innerHeight || 640;
  const left = clamp(rect.left + rect.width / 2 - tipRect.width / 2, 8, Math.max(8, viewW - tipRect.width - 8));
  let top = rect.top - tipRect.height - 8;
  if (top < 8) top = rect.bottom + 8;
  top = clamp(top, 8, Math.max(8, viewH - tipRect.height - 8));
  tip.style.left = `${Math.round(left)}px`;
  tip.style.top = `${Math.round(top)}px`;
}

/** Plain-language tooltips for the dotted-underlined terms inside a rendered sheet. */
export function bindInfoTerms(root) {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  for (const trigger of root.querySelectorAll('[data-info-term]')) {
    const term = trigger.dataset.infoTerm;
    if (!term) continue;
    trigger.addEventListener('click', (event) => {
      event.stopPropagation();
      event.preventDefault();
      if (tipTerm === term && tipPinned) {
        hideInfoTip();
        return;
      }
      showInfoTip(term, trigger, true);
    });
    trigger.addEventListener('pointerenter', (event) => {
      if (event.pointerType === 'touch') return;
      if (tipPinned && tipTerm !== term) hideInfoTip();
      showInfoTip(term, trigger, tipPinned && tipTerm === term);
    });
    trigger.addEventListener('pointerleave', (event) => {
      if (event.pointerType === 'touch') return;
      if (!tipPinned) hideInfoTip();
    });
    trigger.addEventListener('focus', () => {
      if (!tipPinned) showInfoTip(term, trigger, false);
    });
    trigger.addEventListener('blur', () => {
      if (!tipPinned) hideInfoTip();
    });
  }
}

export class CardOverlay {
  constructor() {
    this.root = document.createElement('div');
    this.root.id = 'cardOverlay';
    this.root.className = 'cover hidden';
    this.root.dataset.mode = 'pinned';
    this.root.innerHTML = `
      <div class="cover-bg" data-close></div>
      <div class="ov frame" role="dialog" aria-label="Card details">
        <button type="button" class="ov-close" aria-label="Close card details" title="Close"></button>
        <div class="ov-hero"></div>
        <div class="ov-sheet">
          <div class="ov-head"></div>
          <div class="ov-status hidden"></div>
          <div class="ov-body"></div>
          <div class="ov-actions"></div>
          <div class="ov-notes"></div>
          <div class="ov-danger hidden">
            <button type="button" class="btn danger"></button>
            <span class="ov-note"></span>
          </div>
        </div>
      </div>`;
    document.body.append(this.root);
    this.frame = this.root.querySelector('.ov');
    this.hero = this.root.querySelector('.ov-hero');
    this.head = this.root.querySelector('.ov-head');
    this.status = this.root.querySelector('.ov-status');
    this.body = this.root.querySelector('.ov-body');
    this.actions = this.root.querySelector('.ov-actions');
    this.notes = this.root.querySelector('.ov-notes');
    this.danger = this.root.querySelector('.ov-danger');
    this.closeButton = this.root.querySelector('.ov-close');
    this.closeButton.innerHTML = svgIcon('close', 20);
    // The grip marks the sheet as movable. It is put back after every render,
    // because rendering replaces everything else in the header.
    this.grip = document.createElement('span');
    this.grip.className = 'grip';
    this.grip.setAttribute('aria-hidden', 'true');
    this.grip.innerHTML = svgIcon('grip', 16);
    this.closeButton.addEventListener('click', (event) => {
      event.stopPropagation();
      this.requestClose();
    });
    this.root.querySelector('[data-close]').addEventListener('click', () => this.requestClose());
    this.root.addEventListener('pointerdown', (event) => event.stopPropagation());
    this.card = null;
    this.key = '';
    this.mode = 'pinned';
    this.anchor = null;
    this.onClose = null;
  }

  get isOpen() {
    return !this.root.classList.contains('hidden');
  }

  requestClose() {
    hideInfoTip();
    if (this.onClose) this.onClose();
    else this.hide();
  }

  hide() {
    hideInfoTip();
    this.root.classList.add('hidden');
    this.key = '';
    this.anchor = null;
  }

  setStatus(text, tone = 'warn') {
    if (!text) {
      this.status.classList.add('hidden');
      this.status.textContent = '';
      return;
    }
    this.status.classList.remove('hidden');
    this.status.className = `ov-status ${tone}`;
    if (this.status.textContent !== text) this.status.textContent = text;
  }

  /**
   * Show a card. `options.key` changes when the card or its state changes; an
   * unchanged key only repositions the sheet.
   */
  show(options) {
    const { view, extra = {}, mode = 'pinned', anchor = null } = options;
    const model = cardModel(view, extra);
    const notes = options.notes ?? [];
    const danger = options.danger ?? null;
    const key = `${options.key ?? ''}|${mode}|${(options.actions ?? []).map((action) => `${action.label}:${action.disabled ? 0 : 1}`).join(',')}|${notes.join('|')}|${danger ? `${danger.label}:${danger.disabled ? 0 : 1}` : ''}`;
    const modeChanged = this.mode !== mode || !this.isOpen;
    this.mode = mode;
    this.anchor = anchor;
    this.onClose = options.onClose ?? null;
    this.root.dataset.mode = mode;
    this.root.classList.remove('hidden');
    if (key !== this.key) {
      this.key = key;
      hideInfoTip();
      if (!this.card) {
        this.card = createCard(model, {}, 'ov-card');
        this.hero.append(this.card.el);
      }
      paint(this.card, model, {});
      const info = describeCard(view);
      const accent = RARITY[model.rarity].accent;
      this.head.innerHTML = `
        <div class="ov-name" style="color:${hexRgba(HEX[model.color], 1)}">${escape(info.name)}</div>
        <div class="ov-sub">
          <span class="ov-rarity" style="color:${accent}">${escape(capital(info.rarity || model.rarity))}</span>
          <span>${escape(info.kindLabel)}</span>
          ${model.signature ? '<span>Signature action</span>' : ''}
          ${model.matchConsumable ? '<span class="ov-lost">Lost from the bench when played</span>' : ''}
          <button type="button" class="info-term" data-info-term="level">level ${escape(info.level)}</button>
        </div>`;
      this.head.prepend(this.grip);
      this.body.innerHTML = sheetHtml(view);
      this.body.scrollTop = 0;
      bindInfoTerms(this.head);
      bindInfoTerms(this.body);
      this.actions.innerHTML = '';
      for (const action of options.actions ?? []) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `btn ${action.kind ?? ''}`;
        button.disabled = Boolean(action.disabled);
        if (action.title) button.title = action.title;
        button.innerHTML = `${action.icon ? svgIcon(action.icon, 18) : ''}<span>${escape(action.label)}</span>`;
        button.addEventListener('click', (event) => {
          event.stopPropagation();
          if (button.disabled) return;
          action.run?.();
        });
        this.actions.append(button);
      }
      this.actions.classList.toggle('hidden', this.actions.children.length === 0);
      this.notes.innerHTML = '';
      for (const note of notes) this.notes.append(Object.assign(document.createElement('p'), { className: 'ov-note', textContent: note }));
      // A final action such as deleting sits on its own at the foot of the
      // sheet, away from the main action. It acts at once when pressed.
      this.danger.classList.toggle('hidden', !danger);
      if (danger) {
        const button = this.danger.querySelector('button');
        button.disabled = Boolean(danger.disabled);
        button.title = danger.title ?? '';
        button.textContent = danger.label;
        button.onclick = (event) => {
          event.stopPropagation();
          if (!button.disabled) danger.run?.();
        };
        this.danger.querySelector('.ov-note').textContent = danger.note ?? '';
      }
    }
    if (options.status) this.setStatus(options.status.text, options.status.tone);
    else this.setStatus('');
    if (modeChanged || anchor) this.position(anchor);
    applyIcons(this.frame);
    return model;
  }

  position(anchor) {
    const frame = this.frame;
    const narrow = window.innerWidth < 720;
    frame.style.left = '';
    frame.style.top = '';
    frame.style.right = '';
    frame.style.bottom = '';
    frame.style.transform = '';
    frame.style.maxHeight = '';
    // A pinned sheet is placed by its container: centred on a wide screen,
    // resting at the bottom on a narrow one. Its height is capped by the
    // stylesheet, so the actions stay on screen and only the body scrolls.
    if (this.mode === 'pinned') return;
    const rect = anchor && typeof anchor.getBoundingClientRect === 'function' ? anchor.getBoundingClientRect() : null;
    const viewW = window.innerWidth;
    const viewH = window.innerHeight;
    if (!rect || rect.width < 2) {
      frame.style.left = '50%';
      frame.style.bottom = '12px';
      frame.style.transform = 'translateX(-50%)';
      return;
    }
    const fw = Math.min(narrow ? viewW - 12 : 440, frame.offsetWidth || 440);
    let left;
    if (narrow) left = (viewW - fw) / 2;
    else if (rect.right + fw + 12 < viewW) left = rect.right + 12;
    else if (rect.left - fw - 12 > 0) left = rect.left - fw - 12;
    else left = clamp(rect.left + rect.width / 2 - fw / 2, 8, viewW - fw - 8);
    frame.style.left = `${Math.round(left)}px`;
    if (this.mode === 'floating') {
      // Above the hand, as tall as the room between the HUD and the cards allows.
      const room = rect.top - 96;
      frame.style.bottom = `${Math.round(viewH - rect.top + 8)}px`;
      frame.style.maxHeight = `${Math.round(clamp(room, 120, viewH * 0.66))}px`;
      return;
    }
    const fh = frame.offsetHeight || 320;
    frame.style.top = `${Math.round(clamp(rect.top + rect.height / 2 - fh / 2, 76, Math.max(76, viewH - fh - 12)))}px`;
  }
}

export const overlay = typeof document === 'undefined' ? null : new CardOverlay();
export { CARD_CLIP };
