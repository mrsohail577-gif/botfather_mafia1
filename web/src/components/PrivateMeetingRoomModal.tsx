import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Mic,
  MicOff,
  PhoneOff,
  RotateCcw,
  Send,
  ShieldCheck,
  UserCheck,
  Volume2,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type {
  BudgetSummary,
  CompanyEmployee,
  LiveAgentSnapshot,
  MeetingRoomState,
  PersonalMemory,
  Skill,
  UpgradeProposal,
} from '../types';

type VoiceState = 'idle' | 'listening' | 'thinking' | 'speaking';

interface Props {
  open: boolean;
  token: string;
  initialTargetId?: string;
  activeMeeting?: MeetingRoomState | null;
  employees: CompanyEmployee[];
  onClose: () => void;
  onLiveUpdate: (snap: LiveAgentSnapshot) => void;
  onBudgetUpdate?: (budget: BudgetSummary) => void;
  onProposalsUpdate?: (proposals: UpgradeProposal[], skills?: Skill[], memories?: PersonalMemory[]) => void;
}

interface BrowserSpeechRecognition extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

function getSpeechRecognitionCtor(): (new () => BrowserSpeechRecognition) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function splitSpeechChunks(rawText: string): { clean: string; chunks: string[] } {
  const clean = rawText
    .replace(/```[\s\S]*?```/g, ' Code details saved in transcript. ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*#_`>~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1400);
  if (!clean) return { clean: '', chunks: [] };

  const sentences = clean.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [clean];
  const chunks: string[] = [];
  let buf = '';
  for (const s of sentences) {
    const part = s.trim();
    if (!part) continue;
    if ((buf + ' ' + part).trim().length <= 175) {
      buf = (buf ? buf + ' ' : '') + part;
    } else {
      if (buf) chunks.push(buf);
      buf = part.slice(0, 175);
    }
  }
  if (buf) chunks.push(buf);
  return { clean, chunks };
}

function pickDefaultVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  if (!voices.length) return null;
  const english = voices.filter((v) => v.lang && v.lang.toLowerCase().startsWith('en'));
  const pool = english.length ? english : voices;
  return (
    pool.find((v) => /google|natural|neural|samantha|daniel|serena|aria|jenny|en-gb|en_gb/i.test(v.name)) ||
    pool.find((v) => v.default) ||
    pool[0] ||
    null
  );
}

/**
 * Private Meeting Room — Room-Owned 100% Free Two-Way Voice Studio.
 * HR-01 summons any employee (CEO, Eng-01, Intel-01, Mr. Alpha-1, Jev-01, or custom hires) into
 * this private room so the Founder can speak naturally one-to-one using free local browser
 * SpeechRecognition + SpeechSynthesis (zero paid TTS API cost), then close with an HR 1-4 bullet debrief.
 */
