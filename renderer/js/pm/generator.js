import { h, icon, onEscape } from '../dom.js';
import { passwordStrength } from './util.js';

const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const DIGITS = '23456789';
const SYMBOLS = '!@#$%^&*-_=+?';

export const DEFAULT_OPTIONS = { length: 20, symbols: true, upper: true, digits: true };
export const MIN_LENGTH = 8;
export const MAX_LENGTH = 64;

/** Unbiased random index below n, from the OS random source. */
function randomIndex(n) {
  const max = 2 ** 32 - (2 ** 32 % n);
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf);
  while (buf[0] >= max);
  return buf[0] % n;
}

/** Random password that contains at least one character from every enabled set. */
export function generatePassword(opts = DEFAULT_OPTIONS) {
  const sets = [LOWER];
  if (opts.upper) sets.push(UPPER);
  if (opts.digits) sets.push(DIGITS);
  if (opts.symbols) sets.push(SYMBOLS);
  const all = sets.join('');
  for (;;) {
    const pw = Array.from({ length: opts.length }, () => all[randomIndex(all.length)]).join('');
    if (sets.every((s) => [...pw].some((c) => s.includes(c)))) return pw;
  }
}

/**
 * Side panel for generating a random password with length and character-set options.
 * Appended to document.body; returns a function that closes it.
 */
export function openPasswordGenerator({ onUse, onClose }) {
  let opts = { ...DEFAULT_OPTIONS };
  let value = generatePassword(opts);

  const valueEl = h('p', { class: 'gen-value', 'aria-live': 'polite' });
  const strengthSlot = h('div', { style: { display: 'contents' } });
  const lengthValue = h('span', { class: 'gen-length-value' });
  const range = h('input', {
    id: 'gen-length',
    type: 'range',
    class: 'gen-range',
    min: MIN_LENGTH,
    max: MAX_LENGTH,
    value: opts.length,
    onInput: (e) => update({ length: Number(e.target.value) }),
  });

  function renderValue() {
    valueEl.replaceChildren(...[...value].map((c) => h('span', { class: DIGITS.includes(c) ? 'd' : SYMBOLS.includes(c) ? 's' : undefined }, c)));
    const s = passwordStrength(value);
    strengthSlot.replaceChildren(
      ...(s
        ? [h('span', { class: `gen-strength ${s}` }, icon(s === 'strong' ? 'shield-check' : 'shield-alert', 16), s === 'strong' ? 'Strong' : s === 'fair' ? 'Fair' : 'Weak')]
        : []),
    );
    lengthValue.textContent = `${opts.length} characters`;
    range.style.setProperty('--fill', `${((opts.length - MIN_LENGTH) / (MAX_LENGTH - MIN_LENGTH)) * 100}%`);
  }

  const regenerate = () => {
    value = generatePassword(opts);
    renderValue();
  };
  const update = (patch) => {
    opts = { ...opts, ...patch };
    regenerate();
  };

  const switches = [
    ['symbols', 'Special characters (!&*)'],
    ['upper', 'Capital letters (A-Z)'],
    ['digits', 'Include numbers (0-9)'],
  ].map(([key, label]) =>
    h(
      'label',
      { class: 'gen-row gen-switch' },
      h('span', {}, label),
      h('input', { type: 'checkbox', role: 'switch', checked: opts[key], onChange: (e) => update({ [key]: e.target.checked }) }),
      h('span', { class: 'switch', 'aria-hidden': 'true' }),
    ),
  );

  const backdrop = h(
    'div',
    { class: 'gen-backdrop', onMousedown: (e) => e.target === e.currentTarget && close() },
    h(
      'aside',
      { class: 'gen-panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Password generator' },
      h(
        'div',
        { class: 'gen-head' },
        h('button', { type: 'button', class: 'icon-btn gen-round', title: 'Close', 'aria-label': 'Close', onClick: () => close() }, icon('x', 16)),
        h(
          'div',
          { class: 'gen-head-actions' },
          h('button', { type: 'button', class: 'btn btn-primary gen-use', onClick: () => onUse(value) }, 'Use password'),
          h('button', { type: 'button', class: 'icon-btn gen-round', title: 'Generate another', 'aria-label': 'Generate another', onClick: regenerate }, icon('refresh-cw', 16)),
        ),
      ),
      h('div', { class: 'gen-preview' }, valueEl, strengthSlot),
      h(
        'div',
        { class: 'gen-options' },
        h('div', { class: 'gen-row' }, h('span', {}, 'Type'), h('span', { class: 'gen-type' }, 'Random password')),
        h('div', { class: 'gen-length' }, h('div', { class: 'gen-length-head' }, h('label', { for: 'gen-length' }, 'Length'), lengthValue), range),
        h(
          'section',
          { class: 'gen-card', 'aria-labelledby': 'gen-card-title' },
          h('h4', { id: 'gen-card-title', class: 'gen-card-title' }, icon('sliders-horizontal', 15), ' Password options'),
          h('div', { class: 'gen-card-body' }, switches),
        ),
      ),
    ),
  );

  renderValue();
  const offEscape = onEscape(() => close());
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    offEscape();
    backdrop.remove();
    onClose?.();
  }
  document.body.append(backdrop);
  return close;
}
