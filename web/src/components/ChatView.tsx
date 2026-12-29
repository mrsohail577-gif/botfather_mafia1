import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Check,
  Download,
  Mic,
  Plus,
  Send,
  ShieldAlert,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type {
  BudgetSummary,
  ChatSession,
  CloneStats,
  JevAuditRecord,
  LiveAgentSnapshot,
  ModelSocket,
  PendingApproval,
  Skill,
} from '../types';
import { AgentCore3D } from './AgentCore3D';
import { CompactHighwayStrip } from './CompactHighwayStrip';
import { VoiceOrbModal } from './VoiceOrbModal';

interface Props {
  token: string;
  sessions: ChatSession[];
  activeSessionId: string;
  models: string[];
  skills: Skill[];
  sockets: ModelSocket[];
  liveAgents?: LiveAgentSnapshot;
  jevOnline: boolean;
  jevProviderName: string;
  jumpSkillId: string;
  jumpSocketId: string;
  onConsumeJumpSkill: () => void;
  onConsumeJumpSocket: () => void;
  onSelectSession: (id: string) => void;
  onSessionsChange: (sessions: ChatSession[]) => void;
  onAuditsAdded: (audits: JevAuditRecord[], cloneStats?: CloneStats) => void;
  onLiveAgentsUpdate: (snapshot: LiveAgentSnapshot) => void;
  onBudgetUpdate?: (budget: BudgetSummary) => void;
  onOpenAgentsPopup: () => void;
  onExpandCompanyMap?: (focusEmployeeId?: string) => void;
  onOpenMeetingRoom?: (employeeId?: string) => void;
}

const TOOL_CATALOG = [
  { key: 'workspace_list', label: 'Files' },
  { key: 'workspace_read', label: 'Read' },
  { key: 'workspace_write', label: 'Write' },
  { key: 'web_search', label: 'Web Search' },
  { key: 'http_fetch', label: 'Web API' },
  { key: 'python_exec', label: 'Python' },
];

