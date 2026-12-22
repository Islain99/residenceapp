// Scène de la page de connexion : la maison du logo, à l'heure qu'il est.
// Le ciel suit la journée et les fenêtres s'allument une à une à l'arrivée ;
// `open` (connexion réussie) ouvre la porte. Mouvements dans index.css,
// coupés si l'appareil demande moins d'animations.
import { cx } from '../lib/cx';
import type { DayPeriod } from '../lib/dayPeriod';

interface Palette { sky: [string, string]; far: string; near: string; ground: string; path: string; wall: string; shade: string; roof: string; glass: string; lit: number }

// lit : une fenêtre allumée sur combien (1 = toutes)
const PALETTES: Record<DayPeriod, Palette> = {
  morning: { sky: ['#a9d5e4', '#ffe2bd'], far: '#9cc7c4', near: '#5fa79b', ground: '#3f8a7c', path: '#e9d9bd', wall: '#fffaf0', shade: '#ead9c3', roof: '#17407a', glass: '#7fa6bd', lit: 2 },
  day: { sky: ['#7cc3de', '#dff1ef'], far: '#93cbc0', near: '#4fa894', ground: '#2f8c78', path: '#efe2c8', wall: '#ffffff', shade: '#dfe5e4', roof: '#17407a', glass: '#86b3cb', lit: 4 },
  evening: { sky: ['#2b4777', '#f2a873'], far: '#5b6d8e', near: '#2f5f6c', ground: '#1e4b52', path: '#c9a98a', wall: '#f3dfcf', shade: '#cdb0a4', roof: '#12294a', glass: '#46617f', lit: 1 },
  night: { sky: ['#0a1530', '#2a4874'], far: '#1f3a5e', near: '#173450', ground: '#10283d', path: '#4a5a70', wall: '#8b9cb6', shade: '#6b7d9a', roof: '#081326', glass: '#1d3557', lit: 1 },
};

const LIT = '#ffb347';
const STARS = [[70, 90], [160, 210], [235, 60], [330, 150], [455, 70], [560, 190], [120, 330], [715, 330], [30, 230], [400, 250], [770, 60], [640, 300]] as const;

// Fenêtres de la résidence : [x, y], de haut en bas
const WINDOWS = [
  [262, 520], [376, 520], [490, 520],
  [262, 626], [490, 626],
  [92, 612], [150, 612], [92, 696], [150, 696],
  [628, 612], [686, 612], [628, 696], [686, 696],
] as const;

function Window({ x, y, w = 48, h = 60, glass, lit, delay }: { x: number; y: number; w?: number; h?: number; glass: string; lit: boolean; delay: number }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx="4" fill={glass} />
      {lit && <rect className="scene-window" style={{ animationDelay: `${delay}ms` }} x={x} y={y} width={w} height={h} rx="4" fill={LIT} />}
      <path d={`M${x + w / 2} ${y}v${h}M${x} ${y + h / 2}h${w}`} stroke="#fff" strokeOpacity=".75" strokeWidth="4" />
    </g>
  );
}

function Tree({ x, y, s, fill, trunk }: { x: number; y: number; s: number; fill: string; trunk: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M0 0v-70" stroke={trunk} strokeWidth="9" strokeLinecap="round" />
      <path d="M0-190c42 24 58 62 50 96-6 26-26 40-50 40s-44-14-50-40c-8-34 8-72 50-96z" fill={fill} />
      <path d="M0-190c42 24 58 62 50 96-6 26-26 40-50 40z" fill="#000" opacity=".1" />
    </g>
  );
}

