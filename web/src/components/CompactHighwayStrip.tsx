import React from 'react';
import { ArrowRight, Maximize2, Network } from 'lucide-react';
import type { LiveAgentSnapshot } from '../types';

interface Props {
  liveAgents?: LiveAgentSnapshot;
  onExpandMap: (focusEmployeeId?: string) => void;
}

/**
 * Quiet 1-line live company highway strip embedded in Command chat.
 * Shows Founder -> CEO Botfather -> active room callsigns, green/red packet counts, and 1-click Expand HQ Map.
 */
export const CompactHighwayStrip: React.FC<Props> = ({ liveAgents, onExpandMap }) => {
  const map = liveAgents?.companyMap;
  const employees = map?.employees || [];
  const activeEmployees = employees.filter(
    (e) =>
      e.id !== 'ceo' &&
      ['thinking', 'running', 'auditing', 'revising', 'awaiting_approval'].includes(e.phase)
  );
  const featured =
    activeEmployees.length > 0
      ? activeEmployees.slice(0, 4)
      : employees.filter((e) => ['planner', 'coder', 'jev'].includes(e.id));

  const greenCount = map?.greenCount ?? 0;
  const redCount = map?.redCount ?? 0;

  return (
    <div className="cc-highway-strip" role="region" aria-label="Live Company HQ Highway">
      <div className="cc-highway-chain">
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            fontFamily: 'var(--font-mono)',
            fontSize: '0.75rem',
            fontWeight: 600,
            color: 'var(--ink-strong)',
          }}
        >
          <Network size={14} color="var(--amber)" aria-hidden="true" />
          <span>Founder</span>
        </span>
        <ArrowRight size={12} color="var(--ink-soft)" aria-hidden="true" />
        <button
          type="button"
          className="cc-callsign-chip"
          onClick={() => onExpandMap('ceo')}
          title="Inspect CEO · Botfather in Company HQ Map"
        >
          <span
            aria-hidden="true"
            style={{
              width: 6,
              height: 6,
              borderRadius: '50%',
              background: (liveAgents?.activeCount ?? 0) > 0 ? '#10B981' : 'var(--amber)',
            }}
          />
          <span>CEO · Botfather</span>
        </button>

        <ArrowRight size={12} color="var(--ink-soft)" aria-hidden="true" />

        {featured.map((emp) => {
          const isRed = emp.phase === 'revising' || emp.phase === 'awaiting_approval';
          const isWorking = ['thinking', 'running', 'auditing'].includes(emp.phase);
          return (
            <button
              key={emp.id}
              type="button"
              className={`cc-callsign-chip ${isRed ? 'alert' : isWorking ? 'working' : ''}`}
              onClick={() => onExpandMap(emp.id)}
              title={`${emp.callsign} (${emp.role}) — ${emp.currentTask}`}
            >
              <span
                aria-hidden="true"
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  background: isRed ? '#E11D48' : isWorking ? '#10B981' : 'var(--ink-soft)',
                }}
              />
              <span>{emp.callsign}</span>
            </button>
          );
        })}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span className="cc-lane-pill green" title="Green outbound / approved packets in highway buffer">
          <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: '50%', background: '#10B981' }} />
          <span>{greenCount} OK</span>
        </span>
        {redCount > 0 && (
          <span className="cc-lane-pill red" title="Red revision / blocker packets requiring attention">
            <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: '50%', background: '#E11D48' }} />
            <span>{redCount} REV</span>
          </span>
        )}
        <button
          type="button"
          className="cc-btn cc-action-compact"
          onClick={() => onExpandMap()}
        >
          <Maximize2 size={13} aria-hidden="true" />
          <span>Expand HQ Map</span>
        </button>
      </div>
    </div>
  );
};
