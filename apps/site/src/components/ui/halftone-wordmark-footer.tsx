// Halftone Wordmark Footer — adapté pour Havria.
//
// Le nom « Havria », immense et coupé par le bas de la page, imprimé en trame
// de points. Chaque point a la taille de la part de lettre qui couvre sa case,
// les lettres gardent donc leurs bords à toutes les tailles. Le pointeur écarte
// les points sur des ressorts et les éclaire ; un clic envoie une onde dans le
// mot. Touches Havria :
//   - dégradé sarcelle vers bleu nuit, comme si le mot s'enfonçait dans la nuit ;
//   - le point du « i » est une fenêtre allumée, à l'orange de la lampe du logo ;
//   - à la première apparition, les points montent se placer puis la fenêtre
//     s'allume (une seule fois, et jamais si le mouvement est réduit).
//
// Un seul fichier, React seulement. Un canevas 2D pour les points et le grain ;
// le contenu du pied de page (liens, boutons) est passé en enfants, en HTML réel.

import * as React from 'react';

export interface HalftonePalette {
  /** Fond du pied de page. */
  background: string;
  /** Points en haut du mot. */
  inkTop: string;
  /** Points au ras du bord bas. */
  inkBottom: string;
  /** Couleur vers laquelle un point s'éclaire quand on le pousse. */
  warm: string;
  /** La fenêtre allumée (point du i). */
  lamp: string;
}

const HAVRIA: HalftonePalette = {
  background: '#001a38',
  inkTop: '#2fd1bc',
  inkBottom: '#0d3766',
  warm: '#ffffff',
  lamp: '#ed7b00',
};

export interface HalftoneWordmarkFooterProps {
  /** Le mot imprimé en points. */
  wordmark?: string;
  /** Contenu du pied de page, au-dessus du mot. */
  children?: React.ReactNode;
  palette?: Partial<HalftonePalette>;
  /** Part de la hauteur des capitales qui dépasse sous le bord, 0 à 0,6. */
  crop?: number;
  /** Grain d'impression, 0 à 1. */
  grain?: number;
  /** Réaction au pointeur et au clic. */
  interactive?: boolean;
  /** Police du mot. */
  fontFamily?: string;
  fontWeight?: number;
  /** Hauteur de la bande du mot (longueur CSS définie). */
  bandHeight?: string;
  className?: string;
}

// #region halftone
/** Hex → [r, g, b] 0–255, ou null. */
function hex(value: string) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((value || '').trim());
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** Rayon d'un point pour une couverture [0, 1] : fidèle à l'aire, le ton reste égal. */
function dotRadius(coverage: number, gap: number) {
  const c = coverage < 0 ? 0 : coverage > 1 ? 1 : coverage;
  return Math.sqrt(c) * gap * 0.56;
}

/** Un pas du ressort qui ramène un point chez lui, plus la poussée du pointeur. */
function step(x: number, y: number, vx: number, vy: number, hx: number, hy: number, px: number, py: number, r: number) {
  const dx = x - px;
  const dy = y - py;
  const d2 = dx * dx + dy * dy;
  if (r > 0 && d2 < r * r) {
    const d = Math.sqrt(d2) + 0.001;
    const f = (1 - d / r) * 2.6;
    vx += (dx / d) * f;
    vy += (dy / d) * f;
  }
  vx = (vx + (hx - x) * 0.05) * 0.84;
  vy = (vy + (hy - y) * 0.05) * 0.84;
  return [x + vx, y + vy, vx, vy];
}
// #endregion

const mix = (a: number[], b: number[], t: number) =>
  `rgb(${Math.round(a[0] + (b[0] - a[0]) * t)},${Math.round(a[1] + (b[1] - a[1]) * t)},${Math.round(a[2] + (b[2] - a[2]) * t)})`;

const DISPLAY = '"Bricolage Grotesque Variable", "Instrument Sans Variable", system-ui, sans-serif';

