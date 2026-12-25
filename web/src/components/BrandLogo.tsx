import React from 'react';

interface Props {
  size?: number;
}

/**
 * Sleek architectural 3-facet "M" emblem for Botfather Mafia.
 * Crafted strictly in Walnut Brown (#5A3E2B), Amber Glow (#D5851F), and Sage Green (#87A96B)
 * with clean sculptural depth that reads crisply on both pure white and pure black.
 */
export const BrandLogo: React.FC<Props> = ({ size = 34 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 48 48"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
    style={{ flexShrink: 0, display: 'block' }}
  >
    <defs>
      <linearGradient id="bm-walnut" x1="6" y1="8" x2="22" y2="42" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#7C5840" />
        <stop offset="100%" stopColor="#5A3E2B" />
      </linearGradient>
      <linearGradient id="bm-amber" x1="16" y1="6" x2="36" y2="38" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#F0A340" />
        <stop offset="100%" stopColor="#D5851F" />
      </linearGradient>
      <linearGradient id="bm-sage" x1="28" y1="10" x2="42" y2="42" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#A2C386" />
        <stop offset="100%" stopColor="#87A96B" />
      </linearGradient>
    </defs>

    {/* Left sculptural ribbon — Walnut Brown */}
    <path
      d="M7 38.5V14.2C7 10.9 10.8 9.1 13.3 11.2L24 20.1V30.4L14.8 22.8V38.5C14.8 40.4 13.3 42 11.4 42H10.4C8.5 42 7 40.4 7 38.5Z"
      fill="url(#bm-walnut)"
    />

    {/* Right sculptural ribbon — Sage Green */}
    <path
      d="M41 38.5V14.2C41 10.9 37.2 9.1 34.7 11.2L24 20.1V30.4L33.2 22.8V38.5C33.2 40.4 34.7 42 36.6 42H37.6C39.5 42 41 40.4 41 38.5Z"
      fill="url(#bm-sage)"
    />

    {/* Center elevated 3D diamond apex — Amber Glow */}
    <path
      d="M24 6.5L31.4 14.3L24 22.1L16.6 14.3L24 6.5Z"
      fill="url(#bm-amber)"
    />
    <path
      d="M24 6.5L31.4 14.3L24 17.6L16.6 14.3L24 6.5Z"
      fill="rgba(255,255,255,0.22)"
    />
  </svg>
);
