import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { onAuthStateChanged, onIdTokenChanged, type Auth, type User } from 'firebase/auth';
import {
  Activity,
  Brain,
  Compass,
  LogOut,
  MessageSquare,
  Moon,
  Network,
  Shield,
  Sun,
} from 'lucide-react';
import { ApiError, apiFetch } from './lib/api';
import { initFirebaseAuth, signInWithGooglePopup, signOutUser } from './lib/firebase';
import type {
  BootstrapData,
  BudgetSummary,
  ChatSession,
  LiveAgentSnapshot,
  NavTab,
  ThemeMode,
} from './types';
import { BrainHubView } from './components/BrainHubView';
import { BrandLogo } from './components/BrandLogo';
import { ChatView } from './components/ChatView';
import { CompanyFloorplanModal } from './components/CompanyFloorplanModal';
import { LandingView } from './components/landing/LandingView';
import { LiveInspectorDrawer } from './components/LiveInspectorDrawer';
import { MissionsHubView } from './components/MissionsHubView';
import { PrivateMeetingRoomModal } from './components/PrivateMeetingRoomModal';
import { VaultHubView } from './components/VaultHubView';

type VaultSection = 'budget' | 'keys' | 'jev' | 'secrets' | 'clone';

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: React.FC<{ size?: number }>;
}> = [
  { id: 'command', label: 'Command', icon: MessageSquare },
  { id: 'missions', label: 'Missions', icon: Compass },
  { id: 'brain', label: 'Brain', icon: Brain },
  { id: 'vault', label: 'Vault', icon: Shield },
];

const DEFAULT_LIVE: LiveAgentSnapshot = {
  activeCount: 0,
  agents: [
    {
      id: 'orchestrator',
      name: 'Orchestrator',
      role: 'Primary Router & Director',
      phase: 'ready',
      progress: 100,
      summary: 'Standing by for your next command or voice prompt.',
      model: 'Auto-Route',
      paused: false,
      updatedAt: '',
    },
    {
      id: 'worker',
      name: 'Specialist Agent',
      role: 'Deep Reasoning & Tools',
      phase: 'idle',
      progress: 0,
      summary: 'Ready to research, draft, run code, or inspect files.',
      model: 'Auto-Route',
      paused: false,
      updatedAt: '',
    },
    {
      id: 'jev',
      name: 'Jev Judge',
      role: '4-Axis Quality Reviewer',
      phase: 'idle',
      progress: 0,
      summary: 'Standing by to audit deliverables.',
      model: 'Jev (TypeSafe AI)',
      paused: false,
      updatedAt: '',
    },
  ],
  summaryMarkdown: '',
};

function getInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'dark';
  try {
    const saved = localStorage.getItem('bm_theme');
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore
  }
  return 'dark';
}

