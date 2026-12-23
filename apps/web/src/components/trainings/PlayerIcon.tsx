// Pictogrammes des lecteurs (vidéo, audio, PDF), au trait comme NavIcon.
import type { ReactNode } from 'react';

const PATHS = {
  play: <path d="M8 5.5v13l10.5-6.5z" fill="currentColor" />,
  pause: <path d="M8.5 5.5v13M15.5 5.5v13" strokeWidth="3.4" />,
  replay: <path d="M4.5 5v5h5M5 10a8 8 0 1 1-.7 4.5" />,
  back: <path d="M11 6.5 5.5 12l5.5 5.5M18 6.5 12.5 12l5.5 5.5" />,
  forward: <path d="m13 6.5 5.5 5.5-5.5 5.5M6 6.5l5.5 5.5L6 17.5" />,
  sound: <path d="M4 9.5v5h3.5L12 18.5V5.5L7.5 9.5zM15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" />,
  muted: <path d="M4 9.5v5h3.5L12 18.5V5.5L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5" />,
  expand: <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />,
  reduce: <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />,
  minus: <path d="M6 12h12" />,
  plus: <path d="M6 12h12M12 6v12" />,
  up: <path d="m6 15 6-6 6 6" />,
  down: <path d="m6 9 6 6 6-6" />,
  external: <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />,
  download: <path d="M12 4v11M7.5 11l4.5 4.5 4.5-4.5M5 20h14" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  next: <path d="M5 12h14M13 6l6 6-6 6" />,
  quiz: <path d="M9 9.2a3 3 0 1 1 4.3 2.7c-.9.5-1.3 1-1.3 2M12 17v.1M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z" />,
  lock: <path d="M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3" />,
} satisfies Record<string, ReactNode>;

export type PlayerIconName = keyof typeof PATHS;

export function PlayerIcon({ name, className = 'size-5' }: { name: PlayerIconName; className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor"
      strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      {PATHS[name]}
    </svg>
  );
}
