import React, { useEffect, useState } from 'react';
import { Cpu, KeyRound, Lock, Save, Scale, Shield } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type {
  BudgetSummary,
  CloneStats,
  JevAuditRecord,
  ProviderStatus,
  SecretLog,
} from '../types';
import { CloneMeshView } from './CloneMeshView';
import { JevView } from './JevView';
import { SecretRoomView } from './SecretRoomView';
import { VaultView } from './VaultView';

interface Props {
  token: string;
  budget: BudgetSummary | null;
  providers: ProviderStatus[];
  jevOnline: boolean;
  jevProviderName: string;
  audits: JevAuditRecord[];
  secrets: SecretLog[];
  cloneStats: CloneStats;
  initialSection?: 'budget' | 'keys' | 'jev' | 'secrets' | 'clone';
  onBudgetChange: (b: BudgetSummary) => void;
  onVaultUpdated: (providers: ProviderStatus[], models: string[], jevOnline: boolean) => void;
  onAuditsChange: (audits: JevAuditRecord[], cloneStats?: CloneStats) => void;
  onSecretsChange: (secrets: SecretLog[]) => void;
}

type VaultSection = 'budget' | 'keys' | 'jev' | 'secrets' | 'clone';

/**
 * Area 4: Unified Vault & Governance Hub (Spend Shield, API Keys, Jev Audit Ledger, Secret Room, Local Clone).
 */
