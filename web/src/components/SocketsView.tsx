import React, { useState } from 'react';
import {
  Play,
  Plug,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Users,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type {
  ChatSession,
  CloneStats,
  JevAuditRecord,
  LiveAgentSnapshot,
  MissionRecord,
  ModelSocket,
} from '../types';

interface Props {
  token: string;
  sockets: ModelSocket[];
  models: string[];
  activeSessionId: string;
  latestMission?: MissionRecord | null;
  onSocketsChange: (sockets: ModelSocket[]) => void;
  onUseSocketInChat: (socketId: string) => void;
  onMissionComplete: (payload: {
    session: ChatSession;
    mission: MissionRecord;
    auditsAdded?: JevAuditRecord[];
    cloneStats?: CloneStats;
    liveAgents?: LiveAgentSnapshot;
  }) => void;
}

const ALL_TOOLS = [
  { key: 'workspace_list', label: 'Files' },
  { key: 'workspace_read', label: 'Read' },
  { key: 'workspace_write', label: 'Write' },
  { key: 'web_search', label: 'Web Search' },
  { key: 'http_fetch', label: 'Web API' },
  { key: 'python_exec', label: 'Python' },
];

/**
 * Plug-and-Play Modular Model Socket Rack + Multi-Agent Company Mission Launcher.
 * Hot-swap any model, edit any mindset prompt, toggle tools/approvals, or add unlimited custom sockets.
 */
export const SocketsView: React.FC<Props> = ({
  token,
  sockets,
  models,
  activeSessionId,
  latestMission,
  onSocketsChange,
  onUseSocketInChat,
  onMissionComplete,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ModelSocket | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [newForm, setNewForm] = useState({
    name: '',
    role: 'Custom Specialist',
    category: 'custom',
    model: 'Auto-Route',
    mindset: '',
    tools: ['web_search', 'workspace_read'] as string[],
    requireApproval: true,
    maxSteps: 5,
    enabled: true,
  });

  const [missionText, setMissionText] = useState('');
  const [selectedMissionSockets, setSelectedMissionSockets] = useState<string[]>(() =>
    sockets.filter((s) => s.enabled && !['planner', 'jev', 'voice'].includes(s.id)).map((s) => s.id)
  );
  const [missionBusy, setMissionBusy] = useState(false);

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const handleQuickModelSwap = async (socket: ModelSocket, nextModel: string) => {
    if (socket.protectedModel) return;
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<{ sockets: ModelSocket[] }>(`/api/sockets/${socket.id}`, token, {
        method: 'PUT',
        body: JSON.stringify({ ...socket, model: nextModel }),
      });
      onSocketsChange(res.sockets);
      setNotice(`Plugged "${nextModel}" into ${socket.name}.`);
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleEnabled = async (socket: ModelSocket) => {
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<{ sockets: ModelSocket[] }>(`/api/sockets/${socket.id}`, token, {
        method: 'PUT',
        body: JSON.stringify({ ...socket, enabled: !socket.enabled }),
      });
      onSocketsChange(res.sockets);
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveDraft = async () => {
    if (!draft || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<{ sockets: ModelSocket[] }>(`/api/sockets/${draft.id}`, token, {
        method: 'PUT',
        body: JSON.stringify(draft),
      });
      onSocketsChange(res.sockets);
      setEditingId(null);
      setDraft(null);
      setNotice(`Saved "${draft.name}" socket configuration.`);
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newForm.name.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<{ sockets: ModelSocket[] }>('/api/sockets', token, {
        method: 'POST',
        body: JSON.stringify(newForm),
      });
      onSocketsChange(res.sockets);
      setShowNew(false);
      setNewForm({
        name: '',
        role: 'Custom Specialist',
        category: 'custom',
        model: 'Auto-Route',
        mindset: '',
        tools: ['web_search', 'workspace_read'],
        requireApproval: true,
        maxSteps: 5,
        enabled: true,
      });
      setNotice(`Plugged in new custom socket "${newForm.name}".`);
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSocket = async (id: string) => {
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<{ sockets: ModelSocket[] }>(`/api/sockets/${id}`, token, {
        method: 'DELETE',
      });
      onSocketsChange(res.sockets);
      setNotice('Removed custom socket.');
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleResetDefaults = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<{ sockets: ModelSocket[] }>('/api/sockets/reset', token, {
        method: 'POST',
      });
      onSocketsChange(res.sockets);
      setEditingId(null);
      setDraft(null);
      setNotice('Restored default plug-and-play socket mindsets.');
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const toggleMissionSocket = (sid: string) => {
    setSelectedMissionSockets((prev) =>
      prev.includes(sid) ? prev.filter((x) => x !== sid) : [...prev, sid]
    );
  };

  const handleLaunchMission = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!missionText.trim() || !activeSessionId || missionBusy) return;
    setMissionBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{
        status: string;
        session: ChatSession;
        mission: MissionRecord;
        auditsAdded?: JevAuditRecord[];
        cloneStats?: CloneStats;
        liveAgents?: LiveAgentSnapshot;
      }>('/api/missions/launch', token, {
        method: 'POST',
        body: JSON.stringify({
          sessionId: activeSessionId,
          mission: missionText.trim(),
          socketIds: selectedMissionSockets,
          autoJev: true,
          maxRevisions: 2,
        }),
      });
      setMissionText('');
      onMissionComplete(res);
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setMissionBusy(false);
    }
  };

  const workerCandidates = sockets.filter((s) => s.enabled && !['planner', 'jev', 'voice'].includes(s.id));

  return (
    <>
      <header className="studio-hero-head">
        <div>
          <h1>Model Sockets &amp; Company</h1>
          <p>
            Plug any model into Planning, Coding, Research, Strategy, Voice, or custom worker slots—and customize every
            mindset independently.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn-3d btn-3d-orange btn-3d-sm"
            onClick={() => setShowNew((v) => !v)}
          >
            <Plus size={15} /> {showNew ? 'Close' : 'Add Custom Socket'}
          </button>
          <button
            type="button"
            className="btn-3d btn-3d-ghost btn-3d-sm"
            disabled={busy}
            onClick={handleResetDefaults}
          >
            <RotateCcw size={14} /> Reset Defaults
          </button>
        </div>
      </header>

      {notice && <div className="studio-notice pine"><span>{notice}</span></div>}
      {error && <div className="studio-notice warm" role="alert"><span>{error}</span></div>}

      {/* Create Unlimited Custom Socket Form */}
      {showNew && (
        <form className="card-3d" onSubmit={handleCreateCustom} style={{ display: 'grid', gap: 14 }}>
          <strong style={{ fontFamily: 'var(--font-display)', fontSize: '1.05rem' }}>
            Create New Plug-and-Play Socket
          </strong>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
            <div className="field-stack">
              <label className="field-label" htmlFor="ns-name">Socket Name</label>
              <input
                id="ns-name"
                className="well-input"
                value={newForm.name}
                onChange={(e) => setNewForm({ ...newForm, name: e.target.value })}
                placeholder="e.g. Security Auditor Socket"
              />
            </div>
            <div className="field-stack">
              <label className="field-label" htmlFor="ns-role">Role</label>
              <input
                id="ns-role"
                className="well-input"
                value={newForm.role}
                onChange={(e) => setNewForm({ ...newForm, role: e.target.value })}
              />
            </div>
            <div className="field-stack">
              <label className="field-label" htmlFor="ns-model">Plugged-In Model</label>
              <select
                id="ns-model"
                className="well-select"
                value={newForm.model}
                onChange={(e) => setNewForm({ ...newForm, model: e.target.value })}
              >
                {models.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>
          </div>

          <div className="field-stack">
            <label className="field-label" htmlFor="ns-mindset">Mindset &amp; Instructions</label>
            <textarea
              id="ns-mindset"
              className="well-textarea"
              value={newForm.mindset}
              onChange={(e) => setNewForm({ ...newForm, mindset: e.target.value })}
              placeholder="Define exactly how this socket thinks, verifies work, and formats outputs..."
            />
          </div>

          <div className="chip-row">
            {ALL_TOOLS.map((t) => (
              <button
                key={t.key}
                type="button"
                className={`chip-3d ${newForm.tools.includes(t.key) ? 'active' : ''}`}
                onClick={() =>
                  setNewForm((cur) => ({
                    ...cur,
                    tools: cur.tools.includes(t.key)
                      ? cur.tools.filter((x) => x !== t.key)
                      : [...cur.tools, t.key],
                  }))
                }
              >
                {t.label}
              </button>
            ))}
          </div>

          <div>
            <button type="submit" className="btn-3d btn-3d-orange" disabled={busy || !newForm.name.trim()}>
              <Plug size={15} /> Plug In Socket
            </button>
          </div>
        </form>
      )}

      {/* Multi-Agent Company Mission Launcher */}
      <form className="card-3d" onSubmit={handleLaunchMission} style={{ display: 'grid', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: '1.05rem' }}>
            <Users size={17} color="var(--amber)" /> Launch Multi-Agent Company Mission
          </div>
          <span className="status-badge active">
            Planner → Parallel Workers → Jev Judge
          </span>
        </div>

        <textarea
          className="well-textarea"
          style={{ minHeight: 84 }}
          value={missionText}
          onChange={(e) => setMissionText(e.target.value)}
          placeholder="Describe a multi-part goal (e.g., research competitors, design the backend schema, and draft a launch plan)..."
          disabled={missionBusy}
        />

        <div className="chip-row">
          <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--ink-soft)' }}>Active Crew:</span>
          {workerCandidates.map((w) => (
            <button
              key={w.id}
              type="button"
              className={`chip-3d ${selectedMissionSockets.includes(w.id) ? 'active' : ''}`}
              onClick={() => toggleMissionSocket(w.id)}
            >
              {w.name}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <span style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
            Final consolidated deliverable is saved directly into your active Chat session.
          </span>
          <button
            type="submit"
            className="btn-3d btn-3d-orange"
            disabled={missionBusy || !missionText.trim()}
          >
            <Play size={15} /> {missionBusy ? 'Running Team Mission...' : 'Launch Team Mission'}
          </button>
        </div>
      </form>

      {latestMission && (
        <div className="card-3d" style={{ display: 'grid', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <strong style={{ fontFamily: 'var(--font-display)', fontSize: '0.98rem' }}>
              Last Team Mission · {latestMission.completedAt}
            </strong>
            <span className="status-badge pine">Planner: {latestMission.plannerModel}</span>
          </div>
          <div style={{ fontSize: '0.86rem', color: 'var(--ink-muted)' }}>{latestMission.planSummary}</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
            {latestMission.tasks.map((t) => (
              <div
                key={`${t.socketId}-${t.subtask.slice(0, 12)}`}
                style={{
                  padding: '12px 14px',
                  borderRadius: 12,
                  border: '1px solid var(--ed-line)',
                  display: 'grid',
                  gap: 4,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem' }}>
                  <strong>{t.socketName}</strong>
                  <span style={{ color: t.ok ? 'var(--sage)' : 'var(--amber)', fontWeight: 700 }}>
                    {t.ok ? 'Done' : 'Issue'}
                  </span>
                </div>
                <div style={{ fontSize: '0.76rem', color: 'var(--ink-soft)' }}>{t.model}</div>
                <div style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>{t.subtask.slice(0, 110)}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Plug-and-Play Modular Socket Rack */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
        {sockets.map((socket) => {
          const isEditing = editingId === socket.id && draft !== null;
          return (
            <div
              key={socket.id}
              className="card-3d"
              style={{
                display: 'grid',
                gap: 12,
                alignContent: 'start',
                opacity: socket.enabled ? 1 : 0.62,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Plug size={15} color={socket.enabled ? 'var(--sage)' : 'var(--ink-soft)'} />
                    <strong style={{ fontFamily: 'var(--font-display)', fontSize: '1.02rem' }}>
                      {socket.name}
                    </strong>
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--ink-muted)', marginTop: 2 }}>
                    {socket.role}
                  </div>
                </div>
                <button
                  type="button"
                  className={`chip-3d ${socket.enabled ? 'active' : ''}`}
                  disabled={busy}
                  onClick={() => void handleToggleEnabled(socket)}
                >
                  {socket.enabled ? 'Plugged In' : 'Unplugged'}
                </button>
              </div>

              {/* Instant Hot-Swap Model Selector */}
              <div className="field-stack">
                <label className="field-label" htmlFor={`sock-model-${socket.id}`}>
                  Plugged Model {socket.protectedModel ? '(Protected)' : ''}
                </label>
                <select
                  id={`sock-model-${socket.id}`}
                  className="well-select"
                  disabled={busy || socket.protectedModel}
                  value={isEditing ? draft.model : socket.model}
                  onChange={(e) => {
                    if (isEditing) setDraft({ ...draft, model: e.target.value });
                    else void handleQuickModelSwap(socket, e.target.value);
                  }}
                >
                  {socket.protectedModel ? (
                    <option value={socket.model}>{socket.model}</option>
                  ) : (
                    models.map((m) => <option key={m} value={m}>{m}</option>)
                  )}
                </select>
              </div>

              {isEditing ? (
                <>
                  <div className="field-stack">
                    <label className="field-label" htmlFor={`sock-mindset-${socket.id}`}>Mindset Prompt</label>
                    <textarea
                      id={`sock-mindset-${socket.id}`}
                      className="well-textarea"
                      value={draft.mindset}
                      onChange={(e) => setDraft({ ...draft, mindset: e.target.value })}
                    />
                  </div>
                  {!socket.protectedModel && (
                    <div className="chip-row">
                      {ALL_TOOLS.map((t) => (
                        <button
                          key={t.key}
                          type="button"
                          className={`chip-3d ${draft.tools.includes(t.key) ? 'active' : ''}`}
                          onClick={() =>
                            setDraft({
                              ...draft,
                              tools: draft.tools.includes(t.key)
                                ? draft.tools.filter((x) => x !== t.key)
                                : [...draft.tools, t.key],
                            })
                          }
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                  )}
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button type="button" className="btn-3d btn-3d-orange btn-3d-sm" disabled={busy} onClick={handleSaveDraft}>
                      <Save size={14} /> Save Socket
                    </button>
                    <button
                      type="button"
                      className="btn-3d btn-3d-ghost btn-3d-sm"
                      onClick={() => {
                        setEditingId(null);
                        setDraft(null);
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div style={{ fontSize: '0.84rem', color: 'var(--ink-muted)', lineHeight: 1.5 }}>
                    {socket.mindset.slice(0, 165)}
                    {socket.mindset.length > 165 ? '...' : ''}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 'auto' }}>
                    {!socket.protectedModel && (
                      <button
                        type="button"
                        className="btn-3d btn-3d-pine btn-3d-sm"
                        onClick={() => onUseSocketInChat(socket.id)}
                      >
                        <Play size={13} /> Talk to Socket
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn-3d btn-3d-sm"
                      onClick={() => {
                        setEditingId(socket.id);
                        setDraft({ ...socket });
                      }}
                    >
                      Edit Mindset
                    </button>
                    {!socket.builtin && (
                      <button
                        type="button"
                        className="btn-3d btn-3d-ghost btn-3d-sm"
                        onClick={() => void handleDeleteSocket(socket.id)}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
};
