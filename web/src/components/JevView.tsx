import React, { useState } from 'react';
import { Scale, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { CloneStats, JevAuditRecord } from '../types';
import { JevScorecard } from './JevScorecard';

interface Props {
  token: string;
  audits: JevAuditRecord[];
  jevOnline: boolean;
  jevProviderName: string;
  onAuditsChange: (audits: JevAuditRecord[], cloneStats?: CloneStats) => void;
}

export const JevView: React.FC<Props> = ({
  token,
  audits,
  jevOnline,
  jevProviderName,
  onAuditsChange,
}) => {
  const [task, setTask] = useState('');
  const [output, setOutput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [latest, setLatest] = useState<JevAuditRecord | null>(audits[0] || null);

  const total = audits.length;
  const passes = audits.filter((a) => a.verdict === 'PASS').length;
  const scored = audits.map((a) => a.score).filter((s): s is number => typeof s === 'number');
  const avgScore = scored.length ? `${(scored.reduce((a, b) => a + b, 0) / scored.length).toFixed(1)}` : '—';
  const passRate = total ? `${Math.round((passes / total) * 100)}%` : '—';

  const handleAudit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!task.trim() || !output.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<{ audit: JevAuditRecord; cloneStats?: CloneStats }>(
        '/api/jev/audit',
        token,
        {
          method: 'POST',
          body: JSON.stringify({ task: task.trim(), output: output.trim() }),
        }
      );
      setLatest(res.audit);
      onAuditsChange([res.audit, ...audits], res.cloneStats);
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id?: string) => {
    if (!id) return;
    try {
      await apiFetch(`/api/audits/${id}`, token, { method: 'DELETE' });
      const next = audits.filter((a) => a.id !== id);
      onAuditsChange(next);
      if (latest?.id === id) setLatest(next[0] || null);
    } catch (err: unknown) {
      setError((err as Error).message);
    }
  };

  return (
    <>
      <header className="studio-hero-head">
        <div>
          <h1>Jev Judge</h1>
          <p>Independent quality scoring powered strictly by {jevProviderName}.</p>
        </div>
        <span className={`status-badge ${jevOnline ? 'active' : 'pine'}`}>
          {jevOnline ? 'Connected' : 'Needs Key in Vault'}
        </span>
      </header>

      <div className="pedestal-grid">
        <div className="pedestal-card">
          <div className="pedestal-label">Total Reviews</div>
          <div className="pedestal-val">{total}</div>
          <div className="pedestal-sub">Saved verdicts</div>
        </div>
        <div className="pedestal-card">
          <div className="pedestal-label">Approval Rate</div>
          <div className="pedestal-val">{passRate}</div>
          <div className="pedestal-sub">{passes} passed</div>
        </div>
        <div className="pedestal-card">
          <div className="pedestal-label">Average Score</div>
          <div className="pedestal-val">{avgScore}</div>
          <div className="pedestal-sub">Out of 10</div>
        </div>
        <div className="pedestal-card">
          <div className="pedestal-label">Judge Model</div>
          <div className="pedestal-val" style={{ fontSize: '1.2rem' }}>TypeSafe AI</div>
          <div className="pedestal-sub">Dedicated endpoint</div>
        </div>
      </div>

      {error && <div className="studio-notice warm" role="alert"><span>{error}</span></div>}

      <div className="chat-layout">
        <form className="card-3d" onSubmit={handleAudit} style={{ display: 'grid', gap: 14 }}>
          <strong style={{ fontFamily: 'var(--font-display)', fontSize: '1.08rem' }}>Manual Quality Check</strong>
          <div className="field-stack">
            <label className="field-label" htmlFor="jev-task">Original Task</label>
            <input
              id="jev-task"
              className="well-input"
              value={task}
              onChange={(e) => setTask(e.target.value)}
              placeholder="What was requested?"
            />
          </div>
          <div className="field-stack">
            <label className="field-label" htmlFor="jev-output">Deliverable to Grade</label>
            <textarea
              id="jev-output"
              className="well-textarea"
              value={output}
              onChange={(e) => setOutput(e.target.value)}
              placeholder="Paste the response or document for Jev to evaluate..."
            />
          </div>
          <div>
            <button type="submit" className="btn-3d btn-3d-orange" disabled={busy || !task.trim() || !output.trim()}>
              <Scale size={16} />
              {busy ? 'Grading...' : 'Grade with Jev'}
            </button>
          </div>
        </form>

        <JevScorecard audit={latest} title="Latest Evaluation" />
      </div>

      <div className="sculpt-list">
        <h2 style={{ margin: '6px 0 0 0', fontFamily: 'var(--font-display)', fontSize: '1.2rem' }}>Review History</h2>
        {audits.length === 0 ? (
          <div className="card-3d" style={{ color: 'var(--ink-muted)' }}>
            No evaluations yet. Run a check above or chat with Jev Auto-Grade enabled.
          </div>
        ) : (
          audits.map((item) => (
            <details key={item.id} className="card-3d" style={{ padding: '16px 20px' }}>
              <summary style={{ cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, fontFamily: 'var(--font-display)', fontWeight: 600 }}>
                <span>{(item.task || 'Audit').slice(0, 72)}</span>
                <span className={`status-badge ${item.verdict === 'PASS' ? 'active' : 'pine'}`}>
                  {item.verdict}{typeof item.score === 'number' ? ` · ${item.score}/10` : ''}
                </span>
              </summary>
              <div style={{ marginTop: 14, display: 'grid', gap: 12 }}>
                <JevScorecard audit={item} title="Recorded Scorecard" />
                <div className="bubble-text" style={{ color: 'var(--ink-muted)', fontSize: '0.9rem' }}>
                  {item.notes || item.report}
                </div>
                <div>
                  <button type="button" className="btn-3d btn-3d-ghost btn-3d-sm" onClick={() => handleDelete(item.id)}>
                    <Trash2 size={14} /> Remove
                  </button>
                </div>
              </div>
            </details>
          ))
        )}
      </div>
    </>
  );
};
