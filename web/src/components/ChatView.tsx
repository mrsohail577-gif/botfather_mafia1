import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowDown, Menu, Mic, SlidersHorizontal, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  classifyCommandError,
  classifyMessageIssue,
  classifyVoiceError,
  type ClassifiedError,
  type CommandFixAction,
} from '../lib/commandErrors';
import {
  formatAuditPassHeading,
  formatQualitySummary,
  formatTodaySpend,
  getActiveWorkers,
  getLiveThinkingLine,
  hasWorkerProviderOnline,
  resolveAssistantSpeaker,
  rewriteBackendJargon,
  sanitizeAssistantContent,
  sanitizeAuditReport,
  sanitizePrelaunchBrief,
  translateRoomName,
  translateSocketOptionLabel,
  translateToolName,
  translateWorkerName,
} from '../lib/plainEnglish';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion';
import { useVoiceCapture } from '../hooks/useVoiceCapture';
import type {
  BudgetSummary,
  ChatSession,
  CloneStats,
  JevAuditRecord,
  LiveAgentSnapshot,
  ModelSocket,
  NavTab,
  PendingApproval,
  ProviderStatus,
  Skill,
  ThemeMode,
} from '../types';
import { CommandNavDrawer } from './command/CommandNavDrawer';
import {
  COMMAND_TOOL_CATALOG,
  CommandOptionsSheet,
} from './command/CommandOptionsSheet';
import { CommandSidePanel } from './command/CommandSidePanel';
import { MarkdownContent, StreamingMarkdown } from './command/MarkdownContent';
import { ThinkingIndicator } from './command/ThinkingIndicator';
import { VoiceWaveform } from './command/VoiceWaveform';

export interface ChatViewProps {
  token: string;
  tab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  userEmail: string;
  onSignOut: () => void | Promise<void>;
  onReauthenticate: () => Promise<string | null>;

  sessions: ChatSession[];
  activeSessionId: string;
  models: string[];
  skills: Skill[];
  sockets: ModelSocket[];
  providers: ProviderStatus[];
  budget: BudgetSummary | null;
  liveAgents: LiveAgentSnapshot;
  jevOnline: boolean;
  jevProviderName: string;

  jumpSkillId: string;
  jumpSocketId: string;
  onConsumeJumpSkill: () => void;
  onConsumeJumpSocket: () => void;

  onSelectSession: (id: string) => void;
  onUpsertSession: (session: ChatSession) => void;
  onSessionsChange: (sessions: ChatSession[]) => void;
  onAuditsAdded: (audits: JevAuditRecord[], cloneStats?: CloneStats) => void;
  onLiveAgentsUpdate: (snapshot: LiveAgentSnapshot) => void;
  onBudgetUpdate: (budget: BudgetSummary) => void;
  onRefreshBudget: () => Promise<void>;
  onBusyChange: (busy: boolean) => void;
  onControlAgent: (agentId: string, action: 'pause' | 'resume' | 'steer', note?: string) => Promise<void>;

  legacyModalOpen: boolean;
  onOpenVault: (section?: 'budget' | 'keys' | 'jev' | 'secrets' | 'clone') => void;
  onOpenInspector: () => void;
  onOpenCompanyMap: (focusEmployeeId?: string) => void;
  onOpenMeetingRoom: (employeeId?: string) => void;
}

const DESKTOP_NAV_ITEMS: Array<{ id: NavTab; label: string }> = [
  { id: 'command', label: 'Command' },
  { id: 'missions', label: 'Missions' },
  { id: 'brain', label: 'Brain' },
  { id: 'vault', label: 'Vault' },
];

