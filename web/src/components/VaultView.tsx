import React, { useState } from 'react';
import { Activity, KeyRound, Plus, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { ProviderStatus } from '../types';

interface Props {
  token: string;
  providers: ProviderStatus[];
  jevProviderName: string;
  onVaultUpdated: (providers: ProviderStatus[], models: string[], jevOnline: boolean) => void;
}

export const VaultView: React.FC<Props> = ({
  token,
  providers,
  jevProviderName,
  onVaultUpdated,
}) => {
  const standardProviders = providers.filter((p) => p.kind === 'standard');
  const customProviders = providers.filter((p) => p.kind === 'custom');

  const [stdChoice, setStdChoice] = useState(standardProviders[0]?.name || 'DeepSeek');
  const [stdKey, setStdKey] = useState('');

  const [customSel, setCustomSel] = useState(customProviders[0]?.name || jevProviderName);
  const currentCustom = customProviders.find((c) => c.name === customSel);
  const [cName, setCName] = useState(currentCustom?.name || jevProviderName);
  const [cUrl, setCUrl] = useState(currentCustom?.baseUrl || 'https://api.typesafe.ai/v1');
  const [cModel, setCModel] = useState(currentCustom?.model || 'botfather-jev');
  const [cKey, setCKey] = useState('');

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const selectCustom = (choice: string) => {
    setCustomSel(choice);
    setCKey('');
    if (choice === '__new__') {
      setCName('');
      setCUrl('https://api.typesafe.ai/v1');
      setCModel('');
    } else {
      const found = customProviders.find((c) => c.name === choice);
      setCName(found?.name || '');
      setCUrl(found?.baseUrl || '');
      setCModel(found?.model || '');
    }
  };

  const handleSaveStandard = async (clear = false) => {
    if (!clear && !stdKey.trim()) {
      setFeedback({ ok: false, text: 'Enter an API key or click Clear.' });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ providers: ProviderStatus[]; models: string[]; jevOnline: boolean }>(
        '/api/vault/standard',
        token,
        {
          method: 'PUT',
          body: JSON.stringify({ provider: stdChoice, apiKey: clear ? '' : stdKey.trim() }),
        }
      );
      onVaultUpdated(res.providers, res.models, res.jevOnline);
      setStdKey('');
      setFeedback({ ok: true, text: clear ? `Cleared ${stdChoice} key.` : `Encrypted and saved ${stdChoice} key.` });
    } catch (err: unknown) {
      setFeedback({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const isNew = customSel === '__new__';
      const res = await apiFetch<{ providers: ProviderStatus[]; models: string[]; jevOnline: boolean }>(
        '/api/vault/custom',
        token,
        {
          method: 'PUT',
          body: JSON.stringify({
            originalName: isNew ? '' : customSel,
            name: customSel === jevProviderName ? jevProviderName : cName.trim(),
            baseUrl: cUrl.trim(),
            model: cModel.trim(),
            apiKey: cKey.trim(),
          }),
        }
      );
      onVaultUpdated(res.providers, res.models, res.jevOnline);
      const savedName = customSel === jevProviderName ? jevProviderName : cName.trim();
      setCustomSel(savedName);
      setCKey('');
      setFeedback({ ok: true, text: `Saved "${savedName}" securely.` });
    } catch (err: unknown) {
      setFeedback({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteCustom = async () => {
    if (customSel === '__new__' || customSel === jevProviderName) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ providers: ProviderStatus[]; models: string[]; jevOnline: boolean }>(
        `/api/vault/custom/${encodeURIComponent(customSel)}`,
        token,
        { method: 'DELETE' }
      );
      onVaultUpdated(res.providers, res.models, res.jevOnline);
      selectCustom(jevProviderName);
      setFeedback({ ok: true, text: `Removed "${customSel}".` });
    } catch (err: unknown) {
      setFeedback({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const handleTest = async (provider: string, isCustom: boolean) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ ok: boolean; detail: string }>('/api/vault/test', token, {
        method: 'POST',
        body: JSON.stringify({ provider, isCustom }),
      });
      setFeedback({ ok: res.ok, text: res.detail });
    } catch (err: unknown) {
      setFeedback({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <header className="studio-hero-head">
        <div>
          <h1>Master Vault</h1>
          <p>Encrypted credentials for your AI providers and custom endpoints. Keys are never echoed back.</p>
        </div>
        <span className="status-badge active">
          {providers.filter((p) => p.online).length} of {providers.length} connected
        </span>
      </header>

      {feedback && (
        <div className={`studio-notice ${feedback.ok ? 'pine' : 'warm'}`} role="status">
          <span>{feedback.text}</span>
        </div>
      )}

      <div className="sculpt-list">
        {providers.map((p) => (
          <div key={`${p.kind}-${p.name}`} className="sculpt-row">
            <div>
              <strong style={{ fontFamily: 'var(--font-display)', fontSize: '1rem' }}>{p.name}</strong>
              <div style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
                {p.model || 'Standard'} · {p.maskedKey}
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span className={`status-badge ${p.online ? 'active' : 'pine'}`}>
                {p.online ? 'Connected' : 'Not Set'}
              </span>
              <button
                type="button"
                className="btn-3d btn-3d-sm"
                disabled={busy || !p.online}
                onClick={() => handleTest(p.name, p.kind === 'custom')}
              >
                <Activity size={14} /> Test
              </button>
            </div>
          </div>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: 20 }}>
        <form className="card-3d" onSubmit={handleSaveCustom} style={{ display: 'grid', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: '1.05rem' }}>
            <KeyRound size={17} color="var(--amber)" /> Custom &amp; Independent APIs
          </div>
          <div className="field-stack">
            <label className="field-label" htmlFor="c-select">Select Endpoint</label>
            <select id="c-select" className="well-select" value={customSel} onChange={(e) => selectCustom(e.target.value)}>
              {customProviders.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
              <option value="__new__">+ Add Custom Endpoint</option>
            </select>
          </div>
          <div className="field-stack">
            <label className="field-label" htmlFor="c-name">Name</label>
            <input id="c-name" className="well-input" value={cName} disabled={customSel === jevProviderName} onChange={(e) => setCName(e.target.value)} />
          </div>
          <div className="field-stack">
            <label className="field-label" htmlFor="c-url">Base URL</label>
            <input id="c-url" className="well-input" value={cUrl} onChange={(e) => setCUrl(e.target.value)} />
          </div>
          <div className="field-stack">
            <label className="field-label" htmlFor="c-model">Model / Agent ID</label>
            <input id="c-model" className="well-input" value={cModel} onChange={(e) => setCModel(e.target.value)} />
          </div>
          <div className="field-stack">
            <label className="field-label" htmlFor="c-key">
              {customSel === '__new__' ? 'API Key' : 'New API Key (optional)'}
            </label>
            <input id="c-key" type="password" className="well-input" value={cKey} onChange={(e) => setCKey(e.target.value)} placeholder="Paste secret key..." />
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button type="submit" className="btn-3d btn-3d-orange" disabled={busy}>
              <Plus size={15} /> Save Endpoint
            </button>
            {customSel !== '__new__' && customSel !== jevProviderName && (
              <button type="button" className="btn-3d btn-3d-ghost" disabled={busy} onClick={handleDeleteCustom}>
                <Trash2 size={15} /> Remove
              </button>
            )}
          </div>
        </form>

        <div className="card-3d" style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: '1.05rem' }}>
            <KeyRound size={17} color="var(--sage)" /> Standard AI Providers
          </div>
          <div className="field-stack">
            <label className="field-label" htmlFor="s-prov">Provider</label>
            <select
              id="s-prov"
              className="well-select"
              value={stdChoice}
              onChange={(e) => {
                setStdChoice(e.target.value);
                setStdKey('');
              }}
            >
              {standardProviders.map((p) => (
                <option key={p.name} value={p.name}>{p.name} ({p.online ? 'Connected' : 'Not Set'})</option>
              ))}
            </select>
          </div>
          <div className="field-stack">
            <label className="field-label" htmlFor="s-key">New {stdChoice} Key</label>
            <input
              id="s-key"
              type="password"
              className="well-input"
              value={stdKey}
              onChange={(e) => setStdKey(e.target.value)}
              placeholder={`Paste ${stdChoice} API key...`}
            />
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button type="button" className="btn-3d btn-3d-orange" disabled={busy} onClick={() => handleSaveStandard(false)}>
              Save Key
            </button>
            <button type="button" className="btn-3d btn-3d-pine" disabled={busy} onClick={() => handleTest(stdChoice, false)}>
              <Activity size={15} /> Test
            </button>
            <button type="button" className="btn-3d btn-3d-ghost" disabled={busy} onClick={() => handleSaveStandard(true)}>
              Clear
            </button>
          </div>
        </div>
      </div>
    </>
  );
};
