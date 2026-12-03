import { useEffect, useState } from 'react';
import { KeyRound, Link2, ShieldCheck } from 'lucide-react';
import type { DeviceRegistration } from '../../shared/types';
import { api } from '../api';
import { errorText, useToast } from '../components/Toast';

export default function WebAppsTab() {
  const toast = useToast();
  const [device, setDevice] = useState<DeviceRegistration | null>(null);
  const [url, setUrl] = useState('');
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [closed, setClosed] = useState(false);

  useEffect(() => {
    api.device
      .get()
      .then((d) => {
        setDevice(d);
        setUrl(d.serverUrl);
      })
      .catch((e) => toast(errorText(e), 'error'));
  }, [toast]);

  if (closed) {
    return (
      <div className="page center">
        <button className="btn btn-ghost" onClick={() => setClosed(false)}>Open device configuration</button>
      </div>
    );
  }

  return (
    <div className="page center">
      <form
        className="card device-card"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            setDevice(await api.device.register(url, secret));
            setSecret('');
            toast('Device registered', 'success');
          } catch (err) {
            toast(errorText(err), 'error');
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="device-head">
          <span className="device-icon"><ShieldCheck size={18} /></span>
          <div>
            <h3>Device Configuration</h3>
            <p className="muted small">Connect this device to your PAM server</p>
          </div>
        </div>

        {device?.registered && (
          <div className="alert alert-green">
            <span className="dot" /> Device is registered. You can update the configuration below.
          </div>
        )}

        <label className="field-label" htmlFor="pam-url">PAM Server URL</label>
        <div className="input-icon">
          <Link2 size={14} />
          <input id="pam-url" className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://your-company.xecurify.com" required />
        </div>

        <label className="field-label" htmlFor="pam-secret">Secret Key</label>
        <div className="input-icon">
          <KeyRound size={14} />
          <input id="pam-secret" type="password" className="input" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder="Enter secret key provided on your PAM dashboard" required autoComplete="off" />
        </div>

        <button type="submit" className="btn btn-indigo btn-block" disabled={busy}>
          {busy ? 'Registering…' : 'Register Device'}
        </button>
        <button type="button" className="link-btn" onClick={() => setClosed(true)}>Close</button>
      </form>
    </div>
  );
}
