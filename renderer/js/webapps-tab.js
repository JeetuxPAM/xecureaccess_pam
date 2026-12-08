import { api } from './api.js';
import { errorText, h, icon, mount, toast } from './dom.js';

/** Web Apps: register this device with the PAM server. */
export function renderWebAppsTab(root) {
  const page = h('div', { class: 'page center' });
  root.append(page);
  let device = null;
  let disposed = false;

  const urlInput = h('input', { id: 'pam-url', class: 'input', placeholder: 'https://your-company.xecurify.com', required: true });
  const secretInput = h('input', {
    id: 'pam-secret',
    type: 'password',
    class: 'input',
    placeholder: 'Enter secret key provided on your PAM dashboard',
    required: true,
    autocomplete: 'off',
  });
  const submit = h('button', { type: 'submit', class: 'btn btn-indigo btn-block' }, 'Register Device');
  // Holds the 'registered' alert; display:none when there is none, so it adds no gap.
  const alertSlot = h('div', { style: { display: 'none' } });

  const form = h(
    'form',
    {
      class: 'card device-card',
      onSubmit: async (e) => {
        e.preventDefault();
        submit.disabled = true;
        submit.textContent = 'Registering…';
        try {
          device = await api.device.register(urlInput.value, secretInput.value);
          secretInput.value = '';
          toast('Device registered', 'success');
          renderAlert();
        } catch (err) {
          toast(errorText(err), 'error');
        } finally {
          submit.disabled = false;
          submit.textContent = 'Register Device';
        }
      },
    },
    h(
      'div',
      { class: 'device-head' },
      h('span', { class: 'device-icon' }, icon('shield-check', 18)),
      h('div', {}, h('h3', {}, 'Device Configuration'), h('p', { class: 'muted small' }, 'Connect this device to your PAM server')),
    ),
    alertSlot,
    h('label', { class: 'field-label', for: 'pam-url' }, 'PAM Server URL'),
    h('div', { class: 'input-icon' }, icon('link-2', 14), urlInput),
    h('label', { class: 'field-label', for: 'pam-secret' }, 'Secret Key'),
    h('div', { class: 'input-icon' }, icon('key-round', 14), secretInput),
    submit,
    h('button', { type: 'button', class: 'link-btn', onClick: () => showClosed() }, 'Close'),
  );

  function renderAlert() {
    alertSlot.style.display = device?.registered ? 'contents' : 'none';
    mount(alertSlot, device?.registered && h('div', { class: 'alert alert-green' }, h('span', { class: 'dot' }), ' Device is registered. You can update the configuration below.'));
  }

  function showForm() {
    mount(page, form);
  }

  function showClosed() {
    mount(page, h('button', { type: 'button', class: 'btn btn-ghost', onClick: showForm }, 'Open device configuration'));
  }

  showForm();
  api.device
    .get()
    .then((d) => {
      if (disposed) return;
      device = d;
      urlInput.value = d.serverUrl;
      renderAlert();
    })
    .catch((e) => toast(errorText(e), 'error'));

  return () => {
    disposed = true;
  };
}
