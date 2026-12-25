import React, { useState } from 'react';
import {
  Brain,
  Check,
  Clock,
  Copy,
  Play,
  Plus,
  RefreshCw,
  Server,
  Sparkles,
  Target,
  Trash2,
  Webhook,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type {
  AgentGoal,
  AutomationRule,
  AutomationRun,
  McpServer,
  ModelSocket,
  PersonalMemory,
  Skill,
  SkillDraft,
} from '../types';

interface Props {
  token: string;
  models: string[];
  sockets: ModelSocket[];
  memories: PersonalMemory[];
  automations: AutomationRule[];
  automationRuns: AutomationRun[];
  mcpServers: McpServer[];
  goals: AgentGoal[];
  skillDrafts: SkillDraft[];
  onMemoriesChange: (items: PersonalMemory[]) => void;
  onAutomationsChange: (items: AutomationRule[], runs?: AutomationRun[]) => void;
  onMcpServersChange: (items: McpServer[]) => void;
  onGoalsChange: (items: AgentGoal[]) => void;
  onSkillDraftsChange: (drafts: SkillDraft[], skills?: Skill[]) => void;
}

type SubTab = 'routines' | 'goals' | 'memory' | 'mcp';

const CRON_PRESETS = [
  { label: 'Daily 08:00 UTC', value: '0 8 * * *' },
  { label: 'Weekdays 09:00', value: '0 9 * * 1-5' },
  { label: 'Every 4 hours', value: '0 */4 * * *' },
  { label: 'Every hour', value: '0 * * * *' },
  { label: 'Monday 09:00', value: '0 9 * * 1' },
];

export const AutomationsView: React.FC<Props> = ({
  token,
  models,
  sockets,
  memories,
  automations,
  automationRuns,
  mcpServers,
  goals,
  skillDrafts,
  onMemoriesChange,
  onAutomationsChange,
  onMcpServersChange,
  onGoalsChange,
  onSkillDraftsChange,
}) => {
  const [sub, setSub] = useState<SubTab>('routines');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // Routine / Automation form
  const [showNewAuto, setShowNewAuto] = useState(false);
  const [autoForm, setAutoForm] = useState({
    name: '',
    prompt: '',
    triggerType: 'schedule',
    cron: '0 8 * * *',
    socketId: 'researcher',
    model: 'Auto-Route',
    activeHoursStart: '7',
    activeHoursEnd: '22',
    allowNoReply: true,
    notifyWebhookUrl: '',
  });

  // Goal form + Self-learning form
  const [goalTitle, setGoalTitle] = useState('');
  const [goalObj, setGoalObj] = useState('');
  const [distillTopic, setDistillTopic] = useState('');
  const [distillNotes, setDistillNotes] = useState('');

  // Memory / Standing Order form
  const [memKind, setMemKind] = useState<'standing_order' | 'preference' | 'fact' | 'project'>('standing_order');
  const [memTitle, setMemTitle] = useState('');
  const [memContent, setMemContent] = useState('');
  const [memImportance, setMemImportance] = useState(4);

  // MCP Server form
  const [mcpName, setMcpName] = useState('');
  const [mcpUrl, setMcpUrl] = useState('');
  const [mcpHeader, setMcpHeader] = useState('Authorization');
  const [mcpToken, setMcpToken] = useState('');
  const [mcpApproval, setMcpApproval] = useState(true);

  const flash = (msg: string) => {
    setError('');
    setNotice(msg);
  };

  const fail = (err: unknown) => {
    setNotice('');
    setError((err as Error).message || 'Request failed.');
  };

  const copyText = (text: string, label: string) => {
    navigator.clipboard?.writeText(text).then(() => flash(`Copied ${label}.`)).catch(() => {});
  };

  // ----- Routines & Webhooks -----
  const createAutomation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!autoForm.name.trim() || !autoForm.prompt.trim()) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ automations: AutomationRule[] }>('/api/automations', token, {
        method: 'POST',
        body: JSON.stringify({
          name: autoForm.name.trim(),
          prompt: autoForm.prompt.trim(),
          triggerType: autoForm.triggerType,
          cron: autoForm.cron.trim() || '0 8 * * *',
          socketId: autoForm.socketId,
          model: autoForm.model,
          tools: ['web_search', 'http_fetch', 'memory_search', 'memory_save'],
          activeHoursStart: autoForm.activeHoursStart === '' ? null : Number(autoForm.activeHoursStart),
          activeHoursEnd: autoForm.activeHoursEnd === '' ? null : Number(autoForm.activeHoursEnd),
          allowNoReply: autoForm.allowNoReply,
          notifyWebhookUrl: autoForm.notifyWebhookUrl.trim(),
          enabled: true,
        }),
      });
      onAutomationsChange(res.automations);
      setAutoForm({
        name: '',
        prompt: '',
        triggerType: 'schedule',
        cron: '0 8 * * *',
        socketId: 'researcher',
        model: 'Auto-Route',
        activeHoursStart: '7',
        activeHoursEnd: '22',
        allowNoReply: true,
        notifyWebhookUrl: '',
      });
      setShowNewAuto(false);
      flash('Personal automation created with its own private webhook URL.');
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const runAutomationNow = async (auto: AutomationRule) => {
    setBusy(true);
    setError('');
    setNotice(`Running "${auto.name}" now...`);
    try {
      const res = await apiFetch<{
        run: AutomationRun;
        automations: AutomationRule[];
        runs: AutomationRun[];
      }>(`/api/automations/${auto.id}/run`, token, { method: 'POST' });
      onAutomationsChange(res.automations, res.runs);
      flash(`"${auto.name}" finished (${res.run.status}).`);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const toggleAutomation = async (auto: AutomationRule) => {
    setBusy(true);
    try {
      const res = await apiFetch<{ automations: AutomationRule[] }>(`/api/automations/${auto.id}`, token, {
        method: 'PUT',
        body: JSON.stringify({ ...auto, enabled: !auto.enabled }),
      });
      onAutomationsChange(res.automations);
      flash(`"${auto.name}" ${!auto.enabled ? 'enabled' : 'paused'}.`);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const deleteAutomation = async (autoId: string) => {
    setBusy(true);
    try {
      const res = await apiFetch<{ automations: AutomationRule[] }>(`/api/automations/${autoId}`, token, {
        method: 'DELETE',
      });
      onAutomationsChange(res.automations);
      flash('Automation deleted.');
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  // ----- Goals & Self-Learning -----
  const createGoal = async (runImmediately: boolean) => {
    if (!goalObj.trim()) return;
    setBusy(true);
    setError('');
    setNotice(runImmediately ? 'Planning and executing checkpointed goal...' : 'Decomposing goal into steps...');
    try {
      const res = await apiFetch<{ goals: AgentGoal[] }>('/api/goals', token, {
        method: 'POST',
        body: JSON.stringify({
          title: goalTitle.trim(),
          objective: goalObj.trim(),
          runImmediately,
          autoJev: true,
        }),
      });
      onGoalsChange(res.goals);
      setGoalTitle('');
      setGoalObj('');
      flash(runImmediately ? 'Goal planned, executed, and checkpointed.' : 'Goal plan created. Click Run / Resume anytime.');
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const executeGoal = async (goalId: string) => {
    setBusy(true);
    setError('');
    setNotice('Running remaining goal steps from checkpoint...');
    try {
      const res = await apiFetch<{ goals: AgentGoal[] }>(`/api/goals/${goalId}/execute`, token, {
        method: 'POST',
      });
      onGoalsChange(res.goals);
      flash('Goal execution updated and checkpointed.');
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const deleteGoal = async (goalId: string) => {
    setBusy(true);
    try {
      const res = await apiFetch<{ goals: AgentGoal[] }>(`/api/goals/${goalId}`, token, { method: 'DELETE' });
      onGoalsChange(res.goals);
      flash('Goal removed.');
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const distillSkill = async (topic: string, notes: string) => {
    if (!topic.trim() || !notes.trim()) return;
    setBusy(true);
    setNotice('Distilling reusable Skill draft...');
    try {
      const res = await apiFetch<{ skillDrafts: SkillDraft[] }>('/api/skill-drafts/distill', token, {
        method: 'POST',
        body: JSON.stringify({ topic: topic.trim(), notes: notes.trim() }),
      });
      onSkillDraftsChange(res.skillDrafts);
      setDistillTopic('');
      setDistillNotes('');
      flash('Learned Skill draft created — review and approve below.');
    } catch (err) {
      fail(err);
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
      flash('Skill draft promoted to your active Playbooks!');
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const deleteDraft = async (draftId: string) => {
    setBusy(true);
    try {
      const res = await apiFetch<{ skillDrafts: SkillDraft[] }>(`/api/skill-drafts/${draftId}`, token, {
        method: 'DELETE',
      });
      onSkillDraftsChange(res.skillDrafts);
      flash('Draft dismissed.');
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  // ----- Memory & Standing Orders -----
  const createMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memContent.trim()) return;
    setBusy(true);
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
      flash(
        memKind === 'standing_order'
          ? 'Standing Order saved — auto-injected into every agent turn.'
          : 'Personal memory saved and searchable by all agents.'
      );
    } catch (err) {
      fail(err);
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
    } catch (err) {
      fail(err);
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
      flash('Memory deleted.');
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  // ----- Remote MCP Connectors -----
  const createMcp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mcpName.trim() || !mcpUrl.trim()) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ mcpServers: McpServer[] }>('/api/mcp', token, {
        method: 'POST',
        body: JSON.stringify({
          name: mcpName.trim(),
          url: mcpUrl.trim(),
          authHeader: mcpHeader.trim() || 'Authorization',
          authToken: mcpToken.trim(),
          enabled: true,
          requireApproval: mcpApproval,
        }),
      });
      onMcpServersChange(res.mcpServers);
      setMcpName('');
      setMcpUrl('');
      setMcpToken('');
      flash('MCP connector saved. Click "Discover Tools" to load live external tools.');
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const discoverMcp = async (srv: McpServer) => {
    setBusy(true);
    setNotice(`Discovering live MCP tools from ${srv.name}...`);
    try {
      const res = await apiFetch<{ ok: boolean; message: string; mcpServers: McpServer[] }>(
        `/api/mcp/${srv.id}/discover`,
        token,
        { method: 'POST' }
      );
      onMcpServersChange(res.mcpServers);
      if (res.ok) flash(`${srv.name}: ${res.message}`);
      else setError(`${srv.name}: ${res.message}`);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const deleteMcp = async (id: string) => {
    setBusy(true);
    try {
      const res = await apiFetch<{ mcpServers: McpServer[] }>(`/api/mcp/${id}`, token, { method: 'DELETE' });
      onMcpServersChange(res.mcpServers);
      flash('MCP connector removed.');
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const standingCount = memories.filter((m) => m.kind === 'standing_order' && m.active).length;
  const totalMcpTools = mcpServers.reduce((acc, s) => acc + (s.enabled ? (s.tools || []).length : 0), 0);
  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Header & Sub-Navigation */}
      <div className="card-3d" style={{ padding: 20 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.18rem', fontWeight: 700, color: 'var(--ink-strong)' }}>
              Personal Automation Agent Engine
            </h2>
            <p style={{ margin: '4px 0 0', fontSize: '0.84rem', color: 'var(--ink-muted)' }}>
              Autonomous schedules &amp; webhooks, checkpointed multi-step goals, persistent personal memory, and live MCP connectors.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <span className="pill-chip">{automations.filter((a) => a.enabled).length} Routines</span>
            <span className="pill-chip">{standingCount} Standing Orders</span>
            <span className="pill-chip">{totalMcpTools} MCP Tools</span>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 16 }}>
          {(
            [
              { id: 'routines', label: 'Routines & Webhooks', icon: Clock },
              { id: 'goals', label: 'Goals & Learning', icon: Target },
              { id: 'memory', label: 'Memory & Standing Orders', icon: Brain },
              { id: 'mcp', label: 'MCP Connectors', icon: Server },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = sub === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={active ? 'btn-3d btn-3d-orange btn-3d-sm' : 'btn-3d btn-3d-ghost btn-3d-sm'}
                onClick={() => setSub(item.id)}
              >
                <Icon size={15} /> {item.label}
              </button>
            );
          })}
        </div>

        {notice && (
          <div style={{ marginTop: 12, fontSize: '0.84rem', color: 'var(--sage-deep)', fontWeight: 600 }}>
            {notice}
          </div>
        )}
        {error && (
          <div style={{ marginTop: 12, fontSize: '0.84rem', color: 'var(--danger)', fontWeight: 600 }}>
            {error}
          </div>
        )}
      </div>

      {/* 1. ROUTINES & WEBHOOKS */}
      {sub === 'routines' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--ink-strong)' }}>
              Scheduled Routines &amp; Webhook Automations ({automations.length})
            </div>
            <button
              type="button"
              className="btn-3d btn-3d-orange btn-3d-sm"
              onClick={() => setShowNewAuto((v) => !v)}
            >
              <Plus size={15} /> {showNewAuto ? 'Close Form' : 'New Automation'}
            </button>
          </div>

          {showNewAuto && (
            <form onSubmit={createAutomation} className="card-3d" style={{ padding: 20, display: 'grid', gap: 14 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
                <div>
                  <label style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--ink-muted)' }}>Automation Name</label>
                  <input
                    className="well-input"
                    placeholder="Daily Morning Executive Briefing"
                    value={autoForm.name}
                    onChange={(e) => setAutoForm({ ...autoForm, name: e.target.value })}
                    required
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--ink-muted)' }}>Trigger Mode</label>
                  <select
                    className="well-input"
                    value={autoForm.triggerType}
                    onChange={(e) => setAutoForm({ ...autoForm, triggerType: e.target.value })}
                  >
                    <option value="schedule">Cron Schedule</option>
                    <option value="webhook">Incoming Webhook (n8n / Telegram / Shortcuts)</option>
                    <option value="manual">On-Demand Routine</option>
                  </select>
                </div>
                <div>
                  <label style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--ink-muted)' }}>Socket</label>
                  <select
                    className="well-input"
                    value={autoForm.socketId}
                    onChange={(e) => setAutoForm({ ...autoForm, socketId: e.target.value })}
                  >
                    {sockets.filter((s) => s.id !== 'jev').map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--ink-muted)' }}>Model Override</label>
                  <select
                    className="well-input"
                    value={autoForm.model}
                    onChange={(e) => setAutoForm({ ...autoForm, model: e.target.value })}
                  >
                    {models.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </div>
              </div>

              {autoForm.triggerType === 'schedule' && (
                <div style={{ display: 'grid', gap: 8 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
                    <div>
                      <label style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--ink-muted)' }}>Cron (UTC)</label>
                      <input
                        className="well-input"
                        value={autoForm.cron}
                        onChange={(e) => setAutoForm({ ...autoForm, cron: e.target.value })}
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--ink-muted)' }}>Active Hours Start (UTC 0-23)</label>
                      <input
                        className="well-input"
                        type="number"
                        min={0}
                        max={23}
                        value={autoForm.activeHoursStart}
                        onChange={(e) => setAutoForm({ ...autoForm, activeHoursStart: e.target.value })}
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--ink-muted)' }}>Active Hours End (UTC 0-23)</label>
                      <input
                        className="well-input"
                        type="number"
                        min={0}
                        max={23}
                        value={autoForm.activeHoursEnd}
                        onChange={(e) => setAutoForm({ ...autoForm, activeHoursEnd: e.target.value })}
                      />
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {CRON_PRESETS.map((p) => (
                      <button
                        key={p.value}
                        type="button"
                        className="bm-quiet-btn"
                        style={{ fontSize: '0.74rem' }}
                        onClick={() => setAutoForm({ ...autoForm, cron: p.value })}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--ink-muted)' }}>
                  Autonomous Agent Instruction
                </label>
                <textarea
                  className="well-input"
                  rows={3}
                  placeholder="Check the latest AI model releases and my active projects in memory. If there is anything actionable today, produce a crisp 5-bullet briefing; otherwise reply NO_REPLY."
                  value={autoForm.prompt}
                  onChange={(e) => setAutoForm({ ...autoForm, prompt: e.target.value })}
                  required
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12, alignItems: 'center' }}>
                <div>
                  <label style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--ink-muted)' }}>
                    Outbound Alert Webhook (Optional: Discord / Slack / n8n / Telegram Bridge)
                  </label>
                  <input
                    className="well-input"
                    placeholder="https://discord.com/api/webhooks/..."
                    value={autoForm.notifyWebhookUrl}
                    onChange={(e) => setAutoForm({ ...autoForm, notifyWebhookUrl: e.target.value })}
                  />
                </div>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.84rem', color: 'var(--ink-strong)', marginTop: 18 }}>
                  <input
                    type="checkbox"
                    checked={autoForm.allowNoReply}
                    onChange={(e) => setAutoForm({ ...autoForm, allowNoReply: e.target.checked })}
                  />
                  Silent <code>NO_REPLY</code> suppression when nothing urgent needs attention
                </label>
              </div>

              <div>
                <button type="submit" className="btn-3d btn-3d-orange btn-3d-sm" disabled={busy}>
                  <Plus size={15} /> Save Automation
                </button>
              </div>
            </form>
          )}

          {automations.length === 0 ? (
            <div className="card-3d" style={{ padding: 24, textAlign: 'center', color: 'var(--ink-muted)' }}>
              No automations yet. Click <strong>New Automation</strong> to build a morning briefing, market/news watch, or incoming webhook agent.
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 12 }}>
              {automations.map((auto) => {
                const hookUrl = `${origin}/api/webhooks/${auto.id}`;
                return (
                  <div key={auto.id} className="card-3d" style={{ padding: 18, display: 'grid', gap: 10 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: '0.96rem', color: 'var(--ink-strong)' }}>{auto.name}</strong>
                          <span className="pill-chip">{auto.triggerType}</span>
                          {auto.triggerType === 'schedule' && <span className="pill-chip">{auto.cron}</span>}
                          <span className="pill-chip">{auto.model}</span>
                          <span className="pill-chip" style={{ color: auto.enabled ? 'var(--sage-deep)' : 'var(--ink-soft)' }}>
                            {auto.enabled ? 'Active' : 'Paused'}
                          </span>
                        </div>
                        <p style={{ margin: '6px 0 0', fontSize: '0.84rem', color: 'var(--ink-muted)', lineHeight: 1.45 }}>
                          {auto.prompt}
                        </p>
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button type="button" className="btn-3d btn-3d-orange btn-3d-sm" disabled={busy} onClick={() => runAutomationNow(auto)}>
                          <Play size={14} /> Run Now
                        </button>
                        <button type="button" className="btn-3d btn-3d-ghost btn-3d-sm" disabled={busy} onClick={() => toggleAutomation(auto)}>
                          {auto.enabled ? 'Pause' : 'Enable'}
                        </button>
                        <button type="button" className="btn-3d btn-3d-ghost btn-3d-sm" disabled={busy} onClick={() => deleteAutomation(auto.id)}>
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: 8,
                        alignItems: 'center',
                        fontSize: '0.77rem',
                        color: 'var(--ink-soft)',
                        borderTop: '1px solid var(--border-subtle)',
                        paddingTop: 10,
                      }}
                    >
                      <Webhook size={13} />
                      <span>Incoming Webhook:</span>
                      <code>POST {hookUrl}</code>
                      <button
                        type="button"
                        className="bm-quiet-btn"
                        style={{ fontSize: '0.72rem' }}
                        onClick={() =>
                          copyText(
                            `curl -X POST "${hookUrl}" -H "X-Webhook-Secret: ${auto.webhookSecret}" -H "Content-Type: application/json" -d '{"event":"ping"}'`,
                            'webhook curl command'
                          )
                        }
                      >
                        <Copy size={12} /> Copy Trigger Command
                      </button>
                      {auto.lastRunAt && (
                        <span style={{ marginLeft: 'auto' }}>
                          Last run: {auto.lastStatus} ({auto.lastRunAt.slice(0, 16).replace('T', ' ')})
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {automationRuns.length > 0 && (
            <div className="card-3d" style={{ padding: 18, display: 'grid', gap: 10 }}>
              <div style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--ink-strong)' }}>
                Recent Autonomous Run Logs ({automationRuns.length})
              </div>
              {automationRuns.slice(0, 10).map((run) => (
                <div
                  key={run.id}
                  style={{
                    padding: 12,
                    borderRadius: 12,
                    background: 'var(--surface-subtle)',
                    display: 'grid',
                    gap: 4,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, fontSize: '0.8rem' }}>
                    <strong>{run.automationName}</strong>
                    <span style={{ color: 'var(--ink-muted)' }}>
                      {run.status} · {run.triggerSource} · {run.model || '—'} · {run.createdAt.slice(0, 16).replace('T', ' ')}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.82rem', color: 'var(--ink-muted)', whiteSpace: 'pre-wrap' }}>
                    {run.output.slice(0, 600)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 2. GOALS & SELF-LEARNING */}
      {sub === 'goals' && (
        <div style={{ display: 'grid', gap: 16 }}>
          <div className="card-3d" style={{ padding: 20, display: 'grid', gap: 12 }}>
            <div style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--ink-strong)' }}>
              Launch Checkpointed Multi-Step Goal
            </div>
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
              Unlike single-turn chat, a Goal decomposes your objective into tracked specialist steps, executes with self-healing retries, saves a Firestore checkpoint after every step, and can be resumed anytime.
            </p>
            <input
              className="well-input"
              placeholder="Short Goal Title (optional)"
              value={goalTitle}
              onChange={(e) => setGoalTitle(e.target.value)}
            />
            <textarea
              className="well-input"
              rows={3}
              placeholder="Describe the end-to-end outcome you want achieved..."
              value={goalObj}
              onChange={(e) => setGoalObj(e.target.value)}
            />
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="btn-3d btn-3d-orange btn-3d-sm" disabled={busy || !goalObj.trim()} onClick={() => createGoal(true)}>
                <Play size={14} /> Plan &amp; Execute Goal
              </button>
              <button type="button" className="btn-3d btn-3d-ghost btn-3d-sm" disabled={busy || !goalObj.trim()} onClick={() => createGoal(false)}>
                Plan Steps Only
              </button>
            </div>
          </div>

          {goals.map((g) => {
            const doneCount = (g.steps || []).filter((s) => s.status === 'done').length;
            return (
              <div key={g.id} className="card-3d" style={{ padding: 18, display: 'grid', gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 8 }}>
                  <div>
                    <strong style={{ fontSize: '0.96rem', color: 'var(--ink-strong)' }}>{g.title}</strong>
                    <div style={{ fontSize: '0.78rem', color: 'var(--ink-muted)', marginTop: 2 }}>
                      Status: <strong>{g.status}</strong> · {doneCount}/{(g.steps || []).length} steps complete
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {g.status !== 'completed' && (
                      <button type="button" className="btn-3d btn-3d-orange btn-3d-sm" disabled={busy} onClick={() => executeGoal(g.id)}>
                        <Play size={14} /> {doneCount > 0 ? 'Resume from Checkpoint' : 'Run Goal'}
                      </button>
                    )}
                    {g.finalOutput && (
                      <button
                        type="button"
                        className="btn-3d btn-3d-ghost btn-3d-sm"
                        disabled={busy}
                        onClick={() => distillSkill(g.title, g.finalOutput || g.objective)}
                      >
                        <Sparkles size={14} /> Distill Skill
                      </button>
                    )}
                    <button type="button" className="btn-3d btn-3d-ghost btn-3d-sm" disabled={busy} onClick={() => deleteGoal(g.id)}>
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                <div style={{ display: 'grid', gap: 8 }}>
                  {(g.steps || []).map((st) => (
                    <div
                      key={st.index}
                      style={{
                        padding: '10px 12px',
                        borderRadius: 12,
                        background: 'var(--surface-subtle)',
                        display: 'grid',
                        gap: 4,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', gap: 8 }}>
                        <strong>
                          {st.index}. {st.title} <span style={{ color: 'var(--ink-soft)', fontWeight: 500 }}>({st.socketId})</span>
                        </strong>
                        <span style={{ fontWeight: 700, color: st.status === 'done' ? 'var(--sage-deep)' : st.status === 'failed' ? 'var(--danger)' : 'var(--amber)' }}>
                          {st.status}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.79rem', color: 'var(--ink-muted)' }}>{st.instruction}</div>
                      {st.error && <div style={{ fontSize: '0.78rem', color: 'var(--danger)' }}>Error: {st.error}</div>}
                    </div>
                  ))}
                </div>

                {g.finalOutput && (
                  <details>
                    <summary style={{ cursor: 'pointer', fontSize: '0.84rem', fontWeight: 600, color: 'var(--ink-strong)' }}>
                      View Final Consolidated Output
                    </summary>
                    <div style={{ marginTop: 8, whiteSpace: 'pre-wrap', fontSize: '0.83rem', color: 'var(--ink-muted)' }}>
                      {g.finalOutput}
                    </div>
                  </details>
                )}
              </div>
            );
          })}

          {/* Self-Learning Skill Drafts Workshop */}
          <div className="card-3d" style={{ padding: 20, display: 'grid', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Sparkles size={16} color="var(--amber)" />
              <strong style={{ fontSize: '0.95rem', color: 'var(--ink-strong)' }}>
                Self-Learning Skill Workshop ({skillDrafts.length} pending draft{skillDrafts.length === 1 ? '' : 's'})
              </strong>
            </div>
            <div style={{ display: 'grid', gap: 8 }}>
              <input
                className="well-input"
                placeholder="Topic or mistake to learn from (e.g., Weekly Invoice Audit)"
                value={distillTopic}
                onChange={(e) => setDistillTopic(e.target.value)}
              />
              <textarea
                className="well-input"
                rows={2}
                placeholder="Paste your correction, workflow notes, or Jev feedback..."
                value={distillNotes}
                onChange={(e) => setDistillNotes(e.target.value)}
              />
              <div>
                <button
                  type="button"
                  className="btn-3d btn-3d-ghost btn-3d-sm"
                  disabled={busy || !distillTopic.trim() || !distillNotes.trim()}
                  onClick={() => distillSkill(distillTopic, distillNotes)}
                >
                  <Sparkles size={14} /> Generate Learned Skill Draft
                </button>
              </div>
            </div>

            {skillDrafts.map((d) => (
              <div
                key={d.id}
                style={{
                  padding: 14,
                  borderRadius: 12,
                  background: 'var(--surface-subtle)',
                  display: 'grid',
                  gap: 6,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <strong>{d.name}</strong>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button type="button" className="btn-3d btn-3d-orange btn-3d-sm" disabled={busy} onClick={() => approveDraft(d.id)}>
                      <Check size={14} /> Approve → Playbooks
                    </button>
                    <button type="button" className="btn-3d btn-3d-ghost btn-3d-sm" disabled={busy} onClick={() => deleteDraft(d.id)}>
                      Dismiss
                    </button>
                  </div>
                </div>
                <div style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>{d.description}</div>
                <div style={{ fontSize: '0.79rem', color: 'var(--ink-soft)', whiteSpace: 'pre-wrap' }}>{d.prompt}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 3. PERSONAL MEMORY & STANDING ORDERS */}
      {sub === 'memory' && (
        <div style={{ display: 'grid', gap: 16 }}>
          <form onSubmit={createMemory} className="card-3d" style={{ padding: 20, display: 'grid', gap: 12 }}>
            <div style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--ink-strong)' }}>
              Add Standing Order or Personal Memory
            </div>
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
              <strong>Standing Orders</strong> are automatically injected into every chat, voice reply, goal, and scheduled routine. <strong>Facts, Preferences &amp; Projects</strong> are dynamically recalled and updated by agents via <code>memory_search</code> and <code>memory_save</code>.
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
              <select
                className="well-input"
                value={memKind}
                onChange={(e) => setMemKind(e.target.value as 'standing_order' | 'preference' | 'fact' | 'project')}
              >
                <option value="standing_order">Standing Order (Always Injected)</option>
                <option value="preference">Personal Preference</option>
                <option value="project">Active Project Context</option>
                <option value="fact">Personal Fact / Contact</option>
              </select>
              <input
                className="well-input"
                placeholder="Short Title (e.g., Communication Style)"
                value={memTitle}
                onChange={(e) => setMemTitle(e.target.value)}
              />
              <select
                className="well-input"
                value={memImportance}
                onChange={(e) => setMemImportance(Number(e.target.value))}
              >
                <option value={5}>Priority 5 (Critical)</option>
                <option value={4}>Priority 4 (High)</option>
                <option value={3}>Priority 3 (Standard)</option>
                <option value={2}>Priority 2 (Low)</option>
              </select>
            </div>
            <textarea
              className="well-input"
              rows={2}
              placeholder="e.g., Always be concise, use UK timezone/currency where relevant, and prefer ultra-low-cost models unless I ask for deep research."
              value={memContent}
              onChange={(e) => setMemContent(e.target.value)}
              required
            />
            <div>
              <button type="submit" className="btn-3d btn-3d-orange btn-3d-sm" disabled={busy}>
                <Plus size={14} /> Save to Personal Memory
              </button>
            </div>
          </form>

          <div style={{ display: 'grid', gap: 10 }}>
            {memories.length === 0 ? (
              <div className="card-3d" style={{ padding: 24, textAlign: 'center', color: 'var(--ink-muted)' }}>
                No personal memories or Standing Orders yet. Add one above or tell your agent in chat to remember something!
              </div>
            ) : (
              memories.map((m) => (
                <div key={m.id} className="card-3d" style={{ padding: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
                  <div style={{ flex: 1, minWidth: 220 }}>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <strong style={{ color: 'var(--ink-strong)' }}>{m.title}</strong>
                      <span className="pill-chip">{m.kind.replace('_', ' ')}</span>
                      <span className="pill-chip">P{m.importance}</span>
                      {m.source === 'agent' && <span className="pill-chip">Learned by Agent</span>}
                    </div>
                    <p style={{ margin: '6px 0 0', fontSize: '0.84rem', color: 'var(--ink-muted)' }}>{m.content}</p>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button type="button" className="btn-3d btn-3d-ghost btn-3d-sm" disabled={busy} onClick={() => toggleMemory(m)}>
                      {m.active ? 'Disable' : 'Enable'}
                    </button>
                    <button type="button" className="btn-3d btn-3d-ghost btn-3d-sm" disabled={busy} onClick={() => deleteMemory(m.id)}>
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 4. REMOTE MCP CONNECTORS */}
      {sub === 'mcp' && (
        <div style={{ display: 'grid', gap: 16 }}>
          <form onSubmit={createMcp} className="card-3d" style={{ padding: 20, display: 'grid', gap: 12 }}>
            <div style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--ink-strong)' }}>
              Connect External MCP Server ("USB-C for Agents")
            </div>
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
              Plug in any Streamable HTTP / JSON-RPC MCP Server (n8n workflows, Zapier MCP, GitHub, Google Calendar, Notion, or your own custom automation server). Auth tokens are Fernet-encrypted at rest and never exposed to LLMs.
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
              <input
                className="well-input"
                placeholder="Server Name (e.g., My n8n Workflows)"
                value={mcpName}
                onChange={(e) => setMcpName(e.target.value)}
                required
              />
              <input
                className="well-input"
                placeholder="https://your-mcp-server.example.com/mcp"
                value={mcpUrl}
                onChange={(e) => setMcpUrl(e.target.value)}
                required
              />
              <input
                className="well-input"
                placeholder="Auth Header (default: Authorization)"
                value={mcpHeader}
                onChange={(e) => setMcpHeader(e.target.value)}
              />
              <input
                className="well-input"
                type="password"
                placeholder="Bearer Token / API Key (encrypted)"
                value={mcpToken}
                onChange={(e) => setMcpToken(e.target.value)}
              />
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.84rem', color: 'var(--ink-strong)' }}>
              <input type="checkbox" checked={mcpApproval} onChange={(e) => setMcpApproval(e.target.checked)} />
              Require human approval before agents call tools on this MCP server
            </label>
            <div>
              <button type="submit" className="btn-3d btn-3d-orange btn-3d-sm" disabled={busy}>
                <Plus size={14} /> Add MCP Connector
              </button>
            </div>
          </form>

          {mcpServers.length === 0 ? (
            <div className="card-3d" style={{ padding: 24, textAlign: 'center', color: 'var(--ink-muted)' }}>
              No MCP connectors yet. Add an n8n, Zapier MCP, or custom MCP endpoint above to give your agents real-world external actions.
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 12 }}>
              {mcpServers.map((srv) => (
                <div key={srv.id} className="card-3d" style={{ padding: 18, display: 'grid', gap: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
                    <div>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        <strong style={{ color: 'var(--ink-strong)' }}>{srv.name}</strong>
                        <span className="pill-chip">{(srv.tools || []).length} tools</span>
                        {srv.hasAuth && <span className="pill-chip">Auth Encrypted</span>}
                        {srv.requireApproval && <span className="pill-chip">HITL Approval</span>}
                      </div>
                      <div style={{ fontSize: '0.8rem', color: 'var(--ink-muted)', marginTop: 4 }}>{srv.url}</div>
                      <div style={{ fontSize: '0.76rem', color: 'var(--ink-soft)', marginTop: 2 }}>
                        Last check: {srv.lastStatus}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button type="button" className="btn-3d btn-3d-orange btn-3d-sm" disabled={busy} onClick={() => discoverMcp(srv)}>
                        <RefreshCw size={14} /> Discover Tools
                      </button>
                      <button type="button" className="btn-3d btn-3d-ghost btn-3d-sm" disabled={busy} onClick={() => deleteMcp(srv.id)}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                  {(srv.tools || []).length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {srv.tools.map((t) => (
                        <span key={t.name} className="pill-chip" title={t.description}>
                          mcp:{srv.slug}:{t.name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
