import React, { useState } from 'react';
import { Activity, Maximize2, Pause, Play, Send, Shield, X } from 'lucide-react';
import type { AgentGoal, BudgetSummary, LiveAgentSnapshot, NavTab } from '../types';

interface Props {
  open: boolean;
  liveAgents: LiveAgentSnapshot;
  latestGoal?: AgentGoal | null;
  budget?: BudgetSummary | null;
  onClose: () => void;
  onOpenFloorplan?: () => void;
  onSelectTab: (tab: NavTab) => void;
  onControlAgent: (agentId: string, action: 'pause' | 'resume' | 'steer', note?: string) => Promise<void>;
}

/**
 * Calm slide-over execution inspector (Manus style) replacing floating icon-rail clutter.
 */
export const LiveInspectorDrawer: React.FC<Props> = ({
  open,
  liveAgents,
  latestGoal,
  budget,
  onClose,
  onOpenFloorplan,
  onSelectTab,
  onControlAgent,
}) => {
  const [steerId, setSteerId] = useState<string | null>(null);
  const [steerText, setSteerText] = useState('');
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const submitSteer = async (agentId: string) => {
    if (!steerText.trim() || busy) return;
    setBusy(true);
    try {
      await onControlAgent(agentId, 'steer', steerText.trim());
      setSteerText('');
      setSteerId(null);
    } finally {
      setBusy(false);
    }
  };

  const dailyPct = budget
    ? Math.min(100, Math.round((budget.todayUsd / Math.max(0.01, budget.settings.dailyCapUsd)) * 100))
    : 0;

  return (
    <div
      className="cc-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Live execution inspector"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="cc-drawer">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Activity size={17} color="var(--sage)" />
            <strong style={{ fontSize: '0.98rem', color: 'var(--ink-strong)' }}>Live Execution</strong>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {onOpenFloorplan && (
              <button
                type="button"
                className="cc-btn"
                style={{ minHeight: 32, padding: '0 10px', fontSize: '0.76rem' }}
                onClick={() => {
                  onClose();
                  onOpenFloorplan();
                }}
              >
                <Maximize2 size={13} />
                <span>HQ Map</span>
              </button>
            )}
            <button type="button" className="cc-btn" style={{ minHeight: 32, padding: '0 10px' }} onClick={onClose}>
              <X size={15} />
            </button>
          </div>
        </div>

        {/* Spend Shield Quick Status */}
        {budget && (
          <div className="cc-panel" style={{ padding: 14, display: 'grid', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.8rem' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                <Shield size={14} color="var(--sage)" /> Spend Shield
              </span>
              <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 700, color: 'var(--ink-strong)' }}>
                ${budget.todayUsd.toFixed(3)} / ${budget.settings.dailyCapUsd.toFixed(2)}
              </span>
            </div>
            <div className="cc-meter-track">
              <div
                className={`cc-meter-fill ${dailyPct >= 90 ? 'danger' : dailyPct >= 70 ? 'warn' : ''}`}
                style={{ width: `${Math.max(dailyPct, 3)}%` }}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem', color: 'var(--ink-muted)' }}>
              <span>{budget.deepseekOffPeak ? 'DeepSeek 50% off-peak live' : 'DeepSeek peak hours'}</span>
              <button
                type="button"
                style={{ background: 'none', border: 'none', color: 'var(--amber)', cursor: 'pointer', fontWeight: 600, padding: 0, fontSize: '0.74rem' }}
                onClick={() => {
                  onClose();
                  onSelectTab('vault');
                }}
              >
                Adjust Cap
              </button>
            </div>
          </div>
        )}

        {/* Active Agents Timeline */}
        <div style={{ display: 'grid', gap: 10 }}>
          <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--ink-soft)' }}>
            Active Agents ({liveAgents.activeCount} working)
          </div>
          <div className="cc-row-list">
            {liveAgents.agents.map((ag) => {
              const working = ['thinking', 'running', 'auditing', 'revising'].includes(ag.phase);
              return (
                <div key={ag.id} className="cc-row" style={{ padding: '12px 0', display: 'grid', gap: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <strong style={{ fontSize: '0.86rem', color: 'var(--ink-strong)' }}>{ag.name}</strong>
                    <span
                      style={{
                        fontSize: '0.73rem',
                        fontWeight: 700,
                        color: working ? 'var(--amber)' : ag.paused ? 'var(--ink-soft)' : 'var(--sage)',
                        textTransform: 'capitalize',
                      }}
                    >
                      {ag.phase.replace('_', ' ')} · {ag.progress}%
                    </span>
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--ink-muted)', lineHeight: 1.45 }}>{ag.summary}</div>
                  <div className="cc-meter-track">
                    <div
                      className={`cc-meter-fill ${working ? 'warn' : ''}`}
                      style={{ width: `${Math.max(ag.progress, working ? 18 : 6)}%` }}
                    />
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="cc-btn"
                      style={{ minHeight: 30, padding: '0 10px', fontSize: '0.75rem' }}
                      disabled={busy}
                      onClick={() => void onControlAgent(ag.id, ag.paused ? 'resume' : 'pause')}
                    >
                      {ag.paused ? <Play size={12} /> : <Pause size={12} />}
                      {ag.paused ? 'Resume' : 'Pause'}
                    </button>
                    <button
                      type="button"
                      className="cc-btn"
                      style={{ minHeight: 30, padding: '0 10px', fontSize: '0.75rem' }}
                      onClick={() => setSteerId((cur) => (cur === ag.id ? null : ag.id))}
                    >
                      Steer
                    </button>
                  </div>

                  {steerId === ag.id && (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input
                        className="well-input"
                        style={{ padding: '7px 10px', fontSize: '0.8rem' }}
                        value={steerText}
                        onChange={(e) => setSteerText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void submitSteer(ag.id);
                          }
                        }}
                        placeholder={`Steer ${ag.name}...`}
                      />
                      <button
                        type="button"
                        className="cc-btn cc-btn-accent"
                        style={{ minHeight: 34, padding: '0 10px' }}
                        disabled={busy || !steerText.trim()}
                        onClick={() => void submitSteer(ag.id)}
                      >
                        <Send size={13} />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Latest Blueprint Mission Preview */}
        {latestGoal && (
          <div style={{ display: 'grid', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--ink-soft)' }}>Latest Mission</span>
              <button
                type="button"
                className="cc-btn"
                style={{ minHeight: 28, padding: '0 10px', fontSize: '0.74rem' }}
                onClick={() => {
                  onClose();
                  onSelectTab('missions');
                }}
              >
                Open Missions
              </button>
            </div>
            <div className="cc-panel" style={{ padding: 14, display: 'grid', gap: 8 }}>
              <strong style={{ fontSize: '0.86rem', color: 'var(--ink-strong)' }}>{latestGoal.title}</strong>
              <div className="cc-timeline">
                {(latestGoal.steps || []).slice(0, 4).map((st) => (
                  <div key={st.index} className="cc-tl-item" style={{ padding: '4px 0 8px 14px' }}>
                    <span className={`cc-tl-dot ${st.status}`} style={{ top: 8 }} />
                    <div style={{ fontSize: '0.78rem', color: 'var(--ink-strong)', fontWeight: 600 }}>{st.title}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
};
