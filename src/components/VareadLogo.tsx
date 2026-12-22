import React from 'react';

interface VareadLogoProps {
  size?: number;
  showWordmark?: boolean;
  className?: string;
}

/**
 * Varead brand emblem — two-layer wireframe open book on a deep charcoal-navy
 * squircle, centered around a full-height bold emerald-teal "V" whose apex
 * forms the book's spine.
 */
export const VareadLogo: React.FC<VareadLogoProps> = ({
  size = 24,
  showWordmark = false,
  className = '',
}) => {
  return (
    <span className={`varead-logo ${className}`.trim()} style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 64 64"
        width={size}
        height={size}
        aria-hidden="true"
        style={{ display: 'block', flexShrink: 0 }}
      >
        {/* Deep charcoal-navy squircle badge */}
        <rect x="3" y="3" width="58" height="58" rx="15.5" fill="#111a23" />

        {/* Outer stepped wireframe cover layer */}
        <path
          d="M16.4 21.8 L14.4 21.8 Q12.4 21.8 12.4 23.8 L12.4 39.2 Q12.4 42.2 15.6 42.6 C21.8 43.3 27.2 44.6 32.0 48.0"
          fill="none"
          stroke="#ecf7f6"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M47.6 21.8 L49.6 21.8 Q51.6 21.8 51.6 23.8 L51.6 39.2 Q51.6 42.2 48.4 42.6 C42.2 43.3 36.8 44.6 32.0 48.0"
          fill="none"
          stroke="#ecf7f6"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Inner open-book spread */}
        <path
          d="M21.0 18.2 C18.8 18.2 16.4 18.8 16.4 20.6 L16.4 37.8 Q16.4 40.0 18.8 40.2 C23.6 40.7 28.0 42.6 32.0 47.4"
          fill="none"
          stroke="#ecf7f6"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M43.0 18.2 C45.2 18.2 47.6 18.8 47.6 20.6 L47.6 37.8 Q47.6 40.0 45.2 40.2 C40.4 40.7 36.0 42.6 32.0 47.4"
          fill="none"
          stroke="#ecf7f6"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Full-height bold emerald-teal letter 'V' anchoring the spine */}
        <polygon
          points="21.0,18.2 26.6,18.2 32.0,34.4 37.4,18.2 43.0,18.2 32.0,48.0"
          fill="#19ae9b"
        />
      </svg>
      {showWordmark && <span className="varead-wordmark">Varead</span>}
    </span>
  );
};
