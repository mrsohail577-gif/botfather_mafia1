import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, RotateCcw, Volume2, X } from 'lucide-react';

export type VoiceState = 'idle' | 'listening' | 'thinking' | 'speaking';

interface Props {
  open: boolean;
  busy: boolean;
  chatError?: string;
  lastAssistantReply?: string;
  onClose: () => void;
  onSubmitVoicePrompt: (text: string) => Promise<string | null>;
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

/** Clean markdown and split text into natural ~170-char sentence chunks to avoid Chrome's 15s TTS cutoff. */
function splitSpeechChunks(rawText: string): { clean: string; chunks: string[] } {
  const clean = rawText
    .replace(/```[\s\S]*?```/g, ' Code block ready in chat. ')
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
      if (part.length <= 175) {
        buf = part;
      } else {
        // Hard-wrap very long run-on sentences cleanly at word boundaries
        const words = part.split(' ');
        let line = '';
        for (const w of words) {
          if ((line + ' ' + w).trim().length <= 170) {
            line = (line ? line + ' ' : '') + w;
          } else {
            if (line) chunks.push(line);
            line = w;
          }
        }
        buf = line;
      }
    }
  }
  if (buf) chunks.push(buf);
  return { clean, chunks };
}

function pickBestVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  if (!voices.length) return null;
  const english = voices.filter((v) => v.lang && v.lang.toLowerCase().startsWith('en'));
  const pool = english.length ? english : voices;
  const preferred = pool.find((v) =>
    /google|natural|neural|samantha|daniel|serena|aria|jenny|en-gb|en_gb/i.test(v.name)
  );
  return preferred || pool.find((v) => v.default) || pool[0] || null;
}

/**
 * Speak & Listen Mode:
 * Big round tactile 3D orb that pops when speaking (Amber Glow) and transforms
 * into bouncy animated dots when listening (Sage Green) or thinking (Walnut).
 *
 * Hardened against Chrome/Android/Safari SpeechSynthesis quirks:
 * - User-gesture audio unlock on tap
 * - GC-safe utterance ref + sentence chunking + resume keepalive
 * - Safe cancel -> delay -> speak sequencing
 */
