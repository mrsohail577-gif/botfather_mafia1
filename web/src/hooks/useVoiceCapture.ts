import { useCallback, useEffect, useRef, useState } from 'react';

export const VOICE_BAR_COUNT = 9;
export type VoiceCaptureMode = 'analyser' | 'speech-cadence' | 'static';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onspeechstart: (() => void) | null;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

function getAudioContextCtor(): (new () => AudioContext) | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
  };
  return win.AudioContext || win.webkitAudioContext || null;
}

const BAR_MIN_SCALE = 0.14;
// Symmetric gentle taper across 9 bars centered on vocal formants
const BAR_WEIGHTS = [0.62, 0.78, 0.92, 1.0, 1.0, 0.94, 0.84, 0.72, 0.58];

export interface UseVoiceCaptureOptions {
  reducedMotion: boolean;
  onError: (code: string) => void;
  onAutoStop?: (transcript: string) => void;
}

export interface UseVoiceCaptureResult {
  isListening: boolean;
  transcript: string;
  mode: VoiceCaptureMode;
  barRefs: React.MutableRefObject<Array<HTMLSpanElement | null>>;
  start: () => boolean;
  stop: () => string;
  cancel: () => void;
}

export function useVoiceCapture({
  reducedMotion,
  onError,
  onAutoStop,
}: UseVoiceCaptureOptions): UseVoiceCaptureResult {
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [mode, setMode] = useState<VoiceCaptureMode>(reducedMotion ? 'static' : 'analyser');

  const barRefs = useRef<Array<HTMLSpanElement | null>>(
    Array.from({ length: VOICE_BAR_COUNT }, () => null)
  );

  const activeRef = useRef(false);
  const sessionIdRef = useRef(0);
  const transcriptRef = useRef('');
  const modeRef = useRef<VoiceCaptureMode>(reducedMotion ? 'static' : 'analyser');
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const muteTimerRef = useRef<number | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const audioCaptureRetriedRef = useRef(false);
  const lastSpeechEventAtRef = useRef(0);
  const speechPulseSeedRef = useRef(0);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const onAutoStopRef = useRef(onAutoStop);
  onAutoStopRef.current = onAutoStop;

  const resetBars = useCallback(() => {
    for (let i = 0; i < VOICE_BAR_COUNT; i += 1) {
      const el = barRefs.current[i];
      if (el) {
        el.style.transform = `scaleY(${BAR_MIN_SCALE})`;
      }
    }
  }, []);

  const stopAudioPipeline = useCallback(() => {
    if (muteTimerRef.current !== null) {
      window.clearTimeout(muteTimerRef.current);
      muteTimerRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.onmute = null;
        track.onunmute = null;
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      streamRef.current = null;
    }
    analyserRef.current = null;
    if (audioCtxRef.current) {
      const ctx = audioCtxRef.current;
      audioCtxRef.current = null;
      if (ctx.state !== 'closed') {
        void ctx.close().catch(() => {
          // ignore close errors
        });
      }
    }
  }, []);

  const teardown = useCallback(() => {
    sessionIdRef.current += 1;
    activeRef.current = false;
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (recognitionRef.current) {
      const rec = recognitionRef.current;
      recognitionRef.current = null;
      rec.onstart = null;
      rec.onspeechstart = null;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.abort();
      } catch {
        // ignore
      }
    }
    stopAudioPipeline();
    resetBars();
    setIsListening(false);
  }, [resetBars, stopAudioPipeline]);

  const startWaveformLoop = useCallback(() => {
    if (reducedMotion || rafRef.current !== null) return;
    const freqData = new Uint8Array(128);

    const frame = () => {
      if (!activeRef.current) {
        rafRef.current = null;
        return;
      }

      const analyser = analyserRef.current;
      if (modeRef.current === 'analyser' && analyser) {
        analyser.getByteFrequencyData(freqData);
        // Voice band ~150Hz..3.4kHz -> bins 1..22 at 44.1-48kHz with fftSize=256
        for (let i = 0; i < VOICE_BAR_COUNT; i += 1) {
          const el = barRefs.current[i];
          if (!el) continue;
          const startBin = 1 + i * 2;
          const endBin = Math.min(freqData.length - 1, startBin + 2);
          let sum = 0;
          let count = 0;
          for (let b = startBin; b <= endBin; b += 1) {
            sum += freqData[b];
            count += 1;
          }
          const avg = count > 0 ? sum / (count * 255) : 0;
          // Noise floor gating so bars stay flat in silence
          const gated = avg < 0.04 ? 0 : Math.min(1, (avg - 0.04) * 1.55);
          const scale = Math.min(1, BAR_MIN_SCALE + gated * (1 - BAR_MIN_SCALE) * BAR_WEIGHTS[i]);
          el.style.transform = `scaleY(${scale.toFixed(3)})`;
        }
      } else if (modeRef.current === 'speech-cadence') {
        // Real speech-event decay only (flat in silence, zero continuous idle animation)
        const elapsed = performance.now() - lastSpeechEventAtRef.current;
        const envelope = elapsed < 420 ? Math.max(0, 1 - elapsed / 420) : 0;
        const seed = speechPulseSeedRef.current;
        for (let i = 0; i < VOICE_BAR_COUNT; i += 1) {
          const el = barRefs.current[i];
          if (!el) continue;
          const harmonic = 0.55 + 0.45 * Math.abs(Math.sin(seed * 1.7 + i * 0.9));
          const scale =
            BAR_MIN_SCALE + envelope * (1 - BAR_MIN_SCALE) * BAR_WEIGHTS[i] * harmonic;
          el.style.transform = `scaleY(${scale.toFixed(3)})`;
        }
      }

      rafRef.current = window.requestAnimationFrame(frame);
    };

    rafRef.current = window.requestAnimationFrame(frame);
  }, [reducedMotion]);

  const switchToSpeechCadence = useCallback(() => {
    stopAudioPipeline();
    modeRef.current = reducedMotion ? 'static' : 'speech-cadence';
    setMode(modeRef.current);
  }, [reducedMotion, stopAudioPipeline]);

  const attachRecognition = useCallback(
    (RecognitionCtor: SpeechRecognitionCtor, mySessionId: number) => {
      const rec = new RecognitionCtor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang =
        typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'en-US';

      rec.onspeechstart = () => {
        if (!activeRef.current || sessionIdRef.current !== mySessionId) return;
        lastSpeechEventAtRef.current = performance.now();
        speechPulseSeedRef.current += 1;
      };

      rec.onresult = (ev: SpeechRecognitionEventLike) => {
        if (!activeRef.current || sessionIdRef.current !== mySessionId) return;
        // Rebuild full transcript from 0..length-1 to avoid Android Chrome duplicate resultIndex
        const pieces: string[] = [];
        for (let i = 0; i < ev.results.length; i += 1) {
          const chunk = ev.results[i]?.[0]?.transcript?.trim();
          if (chunk) pieces.push(chunk);
        }
        const combined = pieces.join(' ').trim();
        transcriptRef.current = combined;
        setTranscript(combined);
        lastSpeechEventAtRef.current = performance.now();
        speechPulseSeedRef.current += 1;
      };

      rec.onerror = (ev: SpeechRecognitionErrorEventLike) => {
        if (!activeRef.current || sessionIdRef.current !== mySessionId) return;
        const code = ev.error || 'unknown';
        if (code === 'no-speech') return;

        // Android Chrome contention safeguard: release mic stream and restart recognition ONCE
        if (code === 'audio-capture' && !audioCaptureRetriedRef.current) {
          audioCaptureRetriedRef.current = true;
          switchToSpeechCadence();
          rec.onend = null;
          rec.onerror = null;
          try {
            rec.abort();
          } catch {
            // ignore
          }
          recognitionRef.current = null;
          if (retryTimerRef.current !== null) {
            window.clearTimeout(retryTimerRef.current);
          }
          retryTimerRef.current = window.setTimeout(() => {
            retryTimerRef.current = null;
            if (!activeRef.current || sessionIdRef.current !== mySessionId) return;
            try {
              const retryRec = attachRecognition(RecognitionCtor, mySessionId);
              retryRec.start();
            } catch {
              teardown();
              onErrorRef.current('audio-capture');
            }
          }, 120);
          return;
        }

        teardown();
        onErrorRef.current(code);
      };

      rec.onend = () => {
        if (!activeRef.current || sessionIdRef.current !== mySessionId) return;
        // Recognition ended naturally after silence; preserve transcript and close cleanly
        const captured = transcriptRef.current.trim();
        transcriptRef.current = '';
        teardown();
        if (captured) {
          onAutoStopRef.current?.(captured);
        }
      };

      recognitionRef.current = rec;
      return rec;
    },
    [switchToSpeechCadence, teardown]
  );

  const start = useCallback((): boolean => {
    const RecognitionCtor = getSpeechRecognitionCtor();
    if (!RecognitionCtor) {
      onErrorRef.current('unsupported');
      return false;
    }

    teardown();
    sessionIdRef.current += 1;
    const mySessionId = sessionIdRef.current;
    activeRef.current = true;
    audioCaptureRetriedRef.current = false;
    transcriptRef.current = '';
    setTranscript('');
    lastSpeechEventAtRef.current = 0;

    const initialMode: VoiceCaptureMode = reducedMotion ? 'static' : 'analyser';
    modeRef.current = initialMode;
    setMode(initialMode);
    setIsListening(true);

    // 1. Synchronously create & unlock AudioContext inside user gesture (when motion allowed)
    let audioCtx: AudioContext | null = null;
    if (!reducedMotion) {
      const AudioCtxCtor = getAudioContextCtor();
      if (AudioCtxCtor) {
        try {
          audioCtx = new AudioCtxCtor();
          audioCtxRef.current = audioCtx;
          if (audioCtx.state === 'suspended') {
            void audioCtx.resume().catch(() => {
              // ignore resume rejection
            });
          }
        } catch {
          audioCtx = null;
        }
      }
    }

    // 2. Synchronously start SpeechRecognition inside user gesture
    try {
      const rec = attachRecognition(RecognitionCtor, mySessionId);
      rec.start();
    } catch (err: unknown) {
      teardown();
      const name = err instanceof Error ? err.name : 'audio-capture';
      onErrorRef.current(name);
      return false;
    }

    // 3. Non-blocking real microphone analyser for live voice waveform
    if (!reducedMotion) {
      startWaveformLoop();
      if (audioCtx && navigator.mediaDevices?.getUserMedia) {
        navigator.mediaDevices
          .getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          })
          .then((stream) => {
            if (
              !activeRef.current ||
              sessionIdRef.current !== mySessionId ||
              !audioCtxRef.current
            ) {
              for (const t of stream.getTracks()) {
                try {
                  t.stop();
                } catch {
                  // ignore
                }
              }
              return;
            }
            streamRef.current = stream;
            const track = stream.getAudioTracks()[0];
            if (track) {
              const armMuteFallback = () => {
                if (muteTimerRef.current !== null) window.clearTimeout(muteTimerRef.current);
                muteTimerRef.current = window.setTimeout(() => {
                  if (activeRef.current && sessionIdRef.current === mySessionId) {
                    switchToSpeechCadence();
                  }
                }, 600);
              };
              track.onmute = armMuteFallback;
              track.onunmute = () => {
                if (muteTimerRef.current !== null) {
                  window.clearTimeout(muteTimerRef.current);
                  muteTimerRef.current = null;
                }
              };
              // Handle tracks already muted at resolve time (Android preemption race)
              if (track.muted) {
                armMuteFallback();
              }
            }
            try {
              const source = audioCtxRef.current.createMediaStreamSource(stream);
              const analyser = audioCtxRef.current.createAnalyser();
              analyser.fftSize = 256;
              analyser.smoothingTimeConstant = 0.75;
              // Never connect analyser to destination (avoids acoustic feedback)
              source.connect(analyser);
              analyserRef.current = analyser;
            } catch {
              switchToSpeechCadence();
            }
          })
          .catch((err: unknown) => {
            if (!activeRef.current || sessionIdRef.current !== mySessionId) return;
            const errName = err instanceof Error ? err.name : '';
            if (errName === 'NotAllowedError') {
              teardown();
              onErrorRef.current('NotAllowedError');
              return;
            }
            // Fall back cleanly to speech-event cadence while SpeechRecognition keeps working
            switchToSpeechCadence();
          });
      } else {
        switchToSpeechCadence();
      }
    }

    return true;
  }, [attachRecognition, reducedMotion, startWaveformLoop, switchToSpeechCadence, teardown]);

  const stop = useCallback((): string => {
    const captured = transcriptRef.current.trim();
    transcriptRef.current = '';
    teardown();
    return captured;
  }, [teardown]);

  const cancel = useCallback(() => {
    transcriptRef.current = '';
    setTranscript('');
    teardown();
  }, [teardown]);

  // Guaranteed teardown on tab backgrounding or unmount
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden' && activeRef.current) {
        const captured = transcriptRef.current.trim();
        transcriptRef.current = '';
        teardown();
        if (captured) {
          onAutoStopRef.current?.(captured);
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      teardown();
    };
  }, [teardown]);

  return {
    isListening,
    transcript,
    mode,
    barRefs,
    start,
    stop,
    cancel,
  };
}
