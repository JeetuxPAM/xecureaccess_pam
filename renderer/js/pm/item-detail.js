import { api } from '../api.js';
import { errorText, h, icon, toast } from '../dom.js';
import { colorOf } from './tags.js';
import { formatDateTime, passwordStrength } from './util.js';

/** Neutral tile with an icon describing what kind of secret the item holds. */
export function itemIcon(entry, size = 'md') {
  const name = entry.websites.length > 0 ? 'globe' : entry.secretKey && !entry.password ? 'file-key-2' : 'key-round';
  return h('span', { class: `item-icon ${size}`, 'aria-hidden': 'true' }, icon(name, size === 'lg' ? 22 : 16, { strokeWidth: 1.75 }));
}

/**
 * Read-only view of one item with reveal and copy buttons.
 * tagColors: current color of every tag in the vault.
 */
export function itemDetail(entry, { onEdit, onDelete, onTogglePin, tagColors }) {
  const strength = passwordStrength(entry.password);
  const favLabel = entry.pinned ? 'Remove from favorites' : 'Add to favorites';

  return h(
    'div',
    { class: 'detail' },
    h(
      'header',
      { class: 'detail-head' },
      itemIcon(entry, 'lg'),
      h('div', { class: 'detail-title' }, h('h2', {}, entry.title), h('p', { class: 'detail-sub' }, entry.username || entry.websites[0] || 'Vault item')),
      h(
        'div',
        { class: 'action-group', role: 'toolbar', 'aria-label': 'Item actions' },
        h('button', { type: 'button', class: ['icon-btn star', entry.pinned && 'on'], title: favLabel, 'aria-label': favLabel, onClick: onTogglePin }, icon('star', 16)),
        h('button', { type: 'button', class: 'icon-btn', title: 'Edit', 'aria-label': 'Edit item', onClick: onEdit }, icon('pencil', 16)),
        h('button', { type: 'button', class: 'icon-btn danger', title: 'Delete', 'aria-label': 'Delete item', onClick: onDelete }, icon('trash-2', 16)),
      ),
    ),
    h(
      'div',
      { class: 'detail-body' },
      (entry.username || entry.password || entry.secretKey) &&
        section(
          'Credentials',
          entry.username && row({ icon: 'user', label: 'Username / Key name', value: entry.username }),
          entry.password && row({ icon: 'key-round', label: 'Password', value: entry.password, secret: true, badge: strength && h('span', { class: `strength ${strength}` }, strength) }),
          entry.secretKey && row({ icon: 'lock', label: 'Secret key', value: entry.secretKey, secret: true, multiline: true }),
        ),
      entry.websites.length > 0 &&
        section(
          entry.websites.length > 1 ? 'Websites' : 'Website',
          entry.websites.map((w) => row({ icon: 'globe', label: 'URL', value: w, link: /^https?:\/\//i.test(w) ? w : undefined })),
        ),
      entry.customFields.length > 0 &&
        section(
          'Custom fields',
          entry.customFields.map((f) => row({ icon: 'list-plus', label: f.name || 'Field', value: f.value, secret: f.hidden })),
        ),
      entry.note && section('Note', row({ icon: 'file-text', label: 'Note', value: entry.note, multiline: true, plain: true, hideLabel: true })),
      entry.tags.length > 0 &&
        bareSection(
          'Tags',
          h(
            'div',
            { class: 'detail-tags' },
            entry.tags.map((t) => h('span', { class: `tag-chip tc-${colorOf(tagColors, t)}` }, icon('tag', 11), ` ${t}`)),
          ),
        ),
      h(
        'footer',
        { class: 'detail-meta' },
        h('span', {}, icon('pencil', 12), ` Modified ${formatDateTime(entry.updatedAt)}`),
        h('span', {}, icon('calendar-plus', 12), ` Created ${formatDateTime(entry.createdAt)}`),
      ),
    ),
  );
}

function section(label, ...rows) {
  return h('section', { class: 'detail-section' }, h('h4', { class: 'section-label' }, label), h('div', { class: 'detail-card' }, rows));
}

function bareSection(label, content) {
  return h('section', { class: 'detail-section' }, h('h4', { class: 'section-label' }, label), content);
}

/**
 * One labelled value. secret: masked with a reveal button. plain: no copy button, wraps text (notes).
 */
function row({ icon: iconName, label, value, secret, multiline, plain, hideLabel, link, badge }) {
  let shown = false;
  const valueSlot = h('div', { class: 'row-main' });

  const renderValue = () => {
    const nodes = [];
    if (!hideLabel) nodes.push(h('span', { class: 'row-label' }, label));
    if (secret && !shown) nodes.push(h('span', { class: 'row-value masked-dots' }, '•'.repeat(Math.min(value.length, 16))));
    else if (link) nodes.push(h('a', { class: 'row-value link', href: link, target: '_blank', rel: 'noreferrer' }, `${value} `, icon('external-link', 12)));
    else nodes.push(h('span', { class: ['row-value', multiline && 'pre', (secret || (multiline && !plain)) && 'mono', plain && 'plain'] }, value));
    valueSlot.replaceChildren(...nodes);
  };
  renderValue();

  const reveal =
    secret &&
    h('button', {
      type: 'button',
      class: 'icon-btn',
      onClick: () => {
        shown = !shown;
        renderValue();
        syncReveal();
      },
    });
  const syncReveal = () => {
    if (!reveal) return;
    reveal.title = shown ? 'Hide' : 'Reveal';
    reveal.setAttribute('aria-label', `${shown ? 'Hide' : 'Reveal'} ${label}`);
    reveal.replaceChildren(icon(shown ? 'eye-off' : 'eye', 16));
  };
  syncReveal();

  const copy = async () => {
    try {
      if (secret) {
        await api.clipboard.copySecret(value, 30_000);
        toast(`${label} copied — clipboard clears in 30s`, 'success');
      } else {
        await api.clipboard.copySecret(value, 5 * 60_000);
        toast(`${label} copied`, 'success');
      }
    } catch (e) {
      toast(errorText(e), 'error');
    }
  };

  return h(
    'div',
    { class: 'row' },
    h('span', { class: 'row-icon' }, icon(iconName, 16)),
    valueSlot,
    badge,
    reveal,
    !plain && h('button', { type: 'button', class: 'icon-btn', title: 'Copy', 'aria-label': `Copy ${label}`, onClick: copy }, icon('copy', 16)),
  );
}
