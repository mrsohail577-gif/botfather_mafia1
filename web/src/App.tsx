import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, type Auth, type User } from 'firebase/auth';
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
import { initFirebaseAuth, signOutUser } from './lib/firebase';
import type { BootstrapData, LiveAgentSnapshot, NavTab, ThemeMode } from './types';
import { BrainHubView } from './components/BrainHubView';
import { BrandLogo } from './components/BrandLogo';
import { ChatView } from './components/ChatView';
import { CompanyFloorplanModal } from './components/CompanyFloorplanModal';
import { LandingView } from './components/landing/LandingView';
import { LiveInspectorDrawer } from './components/LiveInspectorDrawer';
import { MissionsHubView } from './components/MissionsHubView';
import { PrivateMeetingRoomModal } from './components/PrivateMeetingRoomModal';
import { VaultHubView } from './components/VaultHubView';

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
  if (typeof window === 'undefined') return 'light';
  try {
    const saved = localStorage.getItem('bm_theme');
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore
  }
  const sysDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  return sysDark ? 'dark' : 'light';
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
  const [vaultSection, setVaultSection] = useState<'budget' | 'keys' | 'jev' | 'secrets' | 'clone'>('budget');
  const [activeSessionId, setActiveSessionId] = useState('');
  const [jumpSkillId, setJumpSkillId] = useState('');
  const [jumpSocketId, setJumpSocketId] = useState('');
  const [liveAgents, setLiveAgents] = useState<LiveAgentSnapshot>(DEFAULT_LIVE);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [hqMapOpen, setHqMapOpen] = useState(false);
  const [focusedEmployeeId, setFocusedEmployeeId] = useState<string>('ceo');
  const [meetingRoomOpen, setMeetingRoomOpen] = useState(false);
  const [meetingTargetId, setMeetingTargetId] = useState<string>('ceo');

  const openCompanyFloorplan = (empId?: string) => {
    if (empId) setFocusedEmployeeId(empId);
    setInspectorOpen(false);
    setMeetingRoomOpen(false);
    setHqMapOpen(true);
  };

  const openMeetingRoom = (empId = 'ceo') => {
    setMeetingTargetId(empId || 'ceo');
    setInspectorOpen(false);
    setHqMapOpen(false);
    setMeetingRoomOpen(true);
  };

  // Sync theme to document root & follow system changes if user hasn't manually overridden
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (ev: MediaQueryListEvent) => {
      try {
        if (!localStorage.getItem('bm_theme')) {
          setTheme(ev.matches ? 'dark' : 'light');
        }
      } catch {
        setTheme(ev.matches ? 'dark' : 'light');
      }
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const toggleTheme = () => {
    setTheme((prev) => {
      const next: ThemeMode = prev === 'dark' ? 'light' : 'dark';
      try {
        localStorage.setItem('bm_theme', next);
      } catch {
        // ignore
      }
      return next;
    });
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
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

  // Visibility-aware 2.5s live highway sync ONLY while HQ Map is open or agents are actively running
  useEffect(() => {
    if (!idToken || (!hqMapOpen && liveAgents.activeCount === 0)) return;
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
    if (hqMapOpen) {
      void tick();
    }
    const timer = window.setInterval(() => {
      void tick();
    }, 2500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [idToken, hqMapOpen, liveAgents.activeCount]);

  useEffect(() => {
    let unsub: (() => void) | null = null;
    initFirebaseAuth()
      .then((a) => {
        setAuth(a);
        unsub = onAuthStateChanged(a, async (user) => {
          setFbUser(user);
          if (!user) {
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
            setIdToken(tok);
            setData(boot);
            setActiveSessionId(boot.sessions[0]?.id || '');
            if (boot.liveAgents) setLiveAgents(boot.liveAgents);
            setAuthError('');
          } catch (err: unknown) {
            const msg = (err as Error).message || 'Unable to verify access.';
            setAuthError(msg);
            setData(null);
            if (err instanceof ApiError && err.status === 403) {
              await signOutUser(a);
            }
          } finally {
            setAuthLoading(false);
          }
        });
      })
      .catch((err: unknown) => {
        setAuthError((err as Error).message || 'Authentication setup failed.');
        setAuthLoading(false);
      });

    return () => {
      if (unsub) unsub();
    };
  }, []);

  const handleSignOut = async () => {
    if (!auth) return;
    await signOutUser(auth);
    setData(null);
    setIdToken('');
    setShowLanding(false);
  };

  const handleControlAgent = async (
    agentId: string,
    action: 'pause' | 'resume' | 'steer',
    note = ''
  ) => {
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
  };

  const isSignedIn = Boolean(fbUser && data && idToken);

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
      {/* Calm 4-Area Hairline Command Bar (Manus · Linear · n8n · Muse) */}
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

      {/* Main Content Stage — 4 Calm Areas */}
      <main className={`bm-stage ${tab !== 'command' ? 'wide' : ''}`}>
        {tab === 'command' && (
          <ChatView
            token={idToken}
            sessions={data.sessions}
            activeSessionId={activeSessionId}
            models={data.models}
            skills={data.skills}
            sockets={data.sockets || []}
            liveAgents={liveAgents}
            jevOnline={data.jevOnline}
            jevProviderName={data.jevProviderName}
            jumpSkillId={jumpSkillId}
            jumpSocketId={jumpSocketId}
            onConsumeJumpSkill={() => setJumpSkillId('')}
            onConsumeJumpSocket={() => setJumpSocketId('')}
            onSelectSession={setActiveSessionId}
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
            onOpenAgentsPopup={() => setInspectorOpen(true)}
            onExpandCompanyMap={(empId) => openCompanyFloorplan(empId)}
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

      {/* Spacious 4-Icon Mobile Bottom Dock */}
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
    </div>
  );
};
