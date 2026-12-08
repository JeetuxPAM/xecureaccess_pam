import { api } from '../api.js';
import { errorText, h, icon, toast } from '../dom.js';
import { openPasswordGenerator } from './generator.js';
import { colorOf, TAG_COLOR_LABELS, TAG_COLORS } from './tags.js';

export const emptyDraft = () => ({
  title: '',
  username: '',
  password: '',
  secretKey: '',
  websites: [],
  note: '',
  customFields: [],
  tags: [],
  pinned: false,
});

export const toDraft = (e) => ({
  id: e.id,
  title: e.title,
  username: e.username,
  password: e.password,
  secretKey: e.secretKey,
  websites: [...e.websites],
  note: e.note,
  customFields: e.customFields.map((f) => ({ ...f })),
  tags: [...e.tags],
  tagColors: { ...e.tagColors },
  pinned: e.pinned,
});

const newField = () => ({ id: crypto.randomUUID(), name: '', value: '', hidden: false });
const key = (t) => t.trim().toLowerCase();
const isBlankUrl = (w) => !w.trim() || /^https?:\/\/$/i.test(w.trim());

/**
 * Form for creating or editing an item. It edits `draft` in place.
 * Typing only updates the draft; adding or removing rows re-renders the form.
 *  - tagColors: every tag saved in the vault and its color
 *  - onDelete: shown only when given (editing an existing item)
 * Returns { el, setSaving(bool), focus(), dispose() }.
 */
