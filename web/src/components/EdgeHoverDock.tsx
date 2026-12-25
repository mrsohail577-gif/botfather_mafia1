import React, { useState } from 'react';
import {
  Activity,
  BookOpen,
  Cpu,
  KeyRound,
  Lock,
  Pause,
  Play,
  Plug,
  Scale,
  Send,
  Zap,
} from 'lucide-react';
import type {
  CloneStats,
  JevAuditRecord,
  LiveAgentSnapshot,
  ModelSocket,
  NavTab,
  ProviderStatus,
  SecretLog,
  Skill,
} from '../types';

interface Props {
  activeTab: NavTab;
  liveAgents: LiveAgentSnapshot;
  sockets: ModelSocket[];
  audits: JevAuditRecord[];
  skills: Skill[];
  providers: ProviderStatus[];
  secrets: SecretLog[];
  cloneStats: CloneStats;
  pinnedSlot: string | null;
  onPinSlot: (slot: string | null) => void;
  onSelectTab: (tab: NavTab) => void;
  onControlAgent: (agentId: string, action: 'pause' | 'resume' | 'steer', note?: string) => Promise<void>;
}

/**
 * Collapsed right-edge floating icons that stay unobtrusive until hovered or clicked,
 * popping open a bouncy 3D live preview card on demand.
 */
