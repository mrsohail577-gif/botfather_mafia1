import React, { useEffect, useState } from 'react';
import {
  MessageSquare,
  Pause,
  Pencil,
  Play,
  Save,
  Send,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type {
  CompanyEmployee,
  CompanyRoom,
  HighwayPacket,
  LiveAgentSnapshot,
  ModelSocket,
} from '../types';

interface Props {
  token: string;
  employee: CompanyEmployee;
  room?: CompanyRoom;
  allEmployees: CompanyEmployee[];
  sockets: ModelSocket[];
  models: string[];
  packets: HighwayPacket[];
  onSelectEmployee: (employeeId: string) => void;
  onSocketsChange: (sockets: ModelSocket[]) => void;
  onLiveUpdate: (snapshot: LiveAgentSnapshot) => void;
  onUseInChat: (socketId: string) => void;
}

export const EmployeeDossierPanel: React.FC<Props> = ({
  token,
  employee,
  room,
  allEmployees,
  sockets,
  models,
  packets,
  onSelectEmployee,
  onSocketsChange,
  onLiveUpdate,
  onUseInChat,
}) => {
  const matchedSocket = sockets.find((s) => s.id === employee.socketId);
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
      {/* Header: Callsign, Role, Room & Phase */}
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: 10,
          paddingBottom: 12,
          borderBottom: '1px solid var(--hairline)',
        }}
      >
        <div style={{ display: 'grid', gap: 2 }}>
          <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--ink-muted)' }}>
            {room ? `${room.name} · ${room.teamName}` : employee.roomId}
          </span>
          <strong style={{ fontSize: '1.06rem', color: 'var(--ink-strong)' }}>
            {employee.callsign}
          </strong>
          <span style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>{employee.role}</span>
        </div>

        <span className={`cc-lane-pill ${isRevising ? 'red' : 'green'}`}>
          <span
            style={{
              width: 6,
              height: 6,
              borderRadius: '50%',
              background: isRevising
                ? '#E11D48'
                : isWorking
                ? 'var(--sage)'
                : employee.paused
                ? 'var(--amber)'
                : 'var(--ink-soft)',
            }}
          />
          <span>{employee.paused ? 'PAUSED' : employee.phase.replace('_', ' ').toUpperCase()}</span>
        </span>
      </div>

      {notice && (
        <div
          style={{
            fontSize: '0.78rem',
            padding: '8px 10px',
            borderRadius: 9,
            border: '1px solid var(--sage)',
            color: 'var(--ink-strong)',
          }}
        >
          {notice}
        </div>
      )}
      {error && (
        <div
          style={{
            fontSize: '0.78rem',
            padding: '8px 10px',
            borderRadius: 9,
            border: '1px dashed #E11D48',
            color: 'var(--ink-strong)',
          }}
        >
          {error}
        </div>
      )}

      {/* Reporting Chain, Collaborators & Brain Model */}
      <div
        style={{
          display: 'grid',
          gap: 8,
          padding: 12,
          borderRadius: 12,
          border: '1px solid var(--hairline-strong)',
          background: 'var(--canvas)',
          fontSize: '0.8rem',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <span style={{ color: 'var(--ink-muted)' }}>Reports To</span>
          {supervisor ? (
            <button
              type="button"
              className="cc-callsign-chip"
              onClick={() => onSelectEmployee(supervisor.id)}
            >
              {supervisor.callsign}
            </button>
          ) : (
            <strong style={{ color: 'var(--ink-strong)' }}>Founder · You</strong>
          )}
        </div>

        <div style={{ display: 'grid', gap: 5 }}>
          <span style={{ color: 'var(--ink-muted)' }}>Brain Socket</span>
          {employee.editableSocket && !employee.protectedModel ? (
            <select
              aria-label="Assigned brain model"
              className="bm-quiet-select"
              style={{ width: '100%' }}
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
            <strong style={{ fontSize: '0.79rem', color: 'var(--ink-strong)' }}>
              {employee.model}
            </strong>
          )}
        </div>

        {employee.collaborators.length > 0 && (
          <div style={{ display: 'grid', gap: 5 }}>
            <span style={{ color: 'var(--ink-muted)' }}>Active Collaborators</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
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

      {/* Live Task & Target KPI */}
      <div
        style={{
          display: 'grid',
          gap: 8,
          padding: 12,
          borderRadius: 12,
          border: '1px solid var(--hairline-strong)',
          background: 'var(--canvas)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <strong style={{ fontSize: '0.8rem', color: 'var(--ink-strong)' }}>Current Live Task</strong>
          <span
            style={{
              fontSize: '0.75rem',
              fontVariantNumeric: 'tabular-nums',
              color: 'var(--ink-muted)',
              fontWeight: 600,
            }}
          >
            {employee.progress}%
          </span>
        </div>
        <p style={{ margin: 0, fontSize: '0.81rem', color: 'var(--ink-strong)', lineHeight: 1.45 }}>
          {employee.currentTask}
        </p>
        <div className="cc-meter-track">
          <div
            className={`cc-meter-fill ${isRevising ? 'danger' : ''}`}
            style={{ width: `${Math.max(4, employee.progress)}%` }}
          />
        </div>
        <div style={{ fontSize: '0.78rem', color: 'var(--ink-muted)', lineHeight: 1.4 }}>
          <strong style={{ color: 'var(--ink-strong)' }}>Target KPI:</strong> {employee.targetGoal}
        </div>
      </div>

      {/* Responsibility Mandate & Progressive-Disclosure Editor */}
      <div
        style={{
          display: 'grid',
          gap: 8,
          padding: 12,
          borderRadius: 12,
          border: '1px solid var(--hairline-strong)',
          background: 'var(--canvas)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <strong style={{ fontSize: '0.8rem', color: 'var(--ink-strong)' }}>Responsibility</strong>
          {employee.editableSocket && (
            <button
              type="button"
              className="cc-btn"
              style={{ minHeight: 28, padding: '0 9px', fontSize: '0.74rem' }}
              onClick={() => setEditing((v) => !v)}
            >
              <Pencil size={12} />
              <span>{editing ? 'Cancel' : 'Edit'}</span>
            </button>
          )}
        </div>

        {!editing ? (
          <p style={{ margin: 0, fontSize: '0.79rem', color: 'var(--ink-muted)', lineHeight: 1.48 }}>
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
            <button type="submit" className="cc-btn cc-btn-primary" disabled={busy}>
              <Save size={13} />
              <span>Save Dossier</span>
            </button>
          </form>
        )}
      </div>

      {/* Equipped Skills & Sandboxed Tools */}
      <div style={{ display: 'grid', gap: 6 }}>
        <strong style={{ fontSize: '0.79rem', color: 'var(--ink-strong)' }}>
          Equipped Skills &amp; Tools
        </strong>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
          {(employee.tools.length > 0 ? employee.tools : ['reasoning_only']).map((t) => (
            <span
              key={t}
              style={{
                fontSize: '0.73rem',
                padding: '3px 8px',
                borderRadius: 7,
                border: '1px solid var(--hairline-strong)',
                background: 'var(--canvas)',
                color: 'var(--ink-strong)',
                fontFamily: 'var(--font-mono)',
              }}
            >
              {t}
            </span>
          ))}
        </div>
      </div>

      {/* Direct Controls: Command Chat, Pause/Resume, Steer & Custom Dismiss */}
      <div style={{ display: 'grid', gap: 8 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {employee.socketId && !employee.protectedModel && (
            <button
              type="button"
              className="cc-btn cc-btn-primary"
              style={{ flex: 1 }}
              onClick={() => onUseInChat(employee.socketId)}
            >
              <MessageSquare size={13} />
              <span>Direct Order</span>
            </button>
          )}
          <button
            type="button"
            className="cc-btn"
            disabled={busy}
            onClick={() => void handleControl(employee.paused ? 'resume' : 'pause')}
          >
            {employee.paused ? <Play size={13} /> : <Pause size={13} />}
            <span>{employee.paused ? 'Resume' : 'Pause'}</span>
          </button>
          {matchedSocket && !matchedSocket.builtin && (
            <button
              type="button"
              className="cc-btn"
              disabled={busy}
              onClick={() => void handleDismiss()}
              title="Dismiss custom hired employee"
            >
              <Trash2 size={13} />
            </button>
          )}
        </div>

        <div style={{ display: 'flex', gap: 6 }}>
          <input
            type="text"
            className="input-3d"
            style={{ fontSize: '0.79rem', padding: '7px 10px' }}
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
            className="cc-btn cc-btn-accent"
            disabled={busy || !steerNote.trim()}
            onClick={() => void handleControl('steer')}
            aria-label="Send steering directive"
          >
            <Send size={13} />
          </button>
        </div>
      </div>

      {/* Live Highway Traffic Involving This Agent */}
      <div style={{ display: 'grid', gap: 6 }}>
        <strong style={{ fontSize: '0.79rem', color: 'var(--ink-strong)' }}>
          Agent Highway Packets (In / Out)
        </strong>
        {empPackets.length === 0 ? (
          <div
            style={{
              fontSize: '0.77rem',
              color: 'var(--ink-muted)',
              padding: '10px 12px',
              borderRadius: 10,
              border: '1px solid var(--hairline)',
              background: 'var(--canvas)',
            }}
          >
            No recent packets for {employee.callsign}. Run an order or click Rehearse Flow above.
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 6 }}>
            {empPackets.map((pkt) => {
              const isOut =
                pkt.fromNode === employee.id ||
                (employee.id === 'ceo' && pkt.fromNode === 'orchestrator');
              const isRed = pkt.lane === 'red';
              return (
                <div
                  key={pkt.id}
                  style={{
                    padding: '8px 10px',
                    borderRadius: 10,
                    border: isRed
                      ? '1px dashed #E11D48'
                      : '1px solid var(--hairline-strong)',
                    background: 'var(--canvas)',
                    fontSize: '0.76rem',
                    display: 'grid',
                    gap: 2,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                    <span style={{ fontWeight: 700, color: 'var(--ink-strong)' }}>
                      {isOut ? 'OUT' : 'IN'} · {isRed ? 'REV/ALERT' : 'OK'} · {pkt.fromNode} →{' '}
                      {pkt.toNode}
                    </span>
                    <span style={{ color: 'var(--ink-soft)', fontFamily: 'var(--font-mono)' }}>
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
    </aside>
  );
};