export function createEntryEditor({ draft, tagColors, onSave, onCancel, onDelete }) {
  const isNew = !draft.id;
  let noteOpen = Boolean(draft.note);
  let titleTouched = false;
  let saving = false;
  let closeGenerator = null;
  /** Secret custom fields whose value is shown while editing. */
  const revealed = new Set();
  /** Show/hide state of the password and secret key fields. */
  const shown = { password: false, secretKey: false };

  const trySave = () => {
    titleTouched = true;
    syncTitle();
    if (draft.title.trim()) onSave();
    else form.querySelector('#pm-title')?.focus();
  };

  const form = h('form', {
    class: 'editor',
    onSubmit: (e) => {
      e.preventDefault();
      trySave();
    },
    onKeydown: (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        trySave();
      }
    },
  });

  /** Rebuild the form, keeping the scroll position, then focus `focus` (a selector) if given. */
  function render({ focus } = {}) {
    const scroll = form.querySelector('.editor-body')?.scrollTop ?? 0;
    form.replaceChildren(head(), body(), foot());
    form.querySelector('.editor-body').scrollTop = scroll;
    if (focus) form.querySelector(focus)?.focus();
  }

  /* ---------- head / foot ---------- */

  function head() {
    const pin = h('button', {
      type: 'button',
      class: ['icon-btn star', draft.pinned && 'on'],
      title: draft.pinned ? 'Unpin' : 'Pin to favourites',
      'aria-pressed': String(draft.pinned),
      onClick: () => {
        draft.pinned = !draft.pinned;
        pin.classList.toggle('on', draft.pinned);
        pin.title = draft.pinned ? 'Unpin' : 'Pin to favourites';
        pin.setAttribute('aria-pressed', String(draft.pinned));
      },
    }, icon('star', 16));
    return h(
      'div',
      { class: 'editor-head' },
      h('h3', {}, isNew ? 'New item' : 'Edit item'),
      h(
        'div',
        { class: 'editor-head-actions' },
        pin,
        onDelete && h('button', { type: 'button', class: 'icon-btn danger', title: 'Delete', 'aria-label': 'Delete', onClick: onDelete }, icon('trash-2', 16)),
        h('button', { type: 'button', class: 'icon-btn', title: 'Close', 'aria-label': 'Close', onClick: onCancel }, icon('x', 16)),
      ),
    );
  }

  let saveBtn;
  function foot() {
    saveBtn = h('button', { type: 'submit', class: 'btn btn-primary', disabled: saving }, saving ? 'Saving…' : isNew ? 'Save' : 'Update');
    return h('div', { class: 'editor-foot' }, h('button', { type: 'button', class: 'btn btn-ghost', onClick: onCancel }, 'Cancel'), saveBtn);
  }

  /* ---------- body ---------- */

  let titleInput, titleError;
  function syncTitle() {
    const bad = titleTouched && !draft.title.trim();
    titleInput?.classList.toggle('invalid', bad);
    if (titleError) titleError.hidden = !bad;
  }

  function body() {
    titleInput = h('input', {
      id: 'pm-title',
      class: 'input',
      value: draft.title,
      placeholder: 'e.g. Redis password',
      onInput: (e) => {
        draft.title = e.target.value;
        syncTitle();
      },
      onBlur: () => {
        titleTouched = true;
        syncTitle();
      },
    });
    titleError = h('p', { class: 'field-error', hidden: true }, 'Title is required.');
    syncTitle();

    return h(
      'div',
      { class: 'editor-body' },
      h('label', { class: 'field-label', for: 'pm-title' }, 'Title ', h('span', { class: 'req' }, '*')),
      titleInput,
      titleError,

      h('label', { class: 'field-label', for: 'pm-user' }, 'Username / Key name'),
      h('input', { id: 'pm-user', class: 'input', value: draft.username, placeholder: 'e.g. admin', autocomplete: 'off', onInput: (e) => (draft.username = e.target.value) }),

      h('label', { class: 'field-label', for: 'pm-pass' }, 'Password'),
      secretField({
        id: 'pm-pass',
        prop: 'password',
        placeholder: '••••••••',
        extra: h('button', { type: 'button', class: 'icon-btn', title: 'Generate password', 'aria-label': 'Generate password', onClick: openGenerator }, icon('refresh-cw', 16)),
      }),

      h('label', { class: 'field-label', for: 'pm-secret' }, 'Secret key'),
      secretField({ id: 'pm-secret', prop: 'secretKey', placeholder: 'API token, SSH private key, certificate…', multiline: true }),

      h('h4', { class: 'extras-heading' }, 'More details'),
      draft.websites.length > 0 && websitesCard(),
      noteOpen && noteCard(),
      draft.customFields.length > 0 && customFieldsCard(),
      h(
        'div',
        { class: 'extra-add' },
        draft.websites.length === 0 &&
          addPill('Website', () => {
            draft.websites = ['https://'];
            render({ focus: '.website-input' });
          }),
        !noteOpen &&
          addPill('Note', () => {
            noteOpen = true;
            render({ focus: '#pm-note' });
          }),
        draft.customFields.length === 0 &&
          addPill('Custom field', () => {
            draft.customFields = [newField()];
            render({ focus: '.custom-row .field-name' });
          }),
      ),

      h('h4', { class: 'extras-heading' }, 'Tags'),
      draft.tags.length > 0 && tagList(),
      tagAdd(),
    );
  }

  const addPill = (label, onClick) => h('button', { type: 'button', class: 'add-pill', onClick }, icon('plus', 14), ` ${label}`);

  /** A masked input (or multi-line textarea) with show/hide and copy buttons. */
  function secretField({ id, prop, placeholder, multiline, extra }) {
    const input = multiline
      ? h('textarea', { id, class: ['input mono', !shown[prop] && 'masked'], rows: 4, spellcheck: 'false', autocomplete: 'off', placeholder })
      : h('input', { id, type: shown[prop] ? 'text' : 'password', class: 'input mono', spellcheck: 'false', autocomplete: 'new-password', placeholder });
    input.value = draft[prop];
    const eye = h('button', { type: 'button', class: 'icon-btn' });
    const copy = h('button', { type: 'button', class: 'icon-btn', title: 'Copy', 'aria-label': 'Copy' }, icon('copy', 16));
    const sync = () => {
      const on = shown[prop];
      if (multiline) input.classList.toggle('masked', !on);
      else input.type = on ? 'text' : 'password';
      eye.title = on ? 'Hide' : 'Show';
      eye.setAttribute('aria-label', on ? 'Hide' : 'Show');
      eye.replaceChildren(icon(on ? 'eye-off' : 'eye', 16));
      copy.disabled = !draft[prop];
    };
    input.addEventListener('input', () => {
      draft[prop] = input.value;
      copy.disabled = !draft[prop];
    });
    eye.addEventListener('click', () => {
      shown[prop] = !shown[prop];
      sync();
    });
    copy.addEventListener('click', async () => {
      if (!draft[prop]) return;
      try {
        await api.clipboard.copySecret(draft[prop], 30_000);
        toast('Copied — clipboard clears in 30s', 'success');
      } catch (e) {
        toast(errorText(e), 'error');
      }
    });
    sync();
    return h('div', { class: ['secret-field', multiline && 'multi'] }, input, h('div', { class: 'secret-actions' }, extra, eye, copy));
  }

  function extraCard(iconName, title, removeLabel, onRemove, ...content) {
    return h(
      'div',
      { class: 'extra-card' },
      h(
        'div',
        { class: 'extra-head' },
        icon(iconName, 15),
        title,
        h('button', { type: 'button', class: 'icon-btn extra-remove', title: removeLabel, 'aria-label': removeLabel, onClick: onRemove }, icon('x', 15)),
      ),
      h('div', { class: 'extra-body' }, content),
    );
  }

  function websitesCard() {
    return extraCard(
      'globe',
      h('span', {}, 'Websites'),
      'Remove websites',
      () => {
        const filled = draft.websites.some((w) => !isBlankUrl(w));
        if (!filled || window.confirm('Remove all websites from this item?')) {
          draft.websites = [];
          render();
        }
      },
      draft.websites.map((w, i) =>
        h(
          'div',
          { class: 'input-row' },
          h('input', {
            class: 'input website-input',
            value: w,
            'aria-label': `Website ${i + 1}`,
            placeholder: 'https://',
            onInput: (e) => (draft.websites[i] = e.target.value),
          }),
          h(
            'button',
            {
              type: 'button',
              class: 'icon-btn',
              title: 'Remove website',
              'aria-label': 'Remove website',
              onClick: () => {
                draft.websites.splice(i, 1);
                render();
              },
            },
            icon('trash-2', 15),
          ),
        ),
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'link-btn small extra-more',
          onClick: () => {
            draft.websites.push('https://');
            render({ focus: '.input-row:last-of-type .website-input' });
          },
        },
        icon('plus', 14),
        ' Add another website',
      ),
    );
  }

  function noteCard() {
    return extraCard(
      'sticky-note',
      h('label', { for: 'pm-note' }, 'Note'),
      'Remove note',
      () => {
        draft.note = '';
        noteOpen = false;
        render();
      },
      h('textarea', { id: 'pm-note', class: 'input', rows: 3, placeholder: 'Anything worth remembering', value: draft.note, onInput: (e) => (draft.note = e.target.value) }),
    );
  }

  function customFieldsCard() {
    return extraCard(
      'list-plus',
      h('span', {}, 'Custom fields'),
      'Remove custom fields',
      () => {
        const filled = draft.customFields.some((f) => f.name.trim() || f.value.trim());
        if (!filled || window.confirm('Remove all custom fields from this item?')) {
          draft.customFields = [];
          render();
        }
      },
      h('div', { class: 'custom-head', 'aria-hidden': 'true' }, h('span', {}, 'Name'), h('span', {}, 'Value')),
      draft.customFields.map((f) => customRow(f)),
      h(
        'button',
        {
          type: 'button',
          class: 'link-btn small extra-more',
          onClick: () => {
            draft.customFields.push(newField());
            render({ focus: '.custom-row:last-of-type .field-name' });
          },
        },
        icon('plus', 14),
        ' Add another field',
      ),
    );
  }

  function customRow(f) {
    const isShown = revealed.has(f.id);
    const valueInput = h('input', {
      class: 'input mono',
      type: f.hidden && !isShown ? 'password' : 'text',
      value: f.value,
      placeholder: 'Value',
      'aria-label': 'Field value',
      autocomplete: 'off',
      onInput: (e) => (f.value = e.target.value),
    });
    return h(
      'div',
      { class: 'custom-row' },
      h(
        'div',
        { class: 'custom-name' },
        h('input', { class: 'input field-name', value: f.name, placeholder: 'e.g. Port', 'aria-label': 'Field name', onInput: (e) => (f.name = e.target.value) }),
        h(
          'label',
          { class: ['secret-toggle', f.hidden && 'on'] },
          h('span', { class: 'secret-label' }, 'Is this a secret?'),
          h('input', {
            type: 'checkbox',
            role: 'switch',
            checked: f.hidden,
            'data-field': f.id,
            onChange: (e) => {
              f.hidden = e.target.checked;
              render({ focus: `[data-field="${f.id}"]` });
            },
          }),
          h('span', { class: 'switch', 'aria-hidden': 'true' }),
        ),
      ),
      h(
        'div',
        { class: f.hidden ? 'input-affix' : undefined },
        valueInput,
        f.hidden &&
          h(
            'button',
            {
              type: 'button',
              class: 'icon-btn',
              title: isShown ? 'Hide value' : 'Show value',
              'aria-label': isShown ? 'Hide value' : 'Show value',
              'data-reveal': f.id,
              onClick: () => {
                if (isShown) revealed.delete(f.id);
                else revealed.add(f.id);
                render({ focus: `[data-reveal="${f.id}"]` });
              },
            },
            icon(isShown ? 'eye-off' : 'eye', 15),
          ),
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'icon-btn',
          title: 'Remove field',
          'aria-label': 'Remove field',
          onClick: () => {
            draft.customFields = draft.customFields.filter((x) => x.id !== f.id);
            render();
          },
        },
        icon('trash-2', 15),
      ),
    );
  }

  /* ---------- tags ---------- */

  const tagColorFor = (t) => draft.tagColors?.[key(t)] ?? colorOf(tagColors, key(t));

  function tagList() {
    return h(
      'div',
      { class: 'tag-list' },
      draft.tags.map((t, i) => {
        const color = tagColorFor(t);
        return h(
          'div',
          { class: 'tag-row' },
          h('input', {
            class: 'input tag-name',
            value: t,
            placeholder: 'Tag name, e.g. prod',
            'aria-label': 'Tag name',
            onInput: (e) => {
              // Keep the color chosen for this row when its name changes.
              const kept = tagColorFor(draft.tags[i]);
              draft.tags[i] = e.target.value;
              draft.tagColors = { ...draft.tagColors, [key(e.target.value)]: kept };
              refreshTagAdd();
            },
          }),
          h(
            'div',
            { class: 'swatches', role: 'radiogroup', 'aria-label': `Color for ${t || 'tag'}` },
            TAG_COLORS.map((c) =>
              h(
                'button',
                {
                  type: 'button',
                  role: 'radio',
                  'aria-checked': String(color === c),
                  'aria-label': TAG_COLOR_LABELS[c],
                  title: TAG_COLOR_LABELS[c],
                  class: ['swatch', `tc-${c}`, color === c && 'on'],
                  'data-swatch': `${i}-${c}`,
                  onClick: () => {
                    draft.tagColors = { ...draft.tagColors, [key(draft.tags[i])]: c };
                    render({ focus: `[data-swatch="${i}-${c}"]` });
                  },
                },
                color === c && icon('check', 11, { strokeWidth: 3 }),
              ),
            ),
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'icon-btn',
              title: 'Remove tag',
              'aria-label': 'Remove tag',
              onClick: () => {
                draft.tags.splice(i, 1);
                render();
              },
            },
            icon('trash-2', 15),
          ),
        );
      }),
    );
  }

  /** Saved tags not on this item (offered as one-click chips), then "+ Custom tag". */
  function tagAdd() {
    const used = draft.tags.map(key);
    const unused = Object.keys(tagColors)
      .filter((t) => !used.includes(t))
      .sort();
    const el = h(
      'div',
      { class: 'extra-add tag-add' },
      unused.map((t) =>
        h(
          'button',
          {
            type: 'button',
            class: `tag-chip pick tc-${colorOf(tagColors, t)}`,
            title: `Add tag ${t}`,
            onClick: () => {
              if (!draft.tags.map(key).includes(key(t))) draft.tags = [...draft.tags.filter((x) => x.trim()), t];
              render();
            },
          },
          icon('plus', 13),
          ` ${t}`,
        ),
      ),
      addPill('Custom tag', () => {
        draft.tags = [...draft.tags.filter((x) => x.trim()), ''];
        render({ focus: '.tag-row:last-child .tag-name' });
      }),
    );
    return el;
  }

  function refreshTagAdd() {
    const next = tagAdd();
    form.querySelector('.tag-add')?.replaceWith(next);
  }

  /* ---------- generator ---------- */

  function openGenerator() {
    closeGenerator?.();
    closeGenerator = openPasswordGenerator({
      onClose: () => (closeGenerator = null),
      onUse: (pw) => {
        draft.password = pw;
        closeGenerator?.();
        render();
      },
    });
  }

  render();

  return {
    el: form,
    setSaving(on) {
      saving = on;
      if (saveBtn) {
        saveBtn.disabled = on;
        saveBtn.textContent = on ? 'Saving…' : isNew ? 'Save' : 'Update';
      }
    },
    focus() {
      if (isNew) form.querySelector('#pm-title')?.focus();
    },
    dispose() {
      closeGenerator?.();
    },
  };
}
