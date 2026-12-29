import React from 'react';
import { VOICE_BAR_COUNT } from '../../hooks/useVoiceCapture';

export interface VoiceWaveformProps {
  barRefs: React.MutableRefObject<Array<HTMLSpanElement | null>>;
  reducedMotion: boolean;
  listening: boolean;
}

export const VoiceWaveform: React.FC<VoiceWaveformProps> = ({
  barRefs,
  reducedMotion,
  listening,
}) => {
  if (reducedMotion) {
    return (
      <span className="cmd-voice-static-label">
        {listening ? 'Listening' : 'Ready'}
      </span>
    );
  }

  return (
    <div className="cmd-voice-bars" aria-hidden="true">
      {Array.from({ length: VOICE_BAR_COUNT }, (_, idx) => (
        <span
          key={idx}
          ref={(el) => {
            barRefs.current[idx] = el;
          }}
          className="cmd-voice-bar"
          style={{ transform: 'scaleY(0.14)' }}
        />
      ))}
    </div>
  );
};