export default function HalftoneWordmarkFooter({
  wordmark = 'Havria',
  children,
  palette,
  crop = 0.22,
  grain = 0.5,
  interactive = true,
  fontFamily = DISPLAY,
  fontWeight = 800,
  bandHeight = 'clamp(130px, 21vw, 340px)',
  className = '',
}: HalftoneWordmarkFooterProps) {
  const colors = { ...HAVRIA, ...(palette || {}) };
  const rootRef = React.useRef<HTMLElement | null>(null);
  const bandRef = React.useRef<HTMLDivElement | null>(null);
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const opts = React.useRef({ interactive });
  React.useEffect(() => {
    opts.current = { interactive };
  }, [interactive]);
  const key = [wordmark, crop, grain, fontFamily, fontWeight, colors.background, colors.inkTop, colors.inkBottom, colors.warm, colors.lamp].join('|');

  React.useEffect(() => {
    const root = rootRef.current;
    const band = bandRef.current;
    const canvas = canvasRef.current;
    if (!root || !band || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const top = hex(colors.inkTop) || [47, 209, 188];
    const bottom = hex(colors.inkBottom) || [13, 55, 102];
    const warm = hex(colors.warm) || [255, 255, 255];
    const lamp = hex(colors.lamp) || [237, 123, 0];

    let w = 0, h = 0, dpr = 1, gap = 6, radius = 80;
    let px = -1e5, py = -1e5;
    let raf = 0, visible = false, awake = true, revealed = reduced;
    let lampOn = reduced ? 1 : 0; // 0 → 1 : la fenêtre s'allume après l'arrivée des points
    let lampAt = -1;
    let ring = { x: 0, y: 0, t: -1 };
    // Tableaux plats : x, y, vx, vy, hx, hy, r, lampe (0/1) par point
    let dots = new Float32Array(0);
    let base: string[] = [];
    let baseRgb: number[][] = [];
    let count = 0;
    let grainTile: HTMLCanvasElement | null = null;

    const layout = () => {
      const rect = band.getBoundingClientRect();
      w = Math.max(1, Math.round(rect.width));
      h = Math.max(1, Math.round(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      gap = w < 640 ? 4 : w < 1024 ? 5 : 6;
      radius = w < 640 ? 48 : 80;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);

      const mask = document.createElement('canvas');
      mask.width = w;
      mask.height = h;
      const m = mask.getContext('2d', { willReadFrequently: true });
      if (!m) return;
      // Même largeur de caractère que le logo (font-stretch 90 %)
      const ms = m as CanvasRenderingContext2D & { fontStretch?: string };
      if ('fontStretch' in ms) ms.fontStretch = 'semi-condensed';
      const word = wordmark || ' ';
      m.font = `${fontWeight} 100px ${fontFamily}`;
      const fit = (w * 0.965) / Math.max(1, m.measureText(word).width) * 100;
      m.font = `${fontWeight} ${fit}px ${fontFamily}`;
      const box = m.measureText(word);
      const cap = box.actualBoundingBoxAscent || fit * 0.72;
      const xH = m.measureText('x').actualBoundingBoxAscent || cap * 0.7;
      const c = Math.max(0, Math.min(0.6, crop));
      const x0 = (w - box.width) / 2;
      const baseline = h + cap * c;
      m.fillStyle = '#000';
      m.textBaseline = 'alphabetic';
      m.fillText(word, x0, baseline);
      const img = m.getImageData(0, 0, w, h).data;

      // Zone du point du « i » : au-dessus de la hauteur d'x, dans la chasse du i
      const iAt = word.lastIndexOf('i');
      const iL = iAt >= 0 ? x0 + m.measureText(word.slice(0, iAt)).width : -1;
      const iR = iAt >= 0 ? x0 + m.measureText(word.slice(0, iAt + 1)).width : -1;
      const tittleBelow = baseline - xH * 1.06;
      const wordTop = baseline - cap;

      const cols = Math.ceil(w / gap);
      const rows = Math.ceil(h / gap);
      const tmp: number[] = [];
      base = [];
      baseRgb = [];
      for (let gy = 0; gy < rows; gy++) {
        for (let gx = 0; gx < cols; gx++) {
          let sum = 0;
          for (let sy = 0; sy < 3; sy++) {
            for (let sx = 0; sx < 3; sx++) {
              const x = Math.min(w - 1, Math.floor(gx * gap + ((sx + 0.5) * gap) / 3));
              const y = Math.min(h - 1, Math.floor(gy * gap + ((sy + 0.5) * gap) / 3));
              sum += img[(y * w + x) * 4 + 3];
            }
          }
          const cov = sum / (9 * 255);
          if (cov < 0.06) continue;
          const hx = gx * gap + gap / 2;
          const hy = gy * gap + gap / 2;
          const isLamp = hx >= iL && hx <= iR && hy < tittleBelow ? 1 : 0;
          tmp.push(hx, hy, 0, 0, hx, hy, dotRadius(cov, gap), isLamp);
          const t = Math.max(0, Math.min(1, (hy - wordTop) / Math.max(1, h - wordTop)));
          const rgb = [0, 1, 2].map((k) => top[k] + (bottom[k] - top[k]) * t * t);
          baseRgb.push(rgb);
          base.push(mix(rgb, rgb, 0));
        }
      }
      dots = new Float32Array(tmp);
      count = tmp.length / 8;

      // Points dispersés sous le bord, en attente de leur montée
      if (!revealed) {
        for (let i = 0; i < count; i++) {
          const j = i * 8;
          dots[j] += (Math.random() - 0.5) * 60;
          dots[j + 1] += h * (0.35 + Math.random() * 0.6);
        }
      }

      grainTile = document.createElement('canvas');
      grainTile.width = 256;
      grainTile.height = 256;
      const g = grainTile.getContext('2d');
      if (g) {
        const id = g.createImageData(256, 256);
        for (let i = 0; i < id.data.length; i += 4) {
          const v = Math.random() * 255;
          id.data[i] = id.data[i + 1] = id.data[i + 2] = v;
          id.data[i + 3] = Math.random() < 0.5 ? 0 : 255;
        }
        g.putImageData(id, 0, 0);
      }
      awake = true;
    };

    const draw = (now: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = colors.background;
      ctx.fillRect(0, 0, w, h);

      if (!revealed) { awake = false; return; } // rien avant la montée des points
      const animate = !reduced;
      const r = opts.current.interactive && !reduced ? radius : 0;
      const ringAge = ring.t < 0 ? 1e9 : now - ring.t;
      const ringR = ringAge * 0.9;
      let moving = false;
      const lamps: number[] = [];
      for (let i = 0; i < count; i++) {
        const j = i * 8;
        let x = dots[j], y = dots[j + 1], vx = dots[j + 2], vy = dots[j + 3];
        const hx = dots[j + 4], hy = dots[j + 5];
        if (animate) {
          if (ringAge < 900) {
            const dx = hx - ring.x, dy = hy - ring.y;
            const d = Math.sqrt(dx * dx + dy * dy) + 0.001;
            const bandF = 1 - Math.min(1, Math.abs(d - ringR) / 26);
            if (bandF > 0) {
              const f = bandF * 3.2 * (1 - ringAge / 900);
              vx += (dx / d) * f;
              vy += (dy / d) * f;
            }
          }
          const s = step(x, y, vx, vy, hx, hy, px, py, r);
          x = s[0]; y = s[1]; vx = s[2]; vy = s[3];
          if (Math.abs(vx) + Math.abs(vy) > 0.02 || Math.abs(x - hx) + Math.abs(y - hy) > 0.05) moving = true;
          else { x = hx; y = hy; vx = 0; vy = 0; }
          dots[j] = x; dots[j + 1] = y; dots[j + 2] = vx; dots[j + 3] = vy;
        }
        if (dots[j + 7]) { lamps.push(j); continue; }
        const k = Math.min(1, Math.hypot(x - hx, y - hy) / 28);
        ctx.fillStyle = k > 0.02 ? mix(baseRgb[i], warm, k) : base[i];
        ctx.beginPath();
        ctx.arc(x, y, dots[j + 6], 0, 6.2832);
        ctx.fill();
      }

      // La fenêtre allumée : s'allume une fois les points arrivés, avec un halo
      if (lamps.length) {
        if (lampAt < 0 && revealed && !moving) lampAt = now;
        if (!reduced && lampAt >= 0 && lampOn < 1) {
          const t = Math.min(1, (now - lampAt) / 700);
          // petit vacillement à l'allumage
          lampOn = t < 1 ? t * (0.75 + 0.25 * Math.sin(t * 26)) : 1;
          moving = true;
        }
        const unlit = baseRgb[lamps[0] / 8];
        ctx.save();
        ctx.fillStyle = lampOn > 0.02 ? mix(unlit, lamp, lampOn) : base[lamps[0] / 8];
        if (lampOn > 0.02) {
          ctx.shadowColor = `rgba(${lamp[0]},${lamp[1]},${lamp[2]},${0.75 * lampOn})`;
          ctx.shadowBlur = gap * 3;
        }
        ctx.beginPath();
        for (const j of lamps) {
          ctx.moveTo(dots[j] + dots[j + 6], dots[j + 1]);
          ctx.arc(dots[j], dots[j + 1], dots[j + 6] * (1 + 0.12 * lampOn), 0, 6.2832);
        }
        ctx.fill();
        ctx.restore();
      }

      if (grainTile && grain > 0) {
        ctx.globalAlpha = Math.min(1, grain) * 0.09;
        ctx.globalCompositeOperation = 'overlay';
        const pattern = ctx.createPattern(grainTile, 'repeat');
        if (pattern) {
          ctx.fillStyle = pattern;
          ctx.fillRect(0, 0, w, h);
        }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
      awake = moving || ringAge < 900 || px > -1e4;
    };

    const loop = (now: number) => {
      raf = 0;
      if (!visible) return;
      draw(now);
      if (awake) raf = requestAnimationFrame(loop);
    };
    const wake = () => {
      awake = true;
      if (!raf && visible) raf = requestAnimationFrame(loop);
    };

    const toLocal = (e: PointerEvent) => {
      const b = canvas.getBoundingClientRect();
      return [e.clientX - b.left, e.clientY - b.top];
    };
    const onMove = (e: PointerEvent) => {
      if (!opts.current.interactive || !revealed) return;
      [px, py] = toLocal(e);
      wake();
    };
    const onLeave = () => {
      px = -1e5;
      py = -1e5;
      wake();
    };
    const onDown = (e: PointerEvent) => {
      if (!opts.current.interactive || reduced || !revealed) return;
      if ((e.target as HTMLElement).closest('a,button,input,select,textarea')) return;
      const [x, y] = toLocal(e);
      if (y < -40) return; // clic dans le contenu, loin du mot
      ring = { x, y, t: performance.now() };
      wake();
    };

    layout();
    draw(performance.now());

    root.addEventListener('pointermove', onMove);
    root.addEventListener('pointerleave', onLeave);
    root.addEventListener('pointerdown', onDown);
    let lastW = w;
    const ro = new ResizeObserver(() => {
      const nw = Math.round(band.getBoundingClientRect().width);
      if (nw === lastW) return; // la barre d'adresse mobile ne refait pas tout
      lastW = nw;
      layout();
      draw(performance.now());
      wake();
    });
    ro.observe(band);
    const io = new IntersectionObserver((entries) => {
      const e = entries[0];
      visible = e ? e.isIntersecting : true;
      // La montée des points démarre quand le mot est bien en vue
      if (visible && !revealed && e && e.intersectionRatio > 0.35) revealed = true;
      if (visible) wake();
    }, { threshold: [0, 0.35, 0.6] });
    io.observe(band);
    // La police du mot peut arriver après : on recompose dans la bonne face
    let alive = true;
    const relayout = () => {
      if (!alive) return;
      layout();
      draw(performance.now());
      wake();
    };
    if (document.fonts) {
      document.fonts.load(`${fontWeight} 100px ${fontFamily}`, wordmark).then(relayout, () => undefined);
    }

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      root.removeEventListener('pointermove', onMove);
      root.removeEventListener('pointerleave', onLeave);
      root.removeEventListener('pointerdown', onDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return (
    <footer ref={rootRef} className={`relative isolate overflow-hidden ${className}`} style={{ background: colors.background }}>
      {children}
      <div ref={bandRef} className="relative" style={{ height: bandHeight }} aria-hidden="true">
        <canvas ref={canvasRef} className="absolute inset-0 block size-full max-w-none" />
      </div>
    </footer>
  );
}
