import React, { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Lightbulb,
  Play,
  Plug,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
  Users,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type {
  BudgetSummary,
  ChatSession,
  CloneStats,
  JevAuditRecord,
  LiveAgentSnapshot,
  LiveCatalogModel,
  MissionRecord,
  ModelSocket,
  ProviderStatus,
} from '../types';

interface Props {
  token: string;
  sockets: ModelSocket[];
  models: string[];
  providers: ProviderStatus[];
  activeSessionId: string;
  latestMission?: MissionRecord | null;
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
}

const ALL_TOOLS = [
  { key: 'workspace_list', label: 'Files' },
  { key: 'workspace_read', label: 'Read' },
  { key: 'workspace_write', label: 'Write' },
  { key: 'web_search', label: 'Web Search' },
  { key: 'http_fetch', label: 'Web API' },
  { key: 'python_exec', label: 'Python' },
  { key: 'memory_search', label: 'Memory Recall' },
  { key: 'memory_save', label: 'Memory Save' },
];

interface SocketPreset {
  id: string;
  name: string;
  tier: string;
  spendNote: string;
  summary: string;
  assignments: Record<string, string>;
}

const MODEL_PRESETS: SocketPreset[] = [
  {
    id: 'openrouter-zero',
    name: 'OpenRouter Free & Penny Stack',
    tier: '$0 – $0.05/M · 1 Key Only',
    spendNote: 'Single OpenRouter key',
    summary:
      'Runs your entire agentic stack through one OpenRouter key using free Gemma 4 31B, penny-priced DeepSeek V4.1 Flash, Kimi K3.2 Flash, and Free Router.',
    assignments: {
      planner: 'OpenRouter: Kimi K3.2 Flash',
      coder: 'OpenRouter: DeepSeek V4.1 Flash',
      researcher: 'OpenRouter: Gemma 4 31B (Free)',
      strategist: 'OpenRouter: Qwen4 35B A3B',
      voice: 'OpenRouter: Free Router ($0)',
    },
  },
  {
    id: 'ultra-budget',
    name: 'Ultra-Budget & Fast',
    tier: 'Lowest Direct Cost · ~80%+ Savings',
    spendNote: 'Best daily driver',
    summary:
      'Pairs DeepSeek Flash (V4.1) for coding and strategy with Gemini 3.5 Flash-Lite for sub-second planning, research, and voice replies. Jev still guards quality.',
    assignments: {
      planner: 'Gemini 3.5 Flash-Lite',
      coder: 'DeepSeek Flash (V4.1)',
      researcher: 'Gemini 3.5 Flash-Lite',
      strategist: 'DeepSeek Flash (V4.1)',
      voice: 'Gemini 3.5 Flash-Lite',
    },
  },
  {
    id: 'balanced-exec',
    name: 'Balanced Executive',
    tier: 'Recommended · Best ROI',
    spendNote: 'High reasoning, controlled spend',
    summary:
      'Uses DeepSeek Flash (V4.1) for fast architectural planning & coding (50% off in UK off-peak), Gemini 3.8 Flash for live research, Claude Sonnet 5.6 (90% cached) for strategy, and Gemini 3.5 Flash-Lite for voice.',
    assignments: {
      planner: 'DeepSeek Flash (V4.1)',
      coder: 'DeepSeek Flash (V4.1)',
      researcher: 'Gemini 3.8 Flash',
      strategist: 'Claude Sonnet 5.6',
      voice: 'Gemini 3.5 Flash-Lite',
    },
  },
  {
    id: 'flagship-power',
    name: 'Maximum Flagship Power',
    tier: 'Peak Accuracy · Mission-Critical',
    spendNote: 'Highest capability',
    summary:
      'Plugs verified frontier flagship models across every socket: Gemini 4 Carbon, Claude Opus 5.6, Gemini 4 Neon, OpenAI GPT-6.3 Astra, and GPT-6.2 Sol.',
    assignments: {
      planner: 'Gemini 4 Carbon',
      coder: 'Claude Opus 5.6',
      researcher: 'Gemini 4 Neon',
      strategist: 'OpenAI GPT-6.3 Astra',
      voice: 'OpenAI GPT-6.2 Sol',
    },
  },
];

const SOCKET_OPTIMIZATION_GUIDE = [
  {
    socket: 'Planner Socket',
    budgetPick: 'DeepSeek Flash (V4.1) / Gemini 3.8 Flash / Kimi K3.2 Flash',
    powerPick: 'Gemini 4 Carbon / Claude Sonnet 5.6 (Cached)',
    why: 'DeepSeek V4.1 Flash beats older V4 Pro on speed, agentic benchmarks & cost; use 1 cached Claude call only for high-stakes blueprint critique.',
  },
  {
    socket: 'Coder Socket',
    budgetPick: 'DeepSeek Flash (V4.1) / OpenRouter: DeepSeek V4.1 Flash',
    powerPick: 'Claude Opus 5.6 / OpenAI GPT-6.3 Astra',
    why: 'DeepSeek Flash (V4.1) ships 1M-context coding at ultra-low cost (50% off off-peak); swap in Opus 5.6 or GPT-6.3 Astra for deep multi-file refactors.',
  },
  {
    socket: 'Researcher Socket',
    budgetPick: 'Gemini 3.8 Flash / OpenRouter: Gemma 4 31B (Free)',
    powerPick: 'Gemini 4 Neon / xAI Grok 4.20 Multi-Agent (2M ctx)',
    why: '1M–2M token context digests long web results and API fetches fast with minimal token overhead.',
  },
  {
    socket: 'Strategist Socket',
    budgetPick: 'DeepSeek Flash (V4.1) / OpenAI GPT-6 Luna',
    powerPick: 'Claude Sonnet 5.6 / OpenAI GPT-6.3 Astra',
    why: 'Sharp executive prose & structured decision frameworks without generic filler.',
  },
  {
    socket: 'Voice Socket',
    budgetPick: 'Gemini 3.5 Flash-Lite / Claude Haiku 5.5',
    powerPick: 'OpenAI GPT-6 Luna / GPT-6.2 Sol',
    why: 'Sub-second time-to-first-token keeps Speak & Listen replies natural and immediate.',
  },
  {
    socket: 'Jev Judge Socket',
    budgetPick: 'Jev (TypeSafe AI) · Protected',
    powerPick: 'Jev (TypeSafe AI) · Protected',
    why: 'Acts as your independent 4-axis quality net—lets budget workers ship flagship-grade outputs via auto-revise.',
  },
];

function providerForModel(model: string): string {
  if (model.startsWith('OpenRouter:')) return 'OpenRouter';
  if (model.startsWith('DeepSeek')) return 'DeepSeek';
  if (model.startsWith('Gemini')) return 'Gemini';
  if (model.startsWith('OpenAI')) return 'OpenAI';
  if (model.startsWith('Claude')) return 'Claude';
  return '';
}

/**
 * Plug-and-Play Modular Model Socket Rack + Collapsed Model Suggestions + Live OpenRouter Sync + Company Missions.
 */
export const SocketsView: React.FC<Props> = ({
  token,
  sockets,
  models,
  providers,
  activeSessionId,
  latestMission,
  onSocketsChange,
  onUseSocketInChat,
  onMissionComplete,
}) => {
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [liveCatalog, setLiveCatalog] = useState<LiveCatalogModel[]>([]);
  const [catalogSource, setCatalogSource] = useState('');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogTargetSocket, setCatalogTargetSocket] = useState('coder');
  const [catalogBusy, setCatalogBusy] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ModelSocket | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [newForm, setNewForm] = useState({
    name: '',
    role: 'Custom Specialist',
    category: 'custom',
    model: 'Auto-Route',
    mindset: '',
    tools: ['web_search', 'workspace_read', 'memory_search'] as string[],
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

  const onlineProviders = new Set(providers.filter((p) => p.online).map((p) => p.name));

  const handleSyncLiveCatalog = async (forceRefresh = true) => {
    setCatalogBusy(true);
    setError('');
    try {
      const res = await apiFetch<{
        source: string;
        total: number;
        curated: LiveCatalogModel[];
        liveOpenRouter: LiveCatalogModel[];
      }>(`/api/models/live-catalog?refresh=${forceRefresh ? 'true' : 'false'}`, token);
      const combined = [...(res.curated || []), ...(res.liveOpenRouter || [])];
      const seen = new Set<string>();
      const deduped = combined.filter((m) => {
        if (seen.has(m.label)) return false;
        seen.add(m.label);
        return true;
      });
      setLiveCatalog(deduped);
      setCatalogSource(`${res.source} (${res.total} live models indexed)`);
    } catch (err: unknown) {
      setError((err as Error).message || 'Could not sync live catalog.');
    } finally {
      setCatalogBusy(false);
    }
  };

  const handleAssignLiveModel = async (modelLabel: string) => {
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<{ sockets: ModelSocket[]; liveAgents?: LiveAgentSnapshot }>('/api/sockets/bulk', token, {
        method: 'PUT',
        body: JSON.stringify({ assignments: { [catalogTargetSocket]: modelLabel } }),
      });
      onSocketsChange(res.sockets, res.liveAgents);
      setNotice(`Plugged "${modelLabel}" into ${catalogTargetSocket} socket.`);
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const isModelReady = (modelLabel: string) => {
    const prov = providerForModel(modelLabel);
    if (!prov) return true;
    return onlineProviders.has(prov);
  };

  const handleApplyPreset = async (preset: SocketPreset) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ sockets: ModelSocket[]; liveAgents?: LiveAgentSnapshot }>('/api/sockets/bulk', token, {
        method: 'PUT',
        body: JSON.stringify({ assignments: preset.assignments }),
      });
      onSocketsChange(res.sockets, res.liveAgents);

      const missing = Array.from(
        new Set(
          Object.values(preset.assignments)
            .map((m) => providerForModel(m))
            .filter((p) => p && !onlineProviders.has(p))
        )
      );
      if (missing.length > 0) {
        setNotice(
          `Applied "${preset.name}" across your sockets. Add keys in Master Vault for ${missing.join(', ')} to activate those endpoints.`
        );
      } else {
        setNotice(`Applied "${preset.name}" across all sockets — every assigned provider is connected.`);
      }
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleQuickModelSwap = async (socket: ModelSocket, nextModel: string) => {
    if (socket.protectedModel) return;
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<{ sockets: ModelSocket[]; liveAgents?: LiveAgentSnapshot }>(`/api/sockets/${socket.id}`, token, {
        method: 'PUT',
        body: JSON.stringify({ ...socket, model: nextModel }),
      });
      onSocketsChange(res.sockets, res.liveAgents);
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
      const res = await apiFetch<{ sockets: ModelSocket[]; liveAgents?: LiveAgentSnapshot }>(`/api/sockets/${socket.id}`, token, {
        method: 'PUT',
        body: JSON.stringify({ ...socket, enabled: !socket.enabled }),
      });
      onSocketsChange(res.sockets, res.liveAgents);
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
      const res = await apiFetch<{ sockets: ModelSocket[]; liveAgents?: LiveAgentSnapshot }>(`/api/sockets/${draft.id}`, token, {
        method: 'PUT',
        body: JSON.stringify(draft),
      });
      onSocketsChange(res.sockets, res.liveAgents);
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
      const res = await apiFetch<{ sockets: ModelSocket[]; liveAgents?: LiveAgentSnapshot }>('/api/sockets', token, {
        method: 'POST',
        body: JSON.stringify(newForm),
      });
      onSocketsChange(res.sockets, res.liveAgents);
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
      const res = await apiFetch<{ sockets: ModelSocket[]; liveAgents?: LiveAgentSnapshot }>(`/api/sockets/${id}`, token, {
        method: 'DELETE',
      });
      onSocketsChange(res.sockets, res.liveAgents);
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
      const res = await apiFetch<{ sockets: ModelSocket[]; liveAgents?: LiveAgentSnapshot }>('/api/sockets/reset', token, {
        method: 'POST',
      });
      onSocketsChange(res.sockets, res.liveAgents);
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
        budget?: BudgetSummary;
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
            className={`btn-3d btn-3d-sm ${showSuggestions ? 'btn-3d-pine' : ''}`}
            aria-expanded={showSuggestions}
            onClick={() => setShowSuggestions((v) => !v)}
          >
            <Lightbulb size={15} />
            <span>Suggestions</span>
            {showSuggestions ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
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

      {/* Collapsed-by-Default Model Efficiency & Budget Suggestions Drawer */}
      {showSuggestions && (
        <section
          className="card-3d"
          aria-label="Model efficiency and budget suggestions"
          style={{ display: 'grid', gap: 20, animation: 'bm-pop-in 0.24s var(--ed-ease)' }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <strong style={{ fontFamily: 'var(--font-display)', fontSize: '1.08rem', color: 'var(--ink-strong)' }}>
                Best Model Combinations — Performance &amp; Budget Presets
              </strong>
              <div style={{ fontSize: '0.86rem', color: 'var(--ink-muted)', marginTop: 4 }}>
                Plug specialized models into each socket to get flagship-level output while cutting API spend by up to 80%.
                Click any preset to apply it across your rack in one tap.
              </div>
            </div>
            <span className="status-badge active">
              {onlineProviders.size} provider{onlineProviders.size === 1 ? '' : 's'} connected
            </span>
          </div>

          {/* 3 One-Click Preset Cards */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 14 }}>
            {MODEL_PRESETS.map((preset) => (
              <div
                key={preset.id}
                style={{
                  padding: '16px 18px',
                  borderRadius: 14,
                  border: '1px solid var(--ed-line)',
                  background: 'var(--surface-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <strong style={{ fontFamily: 'var(--font-display)', fontSize: '0.98rem', color: 'var(--ink-strong)' }}>
                    {preset.name}
                  </strong>
                  <span style={{ fontSize: '0.72rem', fontWeight: 700, color: preset.id === 'balanced-exec' ? 'var(--sage)' : 'var(--amber)' }}>
                    {preset.spendNote}
                  </span>
                </div>
                <div style={{ fontSize: '0.76rem', fontWeight: 600, color: 'var(--ink-soft)' }}>
                  {preset.tier}
                </div>
                <p style={{ margin: 0, fontSize: '0.82rem', lineHeight: 1.5, color: 'var(--ink-muted)' }}>
                  {preset.summary}
                </p>

                <div style={{ display: 'grid', gap: 5, paddingTop: 8, borderTop: '1px solid var(--ed-line)' }}>
                  {Object.entries(preset.assignments).map(([sid, modelLabel]) => {
                    const ready = isModelReady(modelLabel);
                    return (
                      <div
                        key={sid}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 8,
                          fontSize: '0.78rem',
                        }}
                      >
                        <span style={{ color: 'var(--ink-soft)', textTransform: 'capitalize' }}>{sid}</span>
                        <span
                          style={{
                            fontFamily: 'var(--ed-font-mono)',
                            fontSize: '0.74rem',
                            color: ready ? 'var(--ink-strong)' : 'var(--amber)',
                          }}
                          title={ready ? 'Connected in Vault' : 'Add provider key in Master Vault'}
                        >
                          {modelLabel}
                          {!ready ? ' · Key' : ''}
                        </span>
                      </div>
                    );
                  })}
                </div>

                <div style={{ marginTop: 'auto', paddingTop: 6 }}>
                  <button
                    type="button"
                    className={`btn-3d btn-3d-sm ${preset.id === 'balanced-exec' ? 'btn-3d-orange' : ''}`}
                    style={{ width: '100%' }}
                    disabled={busy}
                    onClick={() => void handleApplyPreset(preset)}
                  >
                    <Check size={14} /> Apply {preset.name}
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Per-Socket Budget vs Flagship Reference */}
          <div style={{ display: 'grid', gap: 8 }}>
            <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--ink-strong)' }}>
              Why Each Model Wins Its Socket
            </div>
            <div style={{ display: 'grid', borderTop: '1px solid var(--ed-line)' }}>
              {SOCKET_OPTIMIZATION_GUIDE.map((row) => (
                <div
                  key={row.socket}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                    gap: 10,
                    padding: '10px 0',
                    borderBottom: '1px solid var(--ed-line)',
                    fontSize: '0.82rem',
                    alignItems: 'baseline',
                  }}
                >
                  <strong style={{ color: 'var(--ink-strong)' }}>{row.socket}</strong>
                  <div style={{ display: 'grid', gap: 2 }}>
                    <span style={{ color: 'var(--sage)', fontWeight: 600 }}>Budget: {row.budgetPick}</span>
                    <span style={{ color: 'var(--ink-soft)', fontSize: '0.76rem' }}>Power: {row.powerPick}</span>
                  </div>
                  <span style={{ color: 'var(--ink-muted)', lineHeight: 1.45 }}>{row.why}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Live Real-Time OpenRouter + Direct Model Catalog Sync */}
          <div style={{ display: 'grid', gap: 10, paddingTop: 10, borderTop: '1px solid var(--ed-line)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <div style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--ink-strong)' }}>
                  Live Multi-Provider &amp; OpenRouter Catalog Sync
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                  Fetch live active models &amp; real-time $/1M pricing directly from OpenRouter (Grok, Kimi, Qwen, Mistral, GLM, Gemma Free &amp; more) so models never go stale.
                </div>
              </div>
              <button
                type="button"
                className="btn-3d btn-3d-sm btn-3d-pine"
                disabled={catalogBusy}
                onClick={() => void handleSyncLiveCatalog(true)}
              >
                <RefreshCw size={14} /> {catalogBusy ? 'Syncing...' : liveCatalog.length ? 'Refresh Live Models' : 'Sync Live Catalog'}
              </button>
            </div>

            {catalogSource && (
              <div style={{ fontSize: '0.76rem', color: 'var(--sage)', fontWeight: 600 }}>
                Synced: {catalogSource}
              </div>
            )}

            {liveCatalog.length > 0 && (
              <div style={{ display: 'grid', gap: 10 }}>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <input
                    className="well-input"
                    style={{ flex: '1 1 220px' }}
                    placeholder="Filter live models (e.g., free, grok, kimi, qwen, claude, gemini, deepseek)..."
                    value={catalogSearch}
                    onChange={(e) => setCatalogSearch(e.target.value)}
                  />
                  <select
                    className="well-input"
                    style={{ flex: '0 1 190px' }}
                    value={catalogTargetSocket}
                    onChange={(e) => setCatalogTargetSocket(e.target.value)}
                  >
                    {sockets.filter((s) => !s.protectedModel).map((s) => (
                      <option key={s.id} value={s.id}>Target: {s.name}</option>
                    ))}
                  </select>
                </div>

                <div style={{ display: 'grid', gap: 6, maxHeight: 280, overflowY: 'auto', paddingRight: 4 }}>
                  {liveCatalog
                    .filter((m) => {
                      const q = catalogSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        m.label.toLowerCase().includes(q) ||
                        m.apiId.toLowerCase().includes(q) ||
                        m.provider.toLowerCase().includes(q) ||
                        (m.bestFor || '').toLowerCase().includes(q) ||
                        m.tier.toLowerCase().includes(q)
                      );
                    })
                    .slice(0, 35)
                    .map((m) => (
                      <div
                        key={m.label}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 10,
                          flexWrap: 'wrap',
                          padding: '8px 10px',
                          borderRadius: 10,
                          background: 'var(--surface-subtle)',
                          fontSize: '0.8rem',
                        }}
                      >
                        <div style={{ display: 'grid', gap: 2 }}>
                          <strong style={{ color: 'var(--ink-strong)' }}>{m.label}</strong>
                          <span style={{ fontSize: '0.74rem', color: 'var(--ink-muted)' }}>
                            {m.apiId}
                            {m.context ? ` · ${Math.round(m.context / 1000)}K ctx` : ''}
                            {m.inputPerM !== null && m.outputPerM !== null
                              ? ` · $${m.inputPerM}/$${m.outputPerM} per 1M`
                              : ''}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="btn-3d btn-3d-sm"
                          disabled={busy}
                          onClick={() => void handleAssignLiveModel(m.label)}
                        >
                          Plug In
                        </button>
                      </div>
                    ))}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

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
