import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  LayoutGrid,
  List,
  Mic,
  Network,
  Pause,
  Play,
  Plus,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type {
  AgentOsPayload,
  CompanyEmployee,
  CompanyRoom,
  LiveAgentSnapshot,
  ModelSocket,
  PersonalMemory,
  Skill,
  UpgradeProposal,
} from '../types';
import { EmployeeDossierPanel } from './EmployeeDossierPanel';

interface Props {
  open: boolean;
  token: string;
  liveAgents: LiveAgentSnapshot;
  sockets: ModelSocket[];
  models: string[];
  initialEmployeeId?: string;
  onClose: () => void;
  onSocketsChange: (sockets: ModelSocket[]) => void;
  onLiveUpdate: (snapshot: LiveAgentSnapshot) => void;
  onUseInChat: (socketId: string) => void;
  onSummonToMeeting: (employeeId: string) => void;
  onProposalsChange?: (proposals: UpgradeProposal[], skills?: Skill[], memories?: PersonalMemory[]) => void;
}

const EDGE_PATHS: Record<
  string,
  {
    fwd: string;
    rev?: string;
    labelPos: [number, number];
  }
> = {
  'founder-ceo': {
    fwd: 'M 410 38 L 410 72',
    rev: 'M 398 38 L 398 72',
    labelPos: [442, 56],
  },
  'ceo-planning': {
    fwd: 'M 250 112 C 180 112, 139 150, 139 204',
    rev: 'M 250 124 C 190 124, 151 158, 151 204',
    labelPos: [176, 142],
  },
  'ceo-engineering': {
    fwd: 'M 404 156 L 404 204',
    rev: 'M 416 156 L 416 204',
    labelPos: [448, 182],
  },
  'ceo-workshop': {
    fwd: 'M 570 112 C 640 112, 681 150, 681 204',
    rev: 'M 570 124 C 630 124, 669 158, 669 204',
    labelPos: [644, 142],
  },
  'ceo-research': {
    fwd: 'M 250 132 C 14 132, 8 518, 36 518',
    labelPos: [54, 434],
  },
  'planning-engineering': {
    fwd: 'M 262 292 L 287 292',
    labelPos: [274, 278],
  },
  'research-engineering': {
    fwd: 'M 196 462 C 238 434, 314 434, 355 416',
    rev: 'M 210 462 C 252 442, 326 442, 367 416',
    labelPos: [278, 444],
  },
  'engineering-audit': {
    fwd: 'M 466 416 C 498 440, 532 448, 564 462',
    rev: 'M 448 416 C 480 448, 514 454, 546 462',
    labelPos: [512, 444],
  },
  'audit-ceo': {
    fwd: 'M 784 518 C 814 518, 812 132, 570 132',
    labelPos: [766, 434],
  },
};

const ROOM_BOX_LAYOUT: Record<string, React.CSSProperties> = {
  executive: { left: 250, top: 72, width: 320 },
  planning: { left: 16, top: 204, width: 246, minHeight: 212, maxHeight: 212, overflowY: 'auto' },
  engineering: { left: 287, top: 204, width: 246, minHeight: 212, maxHeight: 212, overflowY: 'auto' },
  workshop: { left: 558, top: 204, width: 246, minHeight: 212, maxHeight: 212, overflowY: 'auto' },
  research: { left: 36, top: 462, width: 320, maxHeight: 138, overflowY: 'auto' },
  audit: { left: 464, top: 462, width: 320, maxHeight: 138, overflowY: 'auto' },
};

const ROOM_TO_CATEGORY: Record<string, string> = {
  planning: 'planning',
  engineering: 'coding',
  workshop: 'custom',
  research: 'research',
};

const DEFAULT_TOOLS_BY_ROOM: Record<string, string[]> = {
  planning: ['workspace_list', 'workspace_read', 'web_search'],
  engineering: ['workspace_list', 'workspace_read', 'workspace_write', 'python_exec'],
  workshop: ['web_search', 'http_fetch', 'workspace_read'],
  research: ['web_search', 'http_fetch', 'workspace_read'],
};