export const VoiceOrbModal: React.FC<Props> = ({
  open,
  busy,
  chatError = '',
  lastAssistantReply = '',
  onClose,
  onSubmitVoicePrompt,
}) => {
  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [transcript, setTranscript] = useState('');
  const [spokenText, setSpokenText] = useState('');
  const [autoLoop, setAutoLoop] = useState(true);
  const [notice, setNotice] = useState('');
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);

  const recRef = useRef<BrowserSpeechRecognition | null>(null);
  const finalBufferRef = useRef('');
  const latestTranscriptRef = useRef('');
  const mountedRef = useRef(true);
  const openRef = useRef(open);
  const autoLoopRef = useRef(autoLoop);
  const unlockedRef = useRef(false);

  // SpeechSynthesis lifecycle guards (prevent Chromium GC bug & stale callbacks)
  const utterRef = useRef<SpeechSynthesisUtterance | null>(null);
  const speechSeqRef = useRef(0);
  const speakTimerRef = useRef<number | null>(null);
  const keepaliveRef = useRef<number | null>(null);
  const voicesRef = useRef<SpeechSynthesisVoice[]>([]);

  openRef.current = open;
  autoLoopRef.current = autoLoop;

  const clearSpeechTimers = () => {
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
    clearSpeechTimers();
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

  const stopRecognition = () => {
    try {
      recRef.current?.abort();
    } catch {
      // ignore
    }
    recRef.current = null;
  };

  /** Unlock SpeechSynthesis synchronously inside a user tap so async replies speak reliably on mobile & Chrome. */
  const unlockSpeechSynthesis = () => {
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

  // Preload SpeechSynthesis voices (Chrome/Android populate asynchronously via voiceschanged)
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const synth = window.speechSynthesis;
    const loadVoices = () => {
      const list = synth.getVoices();
      if (list && list.length > 0) {
        voicesRef.current = list;
        setVoices(list);
      }
    };
    loadVoices();
    synth.addEventListener?.('voiceschanged', loadVoices);
    return () => {
      synth.removeEventListener?.('voiceschanged', loadVoices);
    };
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopRecognition();
      stopSpeech();
    };
  }, []);

  useEffect(() => {
    if (!open) {
      stopRecognition();
      stopSpeech();
      setVoiceState('idle');
      setTranscript('');
      setNotice('');
    }
  }, [open]);

  const speakResponse = (rawText: string, allowAutoListenAfter = true) => {
    const { clean, chunks } = splitSpeechChunks(rawText);
    setSpokenText(clean);
    setNotice('');

    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setNotice('Speech playback is not supported in this browser.');
      setVoiceState('idle');
      return;
    }
    if (!chunks.length) {
      setVoiceState('idle');
      return;
    }

    const synth = window.speechSynthesis;
    const wasBusy = synth.speaking || synth.pending;

    // Bump sequence to invalidate any previous utterance callbacks
    speechSeqRef.current += 1;
    const mySeq = speechSeqRef.current;
    clearSpeechTimers();
    utterRef.current = null;

    if (wasBusy) {
      try {
        synth.cancel();
      } catch {
        // ignore
      }
    }

    const speakChunkAt = (idx: number) => {
      if (!mountedRef.current || !openRef.current || speechSeqRef.current !== mySeq) return;

      if (idx >= chunks.length) {
        clearSpeechTimers();
        utterRef.current = null;
        setVoiceState('idle');
        if (allowAutoListenAfter && autoLoopRef.current && openRef.current) {
          speakTimerRef.current = window.setTimeout(() => {
            if (mountedRef.current && openRef.current && speechSeqRef.current === mySeq) {
              startListening();
            }
          }, 420);
        }
        return;
      }

      const utter = new SpeechSynthesisUtterance(chunks[idx]);
      const availableVoices = voicesRef.current.length ? voicesRef.current : synth.getVoices();
      const chosen = pickBestVoice(availableVoices);
      if (chosen) {
        utter.voice = chosen;
        utter.lang = chosen.lang;
      } else {
        utter.lang = 'en-GB';
      }
      utter.rate = 1.02;
      utter.pitch = 1.0;
      utter.volume = 1.0;

      // Keep strong reference so Chromium GC never kills the utterance mid-sentence
      utterRef.current = utter;

      utter.onstart = () => {
        if (mountedRef.current && speechSeqRef.current === mySeq) {
          setVoiceState('speaking');
        }
      };

      utter.onend = () => {
        if (!mountedRef.current || speechSeqRef.current !== mySeq) return;
        speakChunkAt(idx + 1);
      };

      utter.onerror = (ev) => {
        if (!mountedRef.current || speechSeqRef.current !== mySeq) return;
        const errCode = (ev as SpeechSynthesisErrorEvent)?.error || '';
        if (errCode === 'canceled' || errCode === 'interrupted') return;
        clearSpeechTimers();
        utterRef.current = null;
        setVoiceState('idle');
        if (errCode === 'not-allowed') {
          setNotice('Browser paused autoplay audio. Tap Replay Voice below to hear the response.');
        } else {
          setNotice(`Voice playback error (${errCode || 'unavailable'}). Tap Replay Voice to retry.`);
        }
      };

      try {
        synth.resume();
        synth.speak(utter);
      } catch {
        clearSpeechTimers();
        setVoiceState('idle');
        setNotice('Unable to start voice playback. Tap Replay Voice to try again.');
      }
    };

    setVoiceState('speaking');

    // Keepalive heartbeat prevents Chrome desktop/Android from pausing mid-utterance
    keepaliveRef.current = window.setInterval(() => {
      if (speechSeqRef.current !== mySeq) {
        clearSpeechTimers();
        return;
      }
      try {
        if (synth.paused) synth.resume();
      } catch {
        // ignore
      }
    }, 3500);

    // Always yield slightly after cancel() before calling speak() on Chromium
    speakTimerRef.current = window.setTimeout(() => {
      speakChunkAt(0);
    }, wasBusy ? 110 : 30);
  };

  const dispatchVoicePrompt = async (spoken: string) => {
    const clean = spoken.trim();
    if (!clean) {
      setVoiceState('idle');
      return;
    }
    setVoiceState('thinking');
    setNotice('');
    const reply = await onSubmitVoicePrompt(clean);
    if (!mountedRef.current || !openRef.current) return;
    if (reply) {
      speakResponse(reply, true);
    } else {
      setVoiceState('idle');
    }
  };

  const startListening = (preservePrimer = false) => {
    if (!preservePrimer) stopSpeech();
    setNotice('');
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setNotice('Live microphone recognition is unavailable in this browser. Type in chat or open in Chrome/Android Chrome.');
      setVoiceState('idle');
      return;
    }

    stopRecognition();
    finalBufferRef.current = '';
    latestTranscriptRef.current = '';
    setTranscript('');

    const rec = new Ctor();
    rec.continuous = false;
    rec.interimResults = true;
    rec.lang = 'en-GB';

    rec.onresult = (event) => {
      let interim = '';
      let finalChunk = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        if (res.isFinal) {
          finalChunk += res[0].transcript + ' ';
        } else {
          interim += res[0].transcript;
        }
      }
      if (finalChunk) finalBufferRef.current += finalChunk;
      const combined = (finalBufferRef.current + interim).trim();
      latestTranscriptRef.current = combined;
      if (mountedRef.current) setTranscript(combined);
    };

    rec.onerror = (ev) => {
      if (!mountedRef.current) return;
      if (ev.error === 'not-allowed') {
        setNotice('Microphone permission was blocked. Allow microphone access in your browser to talk live.');
      } else if (ev.error !== 'no-speech' && ev.error !== 'aborted') {
        setNotice(`Voice notice: ${ev.error}`);
      }
      setVoiceState('idle');
    };

    rec.onend = () => {
      if (!mountedRef.current) return;
      const captured = (finalBufferRef.current.trim() || latestTranscriptRef.current.trim());
      recRef.current = null;
      if (captured) {
        void dispatchVoicePrompt(captured);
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
    unlockSpeechSynthesis();
    startListening(true);
  };

  const handleReplayOrTest = () => {
    unlockSpeechSynthesis();
    const target = spokenText || lastAssistantReply || 'Botfather Mafia voice output is online and ready.';
    speakResponse(target, false);
  };

  if (!open) return null;

  const activeState: VoiceState =
    voiceState === 'speaking' ? 'speaking' : busy ? 'thinking' : voiceState;
  const stateLabel =
    activeState === 'listening'
      ? 'Listening...'
      : activeState === 'thinking'
      ? 'Botfather is thinking...'
      : activeState === 'speaking'
      ? 'Speaking — tap to interrupt'
      : 'Tap the orb to speak';

  const activeAlert = notice || chatError;

  return (
    <div
      className="bm-voice-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Speak and Listen Voice Mode"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bm-voice-stage">
        <button
          type="button"
          className="bm-icon-btn bm-voice-close"
          onClick={onClose}
          aria-label="Close voice mode"
        >
          <X size={20} />
        </button>

        <div>
          <div
            style={{
              fontFamily: 'var(--font-display)',
              fontWeight: 800,
              fontSize: '1.25rem',
              letterSpacing: '-0.02em',
              color: 'var(--ink-strong)',
            }}
          >
            Speak &amp; Listen
          </div>
          <div style={{ fontSize: '0.86rem', color: 'var(--ink-muted)', marginTop: 4 }}>
            {stateLabel}
          </div>
        </div>

        <div className={`bm-voice-orb-wrap ${activeState}`}>
          <div className="bm-voice-halo" />
          <button
            type="button"
            className={`bm-voice-orb ${activeState}`}
            onClick={handleOrbPress}
            aria-label={stateLabel}
          >
            {activeState === 'idle' ? (
              <Mic size={42} strokeWidth={2.1} />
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

        <div className="bm-voice-transcript">
          {activeState === 'listening' && (transcript || 'Go ahead — ask Botfather or steer an agent...')}
          {activeState === 'thinking' && (transcript ? `“${transcript}”` : 'Coordinating specialists...')}
          {activeState === 'speaking' && (spokenText || 'Speaking response...')}
          {activeState === 'idle' && (
            <span style={{ color: 'var(--ink-soft)' }}>
              {spokenText || 'Speak naturally to talk with Botfather Mafia or ask what your agents are doing.'}
            </span>
          )}
        </div>

        {activeAlert && (
          <div className="studio-notice warm" style={{ width: '100%', textAlign: 'left' }}>
            <span>{activeAlert}</span>
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
          <button
            type="button"
            className="bm-quiet-btn"
            onClick={handleReplayOrTest}
            disabled={activeState === 'thinking'}
            title={voices.length ? `Voice ready (${voices.length} system voices)` : 'Test voice output'}
          >
            <RotateCcw size={14} />
            {spokenText || lastAssistantReply ? 'Replay Voice' : 'Test Voice'}
          </button>

          <button
            type="button"
            className="bm-quiet-btn"
            onClick={() => setAutoLoop((v) => !v)}
          >
            <Volume2 size={15} />
            Auto-listen: {autoLoop ? 'On' : 'Off'}
          </button>

          {activeState !== 'idle' && (
            <button
              type="button"
              className="bm-quiet-btn"
              onClick={() => {
                stopRecognition();
                stopSpeech();
                setVoiceState('idle');
              }}
            >
              <MicOff size={15} /> Stop
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
