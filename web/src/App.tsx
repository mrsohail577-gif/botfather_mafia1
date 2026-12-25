import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, type Auth, type User } from 'firebase/auth';
import {
  BookOpen,
  Cpu,
  KeyRound,
  Lock,
  LogOut,
  MessageSquare,
  Moon,
  Plug,
  Scale,
  Sun,
  Zap,
} from 'lucide-react';
import { ApiError, apiFetch } from './lib/api';
import { initFirebaseAuth, signOutUser } from './lib/firebase';
import type { BootstrapData, LiveAgentSnapshot, NavTab, ThemeMode } from './types';
import { AutomationsView } from './components/AutomationsView';
import { BrandLogo } from './components/BrandLogo';
import { ChatView } from './components/ChatView';
import { CloneMeshView } from './components/CloneMeshView';
import { EdgeHoverDock } from './components/EdgeHoverDock';
import { JevView } from './components/JevView';
import { LandingView } from './components/landing/LandingView';
import { SecretRoomView } from './components/SecretRoomView';
import { SkillsView } from './components/SkillsView';
import { SocketsView } from './components/SocketsView';
import { VaultView } from './components/VaultView';

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  shortLabel: string;
  icon: React.FC<{ size?: number }>;
  tag?: string;
}> = [
  { id: 'chat', label: 'Chat', shortLabel: 'Chat', icon: MessageSquare },
  { id: 'sockets', label: 'Sockets', shortLabel: 'Sockets', icon: Plug },
  { id: 'automate', label: 'Automate', shortLabel: 'Auto', icon: Zap },
  { id: 'jev', label: 'Jev Judge', shortLabel: 'Jev', icon: Scale },
  { id: 'skills', label: 'Playbooks', shortLabel: 'Skills', icon: BookOpen },
  { id: 'vault', label: 'Vault', shortLabel: 'Vault', icon: KeyRound },
  { id: 'secrets', label: 'Secret', shortLabel: 'Secret', icon: Lock },
  { id: 'clone', label: 'Clone & Mesh', shortLabel: 'Clone', icon: Cpu, tag: 'Soon' },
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
  const [tab, setTab] = useState<NavTab>('chat');
  const [activeSessionId, setActiveSessionId] = useState('');
  const [jumpSkillId, setJumpSkillId] = useState('');
  const [jumpSocketId, setJumpSocketId] = useState('');
  const [liveAgents, setLiveAgents] = useState<LiveAgentSnapshot>(DEFAULT_LIVE);
  const [pinnedSlot, setPinnedSlot] = useState<string | null>(null);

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
        if (pinnedSlot) setPinnedSlot(null);
        else if (tab !== 'chat') setTab('chat');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pinnedSlot, tab]);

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

  return (
    <div className="bm-shell">
      {/* Minimal Hairline Top Navigation Bar */}
      <header className="bm-topbar">
        <button
          type="button"
          className="bm-brand-btn"
          onClick={() => {
            setTab('chat');
            setPinnedSlot(null);
          }}
        >
          <BrandLogo size={30} />
          <span className="bm-brand-name">Botfather Mafia</span>
        </button>

        <nav className="bm-nav" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`bm-nav-link ${tab === item.id ? 'active' : ''}`}
              onClick={() => {
                setTab(item.id);
                setPinnedSlot(null);
              }}
            >
              <span>{item.label}</span>
              {item.tag && <span className="bm-nav-subtag">{item.tag}</span>}
            </button>
          ))}
        </nav>

        <div className="bm-topbar-right">
          <button
            type="button"
            className="bm-quiet-btn"
            onClick={() => setShowLanding(true)}
            title="View product landing page"
          >
            Overview
          </button>

          <button
            type="button"
            className="bm-live-trigger"
            onClick={() => setPinnedSlot((cur) => (cur === 'agents' ? null : 'agents'))}
            title="Inspect live agents"
          >
            <span className={`bm-pulse-dot ${liveAgents.activeCount > 0 ? 'working' : ''}`} />
            <span>
              {liveAgents.activeCount > 0 ? `${liveAgents.activeCount} Working` : 'Agents Ready'}
            </span>
          </button>

          <button
            type="button"
            className="bm-icon-btn"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          >
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>

          <button
            type="button"
            className="bm-icon-btn"
            onClick={handleSignOut}
            aria-label="Sign out"
            title={`Sign out (${data.user.email})`}
          >
            <LogOut size={18} />
          </button>
        </div>
      </header>

      {/* Main Content Stage */}
      <main className={`bm-stage ${tab !== 'chat' ? 'wide' : ''}`}>
        {tab === 'chat' && (
          <ChatView
            token={idToken}
            sessions={data.sessions}
            activeSessionId={activeSessionId}
            models={data.models}
            skills={data.skills}
            sockets={data.sockets || []}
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
            onOpenAgentsPopup={() => setPinnedSlot('agents')}
          />
        )}

        {tab === 'sockets' && (
          <SocketsView
            token={idToken}
            sockets={data.sockets || []}
            models={data.models}
            providers={data.providers}
            activeSessionId={activeSessionId || data.sessions[0]?.id || ''}
            latestMission={data.latestMission}
            onSocketsChange={(sockets) => setData((prev) => (prev ? { ...prev, sockets } : prev))}
            onUseSocketInChat={(sid) => {
              setJumpSocketId(sid);
              setTab('chat');
            }}
            onMissionComplete={({ session, mission, auditsAdded, cloneStats, liveAgents: nextLive }) => {
              setData((prev) =>
                prev
                  ? {
                      ...prev,
                      sessions: [session, ...prev.sessions.filter((s) => s.id !== session.id)],
                      latestMission: mission,
                      audits: [...(auditsAdded || []), ...prev.audits],
                      cloneStats: cloneStats || prev.cloneStats,
                    }
                  : prev
              );
              if (nextLive) setLiveAgents(nextLive);
              setActiveSessionId(session.id);
              setTab('chat');
            }}
          />
        )}

        {tab === 'automate' && (
          <AutomationsView
            token={idToken}
            models={data.models}
            sockets={data.sockets || []}
            memories={data.memories || []}
            automations={data.automations || []}
            automationRuns={data.automationRuns || []}
            mcpServers={data.mcpServers || []}
            goals={data.goals || []}
            skillDrafts={data.skillDrafts || []}
            onMemoriesChange={(memories) => setData((prev) => (prev ? { ...prev, memories } : prev))}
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
            onMcpServersChange={(mcpServers) => setData((prev) => (prev ? { ...prev, mcpServers } : prev))}
            onGoalsChange={(goals) => setData((prev) => (prev ? { ...prev, goals } : prev))}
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

        {tab === 'jev' && (
          <JevView
            token={idToken}
            audits={data.audits}
            jevOnline={data.jevOnline}
            jevProviderName={data.jevProviderName}
            onAuditsChange={(audits, cloneStats) =>
              setData((prev) =>
                prev ? { ...prev, audits, cloneStats: cloneStats || prev.cloneStats } : prev
              )
            }
          />
        )}

        {tab === 'secrets' && (
          <SecretRoomView
            token={idToken}
            secrets={data.secrets}
            onSecretsChange={(secrets) => setData((prev) => (prev ? { ...prev, secrets } : prev))}
          />
        )}

        {tab === 'skills' && (
          <SkillsView
            token={idToken}
            skills={data.skills}
            models={data.models}
            onSkillsChange={(skills) => setData((prev) => (prev ? { ...prev, skills } : prev))}
            onActivateSkill={(sid) => {
              setJumpSkillId(sid);
              setTab('chat');
            }}
          />
        )}

        {tab === 'vault' && (
          <VaultView
            token={idToken}
            providers={data.providers}
            jevProviderName={data.jevProviderName}
            onVaultUpdated={(providers, models, jevOnline) =>
              setData((prev) => (prev ? { ...prev, providers, models, jevOnline } : prev))
            }
          />
        )}

        {tab === 'clone' && <CloneMeshView token={idToken} stats={data.cloneStats} />}
      </main>

      {/* Collapsed Right-Edge Floating Rail with Hover/Click 3D Pop-Ups */}
      <EdgeHoverDock
        activeTab={tab}
        liveAgents={liveAgents}
        sockets={data.sockets || []}
        audits={data.audits}
        skills={data.skills}
        providers={data.providers}
        secrets={data.secrets}
        cloneStats={data.cloneStats}
        pinnedSlot={pinnedSlot}
        onPinSlot={setPinnedSlot}
        onSelectTab={(next) => {
          setTab(next);
          setPinnedSlot(null);
        }}
        onControlAgent={handleControlAgent}
      />

      {/* Clean Mobile Bottom Dock */}
      <nav className="mobile-dock" aria-label="Mobile navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              className={`mobile-dock-btn ${tab === item.id ? 'active' : ''}`}
              onClick={() => setTab(item.id)}
            >
              <Icon size={18} />
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
