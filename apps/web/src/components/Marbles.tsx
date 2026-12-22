// Mot de passe refusé : les points qui le cachaient deviennent des billes. Elles
// lâchent toutes en même temps, roulent sur le bouton, puis se posent au bas de
// l'écran, où elles restent jusqu'à l'entrée. Purement décoratif : dessiné
// au-dessus de la page, sans jamais bloquer un clic.
import { useCallback, useEffect, useImperativeHandle, useRef, type Ref } from 'react';

export interface MarblesHandle { drop: (input: HTMLInputElement) => void }

interface Marble { x: number; y: number; vx: number; vy: number; r: number; size: number; color: string }

const COLORS = ['#e8edf4', '#5fd6c8', '#8dbbf2', '#ffb347'];
const GRAVITY = 2400;      // px/s²
const BOUNCE = 0.42;
const STEP = 1 / 240;      // pas de calcul court : aucune bille ne traverse une autre
const MAX = 120;           // les plus anciennes disparaissent au-delà

// Où sont les points dans le champ, d'après sa police et son défilement
function dotsOf(input: HTMLInputElement): { x: number; y: number; r: number }[] {
  const css = getComputedStyle(input);
  const box = input.getBoundingClientRect();
  const context = document.createElement('canvas').getContext('2d');
  if (!context) return [];
  context.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
  const m = context.measureText('•');
  const advance = m.width + (parseFloat(css.letterSpacing) || 0);
  const r = Math.max(3, (m.actualBoundingBoxRight + m.actualBoundingBoxLeft) / 2);
  const left = box.left + parseFloat(css.borderLeftWidth) + parseFloat(css.paddingLeft);
  const right = box.right - parseFloat(css.paddingRight);
  return Array.from({ length: Math.min(input.value.length, 40) }, (_, i) => {
    const x = left + i * advance + m.width / 2 - input.scrollLeft;
    // Mot de passe plus long que le champ : les points cachés partent aussi, de l'intérieur
    const inside = x >= left && x <= right ? x : left + Math.random() * (right - left);
    return { x: inside, y: box.top + box.height / 2, r };
  });
}

export function Marbles({ ref }: { ref: Ref<MarblesHandle> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const marbles = useRef<Marble[]>([]);
  const frame = useRef(0);

  const run = useCallback(() => {
    if (frame.current) return;
    let last = performance.now();
    let rest = 0;
    let calm = 0;
    const tick = (now: number) => {
      const el = canvas.current;
      const g = el?.getContext('2d');
      if (!el || !g) { frame.current = 0; return; }
      const width = window.innerWidth;
      // Clavier du téléphone ouvert : le bas visible est au-dessus de lui
      const view = window.visualViewport;
      const floor = view ? view.offsetTop + view.height : window.innerHeight;
      const ledges = [...document.querySelectorAll('[data-marble-ledge]')].map((e) => e.getBoundingClientRect());
      const list = marbles.current;

      rest += Math.min(0.05, (now - last) / 1000);
      last = now;
      for (; rest >= STEP; rest -= STEP) step(list, width, floor, ledges);

      const ratio = window.devicePixelRatio || 1;
      const height = window.innerHeight;
      if (el.width !== Math.round(width * ratio) || el.height !== Math.round(height * ratio)) {
        el.width = Math.round(width * ratio);
        el.height = Math.round(height * ratio);
      }
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      g.clearRect(0, 0, width, height);
      for (const m of list) paint(g, m);

      // Toutes posées : on arrête de calculer
      calm = list.every((m) => Math.hypot(m.vx, m.vy) < 14 && m.r === m.size) ? calm + 1 : 0;
      frame.current = calm > 30 ? 0 : requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
  }, []);

  useImperativeHandle(ref, () => ({
    drop(input) {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const added = dotsOf(input).map(({ x, y, r }, i): Marble => ({
        x, y, r, size: r * (1.8 + Math.random() * 0.7),
        vx: (Math.random() - 0.5) * 130, vy: 0, color: COLORS[i % COLORS.length]!,
      }));
      marbles.current = [...marbles.current, ...added].slice(-MAX);
      run();
    },
  }), [run]);

  // Fenêtre redimensionnée, clavier fermé, téléphone tourné : elles retombent
  useEffect(() => {
    const wake = () => { if (marbles.current.length) run(); };
    window.addEventListener('resize', wake);
    window.visualViewport?.addEventListener('resize', wake);
    return () => {
      window.removeEventListener('resize', wake);
      window.visualViewport?.removeEventListener('resize', wake);
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    };
  }, [run]);

  return <canvas ref={canvas} aria-hidden className="pointer-events-none fixed inset-0 z-20 size-full" />;
}

function step(list: Marble[], width: number, floor: number, ledges: DOMRect[]) {
  for (const m of list) {
    m.r = Math.min(m.size, m.r + 14 * STEP);
    m.vy += GRAVITY * STEP;
    m.x += m.vx * STEP;
    m.y += m.vy * STEP;
    for (const l of ledges) offLedge(m, l);
    if (m.x < m.r) { m.x = m.r; m.vx = Math.abs(m.vx) * BOUNCE; }
    if (m.x > width - m.r) { m.x = width - m.r; m.vx = -Math.abs(m.vx) * BOUNCE; }
    if (m.y > floor - m.r) {
      m.y = floor - m.r;
      m.vy = m.vy > 60 ? -m.vy * BOUNCE : 0;
      m.vx *= 1 - 1.6 * STEP;           // roule, puis s'arrête
      if (Math.abs(m.vx) < 5) m.vx = 0;
    }
  }
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) collide(list[i]!, list[j]!);
  }
}

