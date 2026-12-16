import { useState, type FormEvent } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { useNotebook } from '../state/notebook';
import { Icon } from './Icon';

export function Unlock() {
  const nb = useNotebook();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // False in a plain browser tab: the Tauri IPC bridge only exists in the webview
  // opened by `npm run tauri dev`, so invoke() would throw there.
  const inTauri = isTauri();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!inTauri || busy) return;
    setBusy(true);
    setError('');
    try {
      const ok = await nb.unlockWith(password);
      if (!ok) setError('Incorrect password. Try again.');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="unlock-screen">
      <form className="unlock-card" onSubmit={submit}>
        <div className="unlock-icon">
          <Icon name="lock" size={26} />
        </div>
        <div className="unlock-title">NoteBook</div>

        {!inTauri ? (
          <div className="unlock-note">
            <strong>Running outside the desktop app.</strong>
            A browser tab cannot reach the local database. Start the app with
            <code>npm run tauri dev</code> and enter the password in the NoteBook
            window that opens.
          </div>
        ) : (
          <>
            <input
              type="password"
              className="text-input unlock-input"
              placeholder="Password"
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {error && <div className="field-error">{error}</div>}
            <button className="btn primary" type="submit" disabled={busy}>
              Unlock
            </button>
            <div className="unlock-hint">Default password is 123456</div>
          </>
        )}
      </form>
    </div>
  );
}