export const CompanyFloorplanModal: React.FC<Props> = ({
  open,
  token,
  liveAgents,
  sockets,
  models,
  initialEmployeeId,
  onClose,
  onSocketsChange,
  onLiveUpdate,
  onUseInChat,
  onSummonToMeeting,
  onProposalsChange,
}) => {
  const [selectedId, setSelectedId] = useState<string>(initialEmployeeId || 'ceo');
  const [pausedMotion, setPausedMotion] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [viewMode, setViewMode] = useState<'floorplan' | 'roster'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 820 ? 'roster' : 'floorplan'
  );
  const [rehearsing, setRehearsing] = useState(false);
  const [agentOs, setAgentOs] = useState<AgentOsPayload | null>(null);

  // Per-room "+ Hire Agent" progressive-disclosure state
  const [hireRoomId, setHireRoomId] = useState<string | null>(null);
  const [hireCallsign, setHireCallsign] = useState('');
  const [hireRole, setHireRole] = useState('');
  const [hireModel, setHireModel] = useState('DeepSeek Flash (V4.1)');
  const [hireTarget, setHireTarget] = useState('');
  const [hireError, setHireError] = useState('');

  useEffect(() => {
    if (open && initialEmployeeId) {
      setSelectedId(initialEmployeeId);
    }
  }, [open, initialEmployeeId]);

  useEffect(() => {
    if (!open || !token) return;
    let alive = true;
    apiFetch<AgentOsPayload>('/api/agent-os', token)
      .then((res) => {
        if (alive) setAgentOs(res);
      })
      .catch(() => {
        // non-fatal; dossier falls back cleanly to local metadata
      });
    return () => {
      alive = false;
    };
  }, [open, token]);

  if (!open) return null;

  const map = liveAgents.companyMap;
  const rooms: CompanyRoom[] = map?.rooms || [];
  const employees: CompanyEmployee[] = map?.employees || [];
  const activeEdges = map?.activeEdges || [];
  const packets = map?.packets || [];

  const selectedEmployee =
    employees.find((e) => e.id === selectedId) ||
    employees.find((e) => e.id === 'ceo') ||
    employees[0];
  const selectedRoom = rooms.find((r) => r.id === selectedEmployee?.roomId);

  const totalWorking = employees.filter((e) =>
    ['thinking', 'running', 'auditing', 'revising', 'awaiting_approval'].includes(e.phase)
  ).length;

  const triggerRehearsal = async (scenario: 'full_cycle' | 'jev_revision') => {
    setRehearsing(true);
    try {
      const snap = await apiFetch<LiveAgentSnapshot>('/api/agents/rehearse', token, {
        method: 'POST',
        body: JSON.stringify({ scenario }),
      });
      onLiveUpdate(snap);
      if (scenario === 'jev_revision') setSelectedId('jev');
    } catch {
      // ignore rehearsal errors silently
    } finally {
      setRehearsing(false);
    }
  };

  const openHireSheet = (roomId: string, currentCount: number) => {
    const prefix =
      roomId === 'planning'
        ? 'Mr. Alpha'
        : roomId === 'engineering'
        ? 'Eng'
        : roomId === 'research'
        ? 'Intel'
        : 'Ops';
    setHireRoomId(roomId);
    setHireCallsign(`${prefix}-${String(currentCount + 1).padStart(2, '0')}`);
    setHireRole(
      roomId === 'planning'
        ? 'Systems Architect'
        : roomId === 'engineering'
        ? 'Software Engineer'
        : roomId === 'research'
        ? 'Research Analyst'
        : 'Automation Specialist'
    );
    setHireModel(models.includes('DeepSeek Flash (V4.1)') ? 'DeepSeek Flash (V4.1)' : 'Auto-Route');
    setHireTarget('');
    setHireError('');
  };

  const submitHire = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hireRoomId || !hireCallsign.trim()) return;
    setRehearsing(true);
    setHireError('');
    try {
      const cleanCallsign = hireCallsign.trim();
      const res = await apiFetch<{ sockets: ModelSocket[]; liveAgents?: LiveAgentSnapshot }>(
        '/api/sockets',
        token,
        {
          method: 'POST',
          body: JSON.stringify({
            name: `${cleanCallsign} (${hireRole.trim() || 'Specialist'})`,
            callsign: cleanCallsign,
            roomId: hireRoomId,
            reportsTo: 'ceo',
            targetGoal:
              hireTarget.trim() ||
              `Deliver verified ${hireRoomId} tasks on target within Spend Shield caps.`,
            category: ROOM_TO_CATEGORY[hireRoomId] || 'custom',
            role: hireRole.trim() || 'Specialist Agent',
            model: hireModel,
            mindset: `You are ${cleanCallsign} (${hireRole.trim() || 'Specialist'}) in Botfather Mafia's ${hireRoomId} room. Execute assigned tasks cleanly, verify facts/code, and report crisp outcomes to CEO Botfather.`,
            tools: DEFAULT_TOOLS_BY_ROOM[hireRoomId] || ['workspace_read', 'web_search'],
            requireApproval: true,
            maxSteps: 6,
            enabled: true,
          }),
        }
      );
      onSocketsChange(res.sockets);
      if (res.liveAgents) {
        onLiveUpdate(res.liveAgents);
        const created = res.liveAgents.companyMap?.employees.find(
          (emp) => emp.callsign === cleanCallsign
        );
        if (created) setSelectedId(created.id);
      }
      setHireRoomId(null);
    } catch (err: unknown) {
      setHireError((err as Error).message);
    } finally {
      setRehearsing(false);
    }
  };

  const renderEmployeeDesk = (emp: CompanyEmployee) => {
    const isSelected = selectedEmployee?.id === emp.id;
    const isRed = emp.phase === 'revising' || emp.phase === 'awaiting_approval';
    const isWorking = ['thinking', 'running', 'auditing'].includes(emp.phase);
    return (
      <button
        key={emp.id}
        type="button"
        aria-pressed={isSelected}
        className={`cc-employee-desk ${isSelected ? 'selected' : ''} ${isRed ? 'revising' : ''}`}
        onClick={() => setSelectedId(emp.id)}
      >
        <div style={{ minWidth: 0, display: 'grid', gap: 1 }}>
          <span
            style={{
              fontSize: '0.77rem',
              fontWeight: 700,
              color: 'var(--ink-strong)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {emp.callsign}
          </span>
          <span
            style={{
              fontSize: '0.7rem',
              color: isRed ? '#E11D48' : 'var(--ink-muted)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {emp.role}
          </span>
        </div>
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            fontSize: '0.68rem',
            fontWeight: 700,
            fontFamily: 'var(--font-mono)',
            color: isRed ? '#E11D48' : isWorking ? 'var(--sage)' : 'var(--ink-soft)',
            flexShrink: 0,
          }}
        >
          <span
            style={{
              width: 7,
              height: 7,
              borderRadius: '50%',
              background: isRed
                ? '#E11D48'
                : isWorking
                ? 'var(--sage)'
                : emp.paused
                ? 'var(--amber)'
                : 'var(--ink-soft)',
            }}
          />
          {isRed ? 'REV' : isWorking ? `${emp.progress}%` : emp.paused ? 'HOLD' : 'OK'}
        </span>
      </button>
    );
  };

  return (
    <div
      className={`cc-hq-backdrop ${pausedMotion ? 'cc-paused' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="Botfather Mafia Company HQ Floorplan"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="cc-hq-modal">
        {/* Top Floorplan Command & Highway Controls */}
        <header className="cc-hq-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <Network size={18} color="var(--amber)" />
            <div>
              <strong style={{ fontSize: '0.96rem', color: 'var(--ink-strong)' }}>
                Company HQ Floorplan &amp; Live Highway
              </strong>
              <div style={{ fontSize: '0.75rem', color: 'var(--ink-muted)' }}>
                {rooms.length} Rooms · {employees.length} Employees · {totalWorking} Active · Click
                any desk to inspect skills, task &amp; target KPI
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="cc-btn cc-btn-primary cc-action-compact"
              onClick={() => onSummonToMeeting(selectedEmployee?.id || 'ceo')}
              title="Open Private Meeting Room (100% Free Two-Way Voice Studio)"
            >
              <Mic size={13} aria-hidden="true" />
              <span>{map?.meetingRoom?.active ? `In Meeting: ${map.meetingRoom.targetCallsign}` : 'Meeting Room'}</span>
            </button>
            <span className="cc-lane-pill green">
              <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: '50%', background: '#10B981' }} />
              <span>Green OK: {map?.greenCount ?? 0}</span>
            </span>
            <span className="cc-lane-pill red">
              <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: '50%', background: '#E11D48' }} />
              <span>Red REV: {map?.redCount ?? 0}</span>
            </span>

            <button
              type="button"
              className="cc-btn cc-action-compact"
              disabled={rehearsing}
              onClick={() => void triggerRehearsal('full_cycle')}
              title="Simulate zero-cost green multi-room highway traffic"
            >
              <Sparkles size={13} color="#10B981" aria-hidden="true" />
              <span>Rehearse Flow</span>
            </button>

            <button
              type="button"
              className="cc-btn cc-action-compact"
              disabled={rehearsing}
              onClick={() => void triggerRehearsal('jev_revision')}
              title="Simulate Jev-01 sending a RED revision packet back to Engineering"
            >
              <AlertTriangle size={13} color="#E11D48" aria-hidden="true" />
              <span>Test Red Loop</span>
            </button>

            <button
              type="button"
              className="cc-btn cc-action-compact"
              onClick={() => setPausedMotion((v) => !v)}
            >
              {pausedMotion ? <Play size={13} aria-hidden="true" /> : <Pause size={13} aria-hidden="true" />}
              <span>{pausedMotion ? 'Resume' : 'Pause'}</span>
            </button>

            <div className="cc-seg-bar" style={{ gap: 12, borderBottom: 'none', padding: '0 4px' }}>
              <button
                type="button"
                className={`cc-seg-btn ${viewMode === 'floorplan' ? 'active' : ''}`}
                style={{ padding: '6px 2px', fontSize: '0.78rem' }}
                onClick={() => setViewMode('floorplan')}
              >
                <LayoutGrid size={13} aria-hidden="true" />
                <span>Map</span>
              </button>
              <button
                type="button"
                className={`cc-seg-btn ${viewMode === 'roster' ? 'active' : ''}`}
                style={{ padding: '6px 2px', fontSize: '0.78rem' }}
                onClick={() => setViewMode('roster')}
              >
                <List size={13} aria-hidden="true" />
                <span>Roster</span>
              </button>
            </div>

            {viewMode === 'floorplan' && (
              <>
                <button
                  type="button"
                  className="cc-btn cc-action-compact"
                  style={{ padding: '0 9px' }}
                  onClick={() => setZoom((z) => Math.max(0.8, Number((z - 0.1).toFixed(2))))}
                  aria-label="Zoom out"
                >
                  <ZoomOut size={14} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="cc-btn cc-action-compact"
                  style={{ padding: '0 9px' }}
                  onClick={() => setZoom((z) => Math.min(1.2, Number((z + 0.1).toFixed(2))))}
                  aria-label="Zoom in"
                >
                  <ZoomIn size={14} aria-hidden="true" />
                </button>
              </>
            )}

            <button
              type="button"
              className="cc-btn cc-action-compact"
              style={{ padding: '0 10px' }}
              onClick={onClose}
              aria-label="Close Company HQ Map"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        </header>

        {/* Inline "+ Hire Agent" Progressive-Disclosure Bar (only when hiring) */}
        {hireRoomId && (
          <form
            onSubmit={submitHire}
            style={{
              padding: '10px 20px',
              borderBottom: '1px solid var(--hairline-strong)',
              background: 'var(--surface-subtle)',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              flexWrap: 'wrap',
            }}
          >
            <strong style={{ fontSize: '0.79rem', color: 'var(--ink-strong)' }}>
              Hire into {hireRoomId.toUpperCase()}:
            </strong>
            <input
              type="text"
              className="input-3d"
              style={{ width: 135, padding: '6px 9px', fontSize: '0.79rem' }}
              placeholder="Callsign (Eng-02)"
              value={hireCallsign}
              onChange={(e) => setHireCallsign(e.target.value)}
              required
            />
            <input
              type="text"
              className="input-3d"
              style={{ width: 170, padding: '6px 9px', fontSize: '0.79rem' }}
              placeholder="Role Title"
              value={hireRole}
              onChange={(e) => setHireRole(e.target.value)}
              required
            />
            <select
              aria-label="Employee model"
              className="bm-quiet-select"
              value={hireModel}
              onChange={(e) => setHireModel(e.target.value)}
            >
              {models.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            <input
              type="text"
              className="input-3d"
              style={{ flex: 1, minWidth: 180, padding: '6px 9px', fontSize: '0.79rem' }}
              placeholder="Target KPI (optional)"
              value={hireTarget}
              onChange={(e) => setHireTarget(e.target.value)}
            />
            <button type="submit" className="cc-btn cc-btn-primary" disabled={rehearsing}>
              <Plus size={13} />
              <span>Add to Room</span>
            </button>
            <button type="button" className="cc-btn" onClick={() => setHireRoomId(null)}>
              Cancel
            </button>
            {hireError && (
              <span style={{ fontSize: '0.76rem', color: '#E11D48', width: '100%' }}>
                {hireError}
              </span>
            )}
          </form>
        )}

        {/* Main Split: Left Wired Architectural Floorplan (or Mobile Roster) + Right Employee Dossier */}
        <div className="cc-hq-body">
          {viewMode === 'floorplan' ? (
            <div className="cc-hq-canvas-scroll">
              <div className="cc-hq-stage" style={{ transform: `scale(${zoom})` }}>
                {/* Two-Lane Bidirectional SVG Highway Wires */}
                <svg
                  viewBox="0 0 820 610"
                  style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
                  aria-hidden="true"
                >
                  {Object.entries(EDGE_PATHS).map(([edgeId, cfg]) => {
                    const matching = activeEdges.filter((ae) => ae.edgeId === edgeId);
                    const hasRed = matching.some((m) => m.lane === 'red');
                    const hasGreen = matching.some((m) => m.lane === 'green');
                    return (
                      <g key={edgeId}>
                        {/* Base structural corridor wire */}
                        <path
                          d={cfg.fwd}
                          fill="none"
                          stroke="var(--hairline-strong)"
                          strokeWidth={1.8}
                        />
                        {cfg.rev && (
                          <path
                            d={cfg.rev}
                            fill="none"
                            stroke="var(--hairline)"
                            strokeWidth={1.3}
                            strokeDasharray="3 3"
                          />
                        )}

                        {/* Active Green & Red Highway Lanes + Moving GPU Dots */}
                        {matching.map((ae, idx) => {
                          const isRed = ae.lane === 'red';
                          const isReverse = ae.direction === 'reverse';
                          const pathD = isReverse && cfg.rev ? cfg.rev : cfg.fwd;
                          const dotClass = isReverse ? 'cc-dot-rev' : 'cc-dot-fwd';
                          const dotDelayClass = isReverse ? 'cc-dot-rev-delay' : 'cc-dot-fwd-delay';
                          const strokeColor = isRed ? '#E11D48' : '#10B981';
                          return (
                            <g key={`${edgeId}-${ae.direction}-${ae.lane}-${idx}`}>
                              <path
                                d={pathD}
                                fill="none"
                                stroke={strokeColor}
                                strokeWidth={2.4}
                                strokeOpacity={0.75}
                                strokeDasharray={isRed ? '6 4' : undefined}
                              />
                              <circle
                                r={isRed ? 5.2 : 4.5}
                                fill={strokeColor}
                                className={`cc-highway-dot ${dotClass}`}
                                style={{ offsetPath: `path('${pathD}')` } as React.CSSProperties}
                              />
                              <circle
                                r={isRed ? 4.4 : 3.8}
                                fill={strokeColor}
                                className={`cc-highway-dot ${dotDelayClass}`}
                                style={{ offsetPath: `path('${pathD}')` } as React.CSSProperties}
                              />
                            </g>
                          );
                        })}

                        {/* Accessible non-color status tag on active highway edges */}
                        {(hasRed || hasGreen) && (
                          <g transform={`translate(${cfg.labelPos[0]}, ${cfg.labelPos[1]})`}>
                            <rect
                              x={-22}
                              y={-9}
                              width={44}
                              height={18}
                              rx={9}
                              fill="var(--surface)"
                              stroke={hasRed ? '#E11D48' : '#10B981'}
                              strokeWidth={1.2}
                              strokeDasharray={hasRed ? '3 2' : undefined}
                            />
                            <text
                              x={0}
                              y={3.5}
                              textAnchor="middle"
                              fontSize="9.5"
                              fontWeight="700"
                              fill="var(--ink-strong)"
                            >
                              {hasRed ? 'REV' : 'OK'}
                            </text>
                          </g>
                        )}
                      </g>
                    );
                  })}
                </svg>

                {/* Top Founder Command Anchor */}
                <div
                  style={{
                    position: 'absolute',
                    left: 315,
                    top: 4,
                    width: 190,
                    height: 34,
                    borderRadius: 999,
                    background: 'var(--surface)',
                    boxShadow: 'var(--shadow-card)',
                    fontFamily: 'var(--font-mono)',
                    fontSize: '0.74rem',
                    fontWeight: 600,
                    color: 'var(--ink-strong)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 7,
                  }}
                >
                  <span
                    aria-hidden="true"
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: '50%',
                      background: 'var(--amber)',
                    }}
                  />
                  <span>FOUNDER · Owner</span>
                </div>

                {/* 6 Soft Floating Company Room Islands with Employee Stations Inside */}
                {rooms.map((room) => {
                  const roomEmployees = employees.filter((e) => e.roomId === room.id);
                  const canHire = ['planning', 'engineering', 'workshop', 'research'].includes(
                    room.id
                  );
                  const isExecSplit = room.id === 'executive' && roomEmployees.length >= 2;
                  return (
                    <section
                      key={room.id}
                      className={`cc-room-box ${room.workingCount > 0 ? 'working' : ''}`}
                      style={ROOM_BOX_LAYOUT[room.id] || { left: 20, top: 20, width: 240 }}
                      aria-label={room.name}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'baseline',
                          justifyContent: 'space-between',
                          gap: 6,
                          padding: '0 4px 2px',
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div
                            style={{
                              fontFamily: 'var(--font-display)',
                              fontSize: '0.86rem',
                              fontWeight: 700,
                              letterSpacing: '-0.015em',
                              color: 'var(--ink-strong)',
                            }}
                          >
                            {room.name}
                          </div>
                          <div
                            style={{
                              fontFamily: 'var(--font-mono)',
                              fontSize: '0.67rem',
                              fontVariantNumeric: 'tabular-nums',
                              color: 'var(--ink-soft)',
                            }}
                          >
                            {room.teamName} · {roomEmployees.length}
                          </div>
                        </div>

                        {canHire && (
                          <button
                            type="button"
                            className="cc-btn"
                            style={{
                              minHeight: 24,
                              padding: '0 7px',
                              fontSize: '0.68rem',
                              border: 'none',
                              background: 'transparent',
                              color: 'var(--ink-muted)',
                            }}
                            onClick={() => openHireSheet(room.id, roomEmployees.length)}
                            title={`Hire another specialist into ${room.name}`}
                          >
                            <Plus size={11} aria-hidden="true" />
                            <span>Hire</span>
                          </button>
                        )}
                      </div>

                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns: isExecSplit ? '1fr 1fr' : '1fr',
                          gap: isExecSplit ? 6 : 3,
                        }}
                      >
                        {roomEmployees.map((emp) => renderEmployeeDesk(emp))}
                      </div>
                    </section>
                  );
                })}
              </div>
            </div>
          ) : (
            /* Mobile-First & Keyboard Accessible Room-by-Room Roster View */
            <div style={{ padding: 20, overflowY: 'auto', display: 'grid', gap: 16 }}>
              {rooms.map((room) => {
                const roomEmployees = employees.filter((e) => e.roomId === room.id);
                const canHire = ['planning', 'engineering', 'workshop', 'research'].includes(
                  room.id
                );
                return (
                  <section
                    key={room.id}
                    style={{
                      padding: 18,
                      borderRadius: 18,
                      background: 'var(--surface)',
                      boxShadow: 'var(--shadow-card)',
                      display: 'grid',
                      gap: 10,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 8,
                      }}
                    >
                      <div>
                        <strong
                          style={{
                            fontFamily: 'var(--font-display)',
                            fontSize: '0.94rem',
                            color: 'var(--ink-strong)',
                          }}
                        >
                          {room.name} · {room.teamName}
                        </strong>
                        <div style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                          {room.subtitle}
                        </div>
                      </div>
                      {canHire && (
                        <button
                          type="button"
                          className="cc-btn cc-action-compact"
                          onClick={() => openHireSheet(room.id, roomEmployees.length)}
                        >
                          <Plus size={13} aria-hidden="true" />
                          <span>Hire</span>
                        </button>
                      )}
                    </div>
                    <div style={{ display: 'grid', gap: 2 }}>
                      {roomEmployees.map((emp) => renderEmployeeDesk(emp))}
                    </div>
                  </section>
                );
              })}
            </div>
          )}

          {/* Right Pane: Selected Employee Dossier */}
          {selectedEmployee && (
            <EmployeeDossierPanel
              token={token}
              employee={selectedEmployee}
              room={selectedRoom}
              allEmployees={employees}
              sockets={sockets}
              models={models}
              packets={packets}
              agentOs={agentOs}
              onSelectEmployee={setSelectedId}
              onSocketsChange={onSocketsChange}
              onLiveUpdate={onLiveUpdate}
              onUseInChat={(socketId) => {
                onClose();
                onUseInChat(socketId);
              }}
              onSummonToMeeting={(empId) => {
                onClose();
                onSummonToMeeting(empId);
              }}
              onProposalsChange={(proposals, skills, memories) => {
                setAgentOs((prev) => (prev ? { ...prev, upgradeProposals: proposals } : prev));
                if (onProposalsChange) onProposalsChange(proposals, skills, memories);
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
};
