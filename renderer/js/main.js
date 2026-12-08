import { renderProtocolTab } from './protocol-tab.js';
import { renderWebAppsTab } from './webapps-tab.js';
import { renderPasswordManager } from './pm/password-manager.js';

/**
 * Each tab renders into the content area and returns a cleanup function (timers, listeners).
 * Switching tabs disposes the old one and renders the new one from scratch.
 */
const TABS = {
  protocol: renderProtocolTab,
  webapps: renderWebAppsTab,
  passwords: renderPasswordManager,
};

const content = document.getElementById('content');
const tabButtons = [...document.querySelectorAll('.tabs .tab')];
let dispose = null;

function show(id) {
  dispose?.();
  dispose = null;
  for (const b of tabButtons) {
    const on = b.dataset.tab === id;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', String(on));
  }
  content.replaceChildren();
  dispose = TABS[id](content) ?? null;
}

for (const b of tabButtons) b.addEventListener('click', () => show(b.dataset.tab));
show('protocol');
