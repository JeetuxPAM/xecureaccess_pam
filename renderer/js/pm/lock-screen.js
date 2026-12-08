import { api } from '../api.js';
import { errorText, h, icon, mount, toast } from '../dom.js';
import { passwordStrength } from './util.js';

/**
 * Account gate shown whenever the vault is locked (first visit, manual lock, or session expiry).
 * Views: sign in, create account, reset password with the recovery key, and show a new recovery key.
 */
export function renderLockScreen(root, { status, notice, onUnlocked }) {
  const screen = h('div', { class: 'lock-screen' });
  root.append(screen);
  let email = status.email ?? '';

  /** After any successful auth: show a newly issued recovery key first, otherwise go straight in. */
  const done = (res) => {
    if (res.recoveryKey) show(recoveryKeyView(res.recoveryKey));
    else onUnlocked();
  };

  const show = (card) => mount(screen, card);

  /* ---------- shared pieces ---------- */

  function card({ iconName, title, sub, onSubmit }, ...children) {
    return h(
      'form',
      {
        class: 'lock-card',
        onSubmit: (e) => {
          e.preventDefault();
          onSubmit?.();
        },
      },
      h('div', { class: 'lock-icon' }, icon(iconName, 22, { strokeWidth: 1.75 })),
      h('h2', {}, title),
      h('p', { class: 'lock-sub' }, sub),
      ...children,
    );
  }

  function emailField(autofocus, onInput) {
    const input = h('input', {
      id: 'auth-email',
      class: 'input auth-input',
      type: 'email',
      value: email,
      placeholder: 'you@company.com',
      autocomplete: 'username',
      autofocus,
      required: true,
      onInput: (e) => {
        email = e.target.value;
        onInput?.();
      },
    });
    return [h('label', { class: 'field-label', for: 'auth-email' }, 'Email'), h('div', { class: 'input-icon' }, icon('mail', 15), input)];
  }

  /** Password input with a show/hide button. `label` is the content of the row above the input. */
  function passwordField({ id, label, autocomplete, placeholder, autofocus, onInput }) {
    const input = h('input', { id, class: 'input auth-input', type: 'password', autocomplete, placeholder, autofocus, required: true, onInput });
    const eye = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Show password' }, icon('eye', 16));
    eye.addEventListener('click', () => {
      const shown = input.type === 'password';
      input.type = shown ? 'text' : 'password';
      eye.setAttribute('aria-label', shown ? 'Hide password' : 'Show password');
      eye.replaceChildren(icon(shown ? 'eye-off' : 'eye', 16));
    });
    return { input, nodes: [h('div', { class: 'field-label row-between' }, label), h('div', { class: 'input-affix' }, input, eye)] };
  }

  function strengthMeter() {
    const bars = [h('span'), h('span'), h('span')];
    const el = h('div', { class: 'strength-meter', 'aria-hidden': 'true' }, bars);
    const update = (pw) => {
      const s = passwordStrength(pw);
      bars[0].className = pw ? `on ${s}` : '';
      bars[1].className = s === 'fair' || s === 'strong' ? `on ${s}` : '';
      bars[2].className = s === 'strong' ? 'on strong' : '';
    };
    return { el, update };
  }

  /** Error line that is hidden while empty. */
  function errorLine() {
    const el = h('p', { class: 'field-error', hidden: true });
    return {
      el,
      set(text) {
        el.textContent = text;
        el.hidden = !text;
      },
    };
  }

  const submitButton = (label) => h('button', { type: 'submit', class: 'btn btn-primary btn-block lock-submit' }, label);

  /** Run an auth call with a busy label on the button; errors go to `error`. */
  async function run(button, busyLabel, idleLabel, error, action) {
    if (button.dataset.busy) return;
    button.dataset.busy = '1';
    button.disabled = true;
    button.textContent = busyLabel;
    error.set('');
    try {
      done(await action());
    } catch (e) {
      error.set(errorText(e));
    } finally {
      delete button.dataset.busy;
      button.textContent = idleLabel;
      button.dispatchEvent(new Event('sync'));
    }
  }

  const foot = () => h('p', { class: 'lock-foot' }, icon('shield-check', 13), ' Encrypted on this device · never sent anywhere');

  const mismatchLine = () => h('p', { class: 'field-error', hidden: true }, 'Passwords don’t match.');

  /* ---------- views ---------- */

  function signInView() {
    const error = errorLine();
    const submit = submitButton('Sign in');
    const pw = passwordField({
      id: 'auth-password',
      label: [
        h('label', { for: 'auth-password' }, 'Password'),
        h('button', { type: 'button', class: 'link-btn small', onClick: () => show(forgotView()) }, 'Forgot password?'),
      ],
      autocomplete: 'current-password',
      autofocus: Boolean(email),
      onInput: () => {
        error.set('');
        sync();
      },
    });
    const sync = () => {
      submit.disabled = !email || !pw.input.value || Boolean(submit.dataset.busy);
      pw.input.classList.toggle('invalid', !error.el.hidden);
    };
    submit.addEventListener('sync', sync);
    const el = card(
      {
        iconName: 'lock-keyhole',
        title: 'Sign in to your vault',
        sub: 'Enter your email and password to access your saved items.',
        onSubmit: () => {
          if (!email || !pw.input.value) return;
          const value = pw.input.value;
          void run(submit, 'Signing in…', 'Sign in', error, () => api.vault.unlock(email, value)).then(() => {
            pw.input.value = '';
            sync();
          });
        },
      },
      notice && h('div', { class: 'lock-notice', role: 'status' }, icon('timer', 15), ` ${notice}`),
      emailField(!email, () => {
        error.set('');
        sync();
      }),
      pw.nodes,
      error.el,
      submit,
      foot(),
    );
    sync();
    return el;
  }

  function signUpView() {
    const error = errorLine();
    const submit = submitButton('Create account');
    const meter = strengthMeter();
    const mismatch = mismatchLine();
    const ack = h('input', { type: 'checkbox', onChange: () => sync() });
    const pw = passwordField({ id: 'auth-new-password', label: h('label', { for: 'auth-new-password' }, 'Password'), autocomplete: 'new-password', placeholder: 'At least 8 characters', onInput: () => sync() });
    const confirm = passwordField({ id: 'auth-confirm', label: h('label', { for: 'auth-confirm' }, 'Confirm password'), autocomplete: 'new-password', onInput: () => sync() });
    const valid = () => email && pw.input.value.length >= 8 && pw.input.value === confirm.input.value && ack.checked;
    const sync = () => {
      meter.update(pw.input.value);
      const bad = Boolean(confirm.input.value) && confirm.input.value !== pw.input.value;
      confirm.input.classList.toggle('invalid', bad);
      mismatch.hidden = !bad;
      submit.disabled = !valid() || Boolean(submit.dataset.busy);
    };
    submit.addEventListener('sync', sync);
    const el = card(
      {
        iconName: 'lock-keyhole',
        title: 'Create your vault account',
        sub: 'Your password encrypts the vault on this device. It is never stored or sent anywhere.',
        onSubmit: () => valid() && void run(submit, 'Creating account…', 'Create account', error, () => api.vault.setup(email, pw.input.value)),
      },
      emailField(true, () => sync()),
      pw.nodes,
      meter.el,
      confirm.nodes,
      mismatch,
      h('label', { class: 'lock-ack' }, ack, ' I understand my password can only be reset with the recovery key I’ll get next.'),
      error.el,
      submit,
      foot(),
    );
    sync();
    return el;
  }

  function forgotView() {
    const error = errorLine();
    const submit = submitButton('Reset password');
    const meter = strengthMeter();
    const mismatch = mismatchLine();
    const key = h('input', {
      id: 'auth-recovery',
      class: 'input auth-input mono',
      placeholder: 'XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX',
      autocomplete: 'off',
      spellcheck: 'false',
      autofocus: Boolean(email),
      onInput: () => sync(),
    });
    const pw = passwordField({ id: 'auth-reset-password', label: h('label', { for: 'auth-reset-password' }, 'New password'), autocomplete: 'new-password', placeholder: 'At least 8 characters', onInput: () => sync() });
    const confirm = passwordField({ id: 'auth-reset-confirm', label: h('label', { for: 'auth-reset-confirm' }, 'Confirm new password'), autocomplete: 'new-password', onInput: () => sync() });
    const valid = () => email && key.value.trim() && pw.input.value.length >= 8 && pw.input.value === confirm.input.value;
    const sync = () => {
      meter.update(pw.input.value);
      const bad = Boolean(confirm.input.value) && confirm.input.value !== pw.input.value;
      confirm.input.classList.toggle('invalid', bad);
      mismatch.hidden = !bad;
      submit.disabled = !valid() || Boolean(submit.dataset.busy);
    };
    submit.addEventListener('sync', sync);
    const el = card(
      {
        iconName: 'key-round',
        title: 'Reset your password',
        sub: 'Use the recovery key you saved when you created your account. Your items stay intact.',
        onSubmit: () => valid() && void run(submit, 'Resetting…', 'Reset password', error, () => api.vault.recover(email, key.value, pw.input.value)),
      },
      emailField(!email, () => sync()),
      h('label', { class: 'field-label', for: 'auth-recovery' }, 'Recovery key'),
      key,
      pw.nodes,
      meter.el,
      confirm.nodes,
      mismatch,
      error.el,
      submit,
      h('p', { class: 'lock-help' }, 'Lost your recovery key too? The vault can’t be decrypted without your password or recovery key.'),
      h('button', { type: 'button', class: 'link-btn lock-back', onClick: () => show(signInView()) }, icon('arrow-left', 14), ' Back to sign in'),
    );
    sync();
    return el;
  }

  function recoveryKeyView(value) {
    const submit = submitButton('Continue to vault');
    const saved = h('input', { type: 'checkbox', onChange: () => (submit.disabled = !saved.checked) });
    submit.disabled = true;
    const copyBtn = h('button', { type: 'button', class: 'btn btn-ghost btn-block' }, icon('copy', 16), ' Copy recovery key');
    copyBtn.addEventListener('click', async () => {
      try {
        await api.clipboard.copySecret(value, 120_000);
        copyBtn.replaceChildren(icon('check', 16), ' Copied');
        toast('Recovery key copied — clipboard clears in 2 minutes', 'success');
      } catch (e) {
        toast(errorText(e), 'error');
      }
    });
    return card(
      {
        iconName: 'key-round',
        title: 'Save your recovery key',
        sub: 'If you forget your password, this key is the only way to reset it. It won’t be shown again.',
        onSubmit: () => saved.checked && onUnlocked(),
      },
      h('div', { class: 'recovery-key', 'aria-label': 'Recovery key' }, value),
      copyBtn,
      h('p', { class: 'lock-help' }, 'Store it somewhere safe and separate from this computer, such as a printed copy or your company’s secrets store.'),
      h('label', { class: 'lock-ack' }, saved, ' I’ve saved my recovery key somewhere safe.'),
      submit,
    );
  }

  show(status.hasAccount ? signInView() : signUpView());
}