export const ChatView: React.FC<ChatViewProps> = ({
  token,
  tab,
  onSelectTab,
  theme,
  onToggleTheme,
  userEmail,
  onSignOut,
  onReauthenticate,
  sessions,
  activeSessionId,
  models,
  skills,
  sockets,
  providers,
  budget,
  liveAgents,
  jevOnline,
  jumpSkillId,
  jumpSocketId,
  onConsumeJumpSkill,
  onConsumeJumpSocket,
  onSelectSession,
  onUpsertSession,
  onSessionsChange,
  onAuditsAdded,
  onLiveAgentsUpdate,
  onBudgetUpdate,
  onRefreshBudget,
  onBusyChange,
  onControlAgent,
  legacyModalOpen,
  onOpenVault,
  onOpenInspector,
  onOpenCompanyMap,
  onOpenMeetingRoom,
}) => {
  const activeSession = sessions.find((s) => s.id === activeSessionId) || sessions[0];
  const reducedMotion = usePrefersReducedMotion();

  const [workerChoice, setWorkerChoice] = useState(activeSession?.workerModel || 'Auto-Route');
  const [skillId, setSkillId] = useState(activeSession?.skillId || '');
  const [socketId, setSocketId] = useState('');

  const [agentMode, setAgentMode] = useState(true);
  const [requireApproval, setRequireApproval] = useState(true);
  const [maxSteps, setMaxSteps] = useState(6);
  const [allowedTools, setAllowedTools] = useState<string[]>(
    COMMAND_TOOL_CATALOG.map((t) => t.key)
  );
  const [autoJev, setAutoJev] = useState(true);
  const [autoRevise, setAutoRevise] = useState(true);
  const [maxRevisions, setMaxRevisions] = useState(2);

  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [thinkingPhase, setThinkingPhase] = useState<'idle' | 'thinking' | 'settled'>('idle');
  const [errorState, setErrorState] = useState<ClassifiedError | null>(null);
  const [qualityNoticeDismissed, setQualityNoticeDismissed] = useState(false);
  const [pending, setPending] = useState<PendingApproval | null>(null);

  const [optimisticTurn, setOptimisticTurn] = useState<{
    sessionId: string;
    content: string;
  } | null>(null);
  const [reconciledUserIndex, setReconciledUserIndex] = useState<number | null>(null);
  const [streamingMsgIndex, setStreamingMsgIndex] = useState<number | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState('');

  const [navOpen, setNavOpen] = useState(false);
  const [sidePanelOpen, setSidePanelOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [showLatestBtn, setShowLatestBtn] = useState(false);

  const feedScrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const isPinnedRef = useRef(true);
  const isProgrammaticScrollRef = useRef(false);
  const prevScrollTopRef = useRef(0);
  const touchStartYRef = useRef<number | null>(null);
  const settleTimerRef = useRef<number | null>(null);
  const overlaysOpenRef = useRef(false);
  const sessionActionBusyRef = useRef(false);
  overlaysOpenRef.current = optionsOpen || sidePanelOpen || navOpen;

  const voice = useVoiceCapture({
    reducedMotion,
    onError: (code) => {
      setErrorState(classifyVoiceError(code));
    },
    onAutoStop: (captured) => {
      if (!captured) return;
      setPrompt((cur) => (cur.trim() ? `${cur.trim()} ${captured}` : captured));
      window.setTimeout(() => {
        if (!overlaysOpenRef.current) {
          textareaRef.current?.focus();
        }
      }, 0);
    },
  });

  // Auto-clear mobile sidePanelOpen when resizing up to desktop (>= 960px)
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(min-width: 960px)');
    const onChange = (ev: MediaQueryListEvent) => {
      if (ev.matches) setSidePanelOpen(false);
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Sync busy state to App.tsx for consolidated 1.2s/2.5s /api/agents/live polling
  useEffect(() => {
    onBusyChange(busy);
  }, [busy, onBusyChange]);

  useEffect(() => {
    return () => {
      onBusyChange(false);
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
      }
    };
  }, [onBusyChange]);

  // Reset per-session ephemeral UI state on session switch
  useEffect(() => {
    if (activeSession) {
      setWorkerChoice(
        models.includes(activeSession.workerModel) ? activeSession.workerModel : 'Auto-Route'
      );
      setSkillId(activeSession.skillId || '');
      setPending(null);
      const msgs = activeSession.messages || [];
      const latestMsg = msgs.length > 0 ? msgs[msgs.length - 1] : null;
      setErrorState(latestMsg ? classifyMessageIssue(latestMsg) : null);
      setOptimisticTurn(null);
      setReconciledUserIndex(null);
      setStreamingMsgIndex(null);
      isPinnedRef.current = true;
      setShowLatestBtn(false);
    }
  }, [activeSession?.id]);

  // Deep-link handoff from Brain (saved instructions)
  useEffect(() => {
    if (jumpSkillId) {
      setSkillId(jumpSkillId);
      const matched = skills.find((s) => s.id === jumpSkillId);
      if (matched && models.includes(matched.defaultModel)) {
        setWorkerChoice(matched.defaultModel);
      }
      onConsumeJumpSkill();
    }
  }, [jumpSkillId]);

  // Deep-link handoff from Brain / Office map (assigned worker)
  useEffect(() => {
    if (jumpSocketId) {
      setSocketId(jumpSocketId);
      const sock = sockets.find((s) => s.id === jumpSocketId);
      if (sock) {
        if (models.includes(sock.model)) setWorkerChoice(sock.model);
        if (sock.tools?.length) setAllowedTools(sock.tools);
        setMaxSteps(sock.maxSteps || 5);
        setRequireApproval(Boolean(sock.requireApproval));
      }
      onConsumeJumpSocket();
    }
  }, [jumpSocketId]);

  // Auto-resize composer textarea cleanly up to 160px (also on returning from voice bar)
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(160, Math.max(40, el.scrollHeight))}px`;
  }, [prompt, voice.isListening]);

  const scrollToBottomSync = useCallback(() => {
    const el = feedScrollRef.current;
    if (!el) return;
    isProgrammaticScrollRef.current = true;
    el.scrollTop = el.scrollHeight;
    prevScrollTopRef.current = el.scrollTop;
    window.requestAnimationFrame(() => {
      isProgrammaticScrollRef.current = false;
    });
  }, []);

  const handleBlockRevealed = useCallback(() => {
    if (isPinnedRef.current) {
      scrollToBottomSync();
    }
  }, [scrollToBottomSync]);

  // Scroll only when user is pinned to bottom; also schedule one rAF for mount/tab-return layout
  useEffect(() => {
    if (!isPinnedRef.current) return;
    scrollToBottomSync();
    const rafId = window.requestAnimationFrame(() => {
      if (isPinnedRef.current) {
        scrollToBottomSync();
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [
    activeSession?.id,
    activeSession?.messages?.length,
    optimisticTurn?.content,
    pending?.approvalId,
    thinkingPhase,
    scrollToBottomSync,
  ]);

  // Capture-phase single-layer Escape coordination with App.tsx legacy modals
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (voice.isListening) {
        e.preventDefault();
        voice.cancel();
        window.setTimeout(() => {
          if (!overlaysOpenRef.current) {
            textareaRef.current?.focus();
          }
        }, 0);
        return;
      }
      if (legacyModalOpen) {
        // Yield to App.tsx bubble listener to close MeetingRoom / OfficeMap / LiveInspector first
        return;
      }
      if (optionsOpen) {
        e.preventDefault();
        setOptionsOpen(false);
        return;
      }
      if (sidePanelOpen) {
        e.preventDefault();
        setSidePanelOpen(false);
        return;
      }
      if (navOpen) {
        e.preventDefault();
        setNavOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [voice.isListening, voice.cancel, legacyModalOpen, optionsOpen, sidePanelOpen, navOpen]);

  const closeAllOverlays = useCallback(() => {
    setNavOpen(false);
    setSidePanelOpen(false);
    setOptionsOpen(false);
  }, []);

  const handleSelectSocket = useCallback(
    (nextSid: string) => {
      setSocketId(nextSid);
      const found = sockets.find((s) => s.id === nextSid);
      if (found) {
        if (models.includes(found.model)) setWorkerChoice(found.model);
        if (found.tools?.length) setAllowedTools(found.tools);
        setMaxSteps(found.maxSteps || 5);
        setRequireApproval(Boolean(found.requireApproval));
      }
    },
    [sockets, models]
  );

  const handleSelectSkill = useCallback(
    (nextSkillId: string) => {
      setSkillId(nextSkillId);
      const found = skills.find((sk) => sk.id === nextSkillId);
      if (found && models.includes(found.defaultModel)) {
        setWorkerChoice(found.defaultModel);
      }
    },
    [skills, models]
  );

  const toggleTool = useCallback((key: string) => {
    setAllowedTools((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  }, []);

  const handleNewSession = useCallback(async () => {
    if (busy || sessionActionBusyRef.current) return;
    sessionActionBusyRef.current = true;
    setErrorState(null);
    try {
      const created = await apiFetch<ChatSession>('/api/sessions', token, {
        method: 'POST',
        body: JSON.stringify({ title: 'New Session', workerModel: workerChoice, skillId }),
      });
      onUpsertSession(created);
      onSelectSession(created.id);
    } catch (err: unknown) {
      setErrorState(classifyCommandError(err));
    } finally {
      sessionActionBusyRef.current = false;
    }
  }, [busy, token, workerChoice, skillId, onUpsertSession, onSelectSession]);

  const handleDeleteSession = useCallback(async () => {
    if (!activeSession || busy || sessionActionBusyRef.current) return;
    sessionActionBusyRef.current = true;
    setErrorState(null);
    try {
      await apiFetch(`/api/sessions/${activeSession.id}`, token, { method: 'DELETE' });
      const remaining = sessions.filter((s) => s.id !== activeSession.id);
      if (remaining.length === 0) {
        const fresh = await apiFetch<ChatSession>('/api/sessions', token, {
          method: 'POST',
          body: JSON.stringify({ title: 'New Session' }),
        });
        onSessionsChange([fresh]);
        onSelectSession(fresh.id);
      } else {
        onSessionsChange(remaining);
        onSelectSession(remaining[0].id);
      }
    } catch (err: unknown) {
      setErrorState(classifyCommandError(err));
    } finally {
      sessionActionBusyRef.current = false;
    }
  }, [activeSession, busy, token, sessions, onSessionsChange, onSelectSession]);

  const handleExport = useCallback(() => {
    if (!activeSession) return;
    const md = (activeSession.messages || [])
      .map((m) => {
        const heading = m.role === 'user' ? 'You' : resolveAssistantSpeaker(m);
        const body =
          m.role === 'assistant'
            ? sanitizeAssistantContent(m, liveAgents, sockets)
            : m.content;
        return `### ${heading}\n${body}`;
      })
      .join('\n\n');
    const blob = new Blob([md || '# Empty conversation\n'], {
      type: 'text/markdown;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `command_session_${activeSession.id.slice(0, 8)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }, [activeSession, liveAgents, sockets]);

  const settleThinkingIndicator = useCallback(() => {
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    if (reducedMotion) {
      setThinkingPhase('idle');
      return;
    }
    setThinkingPhase('settled');
    settleTimerRef.current = window.setTimeout(() => {
      setThinkingPhase('idle');
      settleTimerRef.current = null;
    }, 200);
  }, [reducedMotion]);

  const executePromptText = useCallback(
    async (rawText: string, overrideToken?: string): Promise<void> => {
      if (!activeSession || !rawText.trim() || busy || pending) return;
      const text = rawText.trim();
      const authToken = overrideToken || token;

      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }

      setLastFailedPrompt(text);
      setErrorState(null);
      setStreamingMsgIndex(null);
      setReconciledUserIndex(null);
      setOptimisticTurn({ sessionId: activeSession.id, content: text });
      setThinkingPhase('thinking');
      setBusy(true);
      isPinnedRef.current = true;
      setShowLatestBtn(false);

      try {
        const res = await apiFetch<{
          status: 'completed' | 'approval_required';
          session: ChatSession;
          pendingApproval?: PendingApproval;
          auditsAdded?: JevAuditRecord[];
          cloneStats?: CloneStats;
          liveAgents?: LiveAgentSnapshot;
          budget?: BudgetSummary;
        }>('/api/chat/execute', authToken, {
          method: 'POST',
          body: JSON.stringify({
            sessionId: activeSession.id,
            prompt: text,
            workerChoice,
            skillId,
            socketId,
            agentMode,
            allowedTools,
            maxSteps,
            requireApproval,
            autoJev,
            autoRevise,
            maxRevisions,
            voiceMode: false,
          }),
        });

        const nextMsgs = res.session.messages || [];
        let lastUserIdx: number | null = null;
        let lastAssistantIdx: number | null = null;
        for (let i = nextMsgs.length - 1; i >= 0; i -= 1) {
          if (lastAssistantIdx === null && nextMsgs[i].role === 'assistant') {
            lastAssistantIdx = i;
          }
          if (lastUserIdx === null && nextMsgs[i].role === 'user') {
            lastUserIdx = i;
          }
          if (lastUserIdx !== null && lastAssistantIdx !== null) break;
        }

        // Reconcile optimistic turn in the same React render batch (zero duplicate/flash)
        setOptimisticTurn(null);
        setReconciledUserIndex(lastUserIdx);
        onUpsertSession(res.session);

        if (res.liveAgents) onLiveAgentsUpdate(res.liveAgents);
        if (res.budget) onBudgetUpdate(res.budget);

        if (res.status === 'approval_required' && res.pendingApproval) {
          setPending(res.pendingApproval);
          setThinkingPhase('idle');
          void onRefreshBudget();
          return;
        }

        setPending(null);
        if (res.auditsAdded?.length || res.cloneStats) {
          onAuditsAdded(res.auditsAdded || [], res.cloneStats);
        }

        if (lastAssistantIdx !== null) {
          setStreamingMsgIndex(lastAssistantIdx);
          const lastAssistant = nextMsgs[lastAssistantIdx];
          const inBandIssue = classifyMessageIssue(lastAssistant);
          if (inBandIssue) {
            setErrorState(inBandIssue);
          }
          if (
            lastAssistant.stoppedReason === 'budget_cap' ||
            lastAssistant.stoppedReason === 'timeout'
          ) {
            void onRefreshBudget();
          }
        }

        settleThinkingIndicator();
      } catch (err: unknown) {
        setOptimisticTurn(null);
        setThinkingPhase('idle');
        setPrompt((cur) => (cur.trim() ? cur : text));
        setErrorState(classifyCommandError(err));
        void onRefreshBudget();
      } finally {
        setBusy(false);
      }
    },
    [
      activeSession,
      busy,
      pending,
      token,
      workerChoice,
      skillId,
      socketId,
      agentMode,
      allowedTools,
      maxSteps,
      requireApproval,
      autoJev,
      autoRevise,
      maxRevisions,
      onUpsertSession,
      onLiveAgentsUpdate,
      onBudgetUpdate,
      onRefreshBudget,
      onAuditsAdded,
      settleThinkingIndicator,
    ]
  );

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!prompt.trim() || busy || pending) return;
    const text = prompt.trim();
    setPrompt('');
    await executePromptText(text);
  };

  const handleApproval = async (approved: boolean) => {
    if (!activeSession || !pending || busy) return;
    setBusy(true);
    setErrorState(null);
    setThinkingPhase('thinking');
    isPinnedRef.current = true;

    try {
      const res = await apiFetch<{
        status: 'completed' | 'approval_required';
        session: ChatSession;
        pendingApproval?: PendingApproval;
        auditsAdded?: JevAuditRecord[];
        cloneStats?: CloneStats;
        liveAgents?: LiveAgentSnapshot;
        budget?: BudgetSummary;
      }>('/api/chat/approve', token, {
        method: 'POST',
        body: JSON.stringify({
          approvalId: pending.approvalId,
          sessionId: activeSession.id,
          approved,
          workerChoice,
          skillId,
          requireApproval,
        }),
      });

      const nextMsgs = res.session.messages || [];
      let lastAssistantIdx: number | null = null;
      for (let i = nextMsgs.length - 1; i >= 0; i -= 1) {
        if (nextMsgs[i].role === 'assistant') {
          lastAssistantIdx = i;
          break;
        }
      }

      onUpsertSession(res.session);
      if (res.liveAgents) onLiveAgentsUpdate(res.liveAgents);
      if (res.budget) onBudgetUpdate(res.budget);

      if (res.status === 'approval_required' && res.pendingApproval) {
        setPending(res.pendingApproval);
        setThinkingPhase('idle');
        void onRefreshBudget();
      } else {
        setPending(null);
        if (res.auditsAdded?.length || res.cloneStats) {
          onAuditsAdded(res.auditsAdded || [], res.cloneStats);
        }
        if (lastAssistantIdx !== null) {
          setStreamingMsgIndex(lastAssistantIdx);
          const lastAssistant = nextMsgs[lastAssistantIdx];
          const inBandIssue = classifyMessageIssue(lastAssistant);
          if (inBandIssue) {
            setErrorState(inBandIssue);
          }
        }
        settleThinkingIndicator();
      }
    } catch (err: unknown) {
      setThinkingPhase('idle');
      setErrorState(classifyCommandError(err, { isApproval: true }));
      void onRefreshBudget();
    } finally {
      setBusy(false);
    }
  };

  const handleFixAction = useCallback(
    async (action: CommandFixAction) => {
      switch (action) {
        case 'open_vault_keys':
          closeAllOverlays();
          onOpenVault('keys');
          break;
        case 'open_vault_budget':
          closeAllOverlays();
          onOpenVault('budget');
          break;
        case 'open_vault_jev':
          closeAllOverlays();
          onOpenVault('jev');
          break;
        case 'open_meeting_hr':
          closeAllOverlays();
          onOpenMeetingRoom('hr');
          break;
        case 'switch_to_auto':
          setSocketId('');
          setWorkerChoice('Auto-Route');
          setErrorState(null);
          break;
        case 'try_again':
          setErrorState(null);
          if (lastFailedPrompt && !busy && !pending) {
            setPrompt('');
            await executePromptText(lastFailedPrompt);
          } else {
            textareaRef.current?.focus();
          }
          break;
        case 'reauthenticate': {
          const fresh = await onReauthenticate();
          if (fresh) {
            setErrorState(null);
            if (lastFailedPrompt && !busy && !pending) {
              setPrompt('');
              await executePromptText(lastFailedPrompt, fresh);
            }
          }
          break;
        }
        case 'sign_out':
          await onSignOut();
          break;
        case 'new_session':
          await handleNewSession();
          break;
        case 'dismiss_approval':
          setPending(null);
          setErrorState(null);
          break;
        case 'edit_message':
          if (lastFailedPrompt) {
            setPrompt(lastFailedPrompt);
          }
          setErrorState(null);
          textareaRef.current?.focus();
          break;
        case 'disable_quality_check':
          setAutoJev(false);
          setErrorState(null);
          break;
        case 'type_instead':
          voice.cancel();
          setErrorState(null);
          window.setTimeout(() => {
            if (!overlaysOpenRef.current) {
              textareaRef.current?.focus();
            }
          }, 0);
          break;
        case 'reload':
          window.location.reload();
          break;
        case 'dismiss':
        default:
          setErrorState(null);
          break;
      }
    },
    [
      closeAllOverlays,
      onOpenVault,
      onOpenMeetingRoom,
      lastFailedPrompt,
      busy,
      pending,
      executePromptText,
      onReauthenticate,
      onSignOut,
      handleNewSession,
      voice.cancel,
    ]
  );

  const handleFeedWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const el = feedScrollRef.current;
    if (!el || el.scrollHeight <= el.clientHeight + 48) return;
    if (e.deltaY < 0 && isPinnedRef.current) {
      isPinnedRef.current = false;
      setShowLatestBtn(true);
    }
  };

  const handleFeedTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    touchStartYRef.current = e.touches[0]?.clientY ?? null;
  };

  const handleFeedTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const el = feedScrollRef.current;
    if (!el || el.scrollHeight <= el.clientHeight + 48) return;
    if (touchStartYRef.current === null) return;
    const currentY = e.touches[0]?.clientY ?? touchStartYRef.current;
    if (currentY > touchStartYRef.current + 6 && isPinnedRef.current) {
      isPinnedRef.current = false;
      setShowLatestBtn(true);
    }
  };

  const handleFeedTouchEnd = () => {
    touchStartYRef.current = null;
  };

  const handleFeedScroll = () => {
    const el = feedScrollRef.current;
    if (!el) return;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (!isProgrammaticScrollRef.current && el.scrollTop < prevScrollTopRef.current - 2) {
      if (isPinnedRef.current) {
        isPinnedRef.current = false;
        setShowLatestBtn(true);
      }
    } else if (distFromBottom <= 48) {
      if (!isPinnedRef.current) {
        isPinnedRef.current = true;
        setShowLatestBtn(false);
      }
    }
    prevScrollTopRef.current = el.scrollTop;
  };

  const handleJumpLatest = () => {
    isPinnedRef.current = true;
    setShowLatestBtn(false);
    scrollToBottomSync();
  };

  const handleStartVoice = () => {
    if (busy || pending) return;
    setErrorState(null);
    voice.start();
  };

  const handleStopVoice = () => {
    const captured = voice.stop();
    if (captured) {
      setPrompt((cur) => (cur.trim() ? `${cur.trim()} ${captured}` : captured));
    }
    window.setTimeout(() => {
      textareaRef.current?.focus();
    }, 0);
  };

  const handleSendVoice = async () => {
    const captured = voice.stop();
    const combined = prompt.trim()
      ? captured
        ? `${prompt.trim()} ${captured}`
        : prompt.trim()
      : captured;
    if (!combined) return;
    setPrompt('');
    await executePromptText(combined);
  };

  const workerProviderReady = useMemo(
    () => hasWorkerProviderOnline(providers),
    [providers]
  );
  const activeWorkers = useMemo(() => getActiveWorkers(liveAgents), [liveAgents]);
  const spendView = useMemo(() => formatTodaySpend(budget), [budget]);
  const thinkingLine = useMemo(
    () => getLiveThinkingLine(liveAgents, pending),
    [liveAgents, pending]
  );

  const phoneStatusLabel =
    activeWorkers.length > 0
      ? `${activeWorkers.length} working`
      : spendView.compactTopBarLabel;

  const messages = activeSession?.messages || [];
  const showOptimistic =
    optimisticTurn !== null && optimisticTurn.sessionId === activeSession?.id;
  const hasAnyTurns = messages.length > 0 || showOptimistic || Boolean(pending);

  const pinnedSocket = sockets.find((s) => s.id === socketId);
  const pinnedSkill = skills.find((s) => s.id === skillId);
  const hasOverrideTags =
    Boolean(pinnedSocket) ||
    Boolean(pinnedSkill) ||
    (Boolean(workerChoice) && workerChoice !== 'Auto-Route');

  const showQualityNotice =
    workerProviderReady && autoJev && !jevOnline && !qualityNoticeDismissed;
  const canSendText = Boolean(prompt.trim()) && !busy && !pending;
  const canSendVoice = Boolean((voice.transcript || prompt).trim()) && !busy && !pending;

  const sanitizedBrief =
    pending && pending.tool === 'ceo_dispatch_plan' && pending.prelaunchBrief
      ? sanitizePrelaunchBrief(pending.prelaunchBrief)
      : null;

  return (
    <div className="cmd-root">
      <div className="cmd-layout">
        <div className="cmd-main">
          {/* Top Bar: 3 items strictly on Phone (<960px); quiet nav + menu on Desktop (>=960px) */}
          <header className="cmd-topbar">
            <div className="cmd-topbar-phone-left">
              <button
                type="button"
                className="cmd-icon-btn"
                onClick={() => {
                  setSidePanelOpen(false);
                  setOptionsOpen(false);
                  setNavOpen(true);
                }}
                aria-label="Open navigation"
              >
                <Menu size={20} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="cmd-phone-title"
                onClick={() => {
                  setNavOpen(false);
                  setSidePanelOpen(false);
                  setOptionsOpen(true);
                }}
                aria-label="Command options and conversations"
              >
                Command
              </button>
            </div>

            <button
              type="button"
              className={`cmd-phone-status${activeWorkers.length > 0 ? ' is-alive' : ''}`}
              onClick={() => {
                setNavOpen(false);
                setOptionsOpen(false);
                setSidePanelOpen(true);
              }}
              aria-label="Open active workers and today's spend"
            >
              {phoneStatusLabel}
            </button>

            <nav className="cmd-desktop-nav" aria-label="Main navigation">
              {DESKTOP_NAV_ITEMS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`cmd-desktop-nav-btn${tab === item.id ? ' is-current' : ''}`}
                  aria-current={tab === item.id ? 'page' : undefined}
                  onClick={() => onSelectTab(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </nav>

            <div className="cmd-desktop-actions">
              <button
                type="button"
                className="cmd-btn-outline"
                disabled={busy}
                onClick={() => void handleNewSession()}
              >
                New
              </button>
              <button
                type="button"
                className="cmd-btn-outline"
                onClick={() => {
                  setOptionsOpen(false);
                  setNavOpen(true);
                }}
                aria-label="Open menu"
              >
                Menu
              </button>
            </div>
          </header>

          {/* Inline Error & Dismissible Quality-Check Key Notice */}
          {(errorState || showQualityNotice) && (
            <div className="cmd-banner-stack">
              <div className="cmd-banner-inner">
                {errorState && (
                  <div className="cmd-error-banner" role="alert">
                    <div className="cmd-banner-lead">
                      <AlertCircle size={18} className="cmd-error-icon" aria-hidden="true" />
                      <span>{errorState.message}</span>
                    </div>
                    <div className="cmd-banner-actions">
                      <button
                        type="button"
                        className="cmd-fix-btn"
                        onClick={() => void handleFixAction(errorState.fixAction)}
                      >
                        {errorState.fixLabel}
                      </button>
                      {errorState.secondaryLabel && errorState.secondaryAction && (
                        <button
                          type="button"
                          className="cmd-btn-outline"
                          onClick={() =>
                            void handleFixAction(errorState.secondaryAction as CommandFixAction)
                          }
                        >
                          {errorState.secondaryLabel}
                        </button>
                      )}
                      <button
                        type="button"
                        className="cmd-icon-btn"
                        onClick={() => setErrorState(null)}
                        aria-label="Dismiss error"
                      >
                        <X size={16} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                )}

                {showQualityNotice && (
                  <div className="cmd-notice-banner" role="status">
                    <div className="cmd-banner-lead">
                      <span>Quality check key missing.</span>
                    </div>
                    <div className="cmd-banner-actions">
                      <button
                        type="button"
                        className="cmd-fix-btn"
                        onClick={() => {
                          closeAllOverlays();
                          onOpenVault('keys');
                        }}
                      >
                        Add key
                      </button>
                      <button
                        type="button"
                        className="cmd-btn-outline"
                        onClick={() => setAutoJev(false)}
                      >
                        Turn off
                      </button>
                      <button
                        type="button"
                        className="cmd-icon-btn"
                        onClick={() => setQualityNoticeDismissed(true)}
                        aria-label="Dismiss notice"
                      >
                        <X size={16} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Dedicated Scrollable Left-Aligned Chat Feed */}
          <div className="cmd-feed-wrap">
            <div
              ref={feedScrollRef}
              className="cmd-feed-scroll"
              onWheel={handleFeedWheel}
              onTouchStart={handleFeedTouchStart}
              onTouchMove={handleFeedTouchMove}
              onTouchEnd={handleFeedTouchEnd}
              onScroll={handleFeedScroll}
            >
              <div className="cmd-feed-inner">
                {!hasAnyTurns && thinkingPhase === 'idle' ? (
                  <section className="cmd-empty-state" aria-labelledby="cmd-empty-heading">
                    {!workerProviderReady ? (
                      <>
                        <h1 id="cmd-empty-heading" className="cmd-empty-title">
                          Add an AI key to start.
                        </h1>
                        <p className="cmd-empty-body">
                          Add at least one provider key in Vault so your team can answer orders.
                        </p>
                        <button
                          type="button"
                          className="cmd-btn-primary"
                          onClick={() => {
                            closeAllOverlays();
                            onOpenVault('keys');
                          }}
                        >
                          Add key
                        </button>
                      </>
                    ) : (
                      <>
                        <h1 id="cmd-empty-heading" className="cmd-empty-title">
                          Ready for your next order.
                        </h1>
                        <p className="cmd-empty-body">
                          Write what you need below, or tap the mic to speak. Active workers and
                          today&apos;s spend appear in the side panel.
                        </p>
                      </>
                    )}
                  </section>
                ) : (
                  <>
                    {messages.map((m, idx) => {
                      const isUser = m.role === 'user';
                      const lastJev =
                        !isUser && m.jev_audits && m.jev_audits.length > 0
                          ? m.jev_audits[m.jev_audits.length - 1]
                          : null;
                      const speaker = isUser ? 'You' : resolveAssistantSpeaker(m);
                      const cleanContent = isUser
                        ? m.content
                        : sanitizeAssistantContent(m, liveAgents, sockets);
                      const shouldSkipUserAnim = isUser && idx === reconciledUserIndex;

                      return (
                        <article
                          key={idx}
                          className={`cmd-turn ${isUser ? 'cmd-turn-user' : 'cmd-turn-assistant'}`}
                          data-reconciled={shouldSkipUserAnim ? 'true' : undefined}
                        >
                          <div className="cmd-speaker">{speaker}</div>

                          {isUser ? (
                            <div className="cmd-user-body">{cleanContent}</div>
                          ) : (
                            <div className="cmd-assistant-body">
                              <StreamingMarkdown
                                content={cleanContent}
                                animate={idx === streamingMsgIndex}
                                reducedMotion={reducedMotion}
                                onBlockRevealed={handleBlockRevealed}
                              />

                              {(Boolean(m.delegation?.rooms?.length) ||
                                Boolean(m.reasoning) ||
                                Boolean(m.trace?.length) ||
                                Boolean(m.jev_audits?.length)) && (
                                <div className="cmd-disclosures">
                                  {m.delegation && m.delegation.rooms?.length > 0 && (
                                    <details className="cmd-disclosure">
                                      <summary>
                                        Team summary ({m.delegation.rooms.length}{' '}
                                        {m.delegation.rooms.length === 1 ? 'worker' : 'workers'})
                                      </summary>
                                      <div className="cmd-disclosure-body">
                                        {m.delegation.planSummary && (
                                          <div>{rewriteBackendJargon(m.delegation.planSummary)}</div>
                                        )}
                                        {m.delegation.rooms.map((rm, rIdx) => (
                                          <div
                                            key={`${rm.id}-${rIdx}`}
                                            className="cmd-disclosure-item"
                                          >
                                            <div className="cmd-disclosure-heading">
                                              {translateWorkerName(rm.id || rm.callsign, 'Worker')} (
                                              {translateRoomName(rm.roomId)})
                                            </div>
                                            <div>
                                              {rm.ok ? 'Completed' : 'Stopped'} with{' '}
                                              {rewriteBackendJargon(rm.model)}
                                            </div>
                                            {rm.subtask && (
                                              <div>{rewriteBackendJargon(rm.subtask)}</div>
                                            )}
                                          </div>
                                        ))}
                                      </div>
                                    </details>
                                  )}

                                  {m.reasoning && (
                                    <details className="cmd-disclosure">
                                      <summary>Reasoning</summary>
                                      <div className="cmd-disclosure-body">
                                        <MarkdownContent
                                          content={rewriteBackendJargon(m.reasoning)}
                                        />
                                      </div>
                                    </details>
                                  )}

                                  {m.trace && m.trace.length > 0 && (
                                    <details className="cmd-disclosure">
                                      <summary>Work log ({m.trace.length})</summary>
                                      <div className="cmd-disclosure-body">
                                        {m.trace.map((st, sIdx) => (
                                          <div
                                            key={`${st.step}-${st.tool}-${sIdx}`}
                                            className="cmd-disclosure-item"
                                          >
                                            <div className="cmd-disclosure-heading">
                                              Step {st.step}: {translateToolName(st.tool)} (
                                              {st.ok ? 'Done' : 'Stopped'})
                                            </div>
                                            <pre className="cmd-disclosure-pre">
                                              {JSON.stringify(st.args, null, 2)}
                                            </pre>
                                            {st.output && (
                                              <pre className="cmd-disclosure-pre">
                                                {st.output.slice(0, 2200)}
                                              </pre>
                                            )}
                                          </div>
                                        ))}
                                      </div>
                                    </details>
                                  )}

                                  {m.jev_audits && m.jev_audits.length > 0 && lastJev && (
                                    <details className="cmd-disclosure">
                                      <summary>{formatQualitySummary(lastJev)}</summary>
                                      <div className="cmd-disclosure-body">
                                        {m.jev_audits.map((audit, aIdx) => (
                                          <div key={aIdx} className="cmd-disclosure-item">
                                            <div className="cmd-disclosure-heading">
                                              {formatAuditPassHeading(audit, aIdx)}
                                            </div>
                                            <MarkdownContent
                                              content={sanitizeAuditReport(
                                                audit.report || audit.notes || ''
                                              )}
                                            />
                                          </div>
                                        ))}
                                      </div>
                                    </details>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </article>
                      );
                    })}

                    {/* Optimistic user turn during in-flight send */}
                    {showOptimistic && optimisticTurn && (
                      <article className="cmd-turn cmd-turn-user cmd-turn-enter">
                        <div className="cmd-speaker">You</div>
                        <div className="cmd-user-body">{optimisticTurn.content}</div>
                      </article>
                    )}

                    {/* Pending approval block — sole accented CTA while Send is disabled */}
                    {pending && sanitizedBrief ? (
                      <section className="cmd-approval" aria-label="Team plan approval">
                        <div className="cmd-approval-head">
                          <h2 className="cmd-approval-title">{sanitizedBrief.title}</h2>
                          {sanitizedBrief.costBand && (
                            <span className="cmd-approval-sub">
                              Estimated {sanitizedBrief.costBand}
                            </span>
                          )}
                        </div>
                        <ul className="cmd-approval-list">
                          {sanitizedBrief.bullets.map((bullet, bIdx) => (
                            <li key={bIdx}>{bullet}</li>
                          ))}
                        </ul>
                        <div className="cmd-approval-actions">
                          <button
                            type="button"
                            className="cmd-btn-primary"
                            disabled={busy}
                            onClick={() => void handleApproval(true)}
                          >
                            Approve and start
                          </button>
                          <button
                            type="button"
                            className="cmd-btn-outline"
                            disabled={busy}
                            onClick={() => void handleApproval(false)}
                          >
                            Hold
                          </button>
                        </div>
                      </section>
                    ) : pending ? (
                      <section className="cmd-approval" aria-label="Action approval">
                        <div className="cmd-approval-head">
                          <h2 className="cmd-approval-title">
                            Approval needed: {translateToolName(pending.tool)}
                          </h2>
                          <span className="cmd-approval-sub">
                            {translateWorkerName(
                              pending.socketId || pending.callsign,
                              'Worker'
                            )}{' '}
                            (Step {pending.step})
                          </span>
                        </div>
                        <pre className="cmd-disclosure-pre">
                          {JSON.stringify(pending.args, null, 2)}
                        </pre>
                        <div className="cmd-approval-actions">
                          <button
                            type="button"
                            className="cmd-btn-primary"
                            disabled={busy}
                            onClick={() => void handleApproval(true)}
                          >
                            Approve action
                          </button>
                          <button
                            type="button"
                            className="cmd-btn-outline"
                            disabled={busy}
                            onClick={() => void handleApproval(false)}
                          >
                            Skip
                          </button>
                        </div>
                      </section>
                    ) : null}

                    {/* Calm Breathing Thinking Indicator */}
                    {thinkingPhase !== 'idle' && (
                      <ThinkingIndicator
                        statusText={thinkingLine}
                        state={thinkingPhase === 'thinking' ? 'thinking' : 'settled'}
                      />
                    )}
                  </>
                )}
              </div>
            </div>

            {showLatestBtn && hasAnyTurns && (
              <button
                type="button"
                className="cmd-latest-btn"
                onClick={handleJumpLatest}
                aria-label="Scroll to latest message"
              >
                <ArrowDown size={15} aria-hidden="true" />
                <span>Latest</span>
              </button>
            )}
          </div>

          {/* Bottom-Docked Flat Composer + In-Place Real-Voice Capture */}
          <div className="cmd-composer-dock">
            <div className="cmd-composer-inner">
              {hasOverrideTags && (
                <div className="cmd-override-tags" aria-label="Active overrides">
                  {pinnedSocket && (
                    <span className="cmd-override-tag">
                      <span>Worker: {translateSocketOptionLabel(pinnedSocket)}</span>
                      <button
                        type="button"
                        className="cmd-override-remove"
                        onClick={() => setSocketId('')}
                        aria-label="Reset assigned worker to Auto-assign"
                      >
                        <X size={14} aria-hidden="true" />
                      </button>
                    </span>
                  )}
                  {workerChoice && workerChoice !== 'Auto-Route' && (
                    <span className="cmd-override-tag">
                      <span>Model: {workerChoice}</span>
                      <button
                        type="button"
                        className="cmd-override-remove"
                        onClick={() => setWorkerChoice('Auto-Route')}
                        aria-label="Reset model to Auto-Route"
                      >
                        <X size={14} aria-hidden="true" />
                      </button>
                    </span>
                  )}
                  {pinnedSkill && (
                    <span className="cmd-override-tag">
                      <span>Instructions: {pinnedSkill.name}</span>
                      <button
                        type="button"
                        className="cmd-override-remove"
                        onClick={() => setSkillId('')}
                        aria-label="Clear saved instructions"
                      >
                        <X size={14} aria-hidden="true" />
                      </button>
                    </span>
                  )}
                </div>
              )}

              <div className="cmd-composer-box">
                {voice.isListening ? (
                  <div className="cmd-voice-bar-wrap" role="region" aria-label="Voice input">
                    <div className="cmd-voice-top">
                      <VoiceWaveform
                        barRefs={voice.barRefs}
                        reducedMotion={reducedMotion}
                        listening={voice.isListening}
                      />
                      <div
                        className={`cmd-voice-transcript${voice.transcript ? '' : ' is-placeholder'}`}
                        aria-live="polite"
                      >
                        {voice.transcript || 'Listening...'}
                      </div>
                    </div>
                    <div className="cmd-voice-actions">
                      <button
                        type="button"
                        className="cmd-btn-outline"
                        onClick={handleStopVoice}
                      >
                        Stop
                      </button>
                      <button
                        type="button"
                        className="cmd-btn-primary"
                        disabled={!canSendVoice}
                        onClick={() => void handleSendVoice()}
                      >
                        Send
                      </button>
                    </div>
                  </div>
                ) : (
                  <form className="cmd-composer-form" onSubmit={(e) => void handleSend(e)}>
                    <textarea
                      ref={textareaRef}
                      className="cmd-textarea"
                      value={prompt}
                      onChange={(e) => setPrompt(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          void handleSend();
                        }
                      }}
                      placeholder={
                        pending
                          ? 'Review the pending approval above to continue...'
                          : 'Give an order...'
                      }
                      aria-label="Order message"
                      disabled={busy || Boolean(pending)}
                      rows={1}
                    />

                    <div className="cmd-composer-controls">
                      <div className="cmd-composer-left">
                        <button
                          type="button"
                          className="cmd-composer-tool-btn"
                          onClick={() => {
                            setNavOpen(false);
                            setSidePanelOpen(false);
                            setOptionsOpen(true);
                          }}
                          aria-label="Open options"
                        >
                          <SlidersHorizontal size={16} aria-hidden="true" />
                          <span>Options</span>
                        </button>

                        <button
                          type="button"
                          className="cmd-icon-btn"
                          disabled={busy || Boolean(pending)}
                          onClick={handleStartVoice}
                          aria-label="Speak an order"
                          title="Speak an order"
                        >
                          <Mic size={19} aria-hidden="true" />
                        </button>
                      </div>

                      <button
                        type="submit"
                        className="cmd-btn-primary"
                        disabled={!canSendText}
                      >
                        Send
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Slim Side Panel (Persistent Right Rail on Desktop, Slide-In Sheet on Phone) */}
        <CommandSidePanel
          mobileOpen={sidePanelOpen}
          onCloseMobile={() => setSidePanelOpen(false)}
          liveAgents={liveAgents}
          sockets={sockets}
          budget={budget}
          hasWorkerProviderOnline={workerProviderReady}
          onControlAgent={onControlAgent}
          onOpenVaultKeys={() => {
            closeAllOverlays();
            onOpenVault('keys');
          }}
          onOpenVaultBudget={() => {
            closeAllOverlays();
            onOpenVault('budget');
          }}
          onOpenCompanyMap={(empId) => {
            closeAllOverlays();
            onOpenCompanyMap(empId);
          }}
          onRefreshBudget={onRefreshBudget}
        />
      </div>

      {/* Navigation Drawer */}
      <CommandNavDrawer
        open={navOpen}
        onClose={() => setNavOpen(false)}
        tab={tab}
        onSelectTab={(nextTab) => {
          closeAllOverlays();
          onSelectTab(nextTab);
        }}
        theme={theme}
        onToggleTheme={onToggleTheme}
        userEmail={userEmail}
        onSignOut={onSignOut}
        onOpenCompanyMap={(empId) => {
          closeAllOverlays();
          onOpenCompanyMap(empId);
        }}
        onOpenMeetingRoom={(empId) => {
          closeAllOverlays();
          onOpenMeetingRoom(empId);
        }}
        onOpenInspector={() => {
          closeAllOverlays();
          onOpenInspector();
        }}
        voiceTargetId={socketId || 'ceo'}
      />

      {/* Conversations & Run Options Sheet */}
      <CommandOptionsSheet
        open={optionsOpen}
        onClose={() => setOptionsOpen(false)}
        busy={busy}
        hasPendingApproval={Boolean(pending)}
        sessions={sessions}
        activeSessionId={activeSession?.id || ''}
        onSelectSession={onSelectSession}
        onNewSession={handleNewSession}
        onExportSession={handleExport}
        onDeleteSession={handleDeleteSession}
        sockets={sockets}
        socketId={socketId}
        onSelectSocket={handleSelectSocket}
        models={models}
        workerChoice={workerChoice}
        onSelectModel={setWorkerChoice}
        skills={skills}
        skillId={skillId}
        onSelectSkill={handleSelectSkill}
        agentMode={agentMode}
        onToggleAgentMode={() => setAgentMode((v) => !v)}
        requireApproval={requireApproval}
        onToggleRequireApproval={() => setRequireApproval((v) => !v)}
        autoJev={autoJev}
        onToggleAutoJev={() => setAutoJev((v) => !v)}
        autoRevise={autoRevise}
        onToggleAutoRevise={() => setAutoRevise((v) => !v)}
        allowedTools={allowedTools}
        onToggleTool={toggleTool}
        maxSteps={maxSteps}
        onChangeMaxSteps={setMaxSteps}
        maxRevisions={maxRevisions}
        onChangeMaxRevisions={setMaxRevisions}
        onCheckTeamStatus={() => void executePromptText('/status')}
      />
    </div>
  );
};