export const EdgeHoverDock: React.FC<Props> = ({
  activeTab,
  liveAgents,
  sockets,
  audits,
  skills,
  providers,
  secrets,
  cloneStats,
  pinnedSlot,
  onPinSlot,
  onSelectTab,
  onControlAgent,
}) => {
  const [steerOpenId, setSteerOpenId] = useState<string | null>(null);
  const [steerText, setSteerText] = useState('');
  const [ctrlBusy, setCtrlBusy] = useState(false);

  const onlineProviders = providers.filter((p) => p.online).length;
  const enabledSockets = sockets.filter((s) => s.enabled).length;
  const latestAudit = audits[0] || null;
  const pctClone = Math.min(
    100,
    Math.round((cloneStats.verifiedTrainingPairs / Math.max(1, cloneStats.targetPairs)) * 100)
  );

  const submitSteer = async (agentId: string) => {
    if (!steerText.trim() || ctrlBusy) return;
    setCtrlBusy(true);
    try {
      await onControlAgent(agentId, 'steer', steerText.trim());
      setSteerText('');
      setSteerOpenId(null);
    } finally {
      setCtrlBusy(false);
    }
  };

  return (
    <aside className="bm-edge-dock" aria-label="Quick module pop-ups">
      {/* 1. Live Agents Pop-Up */}
      <div className={`bm-edge-slot ${pinnedSlot === 'agents' ? 'pinned' : ''}`}>
        <div className="bm-edge-popup" style={{ width: 336 }}>
          <div className="bm-popup-head">
            <span className="bm-popup-tag">Live Agents</span>
            <span className={`bm-popup-status ${liveAgents.activeCount > 0 ? 'working' : ''}`}>
              <span className={`bm-pulse-dot ${liveAgents.activeCount > 0 ? 'working' : ''}`} />
              {liveAgents.activeCount > 0 ? `${liveAgents.activeCount} Working` : 'All Ready'}
            </span>
          </div>

          <div style={{ display: 'grid', gap: 12 }}>
            {liveAgents.agents.map((ag) => {
              const working = ['thinking', 'running', 'auditing', 'revising'].includes(ag.phase);
              return (
                <div
                  key={ag.id}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 15,
                    background: 'var(--surface-subtle)',
                    display: 'grid',
                    gap: 6,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <strong style={{ fontSize: '0.84rem', color: 'var(--ink-strong)' }}>{ag.name}</strong>
                    <span
                      style={{
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        color: working ? 'var(--amber)' : ag.paused ? 'var(--ink-soft)' : 'var(--sage)',
                        textTransform: 'capitalize',
                      }}
                    >
                      {ag.phase.replace('_', ' ')} · {ag.progress}%
                    </span>
                  </div>
                  <div style={{ fontSize: '0.79rem', color: 'var(--ink-muted)', lineHeight: 1.4 }}>
                    {ag.summary}
                  </div>
                  <div className="bm-progress-track">
                    <div
                      className={`bm-progress-fill ${working ? '' : 'sage'}`}
                      style={{ width: `${Math.max(ag.progress, working ? 18 : 6)}%` }}
                    />
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
                    <button
                      type="button"
                      className="bm-quiet-btn"
                      style={{ padding: '4px 8px', fontSize: '0.75rem' }}
                      disabled={ctrlBusy}
                      onClick={() => onControlAgent(ag.id, ag.paused ? 'resume' : 'pause')}
                    >
                      {ag.paused ? <Play size={12} /> : <Pause size={12} />}
                      {ag.paused ? 'Resume' : 'Pause'}
                    </button>
                    <button
                      type="button"
                      className="bm-quiet-btn"
                      style={{ padding: '4px 8px', fontSize: '0.75rem' }}
                      onClick={() => setSteerOpenId((cur) => (cur === ag.id ? null : ag.id))}
                    >
                      Steer
                    </button>
                  </div>

                  {steerOpenId === ag.id && (
                    <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                      <input
                        className="well-input"
                        style={{ padding: '6px 10px', fontSize: '0.78rem' }}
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
                        className="btn-3d btn-3d-orange btn-3d-sm"
                        style={{ padding: '6px 10px' }}
                        disabled={ctrlBusy || !steerText.trim()}
                        onClick={() => void submitSteer(ag.id)}
                      >
                        <Send size={12} />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          className={`bm-edge-trigger ${pinnedSlot === 'agents' ? 'active' : ''}`}
          aria-label="Live Agents"
          onClick={() => onPinSlot(pinnedSlot === 'agents' ? null : 'agents')}
        >
          <Activity size={19} />
          <span className={`bm-edge-badge ${liveAgents.activeCount > 0 ? 'amber' : ''}`} />
        </button>
      </div>

      {/* 2. Plug-and-Play Model Sockets Pop-Up */}
      <div className="bm-edge-slot">
        <div className="bm-edge-popup">
          <div className="bm-popup-head">
            <span className="bm-popup-tag">Model Sockets</span>
            <span className="bm-popup-status">{enabledSockets}/{sockets.length} Plugged</span>
          </div>
          <p className="bm-popup-summary">
            Hot-swap models and mindsets for Planner, Coder, Researcher, Strategist, Voice, or launch a Team Mission.
          </p>
          <button type="button" className="btn-3d btn-3d-orange btn-3d-sm" onClick={() => onSelectTab('sockets')}>
            Open Socket Rack
          </button>
        </div>
        <button
          type="button"
          className={`bm-edge-trigger ${activeTab === 'sockets' ? 'active' : ''}`}
          aria-label="Model Sockets"
          onClick={() => onSelectTab('sockets')}
        >
          <Plug size={18} />
        </button>
      </div>

      {/* 3. Personal Automation Hub Pop-Up */}
      <div className="bm-edge-slot">
        <div className="bm-edge-popup">
          <div className="bm-popup-head">
            <span className="bm-popup-tag">Personal Automation</span>
            <span className="bm-popup-status">Agentic Engine</span>
          </div>
          <p className="bm-popup-summary">
            Manage scheduled routines, incoming webhooks, checkpointed Goals, Standing Orders, Personal Memory &amp; MCP servers.
          </p>
          <button type="button" className="btn-3d btn-3d-orange btn-3d-sm" onClick={() => onSelectTab('automate')}>
            Open Automate Hub
          </button>
        </div>
        <button
          type="button"
          className={`bm-edge-trigger ${activeTab === 'automate' ? 'active' : ''}`}
          aria-label="Personal Automation"
          onClick={() => onSelectTab('automate')}
        >
          <Zap size={18} />
        </button>
      </div>

      {/* 2. Jev Judge Pop-Up */}
      <div className="bm-edge-slot">
        <div className="bm-edge-popup">
          <div className="bm-popup-head">
            <span className="bm-popup-tag">Jev Judge</span>
            <span className="bm-popup-status">
              {latestAudit ? `${latestAudit.verdict}${typeof latestAudit.score === 'number' ? ` · ${latestAudit.score}/10` : ''}` : 'Standby'}
            </span>
          </div>
          <p className="bm-popup-summary">
            {audits.length > 0
              ? `${audits.length} recorded quality audits across your deliverables.`
              : '4-axis rubric grading with automatic revision on fail.'}
          </p>
          <button type="button" className="btn-3d btn-3d-orange btn-3d-sm" onClick={() => onSelectTab('jev')}>
            Open Jev Judge
          </button>
        </div>
        <button
          type="button"
          className={`bm-edge-trigger ${activeTab === 'jev' ? 'active' : ''}`}
          aria-label="Jev Judge"
          onClick={() => onSelectTab('jev')}
        >
          <Scale size={18} />
        </button>
      </div>

      {/* 3. Skills Pop-Up */}
      <div className="bm-edge-slot">
        <div className="bm-edge-popup">
          <div className="bm-popup-head">
            <span className="bm-popup-tag">Playbooks</span>
            <span className="bm-popup-status">{skills.length} Saved</span>
          </div>
          <p className="bm-popup-summary">
            Reusable specialist roles ready to activate inside your Orchestrator chat in one click.
          </p>
          <button type="button" className="btn-3d btn-3d-pine btn-3d-sm" onClick={() => onSelectTab('skills')}>
            Open Playbooks
          </button>
        </div>
        <button
          type="button"
          className={`bm-edge-trigger ${activeTab === 'skills' ? 'active' : ''}`}
          aria-label="Playbooks"
          onClick={() => onSelectTab('skills')}
        >
          <BookOpen size={18} />
        </button>
      </div>

      {/* 4. Vault Pop-Up */}
      <div className="bm-edge-slot">
        <div className="bm-edge-popup">
          <div className="bm-popup-head">
            <span className="bm-popup-tag">Master Vault</span>
            <span className="bm-popup-status">{onlineProviders}/{providers.length} Online</span>
          </div>
          <p className="bm-popup-summary">
            Encrypted provider keys and live connection checks for Gemini, DeepSeek, OpenAI, Claude &amp; Jev.
          </p>
          <button type="button" className="btn-3d btn-3d-walnut btn-3d-sm" onClick={() => onSelectTab('vault')}>
            Open Master Vault
          </button>
        </div>
        <button
          type="button"
          className={`bm-edge-trigger ${activeTab === 'vault' ? 'active' : ''}`}
          aria-label="Master Vault"
          onClick={() => onSelectTab('vault')}
        >
          <KeyRound size={18} />
        </button>
      </div>

      {/* 5. Secret Room Pop-Up */}
      <div className="bm-edge-slot">
        <div className="bm-edge-popup">
          <div className="bm-popup-head">
            <span className="bm-popup-tag">Secret Room</span>
            <span className="bm-popup-status">{secrets.length} Sealed</span>
          </div>
          <p className="bm-popup-summary">
            Encrypted personal notes isolated completely from AI chat history.
          </p>
          <button type="button" className="btn-3d btn-3d-walnut btn-3d-sm" onClick={() => onSelectTab('secrets')}>
            Open Secret Room
          </button>
        </div>
        <button
          type="button"
          className={`bm-edge-trigger ${activeTab === 'secrets' ? 'active' : ''}`}
          aria-label="Secret Room"
          onClick={() => onSelectTab('secrets')}
        >
          <Lock size={18} />
        </button>
      </div>

      {/* 6. Clone & Mesh Pop-Up */}
      <div className="bm-edge-slot">
        <div className="bm-edge-popup">
          <div className="bm-popup-head">
            <span className="bm-popup-tag">Clone &amp; Mesh</span>
            <span className="bm-popup-status">{pctClone}% Dataset</span>
          </div>
          <p className="bm-popup-summary">
            Phase 2 local 2B–4B personal clone &amp; private cross-device mesh across Apple, Windows &amp; Android.
          </p>
          <div className="bm-progress-track" style={{ marginBottom: 12 }}>
            <div className="bm-progress-fill sage" style={{ width: `${Math.max(pctClone, 4)}%` }} />
          </div>
          <button type="button" className="btn-3d btn-3d-pine btn-3d-sm" onClick={() => onSelectTab('clone')}>
            Open Clone &amp; Mesh
          </button>
        </div>
        <button
          type="button"
          className={`bm-edge-trigger ${activeTab === 'clone' ? 'active' : ''}`}
          aria-label="Clone and Mesh"
          onClick={() => onSelectTab('clone')}
        >
          <Cpu size={18} />
        </button>
      </div>
    </aside>
  );
};
