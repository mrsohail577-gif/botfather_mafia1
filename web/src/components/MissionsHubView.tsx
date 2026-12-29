import React, { useState } from 'react';
import {
  Clock,
  Copy,
  FileCode2,
  Play,
  Plus,
  RefreshCw,
  Server,
  Sparkles,
  Trash2,
  Upload,
  Webhook,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type {
  AgentGoal,
  AutomationRule,
  AutomationRun,
  BudgetSummary,
  LiveAgentSnapshot,
  McpServer,
  ModelSocket,
  SkillDraft,
} from '../types';

interface Props {
  token: string;
  models: string[];
  sockets: ModelSocket[];
  goals: AgentGoal[];
  automations: AutomationRule[];
  automationRuns: AutomationRun[];
  mcpServers: McpServer[];
  onGoalsChange: (items: AgentGoal[], budget?: BudgetSummary) => void;
  onAutomationsChange: (items: AutomationRule[], runs?: AutomationRun[]) => void;
  onMcpServersChange: (items: McpServer[]) => void;
  onSkillDraftsAdded: (drafts: SkillDraft[]) => void;
  onLiveAgentsUpdate?: (snap: LiveAgentSnapshot) => void;
}

type MissionSection = 'blueprints' | 'routines' | 'connectors';

const CRON_PRESETS = [
  { label: 'Daily 08:00 UTC', value: '0 8 * * *' },
  { label: 'Weekdays 09:00', value: '0 9 * * 1-5' },
  { label: 'Every 4 hours', value: '0 */4 * * *' },
  { label: 'Weekly Mon', value: '0 9 * * 1' },
];

/**
 * Area 2: Unified Missions Hub (Manus Blueprint Factory + n8n Visual Routines + Remote MCP Connectors).
 * Single-elevation hairline design with progressive disclosure so screens stay calm and scannable.
 */
export const MissionsHubView: React.FC<Props> = ({
  token,
  models,
  sockets,
  goals,
  automations,
  automationRuns,
  mcpServers,
  onGoalsChange,
  onAutomationsChange,
  onMcpServersChange,
  onSkillDraftsAdded,
  onLiveAgentsUpdate,
}) => {
  const [sec, setSec] = useState<MissionSection>('blueprints');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // Collapsed-by-default Project Factory form
  const [showFactory, setShowFactory] = useState(false);
  const [projectName, setProjectName] = useState('');
  const [idea, setIdea] = useState('');
  const [factoryMode, setFactoryMode] = useState<'auto_api' | 'claude_app_handoff' | 'import_blueprint'>('auto_api');
  const [enhancerModel, setEnhancerModel] = useState('Auto-Enhancer');
  const [importedBlueprint, setImportedBlueprint] = useState('');
  const [startBuildNow, setStartBuildNow] = useState(true);

  // Inline Claude Handoff Paste state per waiting goal
  const [handoffPaste, setHandoffPaste] = useState<Record<string, string>>({});

  // Collapsed-by-default Routine form
  const [showNewRoutine, setShowNewRoutine] = useState(false);
  const [routineForm, setRoutineForm] = useState({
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

  // Collapsed-by-default MCP form
  const [showNewMcp, setShowNewMcp] = useState(false);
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

  // ----- Hybrid Project Blueprint Factory -----
  const launchFactory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!idea.trim() && factoryMode !== 'import_blueprint') return;
    if (factoryMode === 'import_blueprint' && !importedBlueprint.trim()) return;
    setBusy(true);
    setError('');
    setNotice(
      factoryMode === 'auto_api'
        ? 'Running Draft (DeepSeek V4.1) → 1-Call Enhance → Cloud Save → Autonomous Build...'
        : factoryMode === 'claude_app_handoff'
          ? 'Drafting initial blueprint & preparing Claude App handoff prompt...'
          : 'Saving your Claude blueprint & starting DeepSeek V4.1 autonomous build...'
    );
    try {
      const res = await apiFetch<{ goal: AgentGoal; goals: AgentGoal[]; budget?: BudgetSummary; liveAgents?: LiveAgentSnapshot }>(
        '/api/blueprints/factory',
        token,
        {
          method: 'POST',
          body: JSON.stringify({
            projectName: projectName.trim(),
            idea: idea.trim() || projectName.trim() || 'Implement imported blueprint',
            mode: factoryMode,
            importedBlueprint: importedBlueprint.trim(),
            enhancerModel,
            startBuildImmediately: startBuildNow,
            autoJev: true,
          }),
        }
      );
      onGoalsChange(res.goals, res.budget);
      if (res.liveAgents && onLiveAgentsUpdate) onLiveAgentsUpdate(res.liveAgents);
      setProjectName('');
      setIdea('');
      setImportedBlueprint('');
      setShowFactory(false);
      flash(
        factoryMode === 'claude_app_handoff'
          ? 'Draft Blueprint ready! Copy the prompt into your Claude app, then paste Claude’s enhanced Blueprint below.'
          : `Blueprint mission "${res.goal.title}" updated (${res.goal.status}).`
      );
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const submitClaudeEnhanced = async (goalId: string) => {
    const bp = (handoffPaste[goalId] || '').trim();
    if (!bp) return;
    setBusy(true);
    setError('');
    setNotice('Saving enhanced Blueprint to cloud workspace & launching DeepSeek V4.1 worker...');
    try {
      const res = await apiFetch<{ goal: AgentGoal; goals: AgentGoal[]; budget?: BudgetSummary; liveAgents?: LiveAgentSnapshot }>(
        `/api/blueprints/${goalId}/import-enhanced`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({
            enhancedBlueprint: bp,
            startBuildImmediately: true,
            autoJev: true,
          }),
        }
      );
      onGoalsChange(res.goals, res.budget);
      if (res.liveAgents && onLiveAgentsUpdate) onLiveAgentsUpdate(res.liveAgents);
      setHandoffPaste((prev) => ({ ...prev, [goalId]: '' }));
      flash(`Enhanced Blueprint imported & built (${res.goal.status}).`);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const runOrResumeBuild = async (goalId: string) => {
    setBusy(true);
    setError('');
    setNotice('Resuming DeepSeek V4.1 autonomous coding worker from last checkpoint...');
    try {
      const res = await apiFetch<{ goal: AgentGoal; goals: AgentGoal[]; budget?: BudgetSummary; liveAgents?: LiveAgentSnapshot }>(
        `/api/blueprints/${goalId}/build`,
        token,
        { method: 'POST' }
      );
      onGoalsChange(res.goals, res.budget);
      if (res.liveAgents && onLiveAgentsUpdate) onLiveAgentsUpdate(res.liveAgents);
      flash(`Mission "${res.goal.title}" updated (${res.goal.status}).`);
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
      flash('Mission removed.');
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const distillFromGoal = async (goal: AgentGoal) => {
    setBusy(true);
    setNotice('Distilling reusable playbook draft into Brain → Playbooks...');
    try {
      const res = await apiFetch<{ skillDrafts: SkillDraft[] }>('/api/skill-drafts/distill', token, {
        method: 'POST',
        body: JSON.stringify({
          topic: goal.title,
          notes: (goal.finalOutput || goal.enhancedBlueprint || goal.objective).slice(0, 6000),
        }),
      });
      onSkillDraftsAdded(res.skillDrafts);
      flash('Skill draft created — review and promote in Brain → Playbooks.');
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  // ----- Routines & Webhooks (n8n-style Visual Flow Cards) -----
  const createRoutine = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!routineForm.name.trim() || !routineForm.prompt.trim()) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ automations: AutomationRule[]; liveAgents?: LiveAgentSnapshot }>('/api/automations', token, {
        method: 'POST',
        body: JSON.stringify({
          name: routineForm.name.trim(),
          prompt: routineForm.prompt.trim(),
          triggerType: routineForm.triggerType,
          cron: routineForm.cron.trim() || '0 8 * * *',
          socketId: routineForm.socketId,
          model: routineForm.model,
          tools: ['web_search', 'http_fetch', 'memory_search', 'memory_save'],
          activeHoursStart: routineForm.activeHoursStart === '' ? null : Number(routineForm.activeHoursStart),
          activeHoursEnd: routineForm.activeHoursEnd === '' ? null : Number(routineForm.activeHoursEnd),
          allowNoReply: routineForm.allowNoReply,
          notifyWebhookUrl: routineForm.notifyWebhookUrl.trim(),
          enabled: true,
        }),
      });
      onAutomationsChange(res.automations);
      if (res.liveAgents && onLiveAgentsUpdate) onLiveAgentsUpdate(res.liveAgents);
      setShowNewRoutine(false);
      setRoutineForm({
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
      flash('Routine created with its own private incoming webhook.');
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const runRoutineNow = async (auto: AutomationRule) => {
    setBusy(true);
    setNotice(`Running "${auto.name}"...`);
    try {
      const res = await apiFetch<{
        run: AutomationRun;
        automations: AutomationRule[];
        runs: AutomationRun[];
        liveAgents?: LiveAgentSnapshot;
      }>(`/api/automations/${auto.id}/run`, token, { method: 'POST' });
      onAutomationsChange(res.automations, res.runs);
      if (res.liveAgents && onLiveAgentsUpdate) onLiveAgentsUpdate(res.liveAgents);
      flash(`"${auto.name}" finished (${res.run.status}).`);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const toggleRoutine = async (auto: AutomationRule) => {
    setBusy(true);
    try {
      const res = await apiFetch<{ automations: AutomationRule[]; liveAgents?: LiveAgentSnapshot }>(`/api/automations/${auto.id}`, token, {
        method: 'PUT',
        body: JSON.stringify({ ...auto, enabled: !auto.enabled }),
      });
      onAutomationsChange(res.automations);
      if (res.liveAgents && onLiveAgentsUpdate) onLiveAgentsUpdate(res.liveAgents);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const deleteRoutine = async (id: string) => {
    setBusy(true);
    try {
      const res = await apiFetch<{ automations: AutomationRule[]; liveAgents?: LiveAgentSnapshot }>(`/api/automations/${id}`, token, {
        method: 'DELETE',
      });
      onAutomationsChange(res.automations);
      if (res.liveAgents && onLiveAgentsUpdate) onLiveAgentsUpdate(res.liveAgents);
      flash('Routine deleted.');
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
      const res = await apiFetch<{ mcpServers: McpServer[]; liveAgents?: LiveAgentSnapshot }>('/api/mcp', token, {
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
      if (res.liveAgents && onLiveAgentsUpdate) onLiveAgentsUpdate(res.liveAgents);
      setMcpName('');
      setMcpUrl('');
      setMcpToken('');
      setShowNewMcp(false);
      flash('MCP connector saved. Click Discover Tools to sync live external tools.');
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const discoverMcp = async (srv: McpServer) => {
    setBusy(true);
    setNotice(`Discovering live tools on ${srv.name}...`);
    try {
      const res = await apiFetch<{ ok: boolean; message: string; mcpServers: McpServer[]; liveAgents?: LiveAgentSnapshot }>(
        `/api/mcp/${srv.id}/discover`,
        token,
        { method: 'POST' }
      );
      onMcpServersChange(res.mcpServers);
      if (res.liveAgents && onLiveAgentsUpdate) onLiveAgentsUpdate(res.liveAgents);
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
      const res = await apiFetch<{ mcpServers: McpServer[]; liveAgents?: LiveAgentSnapshot }>(`/api/mcp/${id}`, token, { method: 'DELETE' });
      onMcpServersChange(res.mcpServers);
      if (res.liveAgents && onLiveAgentsUpdate) onLiveAgentsUpdate(res.liveAgents);
      flash('Connector removed.');
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const latestGoal = goals[0] || null;
  const stage2Done = Boolean(latestGoal?.enhancedBlueprint);
  const stage4Done = latestGoal?.status === 'completed';

  return (
    <div style={{ display: 'grid', gap: 22 }}>
      {/* Header + Clean 3-Segment Switcher */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 14 }}>
        <div>
          <h1 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: '1.5rem', letterSpacing: '-0.025em', color: 'var(--ink-strong)' }}>
            Missions &amp; Automations
          </h1>
          <p style={{ margin: '4px 0 0', fontSize: '0.88rem', color: 'var(--ink-muted)' }}>
            Self-enhancing project blueprints, n8n-style routines &amp; webhooks, and live external MCP tools.
          </p>
        </div>

        <div className="cc-seg-bar" role="tablist" aria-label="Mission sections">
          {(
            [
              { id: 'blueprints', label: `Blueprints (${goals.length})`, icon: FileCode2 },
              { id: 'routines', label: `Routines (${automations.length})`, icon: Clock },
              { id: 'connectors', label: `Connectors (${mcpServers.length})`, icon: Server },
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

      {/* 1. HYBRID SELF-ENHANCING BLUEPRINT PROJECT FACTORY */}
      {sec === 'blueprints' && (
        <div style={{ display: 'grid', gap: 18 }}>
          {/* Signature Move: Connected 4-Stage Autonomous Factory Pipeline */}
          <div className="cc-panel" style={{ display: 'grid', gap: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <strong style={{ fontSize: '0.98rem', color: 'var(--ink-strong)' }}>Hybrid Blueprint Project Factory</strong>
                <div style={{ fontSize: '0.82rem', color: 'var(--ink-muted)', marginTop: 2 }}>
                  Draft cheaply with DeepSeek V4.1 Flash, enhance once with Claude (API or your Claude app), save to cloud, and build autonomously.
                </div>
              </div>
              <button type="button" className="cc-btn cc-btn-primary" onClick={() => setShowFactory((v) => !v)}>
                <Plus size={14} /> {showFactory ? 'Close' : 'New Project'}
              </button>
            </div>

            <div className="cc-pipeline" aria-label="Autonomous 4-stage project factory pipeline">
              <div className={`cc-pipe-node ${latestGoal ? 'done' : 'active'}`}>
                <span className="cc-pipe-step">STAGE 1 · DRAFT</span>
                <span className="cc-pipe-title">DeepSeek V4.1 Flash</span>
                <span className="cc-pipe-sub">Writes structured BLUEPRINT.md for ~$0.01</span>
              </div>
              <div className={`cc-pipe-node ${stage2Done ? 'done' : latestGoal?.status === 'awaiting_blueprint' ? 'active' : ''}`}>
                <span className="cc-pipe-step">STAGE 2 · ENHANCE</span>
                <span className="cc-pipe-title">Claude API or App</span>
                <span className="cc-pipe-sub">1 cached call (~$0.05) or $0 app handoff</span>
              </div>
              <div className={`cc-pipe-node ${stage2Done ? 'done' : ''}`}>
                <span className="cc-pipe-step">STAGE 3 · CLOUD SAVE</span>
                <span className="cc-pipe-title">Workspace + Checkpoints</span>
                <span className="cc-pipe-sub">Persists BLUEPRINT_ENHANCED.md &amp; steps</span>
              </div>
              <div className={`cc-pipe-node ${stage4Done ? 'done' : latestGoal?.status === 'running' ? 'active' : ''}`}>
                <span className="cc-pipe-step">STAGE 4 · BUILD</span>
                <span className="cc-pipe-title">DeepSeek V4.1 + Jev</span>
                <span className="cc-pipe-sub">Writes files, runs tests &amp; audits quality</span>
              </div>
            </div>

            {/* Collapsed Creation Flow (Progressive Disclosure) */}
            {showFactory && (
              <form onSubmit={launchFactory} style={{ display: 'grid', gap: 12, paddingTop: 14, borderTop: '1px solid var(--hairline)' }}>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {(
                    [
                      { id: 'auto_api', label: 'Auto 1-Call Enhance (~$0.05)' },
                      { id: 'claude_app_handoff', label: 'Draft → Copy to Claude App ($0 API)' },
                      { id: 'import_blueprint', label: 'Paste Blueprint from Claude App' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className={`cc-btn ${factoryMode === m.id ? 'cc-btn-accent' : ''}`}
                      onClick={() => setFactoryMode(m.id)}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
                  <input
                    className="well-input"
                    placeholder="Project Name (e.g., Invoice Tracker CLI)"
                    value={projectName}
                    onChange={(e) => setProjectName(e.target.value)}
                  />
                  {factoryMode === 'auto_api' && (
                    <select className="well-input" value={enhancerModel} onChange={(e) => setEnhancerModel(e.target.value)}>
                      <option value="Auto-Enhancer">Enhancer: Auto (Claude Sonnet 5.6 → Gemini 4 Neon)</option>
                      {models.filter((m) => m !== 'Auto-Route').map((m) => (
                        <option key={m} value={m}>Enhancer: {m}</option>
                      ))}
                    </select>
                  )}
                </div>

                <textarea
                  className="well-input"
                  rows={3}
                  placeholder="Describe what you want built, key constraints, and target outcome..."
                  value={idea}
                  onChange={(e) => setIdea(e.target.value)}
                  required={factoryMode !== 'import_blueprint'}
                />

                {factoryMode === 'import_blueprint' && (
                  <textarea
                    className="well-input"
                    rows={5}
                    placeholder="Paste the enhanced BLUEPRINT.md generated by your Claude subscription app..."
                    value={importedBlueprint}
                    onChange={(e) => setImportedBlueprint(e.target.value)}
                    required
                  />
                )}

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                  {factoryMode !== 'claude_app_handoff' ? (
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '0.83rem' }}>
                      <input type="checkbox" checked={startBuildNow} onChange={(e) => setStartBuildNow(e.target.checked)} />
                      Immediately start DeepSeek V4.1 coding worker after blueprint is ready
                    </label>
                  ) : (
                    <span style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
                      Will pause after Stage 1 so you can paste into Claude app at $0 API cost.
                    </span>
                  )}

                  <button type="submit" className="cc-btn cc-btn-primary" disabled={busy}>
                    <Play size={14} />{' '}
                    {factoryMode === 'claude_app_handoff'
                      ? 'Draft & Prepare Claude Prompt'
                      : startBuildNow
                        ? 'Launch Autonomous Factory'
                        : 'Generate Blueprint Only'}
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Active & Completed Blueprint Missions */}
          {goals.length === 0 ? (
            <div className="cc-panel" style={{ textAlign: 'center', color: 'var(--ink-muted)', padding: 32 }}>
              No active blueprint missions yet. Click <strong>New Project</strong> above to start a hands-free build or drop a Claude Blueprint.
            </div>
          ) : (
            goals.map((g) => {
              const doneCount = (g.steps || []).filter((s) => s.status === 'done').length;
              return (
                <div key={g.id} className="cc-panel" style={{ display: 'grid', gap: 14 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
                    <div style={{ display: 'grid', gap: 4 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: '1rem', color: 'var(--ink-strong)' }}>{g.title}</strong>
                        <span className="cc-flow-chip" style={{ padding: '2px 8px', fontSize: '0.72rem' }}>
                          {g.status.replace('_', ' ')}
                        </span>
                        {typeof g.estimatedCostUsd === 'number' && g.estimatedCostUsd > 0 && (
                          <span className="cc-flow-chip" style={{ padding: '2px 8px', fontSize: '0.72rem', fontVariantNumeric: 'tabular-nums' }}>
                            ${g.estimatedCostUsd.toFixed(4)}
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
                        {doneCount}/{(g.steps || []).length} milestones
                        {g.enhancerModel ? ` · Enhancer: ${g.enhancerModel}` : ''}
                        {g.blueprintPath ? ` · Saved: ${g.blueprintPath}` : ''}
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {g.claudeHandoffPrompt && (
                        <button
                          type="button"
                          className="cc-btn"
                          onClick={() => copyText(g.claudeHandoffPrompt || '', 'Claude App prompt')}
                        >
                          <Copy size={13} /> Copy for Claude App
                        </button>
                      )}
                      {g.status !== 'completed' && g.status !== 'awaiting_blueprint' && (
                        <button type="button" className="cc-btn cc-btn-primary" disabled={busy} onClick={() => void runOrResumeBuild(g.id)}>
                          <Play size={13} /> {doneCount > 0 ? 'Resume Build' : 'Start Build'}
                        </button>
                      )}
                      {g.finalOutput && (
                        <button type="button" className="cc-btn" disabled={busy} onClick={() => void distillFromGoal(g)}>
                          <Sparkles size={13} /> Distill Skill
                        </button>
                      )}
                      <button type="button" className="cc-btn" style={{ padding: '0 10px' }} disabled={busy} onClick={() => void deleteGoal(g.id)}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>

                  {/* Inline Claude App Handoff Drop Zone when waiting for owner's enhanced blueprint */}
                  {g.status === 'awaiting_blueprint' && (
                    <div style={{ display: 'grid', gap: 10, paddingTop: 10, borderTop: '1px solid var(--hairline)' }}>
                      <div style={{ fontSize: '0.82rem', color: 'var(--amber)', fontWeight: 600 }}>
                        Waiting for Claude App Handoff: Tap “Copy for Claude App”, paste in Claude, then drop Claude’s enhanced Blueprint here to auto-start DeepSeek V4.1.
                      </div>
                      <textarea
                        className="well-input"
                        rows={4}
                        placeholder="Paste Claude's Enhanced Blueprint here..."
                        value={handoffPaste[g.id] || ''}
                        onChange={(e) => setHandoffPaste((prev) => ({ ...prev, [g.id]: e.target.value }))}
                      />
                      <div>
                        <button
                          type="button"
                          className="cc-btn cc-btn-accent"
                          disabled={busy || !(handoffPaste[g.id] || '').trim()}
                          onClick={() => void submitClaudeEnhanced(g.id)}
                        >
                          <Upload size={14} /> Save Enhanced Blueprint &amp; Start DeepSeek V4.1 Build
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Manus-Style Connected Vertical Step Timeline */}
                  <div className="cc-timeline">
                    {(g.steps || []).map((st) => (
                      <div key={st.index} className="cc-tl-item">
                        <span className={`cc-tl-dot ${st.status}`} />
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <strong style={{ fontSize: '0.85rem', color: 'var(--ink-strong)' }}>
                              {st.index}. {st.title}
                            </strong>
                            {st.replanned && (
                              <span
                                className="cc-flow-chip"
                                title={st.replanNote || 'Replanned dynamically by Mr. Alpha-1'}
                                style={{ padding: '1px 7px', fontSize: '0.7rem', color: 'var(--amber)' }}
                              >
                                Replanned
                              </span>
                            )}
                          </div>
                          <span style={{ fontSize: '0.74rem', fontWeight: 600, color: st.status === 'done' ? 'var(--sage-deep)' : st.status === 'failed' ? '#D94B4B' : 'var(--ink-soft)' }}>
                            {st.status}{st.model ? ` · ${st.model}` : ''}
                          </span>
                        </div>
                        <div style={{ fontSize: '0.79rem', color: 'var(--ink-muted)', marginTop: 2 }}>{st.instruction}</div>
                        {st.error && <div style={{ fontSize: '0.78rem', color: '#D94B4B', marginTop: 3 }}>Error: {st.error}</div>}
                      </div>
                    ))}
                  </div>

                  {(g.enhancedBlueprint || g.finalOutput) && (
                    <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', borderTop: '1px solid var(--hairline)', paddingTop: 10 }}>
                      {g.enhancedBlueprint && (
                        <details style={{ flex: '1 1 260px' }}>
                          <summary style={{ cursor: 'pointer', fontSize: '0.82rem', fontWeight: 600, color: 'var(--ink-strong)' }}>
                            View Enhanced Blueprint
                          </summary>
                          <div style={{ marginTop: 8, fontSize: '0.8rem', color: 'var(--ink-muted)', whiteSpace: 'pre-wrap', maxHeight: 280, overflowY: 'auto' }}>
                            {g.enhancedBlueprint}
                          </div>
                        </details>
                      )}
                      {g.finalOutput && (
                        <details style={{ flex: '1 1 260px' }}>
                          <summary style={{ cursor: 'pointer', fontSize: '0.82rem', fontWeight: 600, color: 'var(--ink-strong)' }}>
                            View Build Deliverable
                          </summary>
                          <div style={{ marginTop: 8, fontSize: '0.8rem', color: 'var(--ink-muted)', whiteSpace: 'pre-wrap', maxHeight: 280, overflowY: 'auto' }}>
                            {g.finalOutput}
                          </div>
                        </details>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* 2. n8n-STYLE VISUAL ROUTINES & WEBHOOKS */}
      {sec === 'routines' && (
        <div className="cc-panel" style={{ display: 'grid', gap: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <strong style={{ fontSize: '1rem', color: 'var(--ink-strong)' }}>Visual Routines &amp; Webhooks</strong>
              <div style={{ fontSize: '0.82rem', color: 'var(--ink-muted)', marginTop: 2 }}>
                Cron schedules, quiet hours, silent NO_REPLY checks, incoming triggers, and outbound Discord/Slack/n8n alerts.
              </div>
            </div>
            <button type="button" className="cc-btn cc-btn-primary" onClick={() => setShowNewRoutine((v) => !v)}>
              <Plus size={14} /> {showNewRoutine ? 'Close' : 'New Routine'}
            </button>
          </div>

          {showNewRoutine && (
            <form onSubmit={createRoutine} style={{ display: 'grid', gap: 12, paddingTop: 12, borderTop: '1px solid var(--hairline)' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
                <input
                  className="well-input"
                  placeholder="Routine Name (e.g., Morning Executive Briefing)"
                  value={routineForm.name}
                  onChange={(e) => setRoutineForm({ ...routineForm, name: e.target.value })}
                  required
                />
                <select
                  className="well-input"
                  value={routineForm.triggerType}
                  onChange={(e) => setRoutineForm({ ...routineForm, triggerType: e.target.value })}
                >
                  <option value="schedule">Cron Schedule</option>
                  <option value="webhook">Incoming Webhook</option>
                  <option value="manual">On-Demand</option>
                </select>
                <select
                  className="well-input"
                  value={routineForm.socketId}
                  onChange={(e) => setRoutineForm({ ...routineForm, socketId: e.target.value })}
                >
                  {sockets.filter((s) => s.id !== 'jev').map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
                <select
                  className="well-input"
                  value={routineForm.model}
                  onChange={(e) => setRoutineForm({ ...routineForm, model: e.target.value })}
                >
                  {models.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>

              {routineForm.triggerType === 'schedule' && (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <input
                    className="well-input"
                    style={{ maxWidth: 180 }}
                    value={routineForm.cron}
                    onChange={(e) => setRoutineForm({ ...routineForm, cron: e.target.value })}
                    placeholder="0 8 * * *"
                  />
                  {CRON_PRESETS.map((p) => (
                    <button key={p.value} type="button" className="cc-btn" style={{ minHeight: 30, fontSize: '0.74rem' }} onClick={() => setRoutineForm({ ...routineForm, cron: p.value })}>
                      {p.label}
                    </button>
                  ))}
                </div>
              )}

              <textarea
                className="well-input"
                rows={3}
                placeholder="What should your agent check or automate?"
                value={routineForm.prompt}
                onChange={(e) => setRoutineForm({ ...routineForm, prompt: e.target.value })}
                required
              />

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10, alignItems: 'center' }}>
                <input
                  className="well-input"
                  placeholder="Optional Outbound Alert Webhook (Discord / Slack / n8n)"
                  value={routineForm.notifyWebhookUrl}
                  onChange={(e) => setRoutineForm({ ...routineForm, notifyWebhookUrl: e.target.value })}
                />
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '0.83rem' }}>
                  <input
                    type="checkbox"
                    checked={routineForm.allowNoReply}
                    onChange={(e) => setRoutineForm({ ...routineForm, allowNoReply: e.target.checked })}
                  />
                  Silent NO_REPLY suppression
                </label>
              </div>

              <div>
                <button type="submit" className="cc-btn cc-btn-accent" disabled={busy}>
                  Save Routine
                </button>
              </div>
            </form>
          )}

          {automations.length === 0 ? (
            <div style={{ padding: '24px 0', color: 'var(--ink-muted)', fontSize: '0.86rem' }}>
              No routines yet. Click <strong>New Routine</strong> to create a scheduled check or incoming webhook flow.
            </div>
          ) : (
            <div className="cc-row-list">
              {automations.map((auto) => {
                const hookUrl = `${origin}/api/webhooks/${auto.id}`;
                return (
                  <div key={auto.id} className="cc-row">
                    <div style={{ flex: 1, minWidth: 260 }}>
                      <strong style={{ fontSize: '0.94rem', color: 'var(--ink-strong)' }}>{auto.name}</strong>
                      <div style={{ fontSize: '0.82rem', color: 'var(--ink-muted)', marginTop: 3 }}>{auto.prompt}</div>
                      {/* n8n-Style Visual Connected Flow Chain */}
                      <div className="cc-flow-chain">
                        <span className="cc-flow-chip">
                          {auto.triggerType === 'schedule' ? `Cron ${auto.cron}` : auto.triggerType}
                        </span>
                        <span className="cc-flow-arrow">→</span>
                        <span className="cc-flow-chip">{auto.socketId} · {auto.model}</span>
                        {auto.allowNoReply && (
                          <>
                            <span className="cc-flow-arrow">→</span>
                            <span className="cc-flow-chip">NO_REPLY Gate</span>
                          </>
                        )}
                        {auto.notifyWebhookUrl && (
                          <>
                            <span className="cc-flow-arrow">→</span>
                            <span className="cc-flow-chip">Alert Webhook</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button type="button" className="cc-btn cc-btn-primary" disabled={busy} onClick={() => void runRoutineNow(auto)}>
                        <Play size={13} /> Run
                      </button>
                      <button
                        type="button"
                        className="cc-btn"
                        onClick={() =>
                          copyText(
                            `curl -X POST "${hookUrl}" -H "X-Webhook-Secret: ${auto.webhookSecret}" -H "Content-Type: application/json" -d '{"event":"trigger"}'`,
                            'webhook command'
                          )
                        }
                      >
                        <Webhook size={13} /> Hook
                      </button>
                      <button type="button" className="cc-btn" disabled={busy} onClick={() => void toggleRoutine(auto)}>
                        {auto.enabled ? 'Pause' : 'Enable'}
                      </button>
                      <button type="button" className="cc-btn" style={{ padding: '0 10px' }} disabled={busy} onClick={() => void deleteRoutine(auto.id)}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {automationRuns.length > 0 && (
            <details style={{ borderTop: '1px solid var(--hairline)', paddingTop: 12 }}>
              <summary style={{ cursor: 'pointer', fontSize: '0.84rem', fontWeight: 600, color: 'var(--ink-strong)' }}>
                Recent Run History ({automationRuns.length})
              </summary>
              <div className="cc-row-list" style={{ marginTop: 10 }}>
                {automationRuns.slice(0, 8).map((r) => (
                  <div key={r.id} className="cc-row" style={{ padding: '10px 0', display: 'grid', gap: 4 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', gap: 8 }}>
                      <strong>{r.automationName}</strong>
                      <span style={{ color: 'var(--ink-muted)' }}>{r.status} · {r.model || '—'} · {r.createdAt.slice(0, 16).replace('T', ' ')}</span>
                    </div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--ink-muted)', whiteSpace: 'pre-wrap' }}>{r.output.slice(0, 420)}</div>
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>
      )}

      {/* 3. REMOTE MCP CONNECTORS */}
      {sec === 'connectors' && (
        <div className="cc-panel" style={{ display: 'grid', gap: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <strong style={{ fontSize: '1rem', color: 'var(--ink-strong)' }}>External MCP Connectors</strong>
              <div style={{ fontSize: '0.82rem', color: 'var(--ink-muted)', marginTop: 2 }}>
                Connect n8n MCP, Zapier MCP, GitHub, Google Calendar, or Notion servers with Fernet-encrypted auth and HITL approvals.
              </div>
            </div>
            <button type="button" className="cc-btn cc-btn-primary" onClick={() => setShowNewMcp((v) => !v)}>
              <Plus size={14} /> {showNewMcp ? 'Close' : 'Add Connector'}
            </button>
          </div>

          {showNewMcp && (
            <form onSubmit={createMcp} style={{ display: 'grid', gap: 10, paddingTop: 12, borderTop: '1px solid var(--hairline)' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10 }}>
                <input className="well-input" placeholder="Name (e.g., My n8n Server)" value={mcpName} onChange={(e) => setMcpName(e.target.value)} required />
                <input className="well-input" placeholder="https://mcp.example.com/mcp" value={mcpUrl} onChange={(e) => setMcpUrl(e.target.value)} required />
                <input className="well-input" placeholder="Header (Authorization)" value={mcpHeader} onChange={(e) => setMcpHeader(e.target.value)} />
                <input className="well-input" type="password" placeholder="Secret Token (Encrypted)" value={mcpToken} onChange={(e) => setMcpToken(e.target.value)} />
              </div>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '0.83rem' }}>
                <input type="checkbox" checked={mcpApproval} onChange={(e) => setMcpApproval(e.target.checked)} />
                Require human approval before agents call tools on this server
              </label>
              <div>
                <button type="submit" className="cc-btn cc-btn-accent" disabled={busy}>
                  Save Connector
                </button>
              </div>
            </form>
          )}

          {mcpServers.length === 0 ? (
            <div style={{ padding: '24px 0', color: 'var(--ink-muted)', fontSize: '0.86rem' }}>
              No external MCP connectors yet. Click <strong>Add Connector</strong> to bridge n8n, Zapier, GitHub, or custom tool servers.
            </div>
          ) : (
            <div className="cc-row-list">
              {mcpServers.map((srv) => (
                <div key={srv.id} className="cc-row">
                  <div style={{ flex: 1, minWidth: 240, display: 'grid', gap: 4 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: '0.92rem', color: 'var(--ink-strong)' }}>{srv.name}</strong>
                      <span className="cc-flow-chip" style={{ padding: '2px 8px', fontSize: '0.72rem' }}>
                        {(srv.tools || []).length} tools
                      </span>
                      {srv.hasAuth && <span className="cc-flow-chip" style={{ padding: '2px 8px', fontSize: '0.72rem' }}>Encrypted</span>}
                    </div>
                    <div style={{ fontSize: '0.79rem', color: 'var(--ink-muted)' }}>{srv.url} · {srv.lastStatus}</div>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button type="button" className="cc-btn cc-btn-primary" disabled={busy} onClick={() => void discoverMcp(srv)}>
                      <RefreshCw size={13} /> Discover Tools
                    </button>
                    <button type="button" className="cc-btn" style={{ padding: '0 10px' }} disabled={busy} onClick={() => void deleteMcp(srv.id)}>
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
