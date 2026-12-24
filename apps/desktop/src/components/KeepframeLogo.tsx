import { useId } from "react";

interface KeepframeLogoProps {
  className?: string;
}

/**
 * Keepframe official vector mark (Pinned Widget Glass — matches desktop .ico / tray icon).
 */
export function KeepframeLogo({ className = "h-9 w-9" }: KeepframeLogoProps) {
  const uid = useId();
  const bgId = `kf-bg-${uid}`;
  const photoId = `kf-photo-${uid}`;

  return (
    <svg
      viewBox="0 0 256 256"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={bgId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#1E2230" />
          <stop offset="100%" stopColor="#0D0F16" />
        </linearGradient>
        <linearGradient id={photoId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FFE066" />
          <stop offset="50%" stopColor="#FF9E1B" />
          <stop offset="100%" stopColor="#E54D2E" />
        </linearGradient>
      </defs>
      <rect x="8" y="8" width="240" height="240" rx="56" fill={`url(#${bgId})`} />
      <rect
        x="10"
        y="10"
        width="236"
        height="236"
        rx="54"
        stroke="rgba(255,255,255,0.16)"
        strokeWidth="3"
      />
      <rect x="44" y="44" width="168" height="168" rx="40" fill={`url(#${photoId})`} />
      <rect
        x="44"
        y="44"
        width="168"
        height="168"
        rx="40"
        stroke="rgba(255,255,255,0.48)"
        strokeWidth="4"
      />
      <path
        d="M44 148 Q100 120 144 150 T212 140 V172 Q212 212 172 212 H84 Q44 212 44 172 Z"
        fill="rgba(13,15,22,0.48)"
      />
      <rect x="82" y="176" width="92" height="16" rx="8" fill="rgba(12,13,17,0.74)" />
      <rect x="98" y="182" width="60" height="4" rx="2" fill="#FFFDF5" opacity="0.92" />
      <circle cx="80" cy="80" r="22" fill="#11131A" stroke="#FFFDF5" strokeWidth="5" />
      <circle cx="80" cy="75" r="7" fill="#FFC833" />
      <path d="M67 92 Q80 83 93 92" stroke="#FFC833" strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}