export const App: React.FC = () => {
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [auth, setAuth] = useState<Auth | null>(null);
  const [fbUser, setFbUser] = useState<User | null>(null);
  const [idToken, setIdToken] = useState<string>('');
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState('');

  const [data, setData] = useState<BootstrapData | null>(null);
  const [showLanding, setShowLanding] = useState(false);
  const [tab, setTab] = useState<NavTab>('command');
  const [vaultSection, setVaultSection] = useState<VaultSection>('budget');
  const [activeSessionId, setActiveSessionId] = useState('');
  const [jumpSkillId, setJumpSkillId] = useState('');
  const [jumpSocketId, setJumpSocketId] = useState('');
  const [liveAgents, setLiveAgents] = useState<LiveAgentSnapshot>(DEFAULT_LIVE);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [hqMapOpen, setHqMapOpen] = useState(false);
  const [focusedEmployeeId, setFocusedEmployeeId] = useState<string>('ceo');
  const [meetingRoomOpen, setMeetingRoomOpen] = useState(false);
  const [meetingTargetId, setMeetingTargetId] = useState<string>('ceo');
  const [chatBusy, setChatBusy] = useState(false);

  const bootstrappedUidRef = useRef<string>('');
  const lastBudgetRefreshRef = useRef<number>(0);

  const isSignedIn = Boolean(fbUser && data && idToken);
  const isCommandActive = isSignedIn && !showLanding && tab === 'command';

  const openCompanyFloorplan = useCallback((empId?: string) => {
    if (empId) setFocusedEmployeeId(empId);
    setInspectorOpen(false);
    setMeetingRoomOpen(false);
    setHqMapOpen(true);
  }, []);

  const openMeetingRoom = useCallback((empId = 'ceo') => {
    setMeetingTargetId(empId || 'ceo');
    setInspectorOpen(false);
    setHqMapOpen(false);
    setMeetingRoomOpen(true);
  }, []);

  const openVault = useCallback((section: VaultSection = 'budget') => {
    setVaultSection(section);
    setTab('vault');
    setInspectorOpen(false);
  }, []);

  // Sync theme to document root
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  // Gate Command CSS token isolation synchronously before child scroll effects run
  useLayoutEffect(() => {
    if (isCommandActive) {
      document.documentElement.dataset.view = 'command';
    } else {
      delete document.documentElement.dataset.view;
    }
    return () => {
      delete document.documentElement.dataset.view;
    };
  }, [isCommandActive]);

  // Sync mobile browser status-bar theme-color to active view & theme
  useEffect(() => {
    const color = isCommandActive
      ? theme === 'dark'
        ? '#15201D'
        : '#F5F4EE'
      : isSignedIn && !showLanding
        ? theme === 'dark'
          ? '#09090B'
          : '#FAFAF8'
        : theme === 'dark'
          ? '#0A0A0B'
          : '#FFFFFF';

    const metas = Array.from(document.querySelectorAll('meta[name="theme-color"]'));
    if (metas.length === 0) {
      const meta = document.createElement('meta');
      meta.name = 'theme-color';
      meta.content = color;
      document.head.appendChild(meta);
    } else {
      const primary = metas[0] as HTMLMetaElement;
      primary.removeAttribute('media');
      primary.content = color;
      for (let i = 1; i < metas.length; i += 1) {
        metas[i].remove();
      }
    }
  }, [isCommandActive, isSignedIn, showLanding, theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: ThemeMode = prev === 'dark' ? 'light' : 'dark';
      try {
        localStorage.setItem('bm_theme', next);
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') {
        if (meetingRoomOpen) setMeetingRoomOpen(false);
        else if (hqMapOpen) setHqMapOpen(false);
        else if (inspectorOpen) setInspectorOpen(false);
        else if (tab !== 'command') setTab('command');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [meetingRoomOpen, hqMapOpen, inspectorOpen, tab]);

  // Consolidated visibility-aware live agent sync (1.2s while Command busy, 2.5s while active/map open)
  useEffect(() => {
    if (!idToken || (!chatBusy && !hqMapOpen && liveAgents.activeCount === 0)) return;
    let cancelled = false;
    const tick = async () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      try {
        const snap = await apiFetch<LiveAgentSnapshot>('/api/agents/live', idToken);
        if (!cancelled) setLiveAgents(snap);
      } catch {
        // keep last snapshot cleanly
      }
    };
    if (chatBusy || hqMapOpen) {
      void tick();
    }
    const intervalMs = chatBusy ? 1200 : 2500;
    const timer = window.setInterval(() => {
      void tick();
    }, intervalMs);
    const onVis = () => {
      if (document.visibilityState === 'visible') void tick();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [idToken, chatBusy, hqMapOpen, liveAgents.activeCount]);

  useEffect(() => {
    let cancelled = false;
    let unsubAuth: (() => void) | null = null;
    let unsubToken: (() => void) | null = null;

    initFirebaseAuth()
      .then((a) => {
        if (cancelled) return;
        setAuth(a);

        unsubAuth = onAuthStateChanged(a, async (user) => {
          if (cancelled) return;
          setFbUser(user);
          if (!user) {
            bootstrappedUidRef.current = '';
            setChatBusy(false);
            setIdToken('');
            setData(null);
            setShowLanding(false);
            setAuthLoading(false);
            return;
          }
          setAuthLoading(true);
          try {
            const tok = await user.getIdToken();
            const boot = await apiFetch<BootstrapData>('/api/bootstrap', tok);
            if (cancelled) return;
            bootstrappedUidRef.current = user.uid;
            setIdToken(tok);
            setData(boot);
            setActiveSessionId(boot.sessions[0]?.id || '');
            if (boot.liveAgents) setLiveAgents(boot.liveAgents);
            setAuthError('');
          } catch (err: unknown) {
            if (cancelled) return;
            bootstrappedUidRef.current = '';
            const msg = (err as Error).message || 'Unable to verify access.';
            setAuthError(msg);
            setData(null);
            if (err instanceof ApiError && err.status === 403) {
              await signOutUser(a);
            }
          } finally {
            if (!cancelled) setAuthLoading(false);
          }
        });

        unsubToken = onIdTokenChanged(a, async (user) => {
          if (cancelled || !user) return;
          if (bootstrappedUidRef.current !== user.uid) return;
          try {
            const fresh = await user.getIdToken();
            if (!cancelled && fresh) {
              setIdToken((prev) => (prev === fresh ? prev : fresh));
            }
          } catch {
            // keep existing token; 401 handler offers Sign in again
          }
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setAuthError((err as Error).message || 'Authentication setup failed.');
        setAuthLoading(false);
      });

    return () => {
      cancelled = true;
      if (unsubAuth) unsubAuth();
      if (unsubToken) unsubToken();
    };
  }, []);

  const handleSignOut = useCallback(async () => {
    if (!auth) return;
    bootstrappedUidRef.current = '';
    setChatBusy(false);
    await signOutUser(auth);
    setData(null);
    setIdToken('');
    setShowLanding(false);
  }, [auth]);

  const handleReauthenticate = useCallback(async (): Promise<string | null> => {
    if (!auth) return null;
    const current = auth.currentUser || fbUser;
    if (current) {
      try {
        const fresh = await current.getIdToken(true);
        if (fresh) {
          setIdToken(fresh);
          return fresh;
        }
      } catch {
        // fall through to Google popup
      }
    }
    try {
      const signedInUser = await signInWithGooglePopup(auth);
      const fresh = await signedInUser.getIdToken(true);
      if (fresh) {
        bootstrappedUidRef.current = signedInUser.uid;
        setFbUser(signedInUser);
        setIdToken(fresh);
        return fresh;
      }
      return null;
    } catch (err: unknown) {
      setAuthError((err as Error).message || 'Unable to sign in again.');
      return null;
    }
  }, [auth, fbUser]);

  const handleUpsertSession = useCallback((updated: ChatSession) => {
    setData((prev) =>
      prev
        ? {
            ...prev,
            sessions: [updated, ...prev.sessions.filter((s) => s.id !== updated.id)],
          }
        : prev
    );
  }, []);

  const refreshBudget = useCallback(async () => {
    if (!idToken) return;
    lastBudgetRefreshRef.current = Date.now();
    try {
      const nextBudget = await apiFetch<BudgetSummary>('/api/budget', idToken);
      setData((prev) => (prev ? { ...prev, budget: nextBudget } : prev));
    } catch {
      // preserve existing budget state cleanly
    }
  }, [idToken]);

  useEffect(() => {
    if (!isSignedIn) return;
    const maybeRefresh = () => {
      if (Date.now() - lastBudgetRefreshRef.current < 15000) return;
      void refreshBudget();
    };
    const onFocus = () => maybeRefresh();
    const onVis = () => {
      if (document.visibilityState === 'visible') maybeRefresh();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [isSignedIn, refreshBudget]);

  const handleControlAgent = useCallback(
    async (agentId: string, action: 'pause' | 'resume' | 'steer', note = '') => {
      if (!idToken) return;
      try {
        const snap = await apiFetch<LiveAgentSnapshot>(`/api/agents/${agentId}/control`, idToken, {
          method: 'POST',
          body: JSON.stringify({ action, note }),
        });
        setLiveAgents(snap);
      } catch {
        // keep existing live view
      }
    },
    [idToken]
  );

  if (!fbUser || !data || !idToken || showLanding) {
    return (
      <LandingView
        auth={auth}
        error={authError}
        loading={authLoading}
        theme={theme}
        isAuthenticated={isSignedIn}
        onEnterWorkspace={() => setShowLanding(false)}
        onToggleTheme={toggleTheme}
        onAuthError={setAuthError}
      />
    );
  }

  const budget = data.budget || null;
  const dailyRatio = budget
    ? budget.todayUsd / Math.max(0.01, budget.settings.dailyCapUsd)
    : 0;
  const latestGoal = (data.goals && data.goals[0]) || null;

  return (
    <div className="bm-shell">
      {/* Calm 4-Area Hairline Command Bar (non-Command tabs only) */}
      {tab !== 'command' && (
      <header className="cc-topbar">
        <div className="cc-brand-group">
          <button
            type="button"
            className="bm-brand-btn"
            onClick={() => {
              setTab('command');
              setInspectorOpen(false);
            }}
          >
            <BrandLogo size={28} />
            <span className="bm-brand-name">Botfather Mafia</span>
          </button>
        </div>

        <nav className="cc-nav-pill" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                className={`cc-nav-tab ${tab === item.id ? 'active' : ''}`}
                onClick={() => {
                  setTab(item.id);
                  setInspectorOpen(false);
                }}
              >
                <Icon size={15} aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="cc-top-actions">
          {/* Live Spend Shield Telemetry Trigger */}
          {budget && (
            <button
              type="button"
              className="cc-spend-pill"
              onClick={() => {
                setVaultSection('budget');
                setTab('vault');
                setInspectorOpen(false);
              }}
              title={
                budget.deepseekOffPeak
                  ? 'UK Off-Peak active: DeepSeek Flash (V4.1) 50% cheaper right now. Click to manage Spend Shield.'
                  : 'Click to open Spend Shield & Usage Ledger.'
              }
            >
              <span className={`cc-spend-dot ${dailyRatio >= 0.75 ? 'warn' : ''}`} aria-hidden="true" />
              <span>${budget.todayUsd.toFixed(2)}</span>
              <span className="cc-spend-hide-sm" style={{ color: 'var(--ink-soft)' }}>
                / ${budget.settings.dailyCapUsd.toFixed(2)}
              </span>
              {budget.deepseekOffPeak && (
                <span
                  className="cc-spend-hide-sm"
                  style={{
                    color: 'var(--sage-deep)',
                    fontSize: '0.7rem',
                    fontWeight: 600,
                    marginLeft: 2,
                  }}
                >
                  50% off
                </span>
              )}
            </button>
          )}

          {/* Company HQ Floorplan Map Trigger */}
          <button
            type="button"
            className="cc-spend-pill"
            onClick={() => openCompanyFloorplan('ceo')}
            title="Open full-screen Company HQ Floorplan & Two-Lane Agent Highway"
          >
            <Network size={14} color="var(--amber)" aria-hidden="true" />
            <span className="cc-spend-hide-sm">HQ Map</span>
          </button>

          {/* Live Execution Slide-Over Drawer Trigger */}
          <button
            type="button"
            className="cc-spend-pill"
            onClick={() => setInspectorOpen((cur) => !cur)}
            title="Inspect live agents & active missions"
          >
            <Activity
              size={14}
              color={liveAgents.activeCount > 0 ? 'var(--amber)' : 'var(--sage)'}
              aria-hidden="true"
            />
            <span className="cc-spend-hide-sm">
              {liveAgents.activeCount > 0 ? `${liveAgents.activeCount} Active` : 'Live'}
            </span>
          </button>

          <button
            type="button"
            className="bm-icon-btn"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          >
            {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </button>

          <button
            type="button"
            className="bm-icon-btn"
            onClick={handleSignOut}
            aria-label="Sign out"
            title={`Sign out (${data.user.email})`}
          >
            <LogOut size={17} />
          </button>
        </div>
      </header>
      )}

      {/* Main Content Stage — 4 Calm Areas */}
      <main className={tab === 'command' ? 'cmd-stage' : 'bm-stage wide'}>
        {tab === 'command' && (
          <ChatView
            token={idToken}
            tab={tab}
            onSelectTab={(next) => {
              setTab(next);
              setInspectorOpen(false);
            }}
            theme={theme}
            onToggleTheme={toggleTheme}
            userEmail={data.user.email}
            onSignOut={handleSignOut}
            onReauthenticate={handleReauthenticate}
            sessions={data.sessions}
            activeSessionId={activeSessionId}
            models={data.models}
            skills={data.skills}
            sockets={data.sockets || []}
            providers={data.providers}
            budget={budget}
            liveAgents={liveAgents}
            jevOnline={data.jevOnline}
            jevProviderName={data.jevProviderName}
            jumpSkillId={jumpSkillId}
            jumpSocketId={jumpSocketId}
            onConsumeJumpSkill={() => setJumpSkillId('')}
            onConsumeJumpSocket={() => setJumpSocketId('')}
            onSelectSession={setActiveSessionId}
            onUpsertSession={handleUpsertSession}
            onSessionsChange={(sessions) => setData((prev) => (prev ? { ...prev, sessions } : prev))}
            onAuditsAdded={(auditsAdded, cloneStats) =>
              setData((prev) =>
                prev
                  ? {
                      ...prev,
                      audits: [...auditsAdded, ...prev.audits],
                      cloneStats: cloneStats || prev.cloneStats,
                    }
                  : prev
              )
            }
            onLiveAgentsUpdate={setLiveAgents}
            onBudgetUpdate={(nextBudget) =>
              setData((prev) => (prev ? { ...prev, budget: nextBudget } : prev))
            }
            onRefreshBudget={refreshBudget}
            onBusyChange={setChatBusy}
            onControlAgent={handleControlAgent}
            legacyModalOpen={meetingRoomOpen || hqMapOpen || inspectorOpen}
            onOpenVault={openVault}
            onOpenInspector={() => setInspectorOpen(true)}
            onOpenCompanyMap={(empId) => openCompanyFloorplan(empId)}
            onOpenMeetingRoom={(empId) => openMeetingRoom(empId || 'ceo')}
          />
        )}

        {tab === 'missions' && (
          <MissionsHubView
            token={idToken}
            models={data.models}
            sockets={data.sockets || []}
            goals={data.goals || []}
            automations={data.automations || []}
            automationRuns={data.automationRuns || []}
            mcpServers={data.mcpServers || []}
            onLiveAgentsUpdate={setLiveAgents}
            onGoalsChange={(goals, nextBudget) =>
              setData((prev) =>
                prev
                  ? {
                      ...prev,
                      goals,
                      budget: nextBudget ?? prev.budget,
                    }
                  : prev
              )
            }
            onAutomationsChange={(automations, runs) =>
              setData((prev) =>
                prev
                  ? {
                      ...prev,
                      automations,
                      automationRuns: runs ?? prev.automationRuns,
                    }
                  : prev
              )
            }
            onMcpServersChange={(mcpServers) =>
              setData((prev) => (prev ? { ...prev, mcpServers } : prev))
            }
            onSkillDraftsAdded={(drafts) =>
              setData((prev) =>
                prev
                  ? {
                      ...prev,
                      skillDrafts: [...drafts, ...(prev.skillDrafts || [])],
                    }
                  : prev
              )
            }
          />
        )}

        {tab === 'brain' && (
          <BrainHubView
            token={idToken}
            sockets={data.sockets || []}
            models={data.models}
            providers={data.providers}
            activeSessionId={activeSessionId || data.sessions[0]?.id || ''}
            latestMission={data.latestMission}
            memories={data.memories || []}
            skills={data.skills}
            skillDrafts={data.skillDrafts || []}
            onSocketsChange={(sockets, nextLive) => {
              setData((prev) => (prev ? { ...prev, sockets } : prev));
              if (nextLive) setLiveAgents(nextLive);
            }}
            onUseSocketInChat={(sid) => {
              setJumpSocketId(sid);
              setTab('command');
            }}
            onMissionComplete={({ session, mission, auditsAdded, cloneStats, liveAgents: nextLive, budget: nextBudget }) => {
              setData((prev) =>
                prev
                  ? {
                      ...prev,
                      sessions: [session, ...prev.sessions.filter((s) => s.id !== session.id)],
                      latestMission: mission,
                      audits: [...(auditsAdded || []), ...prev.audits],
                      cloneStats: cloneStats || prev.cloneStats,
                      budget: nextBudget ?? prev.budget,
                    }
                  : prev
              );
              if (nextLive) setLiveAgents(nextLive);
              setActiveSessionId(session.id);
              setTab('command');
            }}
            onMemoriesChange={(memories) =>
              setData((prev) => (prev ? { ...prev, memories } : prev))
            }
            onSkillsChange={(skills) => setData((prev) => (prev ? { ...prev, skills } : prev))}
            onActivateSkill={(sid) => {
              setJumpSkillId(sid);
              setTab('command');
            }}
            onSkillDraftsChange={(skillDrafts, skills) =>
              setData((prev) =>
                prev
                  ? {
                      ...prev,
                      skillDrafts,
                      skills: skills ?? prev.skills,
                    }
                  : prev
              )
            }
          />
        )}

        {tab === 'vault' && (
          <VaultHubView
            token={idToken}
            budget={budget}
            providers={data.providers}
            jevOnline={data.jevOnline}
            jevProviderName={data.jevProviderName}
            audits={data.audits}
            secrets={data.secrets}
            cloneStats={data.cloneStats}
            initialSection={vaultSection}
            onBudgetChange={(nextBudget) =>
              setData((prev) => (prev ? { ...prev, budget: nextBudget } : prev))
            }
            onVaultUpdated={(providers, models, jevOnline) =>
              setData((prev) => (prev ? { ...prev, providers, models, jevOnline } : prev))
            }
            onAuditsChange={(audits, cloneStats) =>
              setData((prev) =>
                prev ? { ...prev, audits, cloneStats: cloneStats || prev.cloneStats } : prev
              )
            }
            onSecretsChange={(secrets) => setData((prev) => (prev ? { ...prev, secrets } : prev))}
          />
        )}
      </main>

      {/* Full-Screen Expandable Company HQ Floorplan & Two-Lane Agent Highway */}
      <CompanyFloorplanModal
        open={hqMapOpen}
        token={idToken}
        liveAgents={liveAgents}
        sockets={data.sockets || []}
        models={data.models}
        initialEmployeeId={focusedEmployeeId}
        onClose={() => setHqMapOpen(false)}
        onSocketsChange={(sockets) => setData((prev) => (prev ? { ...prev, sockets } : prev))}
        onLiveUpdate={setLiveAgents}
        onUseInChat={(sid) => {
          setJumpSocketId(sid);
          setTab('command');
        }}
        onSummonToMeeting={(empId) => openMeetingRoom(empId)}
        onProposalsChange={(upgradeProposals, skills, memories) =>
          setData((prev) =>
            prev
              ? {
                  ...prev,
                  upgradeProposals,
                  skills: skills ?? prev.skills,
                  memories: memories ?? prev.memories,
                }
              : prev
          )
        }
      />

      {/* Private Meeting Room — Room-Owned 100% Free Two-Way Voice Studio */}
      <PrivateMeetingRoomModal
        open={meetingRoomOpen}
        token={idToken}
        initialTargetId={meetingTargetId}
        activeMeeting={liveAgents.companyMap?.meetingRoom || null}
        employees={liveAgents.companyMap?.employees || []}
        onClose={() => setMeetingRoomOpen(false)}
        onLiveUpdate={setLiveAgents}
        onBudgetUpdate={(nextBudget) =>
          setData((prev) => (prev ? { ...prev, budget: nextBudget } : prev))
        }
        onProposalsUpdate={(upgradeProposals, skills, memories) =>
          setData((prev) =>
            prev
              ? {
                  ...prev,
                  upgradeProposals,
                  skills: skills ?? prev.skills,
                  memories: memories ?? prev.memories,
                }
              : prev
          )
        }
      />

      {/* Calm Slide-Over Live Execution Drawer */}
      <LiveInspectorDrawer
        open={inspectorOpen}
        liveAgents={liveAgents}
        latestGoal={latestGoal}
        budget={budget}
        onClose={() => setInspectorOpen(false)}
        onOpenFloorplan={() => openCompanyFloorplan('ceo')}
        onSelectTab={(next) => {
          if (next === 'vault') setVaultSection('budget');
          setTab(next);
          setInspectorOpen(false);
        }}
        onControlAgent={handleControlAgent}
      />

      {/* Spacious 4-Icon Mobile Bottom Dock (non-Command tabs only) */}
      {tab !== 'command' && (
      <nav className="cc-mobile-dock" aria-label="Mobile navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              className={`cc-mobile-btn ${tab === item.id ? 'active' : ''}`}
              onClick={() => {
                setTab(item.id);
                setInspectorOpen(false);
              }}
            >
              <Icon size={19} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
      )}
    </div>
  );
};
