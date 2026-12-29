import React from 'react';

export interface ThinkingIndicatorProps {
  statusText: string;
  state: 'thinking' | 'settled';
}

export const ThinkingIndicator: React.FC<ThinkingIndicatorProps> = ({
  statusText,
  state,
}) => {
  return (
    <div
      className="cmd-thinking"
      data-state={state}
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      <svg
        className="cmd-thinking-mark"
        width="20"
        height="20"
        viewBox="0 0 20 20"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M10 1.75L17.25 9.0C17.8 9.55 17.8 10.45 17.25 11.0L10 18.25L2.75 11.0C2.2 10.45 2.2 9.55 2.75 9.0L10 1.75Z"
          stroke="currentColor"
          strokeWidth="1.4"
          className="cmd-thinking-outer"
        />
        <path
          d="M10 6.1L13.9 10L10 13.9L6.1 10L10 6.1Z"
          fill="currentColor"
          className="cmd-thinking-core"
        />
      </svg>
      <span key={statusText} className="cmd-thinking-text">
        {statusText}
      </span>
    </div>
  );
};
