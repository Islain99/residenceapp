// Fond des pages publiques : des anneaux autour du formulaire, parcourus par des
// arcs lumineux, et des ondes qui partent du centre. Styles et mouvements dans
// index.css (.portal) ; tout s'arrête si l'appareil demande moins d'animations.
import { useEffect, useRef, type CSSProperties } from 'react';

const RINGS = [300, 372, 452, 542, 644, 758, 884, 1000];

export function PortalRings() {
  const ref = useRef<HTMLDivElement>(null);

  // Léger décalage vers le pointeur (souris seulement) ; l'inertie vient de la transition CSS
  useEffect(() => {
    if (!window.matchMedia('(pointer: fine) and (prefers-reduced-motion: no-preference)').matches) return;
    const move = (e: PointerEvent) => {
      ref.current?.style.setProperty('--tx', `${(0.5 - e.clientX / window.innerWidth) * 32}px`);
      ref.current?.style.setProperty('--ty', `${(0.5 - e.clientY / window.innerHeight) * 24}px`);
    };
    window.addEventListener('pointermove', move);
    return () => window.removeEventListener('pointermove', move);
  }, []);

  return (
    <div ref={ref} aria-hidden className="portal-back">
      <div className="portal-glow" />
      <div className="portal-lines">
      <svg className="portal-rings" viewBox="0 0 2000 2000">
        <defs>
          <linearGradient id="portal-arc" gradientUnits="userSpaceOnUse" x1="300" y1="300" x2="1700" y2="1700">
            <stop stopColor="#4fe0cf" />
            <stop offset=".6" stopColor="#6ea8f0" />
            <stop offset="1" stopColor="#ffb347" />
          </linearGradient>
        </defs>
        <circle className="portal-wave" cx="1000" cy="1000" r="300" />
        <circle className="portal-wave" cx="1000" cy="1000" r="300" style={{ animationDelay: '-4.5s' }} />
        {RINGS.map((r, i) => {
          const length = 9 + (i % 3) * 5;
          return (
            <g key={r} className={i % 2 ? 'portal-ring portal-ring-b' : 'portal-ring'} style={{ animationDelay: `${i * 60}ms` }}>
              <circle className="portal-base" cx="1000" cy="1000" r={r} style={{ opacity: 1 - i * 0.09 }} />
              <circle className={i % 2 ? 'portal-arc portal-arc-b' : 'portal-arc'} cx="1000" cy="1000" r={r}
                pathLength="100" strokeDasharray={`${length} ${100 - length}`}
                style={{ '--duration': `${38 + i * 12}s`, animationDelay: `${-i * 7.3}s` } as CSSProperties} />
            </g>
          );
        })}
      </svg>
      </div>
    </div>
  );
}
