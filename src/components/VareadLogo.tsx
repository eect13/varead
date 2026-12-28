import React from 'react';

interface VareadLogoProps {
  size?: number;
  showWordmark?: boolean;
  className?: string;
}

/**
 * Varead brand emblem (Concept C — Swiss Editorial Monochrome):
 * ink-black geometric open book on warm stone whose central negative space
 * forms a crisp letter "V".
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
        <rect x="3" y="3" width="58" height="58" rx="15" fill="#ebe6dc" stroke="#d5cfc3" strokeWidth="0.9" />
        <path
          d="M12.0 21.8 L27.6 26.8 L32.0 47.0 L36.4 26.8 L52.0 21.8 L46.0 42.6 L32.0 49.0 L18.0 42.6 Z"
          fill="#14161a"
        />
        <path
          d="M15.6 22.0 L15.1 19.0 Q24.2 21.1 32.0 25.0 Q39.8 21.1 48.9 19.0 L48.4 22.0 L47.2 21.6 L47.4 20.6 Q40.2 22.4 32.0 26.6 Q23.8 22.4 16.6 20.6 L16.8 21.6 Z"
          fill="#14161a"
        />
        <path
          d="M19.2 19.1 L18.7 16.2 Q25.8 18.2 32.0 22.6 Q38.2 18.2 45.3 16.2 L44.8 19.1 L43.6 18.7 L43.8 17.8 Q38.4 19.6 32.0 24.3 Q25.6 19.6 20.2 17.8 L20.4 18.7 Z"
          fill="#14161a"
        />
      </svg>
      {showWordmark && <span className="varead-wordmark">Varead</span>}
    </span>
  );
};
