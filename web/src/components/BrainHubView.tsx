import React, { useState } from 'react';
import { BookOpen, Brain, Check, Plug, Plus, Sparkles, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type {
  BudgetSummary,
  ChatSession,
  CloneStats,
  JevAuditRecord,
  LiveAgentSnapshot,
  MissionRecord,
  ModelSocket,
  PersonalMemory,
  ProviderStatus,
  Skill,
  SkillDraft,
} from '../types';
import { SkillsView } from './SkillsView';
import { SocketsView } from './SocketsView';

interface Props {
  token: string;
  sockets: ModelSocket[];
  models: string[];
  providers: ProviderStatus[];
  activeSessionId: string;
  latestMission?: MissionRecord | null;
  memories: PersonalMemory[];
  skills: Skill[];
  skillDrafts: SkillDraft[];
  onSocketsChange: (sockets: ModelSocket[], liveAgents?: LiveAgentSnapshot) => void;
  onUseSocketInChat: (socketId: string) => void;
  onMissionComplete: (payload: {
    session: ChatSession;
    mission: MissionRecord;
    auditsAdded?: JevAuditRecord[];
    cloneStats?: CloneStats;
    liveAgents?: LiveAgentSnapshot;
    budget?: BudgetSummary;
  }) => void;
  onMemoriesChange: (items: PersonalMemory[]) => void;
  onSkillsChange: (skills: Skill[]) => void;
  onActivateSkill: (skillId: string) => void;
  onSkillDraftsChange: (drafts: SkillDraft[], skills?: Skill[]) => void;
}

type BrainSection = 'sockets' | 'memory' | 'playbooks';

/**
 * Area 3: Unified Brain Hub (Plug-and-Play Model Sockets, Memory & Standing Orders, Playbooks & Learned Drafts).
 */
export const BrainHubView: React.FC<Props> = ({
  token,
  sockets,
  models,
  providers,
  activeSessionId,
  latestMission,
  memories,
  skills,
  skillDrafts,
  onSocketsChange,
  onUseSocketInChat,
  onMissionComplete,
  onMemoriesChange,
  onSkillsChange,
  onActivateSkill,
  onSkillDraftsChange,
}) => {
  const [sec, setSec] = useState<BrainSection>('sockets');
  const [showNewMem, setShowNewMem] = useState(false);
  const [memKind, setMemKind] = useState<'standing_order' | 'preference' | 'fact' | 'project'>('standing_order');
  const [memTitle, setMemTitle] = useState('');
  const [memContent, setMemContent] = useState('');
  const [memImportance, setMemImportance] = useState(4);

  const [showDistill, setShowDistill] = useState(false);
  const [distillTopic, setDistillTopic] = useState('');
  const [distillNotes, setDistillNotes] = useState('');

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const createMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memContent.trim()) return;
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<{ memories: PersonalMemory[] }>('/api/memories', token, {
        method: 'POST',
        body: JSON.stringify({
          kind: memKind,
          title: memTitle.trim(),
          content: memContent.trim(),
          importance: memImportance,
          active: true,
        }),
      });
      onMemoriesChange(res.memories);
      setMemTitle('');
      setMemContent('');
      setShowNewMem(false);
      setNotice(
        memKind === 'standing_order'
          ? 'Standing Order saved — auto-injected into every agent turn.'
          : 'Memory saved and searchable by all agents.'
      );
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const toggleMemory = async (m: PersonalMemory) => {
    setBusy(true);
    try {
      const res = await apiFetch<{ memories: PersonalMemory[] }>(`/api/memories/${m.id}`, token, {
        method: 'PUT',
        body: JSON.stringify({ ...m, active: !m.active }),
      });
      onMemoriesChange(res.memories);
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const deleteMemory = async (id: string) => {
    setBusy(true);
    try {
      const res = await apiFetch<{ memories: PersonalMemory[] }>(`/api/memories/${id}`, token, {
        method: 'DELETE',
      });
      onMemoriesChange(res.memories);
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const distillSkill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!distillTopic.trim() || !distillNotes.trim()) return;
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<{ skillDrafts: SkillDraft[] }>('/api/skill-drafts/distill', token, {
        method: 'POST',
        body: JSON.stringify({ topic: distillTopic.trim(), notes: distillNotes.trim() }),
      });
      onSkillDraftsChange(res.skillDrafts);
      setDistillTopic('');
      setDistillNotes('');
      setShowDistill(false);
      setNotice('Learned Skill draft ready below for 1-click promotion.');
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const approveDraft = async (draftId: string) => {
    setBusy(true);
    try {
      const res = await apiFetch<{ skills: Skill[]; skillDrafts: SkillDraft[] }>(
        `/api/skill-drafts/${draftId}/approve`,
        token,
        { method: 'POST' }
      );
      onSkillDraftsChange(res.skillDrafts, res.skills);
      setNotice('Skill draft promoted to active Playbooks.');
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const dismissDraft = async (draftId: string) => {
    setBusy(true);
    try {
      const res = await apiFetch<{ skillDrafts: SkillDraft[] }>(`/api/skill-drafts/${draftId}`, token, {
        method: 'DELETE',
      });
      onSkillDraftsChange(res.skillDrafts);
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: 'grid', gap: 22 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 14 }}>
        <div>
          <h1 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: '1.5rem', letterSpacing: '-0.025em', color: 'var(--ink-strong)' }}>
            Agent Brain
          </h1>
          <p style={{ margin: '4px 0 0', fontSize: '0.88rem', color: 'var(--ink-muted)' }}>
            Configure plug-and-play model sockets, persistent personal memory &amp; standing orders, and learned playbooks.
          </p>
        </div>

        <div className="cc-seg-bar" role="tablist" aria-label="Brain sections">
          {(
            [
              { id: 'sockets', label: 'Model Sockets', icon: Plug },
              { id: 'memory', label: `Memory (${memories.length})`, icon: Brain },
              { id: 'playbooks', label: `Playbooks (${skills.length})`, icon: BookOpen },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={sec === item.id}
                className={`cc-seg-btn ${sec === item.id ? 'active' : ''}`}
                onClick={() => setSec(item.id)}
              >
                <Icon size={14} /> {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {notice && <div className="studio-notice pine"><span>{notice}</span></div>}
      {error && <div className="studio-notice warm" role="alert"><span>{error}</span></div>}

      {sec === 'sockets' && (
        <SocketsView
          token={token}
          sockets={sockets}
          models={models}
          providers={providers}
          activeSessionId={activeSessionId}
          latestMission={latestMission}
          onSocketsChange={onSocketsChange}
          onUseSocketInChat={onUseSocketInChat}
          onMissionComplete={onMissionComplete}
        />
      )}

      {sec === 'memory' && (
        <div className="cc-panel" style={{ display: 'grid', gap: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <strong style={{ fontSize: '1rem', color: 'var(--ink-strong)' }}>Standing Orders &amp; Personal Memory</strong>
              <div style={{ fontSize: '0.82rem', color: 'var(--ink-muted)', marginTop: 2 }}>
                Standing Orders inject automatically into every prompt. Facts, preferences, and projects are recalled across sessions.
              </div>
            </div>
            <button type="button" className="cc-btn cc-btn-primary" onClick={() => setShowNewMem((v) => !v)}>
              <Plus size={14} /> {showNewMem ? 'Close' : 'Add Memory'}
            </button>
          </div>

          {showNewMem && (
            <form onSubmit={createMemory} style={{ display: 'grid', gap: 12, paddingTop: 12, borderTop: '1px solid var(--hairline)' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
                <select
                  className="well-input"
                  value={memKind}
                  onChange={(e) => setMemKind(e.target.value as 'standing_order' | 'preference' | 'fact' | 'project')}
                >
                  <option value="standing_order">Standing Order (Always Injected)</option>
                  <option value="preference">Personal Preference</option>
                  <option value="project">Active Project</option>
                  <option value="fact">Personal Fact</option>
                </select>
                <input
                  className="well-input"
                  placeholder="Title (e.g., UK Sprint Budget Rule)"
                  value={memTitle}
                  onChange={(e) => setMemTitle(e.target.value)}
                />
                <select className="well-input" value={memImportance} onChange={(e) => setMemImportance(Number(e.target.value))}>
                  <option value={5}>Priority 5 · Critical</option>
                  <option value={4}>Priority 4 · High</option>
                  <option value={3}>Priority 3 · Normal</option>
                </select>
              </div>
              <textarea
                className="well-input"
                rows={2}
                placeholder="Write the rule, preference, or fact you want Botfather to remember permanently..."
                value={memContent}
                onChange={(e) => setMemContent(e.target.value)}
                required
              />
              <div>
                <button type="submit" className="cc-btn cc-btn-accent" disabled={busy}>
                  Save Memory
                </button>
              </div>
            </form>
          )}

          {/* Quiet Pending Agent Memory Proposals Banner (shown only when pending items exist) */}
          {memories.some((m) => m.reviewStatus === 'pending') && (
            <div
              style={{
                padding: '14px 16px',
                borderRadius: 14,
                background: 'var(--surface-subtle)',
                display: 'grid',
                gap: 10,
                marginBottom: 12,
              }}
            >
              <strong style={{ fontSize: '0.86rem', color: 'var(--ink-strong)' }}>
                Pending Agent Memory Proposals ({memories.filter((m) => m.reviewStatus === 'pending').length})
              </strong>
              <div style={{ display: 'grid', gap: 8 }}>
                {memories
                  .filter((m) => m.reviewStatus === 'pending')
                  .map((pm) => (
                    <div
                      key={pm.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 12,
                        flexWrap: 'wrap',
                        padding: '10px 12px',
                        borderRadius: 12,
                        background: 'var(--surface)',
                      }}
                    >
                      <div style={{ flex: 1, minWidth: 200, display: 'grid', gap: 3 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: '0.85rem', color: 'var(--ink-strong)' }}>{pm.title}</strong>
                          <span className="cc-flow-chip" style={{ padding: '2px 8px', fontSize: '0.7rem' }}>
                            {pm.kind}
                          </span>
                          {pm.scope && (
                            <span className="cc-flow-chip" style={{ padding: '2px 8px', fontSize: '0.7rem' }}>
                              {pm.scope}
                            </span>
                          )}
                        </div>
                        <span style={{ fontSize: '0.8rem', color: 'var(--ink-muted)', lineHeight: 1.45 }}>
                          {pm.content}
                        </span>
                      </div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="cc-btn cc-btn-primary"
                          style={{ minHeight: 32 }}
                          disabled={busy}
                          onClick={async () => {
                            setBusy(true);
                            try {
                              const res = await apiFetch<{ memories: PersonalMemory[] }>(
                                `/api/memories/${pm.id}`,
                                token,
                                {
                                  method: 'PUT',
                                  body: JSON.stringify({
                                    kind: pm.kind,
                                    title: pm.title,
                                    content: pm.content,
                                    tags: pm.tags,
                                    importance: pm.importance,
                                    active: true,
                                    scope: pm.scope || 'global',
                                    reviewStatus: 'approved',
                                  }),
                                }
                              );
                              onMemoriesChange(res.memories);
                            } catch (err: unknown) {
                              setError((err as Error).message || 'Could not approve memory.');
                            } finally {
                              setBusy(false);
                            }
                          }}
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          className="cc-btn"
                          style={{ minHeight: 32 }}
                          disabled={busy}
                          onClick={() => void deleteMemory(pm.id)}
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {memories.filter((m) => m.reviewStatus !== 'pending').length === 0 ? (
            <div style={{ padding: '24px 0', color: 'var(--ink-muted)', fontSize: '0.86rem' }}>
              No active Standing Orders or personal memories yet. Click <strong>Add Memory</strong> above or tell Botfather in Command chat to remember something.
            </div>
          ) : (
            <div className="cc-row-list">
              {memories
                .filter((m) => m.reviewStatus !== 'pending')
                .map((m) => (
                  <div key={m.id} className="cc-row">
                    <div style={{ flex: 1, minWidth: 220, display: 'grid', gap: 4 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: '0.9rem', color: 'var(--ink-strong)' }}>{m.title}</strong>
                        <span className="cc-flow-chip" style={{ padding: '2px 8px', fontSize: '0.72rem' }}>
                          {m.kind.replace('_', ' ')}
                        </span>
                        {m.scope && m.scope !== 'global' && (
                          <span className="cc-flow-chip" style={{ padding: '2px 8px', fontSize: '0.72rem' }}>
                            {m.scope}
                          </span>
                        )}
                        {m.source === 'agent' && (
                          <span className="cc-flow-chip" style={{ padding: '2px 8px', fontSize: '0.72rem', color: 'var(--sage-deep)' }}>
                            Agent Learned
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: '0.84rem', color: 'var(--ink-muted)', lineHeight: 1.45 }}>{m.content}</div>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button type="button" className="cc-btn" style={{ minHeight: 32 }} disabled={busy} onClick={() => void toggleMemory(m)}>
                        {m.active ? 'Disable' : 'Enable'}
                      </button>
                      <button type="button" className="cc-btn" style={{ minHeight: 32, padding: '0 10px' }} disabled={busy} onClick={() => void deleteMemory(m.id)}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          )}
        </div>
      )}

      {sec === 'playbooks' && (
        <div style={{ display: 'grid', gap: 18 }}>
          {/* Self-Learning Skill Draft Queue */}
          <div className="cc-panel" style={{ display: 'grid', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Sparkles size={16} color="var(--amber)" />
                <strong style={{ fontSize: '0.94rem', color: 'var(--ink-strong)' }}>
                  Self-Learning Skill Drafts ({skillDrafts.length})
                </strong>
              </div>
              <button type="button" className="cc-btn" onClick={() => setShowDistill((v) => !v)}>
                <Plus size={14} /> {showDistill ? 'Close' : 'Distill New Lesson'}
              </button>
            </div>

            {showDistill && (
              <form onSubmit={distillSkill} style={{ display: 'grid', gap: 10, paddingTop: 10, borderTop: '1px solid var(--hairline)' }}>
                <input
                  className="well-input"
                  placeholder="Workflow or correction topic"
                  value={distillTopic}
                  onChange={(e) => setDistillTopic(e.target.value)}
                  required
                />
                <textarea
                  className="well-input"
                  rows={2}
                  placeholder="Paste feedback, audit notes, or steps you want distilled into a reusable skill..."
                  value={distillNotes}
                  onChange={(e) => setDistillNotes(e.target.value)}
                  required
                />
                <div>
                  <button type="submit" className="cc-btn cc-btn-accent" disabled={busy}>
                    Generate Skill Draft
                  </button>
                </div>
              </form>
            )}

            {skillDrafts.length > 0 && (
              <div className="cc-row-list">
                {skillDrafts.map((d) => (
                  <div key={d.id} className="cc-row">
                    <div style={{ flex: 1, minWidth: 220, display: 'grid', gap: 4 }}>
                      <strong style={{ fontSize: '0.88rem', color: 'var(--ink-strong)' }}>{d.name}</strong>
                      <div style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>{d.description}</div>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button type="button" className="cc-btn cc-btn-primary" disabled={busy} onClick={() => void approveDraft(d.id)}>
                        <Check size={14} /> Promote
                      </button>
                      <button type="button" className="cc-btn" disabled={busy} onClick={() => void dismissDraft(d.id)}>
                        Dismiss
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <SkillsView
            token={token}
            skills={skills}
            models={models}
            onSkillsChange={onSkillsChange}
            onActivateSkill={onActivateSkill}
          />
        </div>
      )}
    </div>
  );
};
