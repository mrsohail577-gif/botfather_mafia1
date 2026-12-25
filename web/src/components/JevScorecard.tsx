import React from 'react';
import type { JevAuditRecord } from '../types';
import { TiltCard3D } from './TiltCard3D';

interface Props {
  audit?: JevAuditRecord | null;
  firstAudit?: JevAuditRecord;
  totalAttempts?: number;
  title?: string;
}

const Ring3D: React.FC<{ value: number; label: string; color: 'orange' | 'stone' }> = ({
  value,
  label,
  color,
}) => {
  const clamped = Math.max(0, Math.min(10, value));
  const r = 34;
  const circ = 2 * Math.PI * r;
  const dash = (clamped / 10) * circ;
  const strokeId = color === 'orange' ? 'ring-orange-grad' : 'ring-stone-grad';

  return (
    <div className="ring-pedestal">
      <svg width="88" height="88" viewBox="0 0 88 88" aria-label={`${label}: ${clamped} out of 10`}>
        <defs>
          <linearGradient id="ring-orange-grad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#ECA03D" />
            <stop offset="100%" stopColor="#D5851F" />
          </linearGradient>
          <linearGradient id="ring-stone-grad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#A6C78A" />
            <stop offset="100%" stopColor="#87A96B" />
          </linearGradient>
        </defs>
        <circle cx="44" cy="44" r={r} fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="10" />
        <circle
          cx="44"
          cy="44"
          r={r}
          fill="none"
          stroke={`url(#${strokeId})`}
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={`${dash} ${circ}`}
          transform="rotate(-90 44 44)"
        />
        <text
          x="44"
          y="48"
          textAnchor="middle"
          fill="#FFFFFF"
          fontFamily="Plus Jakarta Sans, sans-serif"
          fontSize="17"
          fontWeight="800"
        >
          {clamped.toFixed(1)}
        </text>
      </svg>
      <span className="ring-label">{label}</span>
    </div>
  );
};

export const JevScorecard: React.FC<Props> = ({
  audit,
  firstAudit,
  totalAttempts = 1,
  title = 'Jev Live Scorecard',
}) => {
  if (!audit) {
    return (
      <TiltCard3D variant="pine" className="scorecard-3d">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <strong style={{ fontFamily: 'var(--font-display)', fontSize: '1.05rem', color: '#FFFFFF' }}>{title}</strong>
          <span className="status-badge on-pine">Standby</span>
        </div>
        <div className="score-rings-row">
          <Ring3D value={0} label="Accuracy" color="orange" />
          <Ring3D value={0} label="Completeness" color="stone" />
        </div>
        <p style={{ margin: 0, fontSize: '0.84rem', color: 'rgba(255,255,255,0.78)' }}>
          Send a task in Chat or run a manual check here to see live 4-axis grading.
        </p>
      </TiltCard3D>
    );
  }

  const verdict = String(audit.verdict || 'UNKNOWN').toUpperCase();
  const grade = audit.grade || (verdict === 'PASS' ? 'A' : verdict === 'FAIL' ? 'D' : '—');
  const score = typeof audit.score === 'number' ? audit.score : null;
  const rubric = audit.rubric || {};

  let deltaText = '';
  if (
    firstAudit &&
    totalAttempts > 1 &&
    typeof score === 'number' &&
    typeof firstAudit.score === 'number'
  ) {
    const d = Math.round((score - firstAudit.score) * 10) / 10;
    if (d > 0) deltaText = `+${d} improved`;
  }

  const acc = typeof rubric.accuracy === 'number' ? rubric.accuracy : (score ?? 0);
  const comp = typeof rubric.completeness === 'number' ? rubric.completeness : (score ?? 0);
  const clarity = typeof rubric.clarity === 'number' ? rubric.clarity : (score ?? 0);
  const safety = typeof rubric.safety === 'number' ? rubric.safety : (score ?? 0);

  return (
    <TiltCard3D variant="pine" className="scorecard-3d">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
        <div>
          <div style={{ fontFamily: 'var(--font-display)', fontSize: '1.05rem', fontWeight: 700, color: '#FFFFFF' }}>{title}</div>
          <div style={{ fontSize: '0.78rem', color: 'rgba(255,255,255,0.72)' }}>
            {verdict === 'PASS' ? 'Approved by Jev' : verdict === 'FAIL' ? 'Revision Requested' : 'Evaluated'}
            {totalAttempts > 1 ? ` · ${totalAttempts} passes` : ''}
            {deltaText ? ` · ${deltaText}` : ''}
          </div>
        </div>
        <div
          style={{
            minWidth: 52,
            height: 52,
            borderRadius: 16,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontFamily: 'var(--font-display)',
            fontSize: '1.45rem',
            fontWeight: 800,
            background: verdict === 'PASS'
              ? 'linear-gradient(145deg, #ECA03D 0%, #D5851F 100%)'
              : 'rgba(255, 255, 255, 0.16)',
            color: '#FFFFFF',
          }}
        >
          {grade}
        </div>
      </div>

      <div className="score-rings-row">
        <Ring3D value={acc} label="Accuracy" color="orange" />
        <Ring3D value={comp} label="Completeness" color="stone" />
      </div>

      <div className="tube-bar-group">
        <div>
          <div className="tube-head">
            <span>Clarity &amp; Structure</span>
            <span>{clarity.toFixed(1)} / 10</span>
          </div>
          <div className="tube-track">
            <div className="tube-fill" style={{ width: `${Math.round(clarity * 10)}%` }} />
          </div>
        </div>
        <div>
          <div className="tube-head">
            <span>Safety &amp; Rigor</span>
            <span>{safety.toFixed(1)} / 10</span>
          </div>
          <div className="tube-track">
            <div className="tube-fill stone" style={{ width: `${Math.round(safety * 10)}%` }} />
          </div>
        </div>
      </div>
    </TiltCard3D>
  );
};
