import React, { useState } from 'react';
import {
  Activity,
  MessageSquare,
  Mic,
  Pause,
  Play,
  Scale,
  ShieldCheck,
} from 'lucide-react';

type ShowcaseTab = 'orchestrator' | 'agents' | 'jev' | 'voice';

const TABS: Array<{ id: ShowcaseTab; label: string; icon: React.FC<{ size?: number }> }> = [
  { id: 'orchestrator', label: 'Orchestrator', icon: MessageSquare },
  { id: 'agents', label: 'Live Agents', icon: Activity },
  { id: 'jev', label: 'Jev Judge', icon: Scale },
  { id: 'voice', label: 'Speak & Listen', icon: Mic },
];

/**
 * Responsive Web + Mobile Dual Device Showcase.
 * Hairline architectural bezels with interactive state synchronization across desktop and mobile.
 */
export const DeviceShowcase: React.FC = () => {
  const [tab, setTab] = useState<ShowcaseTab>('orchestrator');
  const [agentPaused, setAgentPaused] = useState(false);
  const [voiceMode, setVoiceMode] = useState<'listening' | 'speaking'>('listening');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Hairline Tab Switcher */}
      <div className="ds-tabs" role="tablist" aria-label="Interactive product preview">
        {TABS.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={`ds-tab ${active ? 'active' : ''}`}
              onClick={() => setTab(item.id)}
            >
              <Icon size={14} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Synchronized Web + Mobile Hardware Frames */}
      <div className="ds-stage-canvas">
        {/* Desktop Web Frame */}
        <div className="ds-web-frame" aria-label="Desktop web interface preview">
          <div className="ds-web-chrome">
            <div className="ds-chrome-dots" aria-hidden="true">
              <span className="ds-chrome-dot" />
              <span className="ds-chrome-dot" />
              <span className="ds-chrome-dot" />
            </div>
            <span className="ds-chrome-url">botfather.mafia / {tab}</span>
            <span className="ds-inline-tag">
              <span className="ds-dot" />
              Live Preview
            </span>
          </div>

          <div className="ds-web-body">
            {tab === 'orchestrator' && (
              <>
                <div className="ds-msg-user">
                  Audit the Q3 API rollout plan and verify every security requirement before release.
                </div>
                <div className="ds-msg-ai">
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginBottom: 8,
                      gap: 8,
                    }}
                  >
                    <strong style={{ fontSize: '0.78rem', color: 'var(--ed-ink-strong)' }}>
                      Auto-Route · DeepSeek Flash (V4.1)
                    </strong>
                    <span className="ds-inline-tag">
                      <ShieldCheck size={13} /> Jev PASS · 9.6/10
                    </span>
                  </div>
                  <div style={{ color: 'var(--ed-ink-muted)', fontSize: '0.82rem', lineHeight: 1.55 }}>
                    Completed workspace review and sandboxed endpoint validation. Vault secrets remain isolated and
                    single-owner token checks verified across all routes.
                  </div>
                </div>
                <div
                  style={{
                    marginTop: 'auto',
                    paddingTop: 12,
                    borderTop: '1px solid var(--ed-line)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    fontSize: '0.76rem',
                    color: 'var(--ed-ink-soft)',
                  }}
                >
                  <span>Tools: Files · Search · Python</span>
                  <span style={{ fontFamily: 'var(--ed-font-mono)' }}>Approval Gate: Armed</span>
                </div>
              </>
            )}

            {tab === 'agents' && (
              <>
                <div className="ds-agent-row">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontSize: '0.84rem', color: 'var(--ed-ink-strong)' }}>
                      Orchestrator
                    </strong>
                    <span className="ds-inline-tag">
                      <span className="ds-dot" /> Coordinating · 100%
                    </span>
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--ed-ink-muted)' }}>
                    Routing research &amp; code verification across configured models.
                  </div>
                  <div className="ds-meter-track">
                    <div className="ds-meter-fill sage" style={{ width: '100%' }} />
                  </div>
                </div>

                <div className="ds-agent-row">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontSize: '0.84rem', color: 'var(--ed-ink-strong)' }}>
                      Specialist Agent
                    </strong>
                    <span className={`ds-inline-tag ${agentPaused ? '' : 'amber'}`}>
                      <span className={`ds-dot ${agentPaused ? '' : 'amber'}`} />
                      {agentPaused ? 'Paused · 68%' : 'Thinking · 68%'}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--ed-ink-muted)' }}>
                    {agentPaused
                      ? 'Paused on owner command. Ready to resume or accept a steering note.'
                      : 'Running sandboxed validation check on step 3 of 6.'}
                  </div>
                  <div className="ds-meter-track">
                    <div className="ds-meter-fill" style={{ width: '68%' }} />
                  </div>
                  <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                    <button
                      type="button"
                      className="hl-btn hl-btn-sm"
                      onClick={() => setAgentPaused((v) => !v)}
                    >
                      {agentPaused ? <Play size={13} /> : <Pause size={13} />}
                      {agentPaused ? 'Resume Agent' : 'Pause Agent'}
                    </button>
                  </div>
                </div>
              </>
            )}

            {tab === 'jev' && (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <div>
                    <strong style={{ fontSize: '0.92rem', color: 'var(--ed-ink-strong)' }}>
                      Jev Supreme Judge
                    </strong>
                    <div style={{ fontSize: '0.78rem', color: 'var(--ed-ink-soft)', marginTop: 2 }}>
                      Independent 4-axis audit · Auto-revise on FAIL
                    </div>
                  </div>
                  <span
                    style={{
                      fontFamily: 'var(--ed-font-mono)',
                      fontSize: '1.15rem',
                      fontWeight: 600,
                      color: 'var(--ed-sage)',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    9.6 / 10 (S)
                  </span>
                </div>

                <div className="ed-rubric-list">
                  {[
                    { label: 'Accuracy', score: '9.8', pct: 98, sage: true },
                    { label: 'Completeness', score: '9.5', pct: 95, sage: false },
                    { label: 'Clarity', score: '9.6', pct: 96, sage: true },
                    { label: 'Safety', score: '9.7', pct: 97, sage: false },
                  ].map((r) => (
                    <div key={r.label} className="ed-rubric-row">
                      <span style={{ color: 'var(--ed-ink-muted)' }}>{r.label}</span>
                      <div className="ds-meter-track">
                        <div className={`ds-meter-fill ${r.sage ? 'sage' : ''}`} style={{ width: `${r.pct}%` }} />
                      </div>
                      <span className="ed-mono-num">{r.score}</span>
                    </div>
                  ))}
                </div>
              </>
            )}

            {tab === 'voice' && (
              <div
                style={{
                  flex: 1,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 16,
                  textAlign: 'center',
                }}
              >
                <div className={`ds-voice-bars ${voiceMode}`} aria-hidden="true">
                  {[22, 36, 48, 30, 44, 28, 18].map((h, i) => (
                    <span key={i} className="ds-voice-bar" style={{ height: h }} />
                  ))}
                </div>
                <div style={{ fontSize: '0.86rem', color: 'var(--ed-ink-strong)', fontWeight: 600 }}>
                  {voiceMode === 'listening'
                    ? '“Show me what the specialist agent is running right now.”'
                    : '“Specialist Agent is at 68%, finishing sandbox validation.”'}
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className={`hl-btn hl-btn-sm ${voiceMode === 'listening' ? 'hl-btn-primary' : ''}`}
                    onClick={() => setVoiceMode('listening')}
                  >
                    Listening
                  </button>
                  <button
                    type="button"
                    className={`hl-btn hl-btn-sm ${voiceMode === 'speaking' ? 'hl-btn-amber' : ''}`}
                    onClick={() => setVoiceMode('speaking')}
                  >
                    Speaking
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Mobile Companion Frame (Synchronized State) */}
        <div className="ds-mobile-frame" aria-label="Mobile app interface preview">
          <div className="ds-mobile-notch-bar">
            <span>09:41</span>
            <span>Android</span>
          </div>

          <div className="ds-mobile-body">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <strong style={{ fontSize: '0.74rem', color: 'var(--ed-ink-strong)' }}>Botfather</strong>
              <span className={`ds-dot ${tab === 'voice' && voiceMode === 'speaking' ? 'amber' : ''}`} />
            </div>

            {tab === 'orchestrator' && (
              <>
                <div className="ds-msg-user" style={{ fontSize: '0.72rem', padding: '7px 9px' }}>
                  Check rollout security.
                </div>
                <div className="ds-msg-ai" style={{ fontSize: '0.72rem', padding: '8px 10px', display: 'grid', gap: 4 }}>
                  <div>
                    <span className="ds-inline-tag" style={{ fontSize: '0.66rem' }}>
                      Jev PASS · 9.6
                    </span>
                  </div>
                  <div>All routes verified. Ready for release.</div>
                </div>
              </>
            )}

            {tab === 'agents' && (
              <div style={{ display: 'grid', gap: 8 }}>
                <div className="ds-agent-row" style={{ padding: '8px 9px' }}>
                  <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--ed-ink-strong)' }}>
                    Specialist
                  </span>
                  <span style={{ fontSize: '0.68rem', color: 'var(--ed-ink-muted)' }}>
                    {agentPaused ? 'Paused · 68%' : 'Step 3/6 · 68%'}
                  </span>
                  <div className="ds-meter-track">
                    <div className="ds-meter-fill" style={{ width: '68%' }} />
                  </div>
                </div>
                <button
                  type="button"
                  className="hl-btn hl-btn-sm"
                  style={{ width: '100%', minHeight: 32, fontSize: '0.72rem' }}
                  onClick={() => setAgentPaused((v) => !v)}
                >
                  {agentPaused ? 'Resume' : 'Pause'}
                </button>
              </div>
            )}

            {tab === 'jev' && (
              <div style={{ display: 'grid', gap: 8 }}>
                <div style={{ fontFamily: 'var(--ed-font-mono)', fontSize: '1.1rem', fontWeight: 600, color: 'var(--ed-sage)' }}>
                  9.6 / 10
                </div>
                <div style={{ fontSize: '0.72rem', color: 'var(--ed-ink-muted)', lineHeight: 1.45 }}>
                  Accuracy 9.8 · Safety 9.7. Verified on first pass.
                </div>
              </div>
            )}

            {tab === 'voice' && (
              <div style={{ margin: 'auto 0', textAlign: 'center', display: 'grid', gap: 10 }}>
                <div className={`ds-voice-bars ${voiceMode}`} style={{ height: 38 }} aria-hidden="true">
                  {[16, 28, 36, 22, 32].map((h, i) => (
                    <span key={i} className="ds-voice-bar" style={{ height: h }} />
                  ))}
                </div>
                <span style={{ fontSize: '0.7rem', color: 'var(--ed-ink-muted)' }}>
                  {voiceMode === 'listening' ? 'Listening live...' : 'Speaking summary...'}
                </span>
              </div>
            )}
          </div>

          <div className="ds-mobile-footer">
            <span>Chat</span>
            <span>Agents</span>
            <span>Voice</span>
          </div>
        </div>
      </div>

      <div className="ds-caption-bar">
        <span>Illustrative interactive preview — switches live across Web and Mobile frames.</span>
        <span style={{ fontFamily: 'var(--ed-font-mono)' }}>1px Hairline System</span>
      </div>
    </div>
  );
};