export function HouseScene({ period, open, className }: { period: DayPeriod; open: boolean; className?: string }) {
  const p = PALETTES[period];
  const night = period === 'night';
  return (
    <svg aria-hidden viewBox="0 0 800 900" preserveAspectRatio="xMidYMax slice" className={cx('block', open && 'scene-open', className)}>
      <defs>
        <linearGradient id="scene-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={p.sky[0]} /><stop offset=".85" stopColor={p.sky[1]} />
        </linearGradient>
      </defs>
      <rect width="800" height="900" fill="url(#scene-sky)" />
      {(night || period === 'evening') && (
        <g fill="#fff" opacity={night ? 0.85 : 0.35}>
          {STARS.map(([x, y], i) => <circle key={x} cx={x} cy={y} r={i % 3 ? 2 : 3.2} />)}
        </g>
      )}
      {night
        ? <path d="M650 128a62 62 0 1 0 52 92 50 50 0 0 1-52-92z" fill="#fdf1d6" />
        : <circle cx={period === 'morning' ? 170 : period === 'day' ? 640 : 655} cy={period === 'morning' ? 440 : period === 'day' ? 150 : 470} r="58" fill={period === 'evening' ? '#ffd9a0' : '#fff3cf'} />}
      {!night && (
        <g fill="#fff" opacity={period === 'evening' ? 0.22 : 0.75}>
          <path d="M70 250c4-26 40-34 56-14 14-24 54-20 60 10 24-2 30 28 8 30H74c-22 0-24-24-4-26z" />
          <path d="M520 340c3-18 28-24 39-10 10-17 38-14 42 7 17-1 21 20 6 21h-84c-15 0-17-17-3-18z" />
        </g>
      )}

      <g className="scene-camera">
        <path d="M-200 690C0 560 160 600 320 650s320-120 700-10v300H-200z" fill={p.far} />
        <path d="M-200 740c180-70 330-60 480-20s360-30 760-20v240H-200z" fill={p.near} />
        <Tree x={24} y={778} s={0.95} fill={p.ground} trunk={p.roof} />
        <Tree x={778} y={778} s={1.1} fill={p.ground} trunk={p.roof} />

        {/* Ailes */}
        <path d="M62 582h676v196H62z" fill={p.shade} />
        <path d="M40 588 78 540h644l38 48z" fill={p.roof} />

        {/* Corps principal : le contour du logo */}
        <path d="M222 470 400 318l178 152v308H222z" fill={p.wall} />
        <path d="M578 470v308h-34V441z" fill={p.shade} />
        <path d="M492 284h46v148l-46-39z" fill={p.roof} /><path d="M522 284h16v148l-16-13z" fill="#000" opacity=".16" />
        <rect x="484" y="274" width="62" height="20" rx="6" fill={p.roof} />
        <path d="M196 494 400 320l204 174" fill="none" stroke={p.roof} strokeWidth="34" strokeLinecap="round" strokeLinejoin="round" />

        {/* Petite fenêtre du pignon, toujours allumée */}
        <Window x={376} y={404} w={48} h={48} glass={p.glass} lit delay={250} />
        {WINDOWS.map(([x, y], i) => (
          <Window key={`${x}-${y}`} x={x} y={y} glass={p.glass} lit={i % p.lit === 0} delay={400 + ((i * 5) % WINDOWS.length) * 85} />
        ))}

        <path d="M-200 776h1200v200H-200z" fill={p.ground} />
        <path d="M366 776h68l96 160H270z" fill={p.path} />

        {/* Porte : la lumière de l'entrée derrière, le cœur et la feuille dessus */}
        <path d="M356 778V672a44 44 0 0 1 88 0v106z" fill={p.roof} />
        <path d="M368 772v-98a32 32 0 0 1 64 0v98z" fill="#ffe3b0" />
        <g className="scene-door">
          <path d="M368 772v-98a32 32 0 0 1 64 0v98z" fill="#0f8f84" />
          <path d="M400 712c-18-12-22-22-18-30 4-7 14-7 18 1 4-8 14-8 18-1 4 8 0 18-18 30z" fill="none" stroke="#fff" strokeWidth="4" strokeLinejoin="round" />
          <circle cx="423" cy="728" r="3.5" fill={LIT} />
        </g>
        <path d="M344 772h112v12H344z" fill={p.shade} />

        <g fill={p.near}>
          <path d="M226 778c-4-34 34-44 48-22 18-14 44 0 40 22zM486 778c-4-24 24-36 40-18 16-20 52-8 48 18z" />
        </g>
      </g>
    </svg>
  );
}
