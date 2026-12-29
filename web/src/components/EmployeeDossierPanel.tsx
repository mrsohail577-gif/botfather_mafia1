import React, { useEffect, useState } from 'react';
import {
  Check,
  MessageSquare,
  Mic,
  Pause,
  Pencil,
  Play,
  Save,
  Send,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type {
  AgentOsPayload,
  CompanyEmployee,
  CompanyRoom,
  HighwayPacket,
  LiveAgentSnapshot,
  ModelSocket,
  PersonalMemory,
  Skill,
  UpgradeProposal,
} from '../types';

interface Props {
  token: string;
  employee: CompanyEmployee;
  room?: CompanyRoom;
  allEmployees: CompanyEmployee[];
  sockets: ModelSocket[];
  models: string[];
  packets: HighwayPacket[];
  agentOs?: AgentOsPayload | null;
  onSelectEmployee: (employeeId: string) => void;
  onSocketsChange: (sockets: ModelSocket[]) => void;
  onLiveUpdate: (snapshot: LiveAgentSnapshot) => void;
  onUseInChat: (socketId: string) => void;
  onSummonToMeeting?: (employeeId: string) => void;
  onProposalsChange?: (proposals: UpgradeProposal[], skills?: Skill[], memories?: PersonalMemory[]) => void;
}

type DossierTab = 'overview' | 'skills' | 'lessons';

const ROLE_SKILL_CATALOG: Record<string, Array<{ id: string; summary: string }>> = {
  ceo: [
    { id: 'ceo-research-eyes', summary: 'Multi-angle search, Tier-1 authority, recency & >=2 source cross-check' },
    { id: 'ceo-critical-thinking', summary: 'MECE breakdown, >=2 options compared, pre-mortem & 1–4 bullet rule' },
    { id: 'ceo-delegation-ops', summary: 'Single-agent fast path vs. max-3 room DAG with HR pre-launch gate' },
    { id: 'ceo-feedback-evolution', summary: 'Converts Jev verdicts & Founder feedback into approved upgrade bullets' },
  ],
  hr: [
    { id: 'hr-talent-architect', summary: 'Role specs, skill-gap audit, probation KPIs & room placement' },
    { id: 'hr-skill-researcher', summary: 'Online/GitHub SOP synthesis into pure Markdown (no raw scripts)' },
    { id: 'hr-security-vetting', summary: 'Zero-trust screen for prompt injection, exfil & standing_order tampering' },
    { id: 'hr-cost-ops', summary: 'Pre-launch USD estimates on DeepSeek Flash (V4.1) & UK off-peak window' },
    { id: 'hr-performance-coach', summary: 'Jev/error scorecards & 1–4 bullet upgrade proposals' },
  ],
  jev: [
    { id: 'jev-compliance-gate', summary: '4-axis rubric + zero-tolerance Standing-Order & security BREACH lock' },
  ],
  planner: [
    { id: 'ceo-delegation-ops', summary: 'Structured milestone planning & dynamic replanning on failures' },
  ],
  researcher: [
    { id: 'ceo-research-eyes', summary: 'Verified Tier-1 source gathering & [UNVERIFIED] claim tagging' },
  ],
  strategist: [
    { id: 'ceo-critical-thinking', summary: 'Option trade-offs, ROI analysis & pre-mortem risk review' },
  ],
};

export const EmployeeDossierPanel: React.FC<Props> = ({
  token,
  employee,
  room,
  allEmployees,
  sockets,
  models,
  packets,
  agentOs,
  onSelectEmployee,
  onSocketsChange,
  onLiveUpdate,
  onUseInChat,
  onSummonToMeeting,
  onProposalsChange,
}) => {
  const matchedSocket = sockets.find((s) => s.id === employee.socketId);
  const [activeTab, setActiveTab] = useState<DossierTab>('overview');
  const [editing, setEditing] = useState(false);
  const [callsign, setCallsign] = useState(employee.callsign);
  const [role, setRole] = useState(employee.role);
  const [responsibility, setResponsibility] = useState(employee.responsibility);
  const [targetGoal, setTargetGoal] = useState(employee.targetGoal);
  const [steerNote, setSteerNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setEditing(false);
    setCallsign(employee.callsign);
    setRole(employee.role);
    setResponsibility(employee.responsibility);
    setTargetGoal(employee.targetGoal);
    setSteerNote('');
    setNotice('');
    setError('');
  }, [employee.id, employee.callsign, employee.role, employee.responsibility, employee.targetGoal]);

  const byId = new Map(allEmployees.map((e) => [e.id, e]));
  const supervisor =
    employee.reportsTo === 'founder'
      ? null
      : byId.get(employee.reportsTo) || byId.get('ceo') || null;

  const empPackets = packets
    .filter((p) => {
      const matchSelf = (nid: string) =>
        nid === employee.id || (employee.id === 'ceo' && nid === 'orchestrator');
      return matchSelf(p.fromNode) || matchSelf(p.toNode);
    })
    .slice(0, 8);

  const alertLessons = empPackets.filter((p) => p.lane === 'red').slice(0, 5);
  const liveSkillDocs = (agentOs?.skills || []).filter((sk) => sk.role === employee.id);
  const roleSkills = ROLE_SKILL_CATALOG[employee.id] || [];
  const healthCard = agentOs?.healthScorecards?.[employee.id];
  const pendingProposals = (agentOs?.upgradeProposals || []).filter(
    (p) => p.status === 'pending' && (p.targetId === employee.id || employee.id === 'hr')
  );

  const handleDecideProposal = async (proposalId: string, approved: boolean) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{
        upgradeProposals: UpgradeProposal[];
        skills: Skill[];
        memories: PersonalMemory[];
        liveAgents: LiveAgentSnapshot;
      }>(`/api/hr/proposals/${proposalId}/decide`, token, {
        method: 'POST',
        body: JSON.stringify({ approved }),
      });
      onLiveUpdate(res.liveAgents);
      if (onProposalsChange) onProposalsChange(res.upgradeProposals, res.skills, res.memories);
      setNotice(approved ? 'Upgrade approved & applied.' : 'Proposal dismissed.');
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const isRevising = employee.phase === 'revising' || employee.phase === 'awaiting_approval';
  const isWorking = ['thinking', 'running', 'auditing'].includes(employee.phase);

  const handleModelSwap = async (nextModel: string) => {
    if (!matchedSocket || employee.protectedModel) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ sockets: ModelSocket[]; liveAgents?: LiveAgentSnapshot }>(
        `/api/sockets/${matchedSocket.id}`,
        token,
        {
          method: 'PUT',
          body: JSON.stringify({
            ...matchedSocket,
            callsign: employee.callsign,
            roomId: employee.roomId,
            reportsTo: employee.reportsTo,
            targetGoal: employee.targetGoal,
            model: nextModel,
          }),
        }
      );
      onSocketsChange(res.sockets);
      if (res.liveAgents) onLiveUpdate(res.liveAgents);
      setNotice(`Switched ${employee.callsign} brain to ${nextModel}.`);
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!matchedSocket) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ sockets: ModelSocket[]; liveAgents?: LiveAgentSnapshot }>(
        `/api/sockets/${matchedSocket.id}`,
        token,
        {
          method: 'PUT',
          body: JSON.stringify({
            ...matchedSocket,
            callsign: callsign.trim() || employee.callsign,
            roomId: employee.roomId,
            reportsTo: employee.reportsTo,
            role: role.trim() || employee.role,
            mindset: responsibility.trim() || employee.responsibility,
            targetGoal: targetGoal.trim() || employee.targetGoal,
          }),
        }
      );
      onSocketsChange(res.sockets);
      if (res.liveAgents) onLiveUpdate(res.liveAgents);
      setEditing(false);
      setNotice('Employee mandate & target KPI updated.');
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleControl = async (action: 'pause' | 'resume' | 'steer') => {
    if (action === 'steer' && !steerNote.trim()) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const snap = await apiFetch<LiveAgentSnapshot>(
        `/api/agents/${employee.id}/control`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({ action, note: action === 'steer' ? steerNote.trim() : '' }),
        }
      );
      onLiveUpdate(snap);
      if (action === 'steer') {
        setSteerNote('');
        setNotice(`Directive sent to ${employee.callsign}.`);
      }
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleDismiss = async () => {
    if (!matchedSocket || matchedSocket.builtin) return;
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<{ sockets: ModelSocket[]; liveAgents?: LiveAgentSnapshot }>(
        `/api/sockets/${matchedSocket.id}`,
        token,
        { method: 'DELETE' }
      );
      onSocketsChange(res.sockets);
      if (res.liveAgents) onLiveUpdate(res.liveAgents);
      onSelectEmployee('ceo');
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside className="cc-dossier-pane" aria-label={`Employee dossier for ${employee.callsign}`}>
      {/* Flat Editorial Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: 10,
        }}
      >
        <div style={{ display: 'grid', gap: 2, minWidth: 0 }}>
          <span
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: '0.72rem',
              color: 'var(--ink-soft)',
            }}
          >
            {room ? `${room.name} · ${room.teamName}` : employee.roomId}
          </span>
          <strong
            style={{
              fontFamily: 'var(--font-display)',
              fontSize: '1.22rem',
              fontWeight: 800,
              letterSpacing: '-0.025em',
              color: 'var(--ink-strong)',
            }}
          >
            {employee.callsign}
          </strong>
          <span style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>{employee.role}</span>
        </div>

        <span className={`cc-lane-pill ${isRevising ? 'red' : 'green'}`}>
          <span
            aria-hidden="true"
            style={{
              width: 6,
              height: 6,
              borderRadius: '50%',
              background: isRevising
                ? '#E11D48'
                : isWorking
                ? '#10B981'
                : employee.paused
                ? 'var(--amber)'
                : 'var(--ink-soft)',
            }}
          />
          <span>{employee.paused ? 'PAUSED' : employee.phase.replace('_', ' ').toUpperCase()}</span>
        </span>
      </div>

      {/* Inline Underline Tabs: Overview | SKILL.md | Lessons */}
      <div className="cc-dossier-tabs" role="tablist" aria-label="Employee dossier sections">
        {(
          [
            { id: 'overview', label: 'Overview' },
            { id: 'skills', label: 'SKILL.md' },
            { id: 'lessons', label: 'Lessons' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={activeTab === t.id}
            className={`cc-dossier-tab ${activeTab === t.id ? 'active' : ''}`}
            onClick={() => setActiveTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {notice && (
        <div
          style={{
            fontSize: '0.79rem',
            padding: '9px 12px',
            borderRadius: 12,
            background: 'color-mix(in srgb, #10B981 12%, transparent)',
            color: 'var(--ink-strong)',
          }}
        >
          {notice}
        </div>
      )}
      {error && (
        <div
          role="alert"
          style={{
            fontSize: '0.79rem',
            padding: '9px 12px',
            borderRadius: 12,
            background: 'color-mix(in srgb, #E11D48 10%, transparent)',
            outline: '1px dashed #E11D48',
            color: '#E11D48',
          }}
        >
          {error}
        </div>
      )}

      {activeTab === 'overview' && (
        <>
          {/* Live Task & Target KPI */}
          <div className="cc-dossier-section">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="cc-dossier-label">Current Live Task</span>
              <span
                className="cc-mono-value"
                style={{ fontSize: '0.76rem', color: 'var(--ink-muted)', fontWeight: 600 }}
              >
                {employee.progress}%
              </span>
            </div>
            <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--ink-strong)', lineHeight: 1.5 }}>
              {employee.currentTask}
            </p>
            <div className="cc-meter-track">
              <div
                className={`cc-meter-fill ${isRevising ? 'danger' : ''}`}
                style={{ width: `${Math.max(4, employee.progress)}%` }}
              />
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--ink-muted)', lineHeight: 1.45 }}>
              <strong style={{ color: 'var(--ink-strong)' }}>Target KPI:</strong>{' '}
              <span className="cc-mono-value" style={{ fontSize: '0.77rem' }}>
                {employee.targetGoal}
              </span>
            </div>
          </div>

          {/* Reporting Chain, Collaborators & Brain Model */}
          <div className="cc-dossier-section" style={{ fontSize: '0.82rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span className="cc-dossier-label">Reports To</span>
              {supervisor ? (
                <button
                  type="button"
                  className="cc-callsign-chip"
                  onClick={() => onSelectEmployee(supervisor.id)}
                >
                  {supervisor.callsign}
                </button>
              ) : (
                <strong style={{ color: 'var(--ink-strong)', fontSize: '0.8rem' }}>Founder · Owner</strong>
              )}
            </div>

            <div style={{ display: 'grid', gap: 4 }}>
              <span className="cc-dossier-label">Brain Socket</span>
              {employee.editableSocket && !employee.protectedModel ? (
                <select
                  aria-label="Assigned brain model"
                  className="bm-quiet-select"
                  style={{ width: '100%', padding: '6px 4px', marginLeft: -4 }}
                  disabled={busy}
                  value={models.includes(employee.model) ? employee.model : 'Auto-Route'}
                  onChange={(e) => void handleModelSwap(e.target.value)}
                >
                  {models.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              ) : (
                <strong className="cc-mono-value" style={{ fontSize: '0.78rem', color: 'var(--ink-strong)' }}>
                  {employee.model}
                </strong>
              )}
            </div>

            {employee.collaborators.length > 0 && (
              <div style={{ display: 'grid', gap: 4 }}>
                <span className="cc-dossier-label">Collaborators</span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                  {employee.collaborators.map((cid) => {
                    const peer = byId.get(cid);
                    const label = cid === 'founder' ? 'Founder' : peer?.callsign || cid;
                    return peer ? (
                      <button
                        key={cid}
                        type="button"
                        className="cc-callsign-chip"
                        onClick={() => onSelectEmployee(peer.id)}
                      >
                        {label}
                      </button>
                    ) : (
                      <span key={cid} className="cc-callsign-chip" style={{ cursor: 'default' }}>
                        {label}
                      </span>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Health Scorecard (HR-01 live telemetry) */}
          {healthCard && (
            <div
              className="cc-dossier-section"
              style={{
                padding: '10px 12px',
                borderRadius: 12,
                background:
                  healthCard.status === 'breach'
                    ? 'color-mix(in srgb, #E11D48 10%, transparent)'
                    : 'var(--surface-subtle)',
                gap: 6,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="cc-dossier-label">HR-01 Health Scorecard</span>
                <span
                  className="cc-mono-value"
                  style={{
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    color:
                      healthCard.status === 'breach'
                        ? '#E11D48'
                        : healthCard.status === 'coaching_needed'
                        ? 'var(--amber)'
                        : '#10B981',
                  }}
                >
                  {healthCard.status.replace('_', ' ').toUpperCase()}
                </span>
              </div>
              <div
                className="cc-mono-value"
                style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: '0.74rem', color: 'var(--ink-muted)' }}
              >
                <span>Jev Pass: {healthCard.jevPassRate}%</span>
                <span>Breaches: {healthCard.breachCount}</span>
                <span>Red Flags: {healthCard.redPackets}</span>
              </div>
            </div>
          )}

          {/* Direct Controls: Call to Meeting Room, Command Chat, Pause/Resume, Steer & Dismiss */}
          <div className="cc-dossier-section">
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {onSummonToMeeting && (
                <button
                  type="button"
                  className="cc-btn cc-btn-primary cc-action-compact"
                  style={{ flex: 1 }}
                  onClick={() => onSummonToMeeting(employee.id)}
                >
                  <Mic size={13} aria-hidden="true" />
                  <span>Call to Meeting Room</span>
                </button>
              )}
              {employee.socketId && !employee.protectedModel && (
                <button
                  type="button"
                  className="cc-btn cc-action-compact"
                  onClick={() => onUseInChat(employee.socketId)}
                >
                  <MessageSquare size={13} aria-hidden="true" />
                  <span>Direct Order</span>
                </button>
              )}
              <button
                type="button"
                className="cc-btn cc-action-compact"
                disabled={busy}
                onClick={() => void handleControl(employee.paused ? 'resume' : 'pause')}
              >
                {employee.paused ? <Play size={13} aria-hidden="true" /> : <Pause size={13} aria-hidden="true" />}
                <span>{employee.paused ? 'Resume' : 'Pause'}</span>
              </button>
              {matchedSocket && !matchedSocket.builtin && (
                <button
                  type="button"
                  className="cc-btn cc-action-compact"
                  disabled={busy}
                  onClick={() => void handleDismiss()}
                  title="Dismiss custom hired employee"
                  aria-label={`Dismiss ${employee.callsign}`}
                >
                  <Trash2 size={13} aria-hidden="true" />
                </button>
              )}
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <input
                type="text"
                className="input-3d"
                style={{ fontSize: '0.8rem', padding: '8px 10px' }}
                placeholder={`Steer ${employee.callsign}...`}
                value={steerNote}
                onChange={(e) => setSteerNote(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleControl('steer');
                  }
                }}
              />
              <button
                type="button"
                className="cc-btn cc-btn-accent cc-action-compact"
                disabled={busy || !steerNote.trim()}
                onClick={() => void handleControl('steer')}
                aria-label="Send steering directive"
              >
                <Send size={13} aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Live Highway Packets */}
          <div className="cc-dossier-section">
            <span className="cc-dossier-label">Recent Highway Traffic</span>
            {empPackets.length === 0 ? (
              <div style={{ fontSize: '0.8rem', color: 'var(--ink-muted)', lineHeight: 1.45 }}>
                No recent packets for {employee.callsign}. Run an order or click Rehearse Flow.
              </div>
            ) : (
              <div style={{ display: 'grid', gap: 8 }}>
                {empPackets.map((pkt) => {
                  const isOut =
                    pkt.fromNode === employee.id ||
                    (employee.id === 'ceo' && pkt.fromNode === 'orchestrator');
                  const isRed = pkt.lane === 'red';
                  return (
                    <div
                      key={pkt.id}
                      style={{
                        padding: '10px 12px',
                        borderRadius: 12,
                        background: isRed
                          ? 'color-mix(in srgb, #E11D48 9%, transparent)'
                          : 'var(--surface-subtle)',
                        outline: isRed ? '1px dashed #E11D48' : 'none',
                        fontSize: '0.78rem',
                        display: 'grid',
                        gap: 3,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                        <span
                          className="cc-mono-value"
                          style={{
                            fontWeight: 600,
                            fontSize: '0.72rem',
                            color: isRed ? '#E11D48' : 'var(--ink-strong)',
                          }}
                        >
                          {isOut ? 'OUT' : 'IN'} · {isRed ? 'REV' : 'OK'} · {pkt.fromNode} → {pkt.toNode}
                        </span>
                        <span className="cc-mono-value" style={{ fontSize: '0.71rem', color: 'var(--ink-soft)' }}>
                          {pkt.timestamp}
                        </span>
                      </div>
                      <span style={{ color: 'var(--ink-muted)' }}>{pkt.label}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}

      {activeTab === 'skills' && (
        <>
          <div className="cc-dossier-section">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="cc-dossier-label">Operating Mandate</span>
              {employee.editableSocket && (
                <button
                  type="button"
                  className="cc-btn cc-action-compact"
                  style={{ border: 'none', background: 'transparent', padding: '0 6px' }}
                  onClick={() => setEditing((v) => !v)}
                >
                  <Pencil size={12} aria-hidden="true" />
                  <span>{editing ? 'Cancel' : 'Edit'}</span>
                </button>
              )}
            </div>

            {!editing ? (
              <p style={{ margin: 0, fontSize: '0.83rem', color: 'var(--ink-muted)', lineHeight: 1.55 }}>
                {employee.responsibility || 'Specialist operator standing by for assigned room tasks.'}
              </p>
            ) : (
              <form onSubmit={handleSaveProfile} style={{ display: 'grid', gap: 8 }}>
                <input
                  type="text"
                  className="input-3d"
                  placeholder="Callsign (e.g. Mr. Alpha-1)"
                  value={callsign}
                  onChange={(e) => setCallsign(e.target.value)}
                />
                <input
                  type="text"
                  className="input-3d"
                  placeholder="Role Title"
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                />
                <textarea
                  className="input-3d"
                  rows={3}
                  placeholder="Responsibility & mindset"
                  value={responsibility}
                  onChange={(e) => setResponsibility(e.target.value)}
                />
                <input
                  type="text"
                  className="input-3d"
                  placeholder="Target KPI / Acceptance Goal"
                  value={targetGoal}
                  onChange={(e) => setTargetGoal(e.target.value)}
                />
                <button type="submit" className="cc-btn cc-btn-primary cc-action-compact" disabled={busy}>
                  <Save size={13} aria-hidden="true" />
                  <span>Save Dossier</span>
                </button>
              </form>
            )}
          </div>

          <div className="cc-dossier-section">
            <span className="cc-dossier-label">Structured SKILL.md Manuals</span>
            {liveSkillDocs.length > 0 ? (
              <div style={{ display: 'grid', gap: 8 }}>
                {liveSkillDocs.map((sk) => (
                  <details
                    key={sk.id}
                    style={{
                      padding: '10px 12px',
                      borderRadius: 12,
                      background: 'var(--surface-subtle)',
                    }}
                  >
                    <summary style={{ cursor: 'pointer', listStyle: 'none', display: 'grid', gap: 3 }}>
                      <span className="cc-mono-value" style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--ink-strong)' }}>
                        {sk.id}.md · v{sk.version}
                      </span>
                      <span style={{ fontSize: '0.78rem', color: 'var(--ink-muted)', lineHeight: 1.45 }}>
                        {sk.purpose}
                      </span>
                    </summary>
                    <pre
                      style={{
                        marginTop: 10,
                        whiteSpace: 'pre-wrap',
                        fontSize: '0.74rem',
                        lineHeight: 1.5,
                        color: 'var(--ink-muted)',
                        fontFamily: 'var(--font-mono)',
                      }}
                    >
                      {sk.body}
                    </pre>
                  </details>
                ))}
              </div>
            ) : roleSkills.length === 0 ? (
              <p style={{ margin: 0, fontSize: '0.81rem', color: 'var(--ink-muted)', lineHeight: 1.5 }}>
                No dedicated SKILL.md manual bound yet. HR-01 will draft and vet role skills during pre-launch planning.
              </p>
            ) : (
              <div style={{ display: 'grid', gap: 8 }}>
                {roleSkills.map((sk) => (
                  <div
                    key={sk.id}
                    style={{
                      padding: '10px 12px',
                      borderRadius: 12,
                      background: 'var(--surface-subtle)',
                      display: 'grid',
                      gap: 3,
                    }}
                  >
                    <span className="cc-mono-value" style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--ink-strong)' }}>
                      {sk.id}.md
                    </span>
                    <span style={{ fontSize: '0.79rem', color: 'var(--ink-muted)', lineHeight: 1.45 }}>
                      {sk.summary}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="cc-dossier-section">
            <span className="cc-dossier-label">Allowed Tool Boundaries</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {(employee.tools.length > 0 ? employee.tools : ['reasoning_only']).map((t) => (
                <span
                  key={t}
                  className="cc-mono-value"
                  style={{
                    fontSize: '0.74rem',
                    padding: '4px 10px',
                    borderRadius: 999,
                    background: 'var(--surface-subtle)',
                    color: 'var(--ink-strong)',
                  }}
                >
                  {t}
                </span>
              ))}
            </div>
          </div>
        </>
      )}

      {activeTab === 'lessons' && (
        <>
          {pendingProposals.length > 0 && (
            <div className="cc-dossier-section">
              <span className="cc-dossier-label">HR-01 Pending Upgrade Proposals ({pendingProposals.length})</span>
              <div style={{ display: 'grid', gap: 10 }}>
                {pendingProposals.map((prop) => (
                  <div
                    key={prop.id}
                    style={{
                      padding: '12px 14px',
                      borderRadius: 14,
                      background: 'var(--surface-subtle)',
                      display: 'grid',
                      gap: 8,
                    }}
                  >
                    <strong style={{ fontSize: '0.84rem', color: 'var(--ink-strong)' }}>{prop.title}</strong>
                    <div style={{ display: 'grid', gap: 4 }}>
                      {prop.bullets.map((b, bi) => (
                        <div key={bi} style={{ fontSize: '0.79rem', color: 'var(--ink-muted)', lineHeight: 1.45 }}>
                          {b}
                        </div>
                      ))}
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        type="button"
                        className="cc-btn cc-btn-primary cc-action-compact"
                        disabled={busy}
                        onClick={() => void handleDecideProposal(prop.id, true)}
                      >
                        <Check size={12} aria-hidden="true" />
                        <span>Approve</span>
                      </button>
                      <button
                        type="button"
                        className="cc-btn cc-action-compact"
                        disabled={busy}
                        onClick={() => void handleDecideProposal(prop.id, false)}
                      >
                        <span>Dismiss</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="cc-dossier-section">
            <span className="cc-dossier-label">Living Lessons &amp; Compliance Notes</span>
            {alertLessons.length === 0 ? (
              <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--ink-muted)', lineHeight: 1.55 }}>
                No active correction lessons yet for {employee.callsign}. Call them into the Private Meeting Room or let Jev-01 flag revisions so HR-01 distills approved lessons here.
              </p>
            ) : (
              <div style={{ display: 'grid', gap: 8 }}>
                {alertLessons.map((item) => (
                  <div
                    key={item.id}
                    style={{
                      padding: '10px 12px',
                      borderRadius: 12,
                      background: 'color-mix(in srgb, #E11D48 9%, transparent)',
                      outline: '1px dashed #E11D48',
                      display: 'grid',
                      gap: 3,
                    }}
                  >
                    <span className="cc-mono-value" style={{ fontSize: '0.72rem', fontWeight: 600, color: '#E11D48' }}>
                      {item.kind.toUpperCase()} · {item.timestamp}
                    </span>
                    <span style={{ fontSize: '0.81rem', color: 'var(--ink-strong)', lineHeight: 1.45 }}>
                      {item.label}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </aside>
  );
};