export const ChatView: React.FC<Props> = ({
  token,
  sessions,
  activeSessionId,
  models,
  skills,
  sockets,
  liveAgents,
  jevOnline,
  jevProviderName,
  jumpSkillId,
  jumpSocketId,
  onConsumeJumpSkill,
  onConsumeJumpSocket,
  onSelectSession,
  onSessionsChange,
  onAuditsAdded,
  onLiveAgentsUpdate,
  onBudgetUpdate,
  onOpenAgentsPopup,
  onExpandCompanyMap,
  onOpenMeetingRoom,
}) => {
  const activeSession = sessions.find((s) => s.id === activeSessionId) || sessions[0];

  const [workerChoice, setWorkerChoice] = useState(activeSession?.workerModel || 'Auto-Route');
  const [skillId, setSkillId] = useState(activeSession?.skillId || '');
  const [socketId, setSocketId] = useState('');
  const [showControls, setShowControls] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);

  const [agentMode, setAgentMode] = useState(true);
  const [requireApproval, setRequireApproval] = useState(true);
  const [maxSteps, setMaxSteps] = useState(6);
  const [allowedTools, setAllowedTools] = useState<string[]>(TOOL_CATALOG.map((t) => t.key));

  const [autoJev, setAutoJev] = useState(true);
  const [autoRevise, setAutoRevise] = useState(true);
  const [maxRevisions, setMaxRevisions] = useState(2);

  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState<PendingApproval | null>(null);
  const feedEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (activeSession) {
      setWorkerChoice(models.includes(activeSession.workerModel) ? activeSession.workerModel : 'Auto-Route');
      setSkillId(activeSession.skillId || '');
      setPending(null);
      setError('');
    }
  }, [activeSession?.id]);

  useEffect(() => {
    if (jumpSkillId) {
      setSkillId(jumpSkillId);
      const matched = skills.find((s) => s.id === jumpSkillId);
      if (matched && models.includes(matched.defaultModel)) {
        setWorkerChoice(matched.defaultModel);
      }
      onConsumeJumpSkill();
    }
  }, [jumpSkillId]);

  useEffect(() => {
    if (jumpSocketId) {
      setSocketId(jumpSocketId);
      const sock = sockets.find((s) => s.id === jumpSocketId);
      if (sock) {
        if (models.includes(sock.model)) setWorkerChoice(sock.model);
        if (sock.tools?.length) setAllowedTools(sock.tools);
        setMaxSteps(sock.maxSteps || 5);
        setRequireApproval(Boolean(sock.requireApproval));
      }
      onConsumeJumpSocket();
    }
  }, [jumpSocketId]);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [activeSession?.messages?.length, pending, busy]);

  // Poll live agent state while a run is actively executing
  useEffect(() => {
    if (!busy) return;
    let alive = true;
    const poll = async () => {
      try {
        const snap = await apiFetch<LiveAgentSnapshot>('/api/agents/live', token);
        if (alive) onLiveAgentsUpdate(snap);
      } catch {
        // ignore transient poll errors
      }
    };
    const timer = window.setInterval(poll, 1100);
    void poll();
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [busy, token]);

  const toggleTool = (key: string) => {
    setAllowedTools((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  const handleNewSession = async () => {
    setError('');
    try {
      const created = await apiFetch<ChatSession>('/api/sessions', token, {
        method: 'POST',
        body: JSON.stringify({ title: 'New Session', workerModel: workerChoice, skillId }),
      });
      onSessionsChange([created, ...sessions]);
      onSelectSession(created.id);
    } catch (e: unknown) {
      setError((e as Error).message);
    }
  };

  const handleDeleteSession = async () => {
    if (!activeSession) return;
    setError('');
    try {
      await apiFetch(`/api/sessions/${activeSession.id}`, token, { method: 'DELETE' });
      const remaining = sessions.filter((s) => s.id !== activeSession.id);
      if (remaining.length === 0) {
        const fresh = await apiFetch<ChatSession>('/api/sessions', token, {
          method: 'POST',
          body: JSON.stringify({ title: 'New Session' }),
        });
        onSessionsChange([fresh]);
        onSelectSession(fresh.id);
      } else {
        onSessionsChange(remaining);
        onSelectSession(remaining[0].id);
      }
    } catch (e: unknown) {
      setError((e as Error).message);
    }
  };

  const handleExport = () => {
    if (!activeSession) return;
    const md = (activeSession.messages || [])
      .map((m) => `### ${m.role.toUpperCase()}\n${m.content}`)
      .join('\n\n');
    const blob = new Blob([md || '# Empty Session\n'], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `botfather_session_${activeSession.id.slice(0, 8)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const updateSessionInList = (updated: ChatSession) => {
    onSessionsChange([updated, ...sessions.filter((s) => s.id !== updated.id)]);
  };

  const executePromptText = async (rawText: string, overrideSocketId?: string): Promise<string | null> => {
    if (!activeSession || !rawText.trim() || busy || pending) return null;
    const text = rawText.trim();
    const chosenSocketId = overrideSocketId !== undefined ? overrideSocketId : socketId;
    const matchedSock = sockets.find((s) => s.id === chosenSocketId);
    const effectiveModel =
      overrideSocketId && matchedSock && models.includes(matchedSock.model)
        ? matchedSock.model
        : workerChoice;
    setBusy(true);
    setError('');

    try {
      const res = await apiFetch<{
        status: 'completed' | 'approval_required';
        session: ChatSession;
        pendingApproval?: PendingApproval;
        auditsAdded?: JevAuditRecord[];
        cloneStats?: CloneStats;
        liveAgents?: LiveAgentSnapshot;
        budget?: BudgetSummary;
      }>('/api/chat/execute', token, {
        method: 'POST',
        body: JSON.stringify({
          sessionId: activeSession.id,
          prompt: text,
          workerChoice: effectiveModel,
          skillId,
          socketId: chosenSocketId,
          agentMode,
          allowedTools,
          maxSteps,
          requireApproval,
          autoJev,
          autoRevise,
          maxRevisions,
        }),
      });
      updateSessionInList(res.session);
      if (res.liveAgents) onLiveAgentsUpdate(res.liveAgents);
      if (res.budget && onBudgetUpdate) onBudgetUpdate(res.budget);

      if (res.status === 'approval_required' && res.pendingApproval) {
        setPending(res.pendingApproval);
        return `Paused to request your approval before running ${res.pendingApproval.tool}.`;
      }

      setPending(null);
      if (res.auditsAdded?.length || res.cloneStats) {
        onAuditsAdded(res.auditsAdded || [], res.cloneStats);
      }
      const msgs = res.session.messages || [];
      const lastAssistant = [...msgs].reverse().find((m) => m.role === 'assistant');
      return lastAssistant?.content || null;
    } catch (err: unknown) {
      setError((err as Error).message);
      return null;
    } finally {
      setBusy(false);
    }
  };

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!prompt.trim()) return;
    const text = prompt.trim();
    setPrompt('');
    await executePromptText(text);
  };

  const handleApproval = async (approved: boolean) => {
    if (!activeSession || !pending || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<{
        status: 'completed' | 'approval_required';
        session: ChatSession;
        pendingApproval?: PendingApproval;
        auditsAdded?: JevAuditRecord[];
        cloneStats?: CloneStats;
        liveAgents?: LiveAgentSnapshot;
        budget?: BudgetSummary;
      }>('/api/chat/approve', token, {
        method: 'POST',
        body: JSON.stringify({
          approvalId: pending.approvalId,
          sessionId: activeSession.id,
          approved,
          workerChoice,
          skillId,
          requireApproval,
        }),
      });
      updateSessionInList(res.session);
      if (res.liveAgents) onLiveAgentsUpdate(res.liveAgents);
      if (res.budget && onBudgetUpdate) onBudgetUpdate(res.budget);

      if (res.status === 'approval_required' && res.pendingApproval) {
        setPending(res.pendingApproval);
      } else {
        setPending(null);
        if (res.auditsAdded?.length || res.cloneStats) {
          onAuditsAdded(res.auditsAdded || [], res.cloneStats);
        }
      }
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const messages = activeSession?.messages || [];

  return (
    <div className="bm-chat-wrap">
      {/* Quiet, Uncluttered Session, Socket & Model Controls */}
      <div className="bm-chat-meta-row">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <select
            aria-label="Conversation"
            className="bm-quiet-select"
            value={activeSession?.id || ''}
            onChange={(e) => onSelectSession(e.target.value)}
          >
            {sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title} ({s.messages?.length || 0})
              </option>
            ))}
          </select>

          <select
            aria-label="Active Model Socket"
            className="bm-quiet-select"
            value={socketId}
            onChange={(e) => {
              const nextSid = e.target.value;
              setSocketId(nextSid);
              const found = sockets.find((s) => s.id === nextSid);
              if (found) {
                if (models.includes(found.model)) setWorkerChoice(found.model);
                if (found.tools?.length) setAllowedTools(found.tools);
                setMaxSteps(found.maxSteps || 5);
                setRequireApproval(Boolean(found.requireApproval));
              }
            }}
          >
            <option value="">CEO Botfather (Auto-Delegate)</option>
            {sockets
              .filter((s) => s.enabled && !s.protectedModel)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
          </select>

          <select
            aria-label="Active Model"
            className="bm-quiet-select"
            value={workerChoice}
            onChange={(e) => setWorkerChoice(e.target.value)}
          >
            {models.map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>

          <select
            aria-label="Specialist Playbook"
            className="bm-quiet-select"
            value={skillId}
            onChange={(e) => {
              const next = e.target.value;
              setSkillId(next);
              const found = skills.find((sk) => sk.id === next);
              if (found && models.includes(found.defaultModel)) {
                setWorkerChoice(found.defaultModel);
              }
            }}
          >
            <option value="">Orchestrator</option>
            {skills.map((sk) => (
              <option key={sk.id} value={sk.id}>{sk.name}</option>
            ))}
          </select>
        </div>

        <div className="bm-quiet-actions">
          <button type="button" className="bm-quiet-btn" onClick={handleNewSession} title="New Conversation">
            <Plus size={15} /> New
          </button>
          <button
            type="button"
            className={`bm-quiet-btn ${showControls ? 'active' : ''}`}
            onClick={() => setShowControls((v) => !v)}
            title="Tools & Jev Settings"
          >
            <SlidersHorizontal size={15} /> Controls
          </button>
          <button type="button" className="bm-icon-btn" onClick={handleExport} title="Export Markdown" aria-label="Export Markdown">
            <Download size={15} />
          </button>
          <button type="button" className="bm-icon-btn" onClick={handleDeleteSession} title="Delete Session" aria-label="Delete Session">
            <Trash2 size={15} />
          </button>
        </div>
      </div>

      {/* Compact Live Company Highway Strip -> 1-Click Full-Screen HQ Map */}
      <CompactHighwayStrip
        liveAgents={liveAgents}
        onExpandMap={(empId) => {
          if (onExpandCompanyMap) onExpandCompanyMap(empId);
          else onOpenAgentsPopup();
        }}
      />

      {/* Expandable Tools & Jev Settings Drawer (Collapsed by default) */}
      {showControls && (
        <div className="card-3d" style={{ display: 'grid', gap: 14, animation: 'bm-pop-in 0.28s var(--spring)' }}>
          <div className="chip-row">
            <button
              type="button"
              className={`chip-3d ${agentMode ? 'active' : ''}`}
              onClick={() => setAgentMode((v) => !v)}
            >
              Autonomous Tools: {agentMode ? 'On' : 'Off'}
            </button>
            <button
              type="button"
              className={`chip-3d ${requireApproval && agentMode ? 'active' : ''}`}
              disabled={!agentMode}
              onClick={() => setRequireApproval((v) => !v)}
            >
              Approve Sensitive Actions: {requireApproval ? 'On' : 'Off'}
            </button>
            <button
              type="button"
              className={`chip-3d orange ${autoJev ? 'active' : ''}`}
              onClick={() => setAutoJev((v) => !v)}
            >
              Jev Auto-Grade: {autoJev ? 'On' : 'Off'}
            </button>
            <button
              type="button"
              className={`chip-3d orange ${autoRevise && autoJev ? 'active' : ''}`}
              disabled={!autoJev}
              onClick={() => setAutoRevise((v) => !v)}
            >
              Auto-Revise: {autoRevise ? `Max ${maxRevisions}` : 'Off'}
            </button>
          </div>

          {agentMode && (
            <div className="chip-row">
              {TOOL_CATALOG.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  className={`chip-3d ${allowedTools.includes(t.key) ? 'active' : ''}`}
                  onClick={() => toggleTool(t.key)}
                >
                  {t.label}
                </button>
              ))}
              <label style={{ marginLeft: 'auto', fontSize: '0.8rem', color: 'var(--ink-muted)', fontWeight: 600 }}>
                Steps
                <input
                  type="number"
                  min={2}
                  max={10}
                  value={maxSteps}
                  onChange={(e) => setMaxSteps(Number(e.target.value) || 6)}
                  className="well-input"
                  style={{ width: 60, display: 'inline-block', marginLeft: 8, padding: '6px 10px' }}
                />
              </label>
              <label style={{ fontSize: '0.8rem', color: 'var(--ink-muted)', fontWeight: 600 }}>
                Retries
                <input
                  type="number"
                  min={1}
                  max={3}
                  value={maxRevisions}
                  onChange={(e) => setMaxRevisions(Number(e.target.value) || 2)}
                  className="well-input"
                  style={{ width: 60, display: 'inline-block', marginLeft: 8, padding: '6px 10px' }}
                />
              </label>
            </div>
          )}

          {autoJev && !jevOnline && (
            <div className="studio-notice warm">
              <span>Add your {jevProviderName} key in Master Vault to activate live Jev scoring.</span>
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="studio-notice warm" role="alert">
          <span>{error}</span>
          <button type="button" className="bm-icon-btn" onClick={() => setError('')} aria-label="Dismiss error">
            <X size={15} />
          </button>
        </div>
      )}

      {/* Clean Spacious 3D Front Page Hero (when empty) or Live Conversation */}
      {messages.length === 0 && !busy ? (
        <section className="bm-hero-center">
          <div className="bm-hero-3d-wrap">
            <AgentCore3D size={168} active={false} mood="idle" />
          </div>
          <h1 className="bm-hero-title">What are we building today?</h1>
          <p className="bm-hero-sub">
            Talk directly to Botfather Mafia, speak hands-free, or hover the right rail to inspect and steer live agents anytime.
          </p>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', justifyContent: 'center', marginTop: 4 }}>
            <button
              type="button"
              className="btn-3d btn-3d-pine"
              onClick={() => (onOpenMeetingRoom ? onOpenMeetingRoom(socketId || 'ceo') : setVoiceOpen(true))}
            >
              <Mic size={16} /> Private Meeting Room
            </button>
            <button
              type="button"
              className="btn-3d"
              onClick={() => void executePromptText('/status')}
            >
              <Activity size={16} /> Check Live Agents
            </button>
          </div>
        </section>
      ) : (
        <div className="bm-feed">
          {messages.map((m, idx) => {
            const lastJev =
              m.role === 'assistant' && m.jev_audits && m.jev_audits.length > 0
                ? m.jev_audits[m.jev_audits.length - 1]
                : null;
            return (
              <div key={idx} className={m.role === 'user' ? 'bubble-user' : 'bubble-ai'}>
                {m.role === 'assistant' && (
                  <div className="bubble-caption">
                    <span>{m.model || 'Botfather Orchestrator'}</span>
                    {m.complianceBreach && (
                      <span
                        className="bubble-jev-pill"
                        style={{
                          background: 'color-mix(in srgb, #E11D48 16%, transparent)',
                          color: '#E11D48',
                          borderColor: '#E11D48',
                        }}
                      >
                        JEV BREACH LOCKDOWN
                      </span>
                    )}
                    {lastJev && !m.complianceBreach && (
                      <span className="bubble-jev-pill">
                        Jev {lastJev.verdict}
                        {typeof lastJev.score === 'number' ? ` · ${lastJev.score}/10` : ''}
                      </span>
                    )}
                    {m.trace && m.trace.length > 0 && <span>· {m.trace.length} tool step(s)</span>}
                  </div>
                )}

                <div className="bubble-text">{m.content}</div>

                {m.role === 'assistant' && m.delegation && m.delegation.rooms?.length > 0 && (
                  <details className="studio-drawer">
                    <summary>
                      CEO Delegation Map ({m.delegation.rooms.length} room{m.delegation.rooms.length > 1 ? 's' : ''} · {m.delegation.waveCount} wave{m.delegation.waveCount > 1 ? 's' : ''})
                    </summary>
                    <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
                      <div style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>{m.delegation.planSummary}</div>
                      {m.delegation.rooms.map((rm) => (
                        <div
                          key={`${rm.id}-${rm.subtask.slice(0, 12)}`}
                          style={{
                            padding: '8px 10px',
                            borderRadius: 10,
                            background: 'var(--surface-subtle)',
                            fontSize: '0.8rem',
                            display: 'grid',
                            gap: 2,
                          }}
                        >
                          <strong style={{ color: 'var(--ink-strong)' }}>
                            {rm.callsign} ({rm.roomId}) · {rm.model} · {rm.ok ? 'Done' : 'Issue'}
                          </strong>
                          <span style={{ color: 'var(--ink-muted)' }}>{rm.subtask}</span>
                        </div>
                      ))}
                    </div>
                  </details>
                )}

                {m.role === 'assistant' && m.reasoning && (
                  <details className="studio-drawer">
                    <summary>Thinking Notes</summary>
                    <div className="bubble-text" style={{ marginTop: 8, color: 'var(--ink-muted)', fontSize: '0.88rem' }}>
                      {m.reasoning}
                    </div>
                  </details>
                )}

                {m.role === 'assistant' && m.trace && m.trace.length > 0 && (
                  <details className="studio-drawer">
                    <summary>Tool Steps ({m.trace.length})</summary>
                    {m.trace.map((st, sIdx) => (
                      <div key={`${st.step}-${st.tool}-${sIdx}`} style={{ marginTop: 10 }}>
                        <strong style={{ fontSize: '0.82rem', color: 'var(--ink-strong)' }}>
                          Step {st.step} · {st.tool} ({st.ok ? 'Done' : 'Stopped'})
                        </strong>
                        <pre className="studio-pre">{JSON.stringify(st.args, null, 2)}</pre>
                        <pre className="studio-pre">{st.output.slice(0, 2200)}</pre>
                      </div>
                    ))}
                  </details>
                )}

                {m.role === 'assistant' && m.jev_audits && m.jev_audits.length > 0 && (
                  <details className="studio-drawer">
                    <summary>Jev Evaluation Details</summary>
                    {m.jev_audits.map((a, aIdx) => (
                      <div key={aIdx} style={{ marginTop: 10 }}>
                        <strong style={{ fontSize: '0.83rem', color: 'var(--ink-strong)' }}>
                          Pass {a.attempt || aIdx + 1} · {a.verdict}
                        </strong>
                        <div className="bubble-text" style={{ marginTop: 4, fontSize: '0.88rem', color: 'var(--ink-muted)' }}>
                          {a.report || a.notes || ''}
                        </div>
                      </div>
                    ))}
                  </details>
                )}
              </div>
            );
          })}

          {pending && pending.tool === 'ceo_dispatch_plan' && pending.prelaunchBrief ? (
            <div className="card-3d-pine" style={{ display: 'grid', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: '1.02rem', color: '#FFFFFF' }}>
                  <ShieldAlert size={20} color="#ECA03D" />
                  {pending.prelaunchBrief.title}
                </div>
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.78rem', color: '#FDE68A' }}>
                  {pending.prelaunchBrief.costBand}
                </span>
              </div>
              <div style={{ display: 'grid', gap: 6 }}>
                {pending.prelaunchBrief.bullets.map((b, bi) => (
                  <div key={bi} style={{ fontSize: '0.88rem', color: '#F3F4F6', lineHeight: 1.5 }}>
                    {b}
                  </div>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button type="button" className="btn-3d btn-3d-orange" disabled={busy} onClick={() => handleApproval(true)}>
                  <Check size={16} /> Approve &amp; Dispatch Team
                </button>
                <button type="button" className="btn-3d btn-3d-on-pine" disabled={busy} onClick={() => handleApproval(false)}>
                  <X size={16} /> Hold &amp; Discuss Points
                </button>
              </div>
            </div>
          ) : pending ? (
            <div className="card-3d-pine" style={{ display: 'grid', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: '1.02rem', color: '#FFFFFF' }}>
                <ShieldAlert size={20} color="#ECA03D" />
                Approve Action — {pending.callsign ? `${pending.callsign} · ` : ''}{pending.tool} (Step {pending.step})
              </div>
              <pre className="studio-pre" style={{ background: 'rgba(0,0,0,0.28)', color: '#FFFFFF' }}>
                {JSON.stringify(pending.args, null, 2)}
              </pre>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button type="button" className="btn-3d btn-3d-orange" disabled={busy} onClick={() => handleApproval(true)}>
                  <Check size={16} /> Approve &amp; Run
                </button>
                <button type="button" className="btn-3d btn-3d-on-pine" disabled={busy} onClick={() => handleApproval(false)}>
                  <X size={16} /> Skip
                </button>
              </div>
            </div>
          ) : null}

          {busy && (
            <div className="bubble-ai" style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <AgentCore3D size={64} active={true} mood="thinking" />
              <div>
                <strong style={{ fontFamily: 'var(--font-display)', fontSize: '0.98rem', color: 'var(--ink-strong)' }}>
                  Orchestrating live agents...
                </strong>
                <div style={{ fontSize: '0.85rem', color: 'var(--ink-muted)', marginTop: 2 }}>
                  Open HQ Map or Live Agents to watch rooms communicate in real time.
                </div>
              </div>
            </div>
          )}

          <div ref={feedEndRef} />
        </div>
      )}

      {/* Floating Tactile 3D Chat Composer + Private Meeting Room Voice Trigger */}
      <div className="bm-composer-dock">
        <form className="bm-composer" onSubmit={handleSend}>
          <div className="bm-composer-row">
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder="Talk to Botfather Mafia, type /team <goal> for multi-room brief, or tap the mic for Private Meeting Room..."
              disabled={busy || Boolean(pending)}
              rows={1}
            />
            <button
              type="button"
              className="bm-voice-fab"
              onClick={() => (onOpenMeetingRoom ? onOpenMeetingRoom(socketId || 'ceo') : setVoiceOpen(true))}
              aria-label="Open Private Meeting Room Voice Studio"
              title="Private Meeting Room (100% Free Voice)"
            >
              <Mic size={19} />
            </button>
            <button
              type="submit"
              className="bm-send-fab"
              disabled={busy || Boolean(pending) || !prompt.trim()}
              aria-label="Send message"
              title="Send"
            >
              <Send size={18} />
            </button>
          </div>

          <div className="bm-composer-footer">
            <div className="bm-quick-prompts">
              <button
                type="button"
                className="bm-quick-link"
                onClick={() => void executePromptText('/status')}
              >
                <Activity size={13} /> /status
              </button>
              <button
                type="button"
                className="bm-quick-link"
                onClick={onOpenAgentsPopup}
              >
                Inspect Live Agents
              </button>
              <button
                type="button"
                className="bm-quick-link"
                onClick={() => (onOpenMeetingRoom ? onOpenMeetingRoom(socketId || 'ceo') : setVoiceOpen(true))}
              >
                Meeting Room
              </button>
            </div>
            <span style={{ fontSize: '0.76rem', color: 'var(--ink-soft)', fontWeight: 600 }}>
              {workerChoice}
            </span>
          </div>
        </form>
      </div>

      <VoiceOrbModal
        open={voiceOpen}
        busy={busy}
        chatError={error}
        lastAssistantReply={[...messages].reverse().find((m) => m.role === 'assistant')?.content || ''}
        onClose={() => setVoiceOpen(false)}
        onSubmitVoicePrompt={(text) => executePromptText(text, socketId || 'ceo')}
      />
    </div>
  );
};