export const PrivateMeetingRoomModal: React.FC<Props> = ({
  open,
  token,
  initialTargetId = 'ceo',
  activeMeeting = null,
  employees,
  onClose,
  onLiveUpdate,
  onBudgetUpdate,
  onProposalsUpdate,
}) => {
  const [targetId, setTargetId] = useState(initialTargetId || 'ceo');
  const [includeHr, setIncludeHr] = useState(true);
  const [meeting, setMeeting] = useState<MeetingRoomState | null>(null);
  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [liveTranscript, setLiveTranscript] = useState('');
  const [textDraft, setTextDraft] = useState('');
  const [autoLoop, setAutoLoop] = useState(true);
  const [speechRate, setSpeechRate] = useState(1.02);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoiceUri, setSelectedVoiceUri] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // HR-01 Debrief state after closing a meeting
  const [debriefBullets, setDebriefBullets] = useState<string[] | null>(null);
  const [debriefProposal, setDebriefProposal] = useState<UpgradeProposal | null>(null);
  const [proposalDecided, setProposalDecided] = useState('');

  const recRef = useRef<BrowserSpeechRecognition | null>(null);
  const finalBufRef = useRef('');
  const latestRef = useRef('');
  const mountedRef = useRef(true);
  const openRef = useRef(open);
  const autoLoopRef = useRef(autoLoop);
  const includeHrRef = useRef(includeHr);
  const busyRef = useRef(busy);
  const tokenRef = useRef(token);
  const activeMeetingRef = useRef<MeetingRoomState | null>(activeMeeting);
  const unlockedRef = useRef(false);
  const utterRef = useRef<SpeechSynthesisUtterance | null>(null);
  const speechSeqRef = useRef(0);
  const speakTimerRef = useRef<number | null>(null);
  const keepaliveRef = useRef<number | null>(null);
  const voicesRef = useRef<SpeechSynthesisVoice[]>([]);
  const selectedVoiceRef = useRef('');
  const rateRef = useRef(speechRate);
  const feedRef = useRef<HTMLDivElement | null>(null);
  const sendSpokenTurnRef = useRef<(text: string, fromVoice?: boolean) => Promise<void>>(async () => {});

  openRef.current = open;
  autoLoopRef.current = autoLoop;
  includeHrRef.current = includeHr;
  busyRef.current = busy;
  tokenRef.current = token;
  activeMeetingRef.current = activeMeeting;
  selectedVoiceRef.current = selectedVoiceUri;
  rateRef.current = speechRate;

  const clearTimers = () => {
    if (speakTimerRef.current !== null) {
      window.clearTimeout(speakTimerRef.current);
      speakTimerRef.current = null;
    }
    if (keepaliveRef.current !== null) {
      window.clearInterval(keepaliveRef.current);
      keepaliveRef.current = null;
    }
  };

  const stopSpeech = () => {
    speechSeqRef.current += 1;
    clearTimers();
    utterRef.current = null;
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
          window.speechSynthesis.cancel();
        }
      }
    } catch {
      // ignore
    }
  };

  const stopRec = () => {
    try {
      recRef.current?.abort();
    } catch {
      // ignore
    }
    recRef.current = null;
  };

  const unlockAudio = () => {
    if (unlockedRef.current || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      const synth = window.speechSynthesis;
      synth.resume();
      const primer = new SpeechSynthesisUtterance(' ');
      primer.volume = 0;
      primer.rate = 10;
      utterRef.current = primer;
      synth.speak(primer);
      unlockedRef.current = true;
    } catch {
      // ignore
    }
  };

  // Load free local browser / OS Voice Studio voices
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const synth = window.speechSynthesis;
    const load = () => {
      const list = synth.getVoices();
      if (list && list.length) {
        voicesRef.current = list;
        setVoices(list);
        if (!selectedVoiceRef.current) {
          const best = pickDefaultVoice(list);
          if (best) setSelectedVoiceUri(best.voiceURI);
        }
      }
    };
    load();
    synth.addEventListener?.('voiceschanged', load);
    return () => synth.removeEventListener?.('voiceschanged', load);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopRec();
      stopSpeech();
    };
  }, []);

  const summonEmployee = async (empId: string, withHr = includeHrRef.current, resumeExisting = false) => {
    setBusy(true);
    setError('');
    setNotice('');
    setDebriefBullets(null);
    setDebriefProposal(null);
    setProposalDecided('');
    try {
      const res = await apiFetch<{ meeting: MeetingRoomState; liveAgents: LiveAgentSnapshot }>(
        '/api/meeting/summon',
        tokenRef.current,
        {
          method: 'POST',
          body: JSON.stringify({
            targetAgentId: empId,
            includeHr: withHr,
            includeCeo: empId === 'ceo',
            reason: 'Private Founder 1-on-1 check-in',
            resumeExisting,
          }),
        }
      );
      if (mountedRef.current) {
        setTargetId(empId);
        setMeeting(res.meeting);
        onLiveUpdate(res.liveAgents);
      }
    } catch (err: unknown) {
      if (mountedRef.current) setError((err as Error).message);
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  // Resume active meeting for same employee or summon requested employee when modal opens
  useEffect(() => {
    if (!open) {
      stopRec();
      stopSpeech();
      setVoiceState('idle');
      setLiveTranscript('');
      return;
    }
    const desired = (initialTargetId || 'ceo').toLowerCase();
    setTargetId(desired);
    const liveActive = activeMeetingRef.current;
    if (liveActive?.active && liveActive.targetAgentId.toLowerCase() === desired) {
      setMeeting(liveActive);
      setIncludeHr(liveActive.includeHr);
      setError('');
      setNotice('');
      setDebriefBullets(null);
      setDebriefProposal(null);
      setProposalDecided('');
      return;
    }
    void summonEmployee(desired, includeHrRef.current, true);
  }, [open, initialTargetId]);

  useEffect(() => {
    feedRef.current?.scrollTo({ top: feedRef.current.scrollHeight, behavior: 'smooth' });
  }, [meeting?.transcript?.length, debriefBullets]);

  const speakReply = (rawText: string, allowAutoListen = true) => {
    const { chunks } = splitSpeechChunks(rawText);
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || !chunks.length) {
      setVoiceState('idle');
      return;
    }
    const synth = window.speechSynthesis;
    const wasBusy = synth.speaking || synth.pending;
    speechSeqRef.current += 1;
    const mySeq = speechSeqRef.current;
    clearTimers();
    utterRef.current = null;
    if (wasBusy) {
      try {
        synth.cancel();
      } catch {
        // ignore
      }
    }

    const speakAt = (idx: number) => {
      if (!mountedRef.current || !openRef.current || speechSeqRef.current !== mySeq) return;
      if (idx >= chunks.length) {
        clearTimers();
        utterRef.current = null;
        setVoiceState('idle');
        if (allowAutoListen && autoLoopRef.current && openRef.current) {
          speakTimerRef.current = window.setTimeout(() => {
            if (mountedRef.current && openRef.current && speechSeqRef.current === mySeq) {
              startListening();
            }
          }, 420);
        }
        return;
      }

      const utter = new SpeechSynthesisUtterance(chunks[idx]);
      const pool = voicesRef.current.length ? voicesRef.current : synth.getVoices();
      const chosen =
        pool.find((v) => v.voiceURI === selectedVoiceRef.current) || pickDefaultVoice(pool);
      if (chosen) {
        utter.voice = chosen;
        utter.lang = chosen.lang;
      } else {
        utter.lang = 'en-GB';
      }
      utter.rate = rateRef.current;
      utter.pitch = 1.0;
      utter.volume = 1.0;
      utterRef.current = utter;

      utter.onstart = () => {
        if (mountedRef.current && speechSeqRef.current === mySeq) setVoiceState('speaking');
      };
      utter.onend = () => {
        if (mountedRef.current && speechSeqRef.current === mySeq) speakAt(idx + 1);
      };
      utter.onerror = (ev) => {
        if (!mountedRef.current || speechSeqRef.current !== mySeq) return;
        const code = (ev as SpeechSynthesisErrorEvent)?.error || '';
        if (code === 'canceled' || code === 'interrupted') return;
        clearTimers();
        utterRef.current = null;
        setVoiceState('idle');
        setNotice('Browser paused voice playback. Click Replay to hear the response.');
      };
      try {
        synth.resume();
        synth.speak(utter);
      } catch {
        clearTimers();
        setVoiceState('idle');
      }
    };

    setVoiceState('speaking');
    keepaliveRef.current = window.setInterval(() => {
      if (speechSeqRef.current !== mySeq) {
        clearTimers();
        return;
      }
      try {
        if (synth.paused) synth.resume();
      } catch {
        // ignore
      }
    }, 3500);

    speakTimerRef.current = window.setTimeout(() => speakAt(0), wasBusy ? 110 : 30);
  };

  const sendSpokenTurn = async (text: string, fromVoice = true) => {
    const clean = text.trim();
    if (!clean || busyRef.current) return;
    setBusy(true);
    busyRef.current = true;
    setError('');
    setNotice('');
    setVoiceState('thinking');
    try {
      const res = await apiFetch<{
        reply: string;
        speakerCallsign: string;
        hrNote?: string;
        meeting: MeetingRoomState;
        liveAgents: LiveAgentSnapshot;
        budget?: BudgetSummary;
      }>('/api/meeting/speak', tokenRef.current, {
        method: 'POST',
        body: JSON.stringify({ prompt: clean, includeHr: includeHrRef.current }),
      });
      if (!mountedRef.current) return;
      setMeeting(res.meeting);
      onLiveUpdate(res.liveAgents);
      if (res.budget && onBudgetUpdate) onBudgetUpdate(res.budget);
      setLiveTranscript('');
      setTextDraft('');
      speakReply(res.reply, fromVoice);
    } catch (err: unknown) {
      if (mountedRef.current) {
        setError((err as Error).message);
        setVoiceState('idle');
      }
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };
  sendSpokenTurnRef.current = sendSpokenTurn;

  const startListening = (preservePrimer = false) => {
    if (!preservePrimer) stopSpeech();
    setNotice('');
    setError('');
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setNotice('Live microphone is unavailable in this browser. Type your message below — voice playback still works free.');
      setVoiceState('idle');
      return;
    }
    stopRec();
    finalBufRef.current = '';
    latestRef.current = '';
    setLiveTranscript('');

    const rec = new Ctor();
    rec.continuous = false;
    rec.interimResults = true;
    rec.lang = 'en-GB';

    rec.onresult = (event) => {
      let interim = '';
      let finalChunk = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        if (res.isFinal) finalChunk += res[0].transcript + ' ';
        else interim += res[0].transcript;
      }
      if (finalChunk) finalBufRef.current += finalChunk;
      const combined = (finalBufRef.current + interim).trim();
      latestRef.current = combined;
      if (mountedRef.current) setLiveTranscript(combined);
    };

    rec.onerror = (ev) => {
      if (!mountedRef.current) return;
      if (ev.error === 'not-allowed') {
        setNotice('Microphone permission blocked. Allow mic access or type below.');
      } else if (ev.error !== 'no-speech' && ev.error !== 'aborted') {
        setNotice(`Mic notice: ${ev.error}`);
      }
      setVoiceState('idle');
    };

    rec.onend = () => {
      if (!mountedRef.current) return;
      const captured = finalBufRef.current.trim() || latestRef.current.trim();
      recRef.current = null;
      if (captured) {
        void sendSpokenTurnRef.current(captured, true);
      } else {
        setVoiceState('idle');
      }
    };

    recRef.current = rec;
    setVoiceState('listening');
    try {
      rec.start();
    } catch {
      setVoiceState('idle');
    }
  };

  const handleOrbPress = () => {
    if (busy || voiceState === 'thinking') return;
    if (voiceState === 'speaking') {
      stopSpeech();
      startListening(false);
      return;
    }
    if (voiceState === 'listening') {
      try {
        recRef.current?.stop();
      } catch {
        setVoiceState('idle');
      }
      return;
    }
    unlockAudio();
    startListening(true);
  };

  const handleEndAndDebrief = async () => {
    stopRec();
    stopSpeech();
    setVoiceState('idle');
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<{
        summaryBullets: string[];
        proposal?: UpgradeProposal | null;
        upgradeProposals?: UpgradeProposal[];
        liveAgents: LiveAgentSnapshot;
        budget?: BudgetSummary;
      }>('/api/meeting/close', tokenRef.current, {
        method: 'POST',
        body: JSON.stringify({ saveProposal: true }),
      });
      onLiveUpdate(res.liveAgents);
      if (res.budget && onBudgetUpdate) onBudgetUpdate(res.budget);
      if (res.upgradeProposals && onProposalsUpdate) {
        onProposalsUpdate(res.upgradeProposals);
      }
      setDebriefBullets(res.summaryBullets || []);
      setDebriefProposal(res.proposal || null);
      setMeeting(null);
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleDecideProposal = async (approved: boolean) => {
    if (!debriefProposal) return;
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<{
        upgradeProposals: UpgradeProposal[];
        skills: Skill[];
        memories: PersonalMemory[];
        liveAgents: LiveAgentSnapshot;
      }>(`/api/hr/proposals/${debriefProposal.id}/decide`, token, {
        method: 'POST',
        body: JSON.stringify({ approved }),
      });
      onLiveUpdate(res.liveAgents);
      if (onProposalsUpdate) onProposalsUpdate(res.upgradeProposals, res.skills, res.memories);
      setProposalDecided(approved ? 'Approved & applied to company memory.' : 'Dismissed.');
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;

  const activeState: VoiceState = voiceState === 'speaking' ? 'speaking' : busy ? 'thinking' : voiceState;
  const lastReply = [...(meeting?.transcript || [])].reverse().find((t) => t.speaker !== 'founder')?.text || '';
  const englishVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('en'));
  const voiceOptions = englishVoices.length ? englishVoices : voices;

  return (
    <div
      className="cc-hq-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Private Meeting Room"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          stopRec();
          stopSpeech();
          onClose();
        }
      }}
    >
      <div
        className="cc-hq-modal"
        style={{
          maxWidth: 780,
          height: 'min(92vh, 800px)',
          display: 'grid',
          gridTemplateRows: 'auto auto 1fr auto',
          padding: 0,
        }}
      >
        {/* Seamless Header — zero horizontal lines */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            padding: '22px 26px 12px',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'grid', gap: 3 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span
                style={{
                  width: 9,
                  height: 9,
                  borderRadius: '50%',
                  background: activeState === 'speaking' ? '#F59E0B' : '#10B981',
                }}
              />
              <strong
                style={{
                  fontFamily: 'var(--font-display)',
                  fontSize: '1.18rem',
                  fontWeight: 800,
                  letterSpacing: '-0.02em',
                  color: 'var(--ink-strong)',
                }}
              >
                Private Meeting Room
              </strong>
              <span
                className="cc-mono-value"
                style={{
                  fontSize: '0.72rem',
                  padding: '3px 9px',
                  borderRadius: 999,
                  background: 'var(--surface-subtle)',
                  color: 'var(--ink-muted)',
                }}
              >
                100% Free Voice Studio
              </span>
            </div>
            <span style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
              {meeting
                ? `1-on-1 with ${meeting.targetCallsign} (${meeting.targetName})${includeHr && meeting.targetAgentId !== 'hr' ? ' · HR-01 witnessing' : ''}`
                : 'Select any company employee for a private spoken briefing'}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {meeting && (
              <button
                type="button"
                className="cc-btn cc-btn-accent cc-action-compact"
                disabled={busy}
                onClick={() => void handleEndAndDebrief()}
              >
                <PhoneOff size={13} aria-hidden="true" />
                <span>End &amp; HR Debrief</span>
              </button>
            )}
            <button
              type="button"
              className="bm-icon-btn"
              aria-label="Close Private Meeting Room"
              onClick={() => {
                stopRec();
                stopSpeech();
                onClose();
              }}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Seamless Summon + Free Voice Studio Bar */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            flexWrap: 'wrap',
            padding: '8px 26px 16px',
          }}
        >
          <select
            aria-label="Summon employee into Private Meeting Room"
            className="bm-quiet-select"
            value={targetId}
            disabled={busy}
            onChange={(e) => void summonEmployee(e.target.value, includeHr)}
          >
            {(employees.length > 0
              ? employees
              : [
                  { id: 'ceo', callsign: 'CEO · Botfather', name: 'Botfather CEO', roomId: 'executive' },
                  { id: 'hr', callsign: 'HR-01', name: 'HR Director', roomId: 'executive' },
                  { id: 'coder', callsign: 'Eng-01', name: 'Engineer', roomId: 'engineering' },
                ]
            ).map((emp) => (
              <option key={emp.id} value={emp.id}>
                Summon: {emp.callsign} ({emp.roomId})
              </option>
            ))}
          </select>

          <button
            type="button"
            className={`cc-btn cc-action-compact ${includeHr ? 'cc-btn-primary' : ''}`}
            onClick={() => setIncludeHr((v) => !v)}
            title="HR-01 quietly takes notes and distills 1-4 bullet lessons at meeting close"
          >
            <UserCheck size={13} aria-hidden="true" />
            <span>HR-01 Witness: {includeHr ? 'On' : 'Off'}</span>
          </button>

          {voiceOptions.length > 0 && (
            <select
              aria-label="Free Voice Studio voice"
              className="bm-quiet-select"
              style={{ maxWidth: 190 }}
              value={selectedVoiceUri}
              onChange={(e) => setSelectedVoiceUri(e.target.value)}
            >
              {voiceOptions.slice(0, 24).map((v) => (
                <option key={v.voiceURI} value={v.voiceURI}>
                  Voice: {v.name}
                </option>
              ))}
            </select>
          )}

          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: '0.76rem',
              color: 'var(--ink-muted)',
              fontFamily: 'var(--font-mono)',
            }}
          >
            <span>{speechRate.toFixed(2)}x</span>
            <input
              type="range"
              min={0.85}
              max={1.3}
              step={0.05}
              value={speechRate}
              onChange={(e) => setSpeechRate(Number(e.target.value))}
              style={{ width: 64 }}
              aria-label="Voice speed"
            />
          </label>
        </div>

        {/* Body: Live Voice Stage + Transcript OR HR-01 Debrief Card */}
        <div
          ref={feedRef}
          style={{
            overflowY: 'auto',
            padding: '10px 26px 20px',
            display: 'grid',
            gap: 18,
            alignContent: 'start',
          }}
        >
          {error && (
            <div
              role="alert"
              style={{
                padding: '10px 14px',
                borderRadius: 12,
                background: 'color-mix(in srgb, #E11D48 10%, transparent)',
                outline: '1px dashed #E11D48',
                color: '#E11D48',
                fontSize: '0.84rem',
              }}
            >
              {error}
            </div>
          )}

          {notice && (
            <div
              style={{
                padding: '10px 14px',
                borderRadius: 12,
                background: 'var(--surface-subtle)',
                color: 'var(--ink-muted)',
                fontSize: '0.82rem',
              }}
            >
              {notice}
            </div>
          )}

          {/* HR-01 Post-Meeting 1-4 Bullet Debrief */}
          {debriefBullets && (
            <div
              style={{
                padding: '20px 22px',
                borderRadius: 18,
                background: 'var(--surface-subtle)',
                display: 'grid',
                gap: 12,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <ShieldCheck size={17} color="#10B981" aria-hidden="true" />
                <strong style={{ fontFamily: 'var(--font-display)', fontSize: '0.98rem', color: 'var(--ink-strong)' }}>
                  HR-01 Meeting Debrief
                </strong>
              </div>
              <div style={{ display: 'grid', gap: 8 }}>
                {debriefBullets.map((b, i) => (
                  <div key={i} style={{ fontSize: '0.88rem', color: 'var(--ink-strong)', lineHeight: 1.5 }}>
                    {b}
                  </div>
                ))}
              </div>

              {debriefProposal && !proposalDecided && (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', paddingTop: 6 }}>
                  <button
                    type="button"
                    className="cc-btn cc-btn-primary cc-action-compact"
                    disabled={busy}
                    onClick={() => void handleDecideProposal(true)}
                  >
                    <Check size={14} aria-hidden="true" />
                    <span>Approve Lesson for {debriefProposal.targetName}</span>
                  </button>
                  <button
                    type="button"
                    className="cc-btn cc-action-compact"
                    disabled={busy}
                    onClick={() => void handleDecideProposal(false)}
                  >
                    <span>Dismiss</span>
                  </button>
                </div>
              )}

              {proposalDecided && (
                <div style={{ fontSize: '0.82rem', color: '#10B981', fontWeight: 600 }}>{proposalDecided}</div>
              )}
            </div>
          )}

          {/* Voice Orb Centerpiece (while meeting is active) */}
          {meeting && (
            <div
              style={{
                display: 'grid',
                justifyItems: 'center',
                gap: 12,
                padding: '12px 0 6px',
              }}
            >
              <div className={`bm-voice-orb-wrap ${activeState}`} style={{ transform: 'scale(0.84)' }}>
                <div className="bm-voice-halo" />
                <button
                  type="button"
                  className={`bm-voice-orb ${activeState}`}
                  onClick={handleOrbPress}
                  aria-label="Tap to speak in Private Meeting Room"
                >
                  {activeState === 'idle' ? (
                    <Mic size={38} strokeWidth={2.1} />
                  ) : (
                    <div className="bm-voice-dots" aria-hidden="true">
                      <span className="bm-voice-dot" />
                      <span className="bm-voice-dot" />
                      <span className="bm-voice-dot" />
                      <span className="bm-voice-dot" />
                    </div>
                  )}
                </button>
              </div>

              <div style={{ fontSize: '0.84rem', color: 'var(--ink-muted)', textAlign: 'center' }}>
                {activeState === 'listening'
                  ? liveTranscript || `Listening to you for ${meeting.targetCallsign}...`
                  : activeState === 'thinking'
                  ? `${meeting.targetCallsign} is responding...`
                  : activeState === 'speaking'
                  ? `${meeting.targetCallsign} is speaking — tap orb to interrupt`
                  : `Tap the orb to talk directly with ${meeting.targetCallsign}`}
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                <button
                  type="button"
                  className="cc-btn cc-action-compact"
                  disabled={!lastReply || activeState === 'thinking'}
                  onClick={() => {
                    unlockAudio();
                    speakReply(lastReply, false);
                  }}
                >
                  <RotateCcw size={13} aria-hidden="true" />
                  <span>Replay</span>
                </button>
                <button
                  type="button"
                  className="cc-btn cc-action-compact"
                  onClick={() => setAutoLoop((v) => !v)}
                >
                  <Volume2 size={13} aria-hidden="true" />
                  <span>Auto-listen: {autoLoop ? 'On' : 'Off'}</span>
                </button>
                {activeState !== 'idle' && (
                  <button
                    type="button"
                    className="cc-btn cc-action-compact"
                    onClick={() => {
                      stopRec();
                      stopSpeech();
                      setVoiceState('idle');
                    }}
                  >
                    <MicOff size={13} aria-hidden="true" />
                    <span>Stop</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Live Transcript Bubbles — pure tonal contrast, zero divider lines */}
          {meeting && meeting.transcript.length > 0 && (
            <div style={{ display: 'grid', gap: 10 }}>
              {meeting.transcript.map((turn, idx) => {
                const isFounder = turn.speaker === 'founder';
                return (
                  <div
                    key={idx}
                    style={{
                      justifySelf: isFounder ? 'end' : 'start',
                      maxWidth: '88%',
                      padding: '12px 16px',
                      borderRadius: 16,
                      background: isFounder ? 'var(--accent-soft)' : 'var(--surface-subtle)',
                      display: 'grid',
                      gap: 4,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        fontSize: '0.72rem',
                        fontFamily: 'var(--font-mono)',
                        color: 'var(--ink-soft)',
                      }}
                    >
                      <strong style={{ color: 'var(--ink-strong)' }}>{turn.callsign}</strong>
                      <span>{turn.timestamp}</span>
                    </div>
                    <div style={{ fontSize: '0.88rem', color: 'var(--ink-strong)', lineHeight: 1.55 }}>
                      {turn.text}
                    </div>
                    {turn.hrNote && (
                      <div style={{ fontSize: '0.75rem', color: 'var(--ink-muted)', marginTop: 2 }}>
                        {turn.hrNote}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Seamless Text Fallback Composer (works even when mic is unavailable) */}
        {meeting && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              unlockAudio();
              void sendSpokenTurn(textDraft, false);
            }}
            style={{
              display: 'flex',
              gap: 10,
              padding: '12px 26px 22px',
              background: 'var(--surface)',
            }}
          >
            <input
              type="text"
              className="input-3d"
              placeholder={`Speak or type privately to ${meeting.targetCallsign}...`}
              value={textDraft}
              onChange={(e) => setTextDraft(e.target.value)}
              disabled={busy}
            />
            <button
              type="submit"
              className="cc-btn cc-btn-primary cc-action-compact"
              disabled={busy || !textDraft.trim()}
              aria-label="Send message in Private Meeting Room"
            >
              <Send size={14} aria-hidden="true" />
              <span>Send</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