export const VaultHubView: React.FC<Props> = ({
  token,
  budget,
  providers,
  jevOnline,
  jevProviderName,
  audits,
  secrets,
  cloneStats,
  initialSection = 'budget',
  onBudgetChange,
  onVaultUpdated,
  onAuditsChange,
  onSecretsChange,
}) => {
  const [sec, setSec] = useState<VaultSection>(initialSection);
  const [dailyCap, setDailyCap] = useState(String(budget?.settings.dailyCapUsd ?? 2.0));
  const [perRunCap, setPerRunCap] = useState(String(budget?.settings.perRunCapUsd ?? 0.25));
  const [monthlyCap, setMonthlyCap] = useState(String(budget?.settings.monthlyCapUsd ?? 15.0));
  const [autoDowngrade, setAutoDowngrade] = useState(budget?.settings.autoDowngrade ?? true);
  const [blockOverDailyCap, setBlockOverDailyCap] = useState(budget?.settings.blockOverDailyCap ?? true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setSec(initialSection);
  }, [initialSection]);

  const saveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const updated = await apiFetch<BudgetSummary>('/api/budget', token, {
        method: 'PUT',
        body: JSON.stringify({
          dailyCapUsd: Number(dailyCap) || 2.0,
          perRunCapUsd: Number(perRunCap) || 0.25,
          monthlyCapUsd: Number(monthlyCap) || 15.0,
          autoDowngrade,
          blockOverDailyCap,
        }),
      });
      onBudgetChange(updated);
      setNotice('Spend Shield caps saved and enforced on every LLM call.');
    } catch (err: unknown) {
      setError((err as Error).message || 'Could not save budget settings.');
    } finally {
      setBusy(false);
    }
  };

  const todayUsd = budget?.todayUsd ?? 0;
  const monthUsd = budget?.monthUsd ?? 0;
  const dCap = budget?.settings.dailyCapUsd ?? 2.0;
  const mCap = budget?.settings.monthlyCapUsd ?? 15.0;
  const dailyPct = Math.min(100, Math.round((todayUsd / Math.max(0.01, dCap)) * 100));
  const monthPct = Math.min(100, Math.round((monthUsd / Math.max(0.01, mCap)) * 100));

  return (
    <div style={{ display: 'grid', gap: 22 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 14 }}>
        <div>
          <h1 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: '1.5rem', letterSpacing: '-0.025em', color: 'var(--ink-strong)' }}>
            Vault &amp; Governance
          </h1>
          <p style={{ margin: '4px 0 0', fontSize: '0.88rem', color: 'var(--ink-muted)' }}>
            Hard spend caps, encrypted provider keys, Jev quality audits, classified notes, and local clone readiness.
          </p>
        </div>

        <div className="cc-seg-bar" role="tablist" aria-label="Vault sections">
          {(
            [
              { id: 'budget', label: 'Spend Shield', icon: Shield },
              { id: 'keys', label: 'API Keys', icon: KeyRound },
              { id: 'jev', label: 'Jev Judge', icon: Scale },
              { id: 'secrets', label: 'Secrets', icon: Lock },
              { id: 'clone', label: 'Local Clone', icon: Cpu },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={sec === item.id}
                className={`cc-seg-btn ${sec === item.id ? 'active' : ''}`}
                onClick={() => setSec(item.id)}
              >
                <Icon size={14} /> {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {sec === 'budget' && (
        <div style={{ display: 'grid', gap: 18 }}>
          {notice && <div className="studio-notice pine"><span>{notice}</span></div>}
          {error && <div className="studio-notice warm" role="alert"><span>{error}</span></div>}

          {/* Live Spend Overview */}
          <div className="cc-panel" style={{ display: 'grid', gap: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <strong style={{ fontSize: '1rem', color: 'var(--ink-strong)' }}>Real-Time Spend Shield</strong>
                <div style={{ fontSize: '0.82rem', color: 'var(--ink-muted)', marginTop: 2 }}>
                  Tracks exact input, output &amp; 90% cached tokens across every provider. Prevents runaway API bills automatically.
                </div>
              </div>
              <span
                className="cc-flow-chip"
                style={{
                  borderColor: budget?.deepseekOffPeak ? 'var(--sage)' : 'var(--hairline-strong)',
                  color: budget?.deepseekOffPeak ? 'var(--sage-deep)' : 'var(--ink-muted)',
                }}
              >
                <span className={`cc-spend-dot ${budget?.deepseekOffPeak ? '' : 'warn'}`} />
                {budget?.deepseekOffPeak
                  ? 'DeepSeek V4.1 50% Off-Peak Active Now'
                  : 'DeepSeek Peak Window (Off-Peak 10:00–01:00 UTC + Weekends)'}
              </span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
              <div style={{ display: 'grid', gap: 6 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem' }}>
                  <span style={{ color: 'var(--ink-muted)' }}>Today ({budget?.todayCalls ?? 0} calls)</span>
                  <strong style={{ fontVariantNumeric: 'tabular-nums' }}>
                    ${todayUsd.toFixed(4)} / ${dCap.toFixed(2)}
                  </strong>
                </div>
                <div className="cc-meter-track">
                  <div className={`cc-meter-fill ${dailyPct >= 90 ? 'danger' : dailyPct >= 70 ? 'warn' : ''}`} style={{ width: `${Math.max(dailyPct, 2)}%` }} />
                </div>
              </div>

              <div style={{ display: 'grid', gap: 6 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem' }}>
                  <span style={{ color: 'var(--ink-muted)' }}>This Month ({budget?.monthCalls ?? 0} calls)</span>
                  <strong style={{ fontVariantNumeric: 'tabular-nums' }}>
                    ${monthUsd.toFixed(4)} / ${mCap.toFixed(2)}
                  </strong>
                </div>
                <div className="cc-meter-track">
                  <div className={`cc-meter-fill ${monthPct >= 90 ? 'danger' : monthPct >= 70 ? 'warn' : ''}`} style={{ width: `${Math.max(monthPct, 2)}%` }} />
                </div>
              </div>

              <div style={{ display: 'grid', gap: 4 }}>
                <span style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>Cached Prompt Tokens (Month)</span>
                <strong style={{ fontSize: '1.1rem', fontVariantNumeric: 'tabular-nums', color: 'var(--sage-deep)' }}>
                  {((budget?.cacheReadTokensMonth ?? 0) / 1000).toFixed(1)}K tokens saved
                </strong>
              </div>
            </div>

            <form onSubmit={saveBudget} style={{ display: 'grid', gap: 14, borderTop: '1px solid var(--hairline)', paddingTop: 16 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: 'var(--ink-muted)', marginBottom: 4 }}>
                    Daily Hard Cap (USD)
                  </label>
                  <input className="well-input" type="number" step="0.1" min="0.1" value={dailyCap} onChange={(e) => setDailyCap(e.target.value)} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: 'var(--ink-muted)', marginBottom: 4 }}>
                    Per-Task Cap (USD)
                  </label>
                  <input className="well-input" type="number" step="0.05" min="0.02" value={perRunCap} onChange={(e) => setPerRunCap(e.target.value)} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: 'var(--ink-muted)', marginBottom: 4 }}>
                    Monthly Sprint Cap (USD)
                  </label>
                  <input className="well-input" type="number" step="0.5" min="0.5" value={monthlyCap} onChange={(e) => setMonthlyCap(e.target.value)} />
                </div>
              </div>

              <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', fontSize: '0.84rem' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <input type="checkbox" checked={autoDowngrade} onChange={(e) => setAutoDowngrade(e.target.checked)} />
                  Auto-downgrade expensive models → DeepSeek V4.1 Flash / Free Router near cap
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <input type="checkbox" checked={blockOverDailyCap} onChange={(e) => setBlockOverDailyCap(e.target.checked)} />
                  Hard-block paid calls once Daily or Monthly cap is hit
                </label>
              </div>

              <div>
                <button type="submit" className="cc-btn cc-btn-primary" disabled={busy}>
                  <Save size={14} /> Save Spend Shield
                </button>
              </div>
            </form>
          </div>

          {/* Recent Usage Ledger */}
          {(budget?.recent?.length ?? 0) > 0 && (
            <div className="cc-panel" style={{ display: 'grid', gap: 10 }}>
              <strong style={{ fontSize: '0.92rem', color: 'var(--ink-strong)' }}>Recent Token Cost Ledger</strong>
              <div className="cc-row-list">
                {budget!.recent.slice(0, 12).map((row) => (
                  <div key={row.id} className="cc-row" style={{ padding: '10px 0', alignItems: 'center' }}>
                    <div style={{ display: 'grid', gap: 2 }}>
                      <strong style={{ fontSize: '0.84rem', color: 'var(--ink-strong)' }}>{row.model}</strong>
                      <span style={{ fontSize: '0.75rem', color: 'var(--ink-muted)' }}>
                        {row.kind} · {row.inputTokens.toLocaleString()} in / {row.outputTokens.toLocaleString()} out
                        {row.cacheReadTokens > 0 ? ` · ${row.cacheReadTokens.toLocaleString()} cached` : ''}
                      </span>
                    </div>
                    <strong style={{ fontSize: '0.84rem', fontVariantNumeric: 'tabular-nums', color: 'var(--ink-strong)' }}>
                      ${row.costUsd.toFixed(5)}
                    </strong>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {sec === 'keys' && (
        <VaultView
          token={token}
          providers={providers}
          jevProviderName={jevProviderName}
          onVaultUpdated={onVaultUpdated}
        />
      )}

      {sec === 'jev' && (
        <JevView
          token={token}
          audits={audits}
          jevOnline={jevOnline}
          jevProviderName={jevProviderName}
          onAuditsChange={onAuditsChange}
        />
      )}

      {sec === 'secrets' && (
        <SecretRoomView
          token={token}
          secrets={secrets}
          onSecretsChange={onSecretsChange}
        />
      )}

      {sec === 'clone' && <CloneMeshView token={token} stats={cloneStats} />}
    </div>
  );
};
