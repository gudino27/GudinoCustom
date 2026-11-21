import React, { useState, useEffect, useCallback } from 'react';
import { startRegistration, browserSupportsWebAuthn } from '@simplewebauthn/browser';
import { KeyRound, Plus, Trash2 } from 'lucide-react';

// The signed-in person's passkeys: add one for this device, or remove old ones
const PasskeyManager = ({ token, API_BASE, t }) => {
  const [passkeys, setPasskeys] = useState([]);
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);
  const supported = browserSupportsWebAuthn();

  const authHeaders = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

  const fetchPasskeys = useCallback(async () => {
    try {
      const response = await fetch(`${API_BASE}/api/auth/passkey`, { headers: { Authorization: `Bearer ${token}` } });
      const data = await response.json();
      if (data.success) setPasskeys(data.passkeys);
    } catch (error) {
      console.error('Error loading passkeys:', error);
    }
  }, [API_BASE, token]);

  useEffect(() => {
    fetchPasskeys();
  }, [fetchPasskeys]);

  const addPasskey = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const start = await fetch(`${API_BASE}/api/auth/passkey/register/options`, { method: 'POST', headers: authHeaders });
      const { challengeId, options, error } = await start.json();
      if (!start.ok) throw new Error(error);

      const response = await startRegistration({ optionsJSON: options });
      const name = window.prompt(t('passkeys.name_prompt'), t('passkeys.default_name')) || t('passkeys.default_name');

      const finish = await fetch(`${API_BASE}/api/auth/passkey/register/verify`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ challengeId, response, name }),
      });
      const data = await finish.json();
      if (!finish.ok) throw new Error(data.error);
      setMessage({ ok: true, text: t('passkeys.added') });
      await fetchPasskeys();
    } catch (error) {
      // Cancelling the system prompt is not an error worth showing
      if (error?.name !== 'NotAllowedError') {
        setMessage({ ok: false, text: error?.message || t('passkeys.failed') });
      }
    } finally {
      setBusy(false);
    }
  };

  const removePasskey = async (passkey) => {
    if (!window.confirm(t('passkeys.confirm_remove'))) return;
    const response = await fetch(`${API_BASE}/api/auth/passkey/${passkey.id}`, { method: 'DELETE', headers: authHeaders });
    if (response.ok) await fetchPasskeys();
  };

  return (
    <div className="bg-white rounded-lg shadow p-4 md:p-6">
      <h2 className="text-xl font-semibold flex items-center gap-2 mb-2">
        <KeyRound size={20} /> {t('passkeys.title')}
      </h2>
      <p className="text-sm text-gray-700 mb-4">{t('passkeys.explain')}</p>

      {supported ? (
        <button
          onClick={addPasskey}
          disabled={busy}
          className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 transition inline-flex items-center gap-2 mb-4"
        >
          <Plus size={16} /> {t('passkeys.add')}
        </button>
      ) : (
        <p className="text-sm text-gray-700 mb-4">{t('passkeys.unsupported')}</p>
      )}

      {message && (
        <p role="status" className={`text-sm mb-4 ${message.ok ? 'text-green-700' : 'text-red-700'}`}>{message.text}</p>
      )}

      {passkeys.length === 0 && <p className="text-gray-600">{t('passkeys.none')}</p>}

      {passkeys.map((passkey) => (
        <div key={passkey.id} className="flex items-center justify-between gap-3 py-3 border-t border-gray-200">
          <div className="min-w-0">
            <div className="font-medium">{passkey.name || t('passkeys.default_name')}</div>
            <div className="text-xs text-gray-600">
              {t('passkeys.added_on')} {new Date(`${passkey.created_at.replace(' ', 'T')}Z`).toLocaleDateString()}
              {passkey.last_used_at &&
                ` · ${t('passkeys.last_used')} ${new Date(`${passkey.last_used_at.replace(' ', 'T')}Z`).toLocaleDateString()}`}
            </div>
          </div>
          <button
            onClick={() => removePasskey(passkey)}
            aria-label={t('passkeys.remove')}
            className="p-2 text-gray-600 hover:text-red-700"
          >
            <Trash2 size={18} />
          </button>
        </div>
      ))}
    </div>
  );
};

export default PasskeyManager;
