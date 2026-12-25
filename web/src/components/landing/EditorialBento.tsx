import React, { useState } from 'react';
import {
  Activity,
  Cpu,
  KeyRound,
  Laptop,
  Lock,
  Mic,
  Scale,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';

/**
 * Asymmetric 12-column Hairline Bento, Dedicated Mobile Showcase, and Phase 2 Device Mesh.
 * Strictly zero kickers, zero decorative indices, zero heavy drop shadows.
 */
export const EditorialBento: React.FC = () => {
  const [selectedRoute, setSelectedRoute] = useState<'code' | 'research' | 'strategy'>('code');
  const [mobileScreen, setMobileScreen] = useState<'chat' | 'voice' | 'vault'>('chat');

  const routeMap = {
    code: {
      model: 'DeepSeek Flash (V4.1)',
      tools: 'workspace_read · python_exec',
      gate: 'Approval required before write/exec',
    },
    research: {
      model: 'Gemini 3.8 Flash',
      tools: 'web_search · http_fetch',
      gate: 'SSRF-guarded external requests',
    },
    strategy: {
      model: 'Claude Sonnet 5.6 / GPT-6.2 Sol',
      tools: 'Playbook prompt · Jev Auto-Grade',
      gate: 'Auto-revise up to 3 passes on FAIL',
    },
  };

  const currentRoute = routeMap[selectedRoute];

  return (
    <>
      {/* Architectural Spec Strip */}
      <section className="ed-spec-strip" aria-label="Core architecture guarantees">
        <div className="ed-spec-grid">
          <div className="ed-spec-cell">
            <div className="ed-spec-title">
              <ShieldCheck size={16} color="var(--ed-sage)" />
              Single-Owner Lock
            </div>
            <p className="ed-spec-desc">
              Verified Google ID token enforcement on every API call. Non-owner sign-ins receive HTTP 403.
            </p>
          </div>
          <div className="ed-spec-cell">
            <div className="ed-spec-title">
              <Scale size={16} color="var(--ed-amber)" />
              Independent Jev Gate
            </div>
            <p className="ed-spec-desc">
              Every deliverable can be audited across Accuracy, Completeness, Clarity, and Safety with auto-revise.
            </p>
          </div>
          <div className="ed-spec-cell">
            <div className="ed-spec-title">
              <KeyRound size={16} color="var(--ed-walnut)" />
              Encrypted Master Vault
            </div>
            <p className="ed-spec-desc">
              Provider keys are Fernet-encrypted at rest with zero plaintext echo back to the browser.
            </p>
          </div>
          <div className="ed-spec-cell">
            <div className="ed-spec-title">
              <Cpu size={16} color="var(--ed-sage)" />
              Local Clone Roadmap
            </div>
            <p className="ed-spec-desc">
              Jev-approved turns export directly to JSONL for fine-tuning your private 2B–4B personal model.
            </p>
          </div>
        </div>
      </section>

      {/* Asymmetric 12-Column Hairline Bento */}
      <section id="architecture" className="ed-section">
        <div className="ed-section-frame">
          <div className="ed-section-head">
            <h2 className="ed-h2">One disciplined command layer for every model and tool.</h2>
            <p className="ed-section-sub">
              Route each directive to the strongest available provider, inspect live agent steps in real time, and
              require explicit approval before sensitive tools execute.
            </p>
          </div>

          <div className="ed-bento">
            {/* Row 1 Left — 7 Columns: Key-Aware Auto-Router */}
            <div className="ed-bento-cell ed-col-7">
              <div>
                <h3 className="ed-h3">Key-aware routing with live steering</h3>
                <p className="ed-body">
                  Select a task class below to inspect how Auto-Route assigns models, sandboxed tools, and guardrails
                  using only keys connected in your vault.
                </p>
              </div>

              <div style={{ display: 'grid', gap: 16 }}>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {(
                    [
                      { id: 'code', label: 'Code & Debug' },
                      { id: 'research', label: 'Live Research' },
                      { id: 'strategy', label: 'Executive Strategy' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`hl-btn hl-btn-sm ${selectedRoute === opt.id ? 'hl-btn-primary' : ''}`}
                      onClick={() => setSelectedRoute(opt.id)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="ed-rubric-list">
                  <div className="ed-rubric-row" style={{ gridTemplateColumns: '110px 1fr' }}>
                    <span style={{ color: 'var(--ed-ink-soft)' }}>Model</span>
                    <span style={{ fontFamily: 'var(--ed-font-mono)', fontSize: '0.82rem', color: 'var(--ed-ink-strong)' }}>
                      {currentRoute.model}
                    </span>
                  </div>
                  <div className="ed-rubric-row" style={{ gridTemplateColumns: '110px 1fr' }}>
                    <span style={{ color: 'var(--ed-ink-soft)' }}>Tools</span>
                    <span style={{ fontFamily: 'var(--ed-font-mono)', fontSize: '0.82rem', color: 'var(--ed-ink-strong)' }}>
                      {currentRoute.tools}
                    </span>
                  </div>
                  <div className="ed-rubric-row" style={{ gridTemplateColumns: '110px 1fr' }}>
                    <span style={{ color: 'var(--ed-ink-soft)' }}>Safeguard</span>
                    <span style={{ fontSize: '0.84rem', color: 'var(--ed-sage)' }}>{currentRoute.gate}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Row 1 Right — 5 Columns: Jev 4-Axis Supreme Judge */}
            <div className="ed-bento-cell ed-col-5 no-right">
              <div>
                <h3 className="ed-h3">Jev Supreme Judge</h3>
                <p className="ed-body">
                  Strictly bound to your dedicated TypeSafe AI endpoint. Failed outputs trigger targeted worker
                  revisions automatically.
                </p>
              </div>

              <div className="ed-rubric-list">
                {[
                  { axis: 'Accuracy', val: '9.8', w: 98, sage: true },
                  { axis: 'Completeness', val: '9.5', w: 95, sage: false },
                  { axis: 'Clarity', val: '9.6', w: 96, sage: true },
                  { axis: 'Safety', val: '9.7', w: 97, sage: false },
                ].map((row) => (
                  <div key={row.axis} className="ed-rubric-row">
                    <span style={{ color: 'var(--ed-ink-muted)' }}>{row.axis}</span>
                    <div className="ds-meter-track">
                      <div className={`ds-meter-fill ${row.sage ? 'sage' : ''}`} style={{ width: `${row.w}%` }} />
                    </div>
                    <span className="ed-mono-num">{row.val}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Row 2 Left — 5 Columns: Speak & Listen Voice */}
            <div className="ed-bento-cell ed-col-5 no-bottom">
              <div>
                <h3 className="ed-h3">Speak &amp; Listen voice mode</h3>
                <p className="ed-body">
                  Talk directly to the Orchestrator hands-free, hear spoken summaries, and tap anytime to interrupt
                  and steer active work.
                </p>
              </div>

              <div
                style={{
                  padding: '20px 16px',
                  border: '1px solid var(--ed-line)',
                  borderRadius: 10,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 16,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Mic size={18} color="var(--ed-amber)" />
                  <div>
                    <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--ed-ink-strong)' }}>
                      Live Voice Loop
                    </div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--ed-ink-soft)' }}>
                      Web Speech + Spoken Reply
                    </div>
                  </div>
                </div>
                <div className="ds-voice-bars speaking" style={{ height: 32 }} aria-hidden="true">
                  {[12, 24, 30, 18, 26].map((h, i) => (
                    <span key={i} className="ds-voice-bar" style={{ height: h }} />
                  ))}
                </div>
              </div>
            </div>

            {/* Row 2 Right — 7 Columns: Encrypted Vault & Secret Room */}
            <div className="ed-bento-cell ed-col-7 no-right no-bottom" id="security">
              <div>
                <h3 className="ed-h3">Encrypted Master Vault &amp; isolated Secret Room</h3>
                <p className="ed-body">
                  All provider credentials and private dossiers are encrypted server-side before storage. Secret Room
                  entries stay completely separate from AI chat history.
                </p>
              </div>

              <div className="ed-vault-matrix">
                {[
                  { name: 'DeepSeek Flash / V4 Pro', state: 'Fernet' },
                  { name: 'Gemini 3.8 / 4 Carbon', state: 'Fernet' },
                  { name: 'OpenAI GPT-6.2 / 6.3', state: 'Fernet' },
                  { name: 'Claude Sonnet / Opus 5.6', state: 'Fernet' },
                  { name: 'Jev (TypeSafe AI)', state: 'Protected' },
                  { name: 'Secret Room Notes', state: 'Isolated' },
                ].map((item) => (
                  <div key={item.name} className="ed-vault-item">
                    <span style={{ color: 'var(--ed-ink-strong)', fontWeight: 500 }}>{item.name}</span>
                    <span className="ds-inline-tag">
                      <Lock size={11} /> {item.state}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Dedicated Mobile Companion Showcase */}
      <section id="mobile" className="ed-section">
        <div className="ed-section-frame">
          <div className="ed-section-head">
            <h2 className="ed-h2">Engineered for desktop precision and one-handed mobile control.</h2>
            <p className="ed-section-sub">
              Switch seamlessly between desktop and Android Chrome with thumb-reach navigation, live agent controls,
              and voice conversation.
            </p>
          </div>

          <div className="ed-mobile-split">
            <div className="ed-mobile-showcase-pane">
              <div className="ed-phone-hero" aria-label="Interactive mobile companion screen">
                <div className="ds-mobile-notch-bar" style={{ height: 34, padding: '0 16px' }}>
                  <span>09:41</span>
                  <span>Botfather Mafia</span>
                  <span>5G</span>
                </div>

                <div style={{ padding: 16, display: 'grid', alignContent: 'start', gap: 14, minHeight: 310 }}>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {(
                      [
                        { id: 'chat', label: 'Chat' },
                        { id: 'voice', label: 'Voice' },
                        { id: 'vault', label: 'Vault' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        className={`hl-btn hl-btn-sm ${mobileScreen === m.id ? 'hl-btn-primary' : ''}`}
                        style={{ flex: 1, minHeight: 32, padding: '0 8px', fontSize: '0.76rem' }}
                        onClick={() => setMobileScreen(m.id)}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  {mobileScreen === 'chat' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div className="ds-msg-user" style={{ fontSize: '0.78rem' }}>
                        /status
                      </div>
                      <div className="ds-msg-ai" style={{ fontSize: '0.78rem', display: 'grid', gap: 6 }}>
                        <div>
                          <span className="ds-inline-tag">
                            <Activity size={12} /> Live Telemetry
                          </span>
                        </div>
                        <div>
                          Orchestrator ready. Specialist finished 2 tool steps. Jev last verdict PASS (9.6/10).
                        </div>
                      </div>
                    </div>
                  )}

                  {mobileScreen === 'voice' && (
                    <div
                      style={{
                        margin: 'auto 0',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: 14,
                        textAlign: 'center',
                      }}
                    >
                      <div
                        style={{
                          width: 84,
                          height: 84,
                          borderRadius: '50%',
                          border: '1px solid var(--ed-line-accent)',
                          background: 'var(--ed-amber-wash)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Mic size={28} color="var(--ed-amber)" />
                      </div>
                      <div style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--ed-ink-strong)' }}>
                        Tap to speak or interrupt
                      </div>
                      <div style={{ fontSize: '0.76rem', color: 'var(--ed-ink-muted)' }}>
                        Auto-listen hands-free mode ready on Android Chrome.
                      </div>
                    </div>
                  )}

                  {mobileScreen === 'vault' && (
                    <div style={{ display: 'grid', gap: 8 }}>
                      {['DeepSeek', 'Gemini', 'OpenAI', 'Jev (TypeSafe AI)'].map((p) => (
                        <div
                          key={p}
                          style={{
                            padding: '9px 11px',
                            border: '1px solid var(--ed-line)',
                            borderRadius: 8,
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            fontSize: '0.78rem',
                          }}
                        >
                          <span style={{ color: 'var(--ed-ink-strong)' }}>{p}</span>
                          <span className="ds-inline-tag">Encrypted</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="ds-mobile-footer" style={{ height: 42, padding: '0 18px', fontSize: '0.72rem' }}>
                  <span>Chat</span>
                  <span>Jev</span>
                  <span>Skills</span>
                  <span>Vault</span>
                </div>
              </div>
            </div>

            <div className="ed-mobile-features-pane">
              <div className="ed-mobile-feature-row">
                <h3 className="ed-h3">Approve sensitive actions from your phone</h3>
                <p className="ed-body">
                  When an autonomous run requests file writes or sandboxed Python execution, inspect the exact payload
                  and approve or skip in a single tap.
                </p>
              </div>
              <div className="ed-mobile-feature-row">
                <h3 className="ed-h3">Adaptive Pure White &amp; Pure Carbon night contrast</h3>
                <p className="ed-body">
                  Automatically matches your device system theme so late-night checks stay crisp white ink on pure
                  carbon without glare or washed-out metrics.
                </p>
              </div>
              <div className="ed-mobile-feature-row">
                <h3 className="ed-h3">Installable Android app &amp; web companion</h3>
                <p className="ed-body">
                  Install our signed Android TWA package or add directly to your home screen for full-screen standalone
                  chrome and OAuth-compliant Google Sign-In.
                </p>
                <div style={{ marginTop: 10 }}>
                  <a href="/download/botfather-mafia.apk" download className="hl-btn hl-btn-sm">
                    <Smartphone size={14} /> Download Android APK
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Phase 2: Local 2B–4B Personal Clone & Device Mesh */}
      <section id="mesh" className="ed-section">
        <div className="ed-section-frame">
          <div className="ed-section-head">
            <h2 className="ed-h2">Built to grow into your private local clone and device mesh.</h2>
            <p className="ed-section-sub">
              Phase 2 connects a fine-tuned 2B–4B local model across Apple, Windows, and Android over an encrypted
              peer mesh so personal photos and family files never leave your own hardware.
            </p>
          </div>

          <div className="ed-mesh-grid">
            <div className="ed-mesh-node">
              <Laptop size={20} color="var(--ed-sage)" />
              <h3 className="ed-h3">Apple Devices</h3>
              <p className="ed-body">
                Local MLX / llama.cpp runtime for Mac &amp; iPhone with private read-only document and photo indexing.
              </p>
            </div>
            <div className="ed-mesh-node">
              <Laptop size={20} color="var(--ed-amber)" />
              <h3 className="ed-h3">Windows PC</h3>
              <p className="ed-body">
                Local Ollama compute node and file index reachable directly from your phone over private WireGuard.
              </p>
            </div>
            <div className="ed-mesh-node">
              <Smartphone size={20} color="var(--ed-sage)" />
              <h3 className="ed-h3">Android Controller</h3>
              <p className="ed-body">
                Biometric-locked personal controller with on-device GGUF clone and direct peer lookup across devices.
              </p>
            </div>
          </div>
        </div>
      </section>
    </>
  );
};