// Bouton : la bille rebondit dessus et roule vers le bord le plus proche
function offLedge(m: Marble, l: DOMRect) {
  const nx = m.x - Math.max(l.left, Math.min(m.x, l.right));
  const ny = m.y - Math.max(l.top, Math.min(m.y, l.bottom));
  const d = Math.hypot(nx, ny);
  if (d >= m.r) return;
  if (d === 0) { m.y = l.top - m.r; m.vy = 0; return; }
  const ux = nx / d;
  const uy = ny / d;
  m.x += ux * (m.r - d);
  m.y += uy * (m.r - d);
  const v = m.vx * ux + m.vy * uy;
  if (v < 0) {
    const bounce = v < -60 ? 1 + BOUNCE : 1;
    m.vx -= bounce * v * ux;
    m.vy -= bounce * v * uy;
  }
  if (uy < -0.9) m.vx += (m.x < (l.left + l.right) / 2 ? -1 : 1) * 1100 * STEP;
}

function collide(a: Marble, b: Marble) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const reach = a.r + b.r;
  const d2 = dx * dx + dy * dy;
  if (d2 >= reach * reach || d2 === 0) return;
  const d = Math.sqrt(d2);
  const ux = dx / d;
  const uy = dy / d;
  const push = (reach - d) / 2;
  a.x -= ux * push; a.y -= uy * push;
  b.x += ux * push; b.y += uy * push;
  const v = (b.vx - a.vx) * ux + (b.vy - a.vy) * uy;
  if (v >= 0) return;
  const impulse = -v * (v < -60 ? 1 + BOUNCE : 1) / 2;
  a.vx -= impulse * ux; a.vy -= impulse * uy;
  b.vx += impulse * ux; b.vy += impulse * uy;
}

// Bille de verre : la couleur, une ombre au bord, un reflet
function paint(g: CanvasRenderingContext2D, m: Marble) {
  g.beginPath();
  g.arc(m.x, m.y, m.r, 0, Math.PI * 2);
  g.fillStyle = m.color;
  g.fill();
  const shade = g.createRadialGradient(m.x - m.r * 0.35, m.y - m.r * 0.4, m.r * 0.2, m.x, m.y, m.r);
  shade.addColorStop(0, 'rgb(255 255 255 / 0.75)');
  shade.addColorStop(0.35, 'rgb(255 255 255 / 0)');
  shade.addColorStop(1, 'rgb(8 19 38 / 0.45)');
  g.fillStyle = shade;
  g.fill();
}
