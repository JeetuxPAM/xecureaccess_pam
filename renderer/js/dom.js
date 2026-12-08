// Small DOM helpers shared by every screen.
import { ICONS } from './icons.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
/** Set as properties rather than attributes, so they reflect the live state. */
const PROPS = new Set(['value', 'checked', 'disabled', 'indeterminate', 'readOnly', 'hidden', 'selected']);

/**
 * Create an element. `props` may hold:
 *  - class: string (falsy parts of an array are dropped)
 *  - on<Event>: listener, e.g. onClick, onInput, onKeydown
 *  - style: object of CSS properties (custom properties like '--fill' work too)
 *  - value / checked / disabled / indeterminate / readOnly / hidden: set as properties
 *  - anything else: set as an attribute (true -> empty attribute, false/null/undefined -> skipped)
 * Children may be strings, numbers, nodes, arrays, or false/null/undefined (skipped).
 */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) {
      if (PROPS.has(k)) el[k] = false;
      continue;
    }
    if (k === 'class') el.className = Array.isArray(v) ? v.filter(Boolean).join(' ') : v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'style') for (const [p, s] of Object.entries(v)) el.style.setProperty(p.startsWith('--') ? p : p.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase()), s);
    else if (PROPS.has(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c === undefined || c === null || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else el.append(c instanceof Node ? c : String(c));
  }
}

/** Lucide icon as an inline SVG element. */
export function icon(name, size = 16, { strokeWidth = 2, className = '', label } = {}) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', strokeWidth);
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('class', `lucide lucide-${name} ${className}`.trim());
  if (label) {
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', label);
  } else svg.setAttribute('aria-hidden', 'true');
  if (!ICONS[name]) throw new Error(`Unknown icon: ${name}`);
  svg.innerHTML = ICONS[name];
  return svg;
}

/** Replace the contents of `container` and focus the first element marked autofocus. */
export function mount(container, ...nodes) {
  container.replaceChildren();
  append(container, nodes);
  container.querySelector('[autofocus]')?.focus();
}

/** Run `fn` when Escape is pressed anywhere. Returns a function that removes the listener. */
export function onEscape(fn) {
  const listener = (e) => {
    if (e.key === 'Escape') fn(e);
  };
  window.addEventListener('keydown', listener);
  return () => window.removeEventListener('keydown', listener);
}

/* ---------- toasts ---------- */
let toastBox = null;

/** Show a short message in the bottom-right corner. kind: 'success' | 'error' | 'info'. */
export function toast(text, kind = 'info') {
  if (!toastBox) {
    toastBox = h('div', { class: 'toasts', 'aria-live': 'polite' });
    document.body.append(toastBox);
  }
  const el = h('div', { class: `toast ${kind}` }, text);
  toastBox.append(el);
  setTimeout(() => el.remove(), 3500);
}

export function errorText(e) {
  const msg = e instanceof Error ? e.message : String(e);
  // Electron prefixes IPC errors with "Error invoking remote method '...': Error: "
  return msg.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}

export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
