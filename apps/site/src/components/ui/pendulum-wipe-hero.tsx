// PendulumWipeHero : composant d'origine (21st.dev), adapté à Havria.
//
// Le cordon d'une clé de chambre pend d'un point très au-dessus de l'écran ; sa
// ligne sépare deux faces de la même page : bleu nuit (la question) et blanc
// cassé (la réponse). Chaque oscillation retourne la page sous le cordon, et
// chaque face ne change de phrase que lorsqu'elle est entièrement cachée.
//
// Ce qui change par rapport à l'original :
//   * la physique (pendule double amorti) et le découpage sont repris tels quels ;
//   * couleurs du logo Havria (INK = bleu nuit, BONE = blanc cassé, accent sarcelle) ;
//   * polices du site (Bricolage Grotesque, Instrument Sans) au lieu des polices
//     intégrées en base64 ;
//   * pas de barre de navigation ni de panier : le site a déjà son en-tête ;
//   * un seul <h1> (la face « réponse » est un double décoratif) ;
//   * le porte-clé est une image fournie par la page (public/havria-charm.webp) ;
//   * textes reçus en propriétés (bilingue), appel à l'action en lien interne.
import * as React from "react"

export type PendulumWipeHeroProps = {
  /** Toute longueur CSS définie : le héros s'y mesure. */
  height?: number | string
  /** Face bleu nuit (la question). \n pour le retour à la ligne. */
  questions: string[]
  /** Face blanc cassé (la réponse). \n pour le retour à la ligne. */
  answers: string[]
  /** Ligne sous le titre. */
  tagline: string
  ctaLabel?: string
  ctaHref?: string
  /** Lien interne : la page s'occupe de la navigation (routeur). */
  onCta?: (e: React.MouseEvent<HTMLAnchorElement>) => void
  secondaryLabel?: string
  secondaryHref?: string
  onSecondary?: (e: React.MouseEvent<HTMLAnchorElement>) => void
  /** Boutons posés au-dessus des deux faces (ils ne s'inversent pas avec le
   *  cordon). Remplace ctaLabel/secondaryLabel quand il est fourni. */
  actions?: React.ReactNode
  /** Porte-clé : fond transparent, anneau en haut au centre, ratio 240 × 292. */
  charm: string
  charmLabel: string
  autoplay?: boolean
  className?: string
}

const INK = "#001a38"
const BONE = "#f3f6f7"
const TEAL = "#00a391"

// #region physics
// Angles are radians from straight down, positive = charm to the right.
// The rope (pivot to ring) and the charm (ring to its centre) form a damped
// double pendulum. Lengths are in rope units, so the feel does not change
// with the hero's size. The main mode's period is about 3 s, as measured in
// the reference; the charm's own wobble is about 0.6 s.
type Swing = { a1: number; w1: number; a2: number; w2: number }

const SWING = {
  g: 4.6,
  l1: 1,
  l2: 0.08,
  m1: 1.5,
  m2: 1,
  /** Air drag on the rope: about 0.86 of the amplitude left per half swing. */
  c1: 0.2,
  /** Friction in the ring: the charm's wobble settles in under a second. */
  c2: 3,
  /** Stiffness of the hand while dragging (rad/s^2 per rad). */
  hand: 70,
  /** How far the charm may turn off the rope before the ring stops it. */
  lagMax: 1.05,
  stop: 900,
  dt: 1 / 240,
}

/** Accelerations of a free swing, plus an external torque on the rope. */
function swingAcc(s: Swing, torque: number): [number, number] {
  const { g, l1, l2, m1, m2, c1, c2 } = SWING
  const d = s.a1 - s.a2
  const den = 2 * m1 + m2 - m2 * Math.cos(2 * d)
  const acc1 =
    (-g * (2 * m1 + m2) * Math.sin(s.a1) -
      m2 * g * Math.sin(s.a1 - 2 * s.a2) -
      2 * Math.sin(d) * m2 * (s.w2 * s.w2 * l2 + s.w1 * s.w1 * l1 * Math.cos(d))) /
    (l1 * den)
  const acc2 =
    (2 * Math.sin(d) * (s.w1 * s.w1 * l1 * (m1 + m2) + g * (m1 + m2) * Math.cos(s.a1) + s.w2 * s.w2 * l2 * m2 * Math.cos(d))) /
    (l2 * den)
  return [acc1 - c1 * s.w1 + torque, acc2 - c2 * (s.w2 - s.w1)]
}

/** The charm alone, hanging from a ring that is being moved (a drag). */
function charmAcc(s: Swing, acc1: number): number {
  const { g, l1, l2, c2 } = SWING
  // Ring acceleration in y-up coordinates.
  const ax = l1 * (acc1 * Math.cos(s.a1) - s.w1 * s.w1 * Math.sin(s.a1))
  const ay = l1 * (acc1 * Math.sin(s.a1) + s.w1 * s.w1 * Math.cos(s.a1))
  return -((g + ay) * Math.sin(s.a2) + ax * Math.cos(s.a2)) / l2 - c2 * (s.w2 - s.w1)
}

/** One fixed step (semi-implicit Euler). Free unless a drag target is given. */
function stepSwing(s: Swing, torque: number, dragTo: number | null): void {
  const dt = SWING.dt
  let acc1: number
  let acc2: number
  if (dragTo === null) {
    ;[acc1, acc2] = swingAcc(s, torque)
  } else {
    // The hand holds the rope on a stiff, critically damped spring.
    acc1 = SWING.hand * (dragTo - s.a1) - 2 * Math.sqrt(SWING.hand) * s.w1
    acc2 = charmAcc(s, acc1)
  }
  // The ring's eye stops the charm from turning more than about 60 degrees
  // off the rope: past that it meets a soft, lossy stop instead of spinning.
  const lag = s.a2 - s.a1
  const over = Math.abs(lag) - SWING.lagMax
  if (over > 0) acc2 -= Math.sign(lag) * (SWING.stop * over + 14 * Math.abs(s.w2 - s.w1))
  s.w1 += acc1 * dt
  s.w2 += acc2 * dt
  // Soft stops far past anything the hero needs, so a wild fling stays sane.
  const lim = 1.25
  if (s.a1 > lim && s.w1 > 0) s.w1 *= 0.9
  if (s.a1 < -lim && s.w1 < 0) s.w1 *= 0.9
  s.a1 += s.w1 * dt
  s.a2 += s.w2 * dt
}

/** Swing energy expressed as the amplitude (radians) it would reach. */
function amplitudeOf(s: Swing): number {
  const w0sq = SWING.g / (SWING.l1 + SWING.l2)
  const e = (s.w1 * s.w1) / (2 * w0sq) + (1 - Math.cos(s.a1))
  return Math.acos(Math.max(-1, 1 - e))
}

/** Pumping torque that steers the swing toward a target amplitude. */
function pumpTorque(s: Swing, target: number): number {
  const err = target - amplitudeOf(s)
  const k = Math.max(-0.7, Math.min(0.9, 9 * err))
  return (k * s.w1) / (Math.abs(s.w1) + 0.25)
}
// #endregion physics

// #region wipe
// The wipe line runs through the pivot P at angle a. A point X is on the right
// of it when its own angle seen from P (from straight down) is larger than a.
type Pt = [number, number]

function angleFrom(p: Pt, x: Pt): number {
  return Math.atan2(x[0] - p[0], x[1] - p[1])
}

/** The part of a w x h box on the right of the line, as a polygon. */
function rightOfLine(p: Pt, a: number, w: number, h: number): Pt[] {
  const c = Math.cos(a)
  const s = Math.sin(a)
  const f = (q: Pt) => (q[0] - p[0]) * c - (q[1] - p[1]) * s
  const box: Pt[] = [
    [0, 0],
    [w, 0],
    [w, h],
    [0, h],
  ]
  const out: Pt[] = []
  for (let i = 0; i < 4; i++) {
    const A = box[i]
    const B = box[(i + 1) % 4]
    const fa = f(A)
    const fb = f(B)
    if (fa >= 0) out.push(A)
    if ((fa >= 0) !== (fb >= 0)) {
      const t = fa / (fa - fb)
      out.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t])
    }
  }
  return out
}

/** Angular span [min, max] of a rectangle as seen from the pivot. */
function spanOf(p: Pt, x0: number, y0: number, x1: number, y1: number): [number, number] {
  const as = [angleFrom(p, [x0, y0]), angleFrom(p, [x1, y0]), angleFrom(p, [x1, y1]), angleFrom(p, [x0, y1])]
  return [Math.min(...as), Math.max(...as)]
}

/**
 * Face L (answer) lies left of the line and face R (problem) right of it.
 * L is hidden in a region when the line sits left of the whole region, i.e.
 * the rope angle is below the region's smallest angle; R is hidden when it is
 * above the largest.
 */
function hiddenSide(a: number, span: [number, number]): "L" | "R" | null {
  if (a < span[0]) return "L"
  if (a > span[1]) return "R"
  return null
}
// #endregion wipe

const css =
  ".pwh-root{position:relative;width:100%;overflow:hidden;container-type:size;isolation:isolate;--pwh-g:clamp(16px,3.4cqw,48px);font-family:'Instrument Sans Variable',ui-sans-serif,system-ui,sans-serif;-webkit-font-smoothing:antialiased}" +
  ".pwh-face{position:absolute;inset:0;overflow:hidden}" +
  ".pwh-wash{position:absolute;inset:0;pointer-events:none;background:radial-gradient(120% 80% at 50% -12%,rgba(255,255,255,.1),rgba(255,255,255,0) 62%),radial-gradient(90% 60% at 50% 115%,rgba(0,0,0,.14),rgba(0,0,0,0) 70%)}" +
  ".pwh-glow{position:absolute;inset:0;pointer-events:none;background:radial-gradient(60% 45% at 50% 108%,rgba(0,163,145,.38),rgba(0,163,145,0) 70%)}" +
  ".pwh-head{position:absolute;left:var(--pwh-g);right:var(--pwh-g);top:40%;transform:translateY(-50%);margin:0;text-align:center;white-space:pre-line;font-family:'Bricolage Grotesque Variable','Arial Black',Impact,sans-serif;font-weight:800;font-stretch:78%;line-height:.9;letter-spacing:-.015em;pointer-events:none;user-select:none;-webkit-user-select:none}" +
  ".pwh-line{display:block}" +
  ".pwh-foot{position:absolute;left:var(--pwh-g);right:var(--pwh-g);bottom:var(--pwh-g);display:flex;flex-direction:column;align-items:center;gap:18px}" +
  ".pwh-tagline{margin:0;font-size:clamp(15px,1.4cqw,18px);line-height:1.45;text-align:center;opacity:.82;max-width:36em;text-wrap:balance}" +
  ".pwh-actions{display:flex;flex-wrap:wrap;justify-content:center;gap:10px}" +
  ".pwh-foot--raised{bottom:calc(var(--pwh-g) + 76px)}" +
  ".pwh-layer{position:absolute;left:var(--pwh-g);right:var(--pwh-g);bottom:var(--pwh-g);z-index:3;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:12px}" +
  "@container (max-width:520px){.pwh-foot--raised{bottom:calc(var(--pwh-g) + 128px)}}" +
  ".pwh-cta{display:inline-flex;align-items:center;gap:10px;height:50px;padding:0 26px;border-radius:999px;font-size:16px;font-weight:600;line-height:1;text-decoration:none;white-space:nowrap;transition:transform .25s cubic-bezier(.2,.9,.25,1)}" +
  ".pwh-cta:hover{transform:translateY(-2px)}" +
  ".pwh-cta svg{width:16px;height:16px;transition:transform .25s}" +
  ".pwh-cta:hover svg{transform:translateX(3px)}" +
  ".pwh-ghost{display:inline-flex;align-items:center;height:50px;padding:0 22px;border-radius:999px;font-size:16px;font-weight:600;line-height:1;text-decoration:none;white-space:nowrap;color:inherit;box-shadow:inset 0 0 0 1.5px color-mix(in srgb,currentColor 40%,transparent);transition:box-shadow .2s}" +
  ".pwh-ghost:hover{box-shadow:inset 0 0 0 1.5px currentColor}" +
  ".pwh-shade{position:absolute;left:0;top:0;width:72px;transform-origin:0 0;pointer-events:none;background:linear-gradient(to left,rgba(0,0,0,.22),rgba(0,0,0,.06) 40%,rgba(0,0,0,0))}" +
  ".pwh-rope{position:absolute;inset:0;width:100%;height:100%;z-index:4;pointer-events:none;overflow:visible}" +
  ".pwh-charmbox{position:absolute;left:0;top:0;z-index:5;filter:drop-shadow(9px 14px 9px rgba(0,0,0,.34)) drop-shadow(2px 3px 2px rgba(0,0,0,.24))}" +
  ".pwh-charm{position:relative;display:block;padding:0;margin:0;border:0;background:transparent;cursor:grab;touch-action:none;transform-origin:50% 1%;-webkit-tap-highlight-color:transparent}" +
  ".pwh-charm:active{cursor:grabbing}" +
  ".pwh-charm img{position:absolute;left:0;top:0;display:block;width:100%;height:100%;max-width:none;object-fit:contain;pointer-events:none;-webkit-user-drag:none}" +
  ".pwh-root a:focus-visible,.pwh-root button:focus-visible{outline:2px solid " + TEAL + ";outline-offset:3px}" +
  ".pwh-in{animation:pwh-rise .9s cubic-bezier(.2,.9,.25,1) both}" +
  "@keyframes pwh-rise{from{opacity:0;transform:translateY(38%)}to{opacity:1;transform:none}}" +
  ".pwh-fade{animation:pwh-fade .8s ease both}" +
  "@keyframes pwh-fade{from{opacity:0}to{opacity:1}}" +
  "@container (max-width:520px){.pwh-cta,.pwh-ghost{height:46px;font-size:15px}}" +
  "@media (prefers-reduced-motion:reduce){.pwh-in,.pwh-fade{animation:none}.pwh-cta,.pwh-cta svg{transition:none}}"

type Fit = { q: number[]; a: number[]; w: number; h: number }

function lines(s: string) {
  return s.split("\n")
}

const ArrowIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
)

export function PendulumWipeHero({
  height = "100svh",
  questions,
  answers,
  tagline,
  ctaLabel,
  ctaHref,
  onCta,
  secondaryLabel,
  secondaryHref,
  onSecondary,
  actions,
  charm,
  charmLabel,
  autoplay = true,
  className,
}: PendulumWipeHeroProps) {
  const rootRef = React.useRef<HTMLDivElement>(null)
  const faceRRef = React.useRef<HTMLDivElement>(null)
  const shadeRef = React.useRef<HTMLDivElement>(null)
  const ropeRef = React.useRef<SVGLineElement>(null)
  const ropeShRef = React.useRef<SVGLineElement>(null)
  const ropeHiRef = React.useRef<SVGLineElement>(null)
  const boxRef = React.useRef<HTMLDivElement>(null)
  const charmRef = React.useRef<HTMLButtonElement>(null)

  // L = bone face (answers), R = black face (questions), each with its line index.
  const [faces, setFaces] = React.useState({ L: 0, R: 0 })
  const [fit, setFit] = React.useState<Fit | null>(null)
  const [size, setSize] = React.useState({ w: 0, h: 0 })

  // Everything the animation loop reads lives here, so the loop never restarts.
  const live = React.useRef({
    s: { a1: -0.5, w1: 0, a2: -0.5, w2: 0 } as Swing,
    faces: { L: 0, R: 0 },
    armed: { L: false, R: false },
    w: 0,
    h: 0,
    fit: null as Fit | null,
    drag: null as null | { id: number; to: number; hist: [number, number][]; moved: number; x0: number; y0: number },
    lastUser: -1e9,
    t0: 0,
    reduced: false,
    autoplay,
    nq: questions.length,
    na: answers.length,
    hover: null as null | [number, number, number],
  })
  // Réglages lus par la boucle, mis à jour après chaque rendu
  React.useEffect(() => {
    live.current.autoplay = autoplay
    live.current.nq = questions.length
    live.current.na = answers.length
  }, [autoplay, questions.length, answers.length])

  // Geometry: the pivot sits above the top centre; the charm rests at 66%.
  const geo = React.useCallback((w: number, h: number, reduced: boolean) => {
    // Cord long enough to feel heavy, and a pivot high enough that the whole
    // frame clears at about 41 degrees even on a narrow phone.
    const base = Math.max(0.72 * h, Math.min(1.9 * h, 1.25 * w))
    const g = Math.max(16, Math.min(48, w * 0.034))
    // With reduced motion the cord rests in the left gutter, clear of every word.
    const px = reduced ? g * 0.5 : w / 2
    const py = Math.min(0.66 * h - base, -(w / 2) / Math.tan(0.72))
    const L = 0.66 * h - py
    const charmSize = Math.max(56, Math.min(104, h * 0.1, w * 0.17))
    return { L, p: [px, py] as Pt, charm: charmSize }
  }, [])

  // Size each headline to its own text, once the fonts are in.
  React.useLayoutEffect(() => {
    const el = rootRef.current
    if (!el) return
    let alive = true
    const measure = () => {
      const r = el.getBoundingClientRect()
      const w = r.width
      const h = r.height
      const g = Math.max(16, Math.min(48, w * 0.034))
      const ctx = document.createElement("canvas").getContext("2d")
      if (!ctx) return
      ctx.font = "800 100px 'Bricolage Grotesque Variable', 'Arial Black', sans-serif"
      // Titres resserrés (font-stretch 78 %) : la mesure en largeur normale reste prudente
      if ("fontStretch" in ctx) (ctx as CanvasRenderingContext2D & { fontStretch: string }).fontStretch = "condensed"
      const avail = w - 2 * g - 8
      const sizeOf = (t: string) => {
        const ls = lines(t)
        let widest = 0
        for (const l of ls) widest = Math.max(widest, ctx.measureText(l).width)
        const s = Math.max(28, Math.min((avail / widest) * 100, w * 0.125, (h * 0.3) / (ls.length * 0.9)))
        return { s, w: (widest * s) / 100, h: ls.length * 0.92 * s }
      }
      const q = questions.map(sizeOf)
      const a = answers.map(sizeOf)
      const all = q.concat(a)
      // The swap zone is the largest box any line takes, so a face is only
      // rewritten while every candidate would be hidden.
      const out: Fit = {
        q: q.map((x) => x.s),
        a: a.map((x) => x.s),
        w: Math.max(...all.map((x) => x.w)),
        h: Math.max(...all.map((x) => x.h)),
      }
      if (!alive) return
      live.current.fit = out
      live.current.w = w
      live.current.h = h
      setFit(out)
      setSize({ w, h })
    }
    measure()
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts
    if (fonts) {
      Promise.all([fonts.load("800 100px 'Bricolage Grotesque Variable'"), fonts.load("600 16px 'Instrument Sans Variable'")])
        .then(measure)
        .catch(() => {})
    }
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => {
      alive = false
      ro.disconnect()
    }
  }, [questions, answers])

  // The loop.
  React.useEffect(() => {
    const el = rootRef.current
    if (!el) return
    const st = live.current
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)")
    st.reduced = mq.matches
    const onMq = () => {
      st.reduced = mq.matches
    }
    mq.addEventListener("change", onMq)

    let raf = 0
    let last = performance.now()
    st.t0 = last
    let acc = 0
    let visible = true
    const io = new IntersectionObserver((es) => {
      visible = es[0] ? es[0].isIntersecting : true
    })
    io.observe(el)

    if (st.reduced) {
      st.s.a1 = 0
      st.s.a2 = 0
    }

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      const dtw = Math.min(0.05, (now - last) / 1000)
      last = now
      const w = st.w
      const h = st.h
      const f = st.fit
      if (!w || !h || !f || !visible) return
      const { L, p, charm: cs } = geo(w, h, st.reduced)
      const s = st.s
      const t = (now - st.t0) / 1000

      // --- control: pump just past the headline zone while idle -----------
      const cx = w / 2
      const cy = h * 0.4
      const zone = spanOf(p, cx - f.w / 2, cy - f.h / 2, cx + f.w / 2, cy + f.h / 2)
      const copyAmp = Math.max(-zone[0], zone[1]) + 0.06
      const idle = now - st.lastUser > 3200 && !st.drag
      let torque = 0
      if (!st.reduced && !st.drag && st.autoplay && idle && t > 1.6) torque = pumpTorque(s, Math.min(1.05, copyAmp + 0.03))

      // --- integrate -------------------------------------------------------
      acc += dtw
      let steps = 0
      while (acc >= SWING.dt && steps < 40) {
        stepSwing(s, torque, st.drag ? st.drag.to : null)
        acc -= SWING.dt
        steps++
      }
      if (steps >= 40) acc = 0

      // --- copy: a face changes only while hidden over the whole zone -------
      const a = s.a1
      const hid = hiddenSide(a, zone)
      let changed = false
      if (hid === "L") {
        if (st.armed.L) {
          st.faces = { L: (st.faces.L + 1) % st.na, R: st.faces.R }
          st.armed.L = false
          changed = true
        }
      } else st.armed.L = true
      if (hid === "R") {
        if (st.armed.R) {
          st.faces = { L: st.faces.L, R: (st.faces.R + 1) % st.nq }
          st.armed.R = false
          changed = true
        }
      } else st.armed.R = true
      if (changed) setFaces({ ...st.faces })

      // --- draw ------------------------------------------------------------
      const drop = st.reduced ? 1 : dropIn(t)
      const rl = L * drop
      const rx = p[0] + rl * Math.sin(a)
      const ry = p[1] + rl * Math.cos(a)
      const poly = rightOfLine(p, a, w, h)
      const fr = faceRRef.current
      if (fr) {
        fr.style.clipPath = poly.length
          ? "polygon(" + poly.map((q) => q[0].toFixed(2) + "px " + q[1].toFixed(2) + "px").join(",") + ")"
          : "polygon(0 0,0 0,0 0)"
      }
      const sh = shadeRef.current
      if (sh) {
        sh.style.height = (L + h * 2).toFixed(0) + "px"
        sh.style.transform =
          "translate(" + p[0].toFixed(2) + "px," + p[1].toFixed(2) + "px) rotate(" + (-a).toFixed(5) + "rad) translateX(-100%)"
      }
      const rope = ropeRef.current
      const ropeSh = ropeShRef.current
      const ropeHi = ropeHiRef.current
      if (rope && ropeSh && ropeHi) {
        // The sheen sits on the lit (upper-left) side of the cord, so it still
        // reads on the black face.
        const hx = -0.7 * Math.cos(a)
        const hy = 0.7 * Math.sin(a)
        for (const [ln, dx, dy] of [
          [rope, 0, 0],
          [ropeSh, 7, 11],
          [ropeHi, hx, hy],
        ] as [SVGLineElement, number, number][]) {
          ln.setAttribute("x1", (p[0] + dx).toFixed(2))
          ln.setAttribute("y1", (p[1] + dy).toFixed(2))
          ln.setAttribute("x2", (rx + dx).toFixed(2))
          ln.setAttribute("y2", (ry + dy).toFixed(2))
        }
      }
      const box = boxRef.current
      const ch = charmRef.current
      if (box && ch) {
        box.style.transform = "translate(" + (rx - cs / 2).toFixed(2) + "px," + (ry - cs * 0.012).toFixed(2) + "px)"
        ch.style.transform = "rotate(" + (-s.a2).toFixed(5) + "rad)"
      }
    }
    raf = requestAnimationFrame(frame)
    return () => {
      cancelAnimationFrame(raf)
      io.disconnect()
      mq.removeEventListener("change", onMq)
    }
  }, [geo])

  // --- input ---------------------------------------------------------------
  const local = (e: { clientX: number; clientY: number }): Pt => {
    const r = rootRef.current!.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }

  const kick = (dir: number, amount: number) => {
    const st = live.current
    st.s.w1 += dir * amount
    st.lastUser = performance.now()
  }
  const tugDir = () => {
    const s = live.current.s
    return s.w1 !== 0 ? Math.sign(s.w1) : -Math.sign(s.a1 || 1)
  }

  const onCharmDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = live.current
    if (!st.w) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const { p } = geo(st.w, st.h, st.reduced)
    const q = local(e)
    const a = angleFrom(p, q)
    st.drag = { id: e.pointerId, to: a, hist: [[performance.now(), a]], moved: 0, x0: q[0], y0: q[1] }
    st.lastUser = performance.now()
  }
  const onCharmMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = live.current
    const d = st.drag
    if (!d || d.id !== e.pointerId) return
    const { p } = geo(st.w, st.h, st.reduced)
    const q = local(e)
    const a = Math.max(-1.2, Math.min(1.2, angleFrom(p, q)))
    d.to = a
    d.moved = Math.max(d.moved, Math.hypot(q[0] - d.x0, q[1] - d.y0))
    const now = performance.now()
    d.hist.push([now, a])
    while (d.hist.length > 2 && now - d.hist[0][0] > 90) d.hist.shift()
    st.lastUser = now
  }
  const onCharmUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = live.current
    const d = st.drag
    if (!d || d.id !== e.pointerId) return
    st.drag = null
    st.lastUser = performance.now()
    if (d.moved < 6) {
      // A tap is a tug: send it the way it is already going.
      kick(tugDir(), 0.75)
      return
    }
    const h0 = d.hist[0]
    const h1 = d.hist[d.hist.length - 1]
    const dt = (h1[0] - h0[0]) / 1000
    if (dt > 0.008) st.s.w1 = Math.max(-3.2, Math.min(3.2, (h1[1] - h0[1]) / dt))
  }

  // Brushing the cord or charm with the mouse nudges it along.
  const onRootMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = live.current
    if (st.drag || e.pointerType !== "mouse" || !st.w) return
    const { L, p } = geo(st.w, st.h, st.reduced)
    const q = local(e)
    const prev = st.hover
    const now = performance.now()
    st.hover = [q[0], q[1], now]
    if (!prev || now - prev[2] > 80) return
    const a = st.s.a1
    const c = Math.cos(a)
    const s = Math.sin(a)
    const along = (q[0] - p[0]) * s + (q[1] - p[1]) * c
    const across = (q[0] - p[0]) * c - (q[1] - p[1]) * s
    if (along < 0 || along > L * 1.08 || Math.abs(across) > 26) return
    const mv = (q[0] - prev[0]) * c - (q[1] - prev[1]) * s
    st.s.w1 += Math.max(-0.12, Math.min(0.12, (mv / L) * 1.6))
    st.lastUser = now
  }

  const onCharmKey = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault()
      kick(e.key === "ArrowLeft" ? -1 : 1, 0.6)
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault()
      kick(tugDir(), 0.75)
    }
  }

  const { charm: charmSize } = geo(size.w || 1440, size.h || 900, false)

  const renderFace = (side: "L" | "R") => {
    const bone = side === "L"
    const bg = bone ? BONE : INK
    const fg = bone ? INK : BONE
    const list = bone ? answers : questions
    const idx = faces[side] % list.length
    const fs = fit ? (bone ? fit.a : fit.q)[idx] : 0
    // La face bleu nuit est celle qu'on lit et qu'on utilise ; la face claire en
    // est le double, hors de l'arbre d'accessibilité et de l'ordre de tabulation.
    const tab = bone ? -1 : undefined
    const Head = bone ? "div" : "h1"
    return (
      <div
        ref={bone ? undefined : faceRRef}
        className="pwh-face"
        aria-hidden={bone ? true : undefined}
        style={{ background: bg, color: fg, zIndex: bone ? 0 : 2 }}
      >
        {!bone && <div className="pwh-glow" />}
        <div className="pwh-wash" />
        <Head className="pwh-head" style={{ fontSize: fs ? fs.toFixed(2) + "px" : "11cqw", visibility: fit ? "visible" : "hidden" }}>
          {lines(list[idx]).map((l, i) => (
            <span key={i} className="pwh-line pwh-in" style={{ animationDelay: (0.55 + i * 0.09).toFixed(2) + "s" }}>
              {l}
            </span>
          ))}
        </Head>
        <div className={"pwh-foot pwh-fade" + (actions ? " pwh-foot--raised" : "")}>
          <p className="pwh-tagline">{tagline}</p>
          {!actions && ctaLabel && ctaHref && <div className="pwh-actions">
            <a className="pwh-cta" href={ctaHref} tabIndex={tab} onClick={onCta} style={{ background: bone ? INK : TEAL, color: bone ? BONE : INK }}>
              {ctaLabel}
              <ArrowIcon />
            </a>
            {secondaryLabel && secondaryHref && (
              <a className="pwh-ghost" href={secondaryHref} tabIndex={tab} onClick={onSecondary}>
                {secondaryLabel}
              </a>
            )}
          </div>}
        </div>
      </div>
    )
  }

  return (
    <div
      ref={rootRef}
      className={"pwh-root" + (className ? " " + className : "")}
      onPointerMove={onRootMove}
      style={
        {
          height,
          width: "100%",
                    background: INK,
          color: BONE,
        } as React.CSSProperties
      }
    >
      <style>{css}</style>
      {renderFace("L")}
      <div ref={shadeRef} className="pwh-shade" style={{ zIndex: 1 }} />
      {renderFace("R")}
      {actions && <div className="pwh-layer pwh-fade">{actions}</div>}
      <svg className="pwh-rope" aria-hidden="true">
        <line ref={ropeShRef} stroke="rgba(0,0,0,.14)" strokeWidth={3} strokeLinecap="round" />
        <line ref={ropeRef} stroke="#7d7870" strokeWidth={2} strokeLinecap="round" />
        <line ref={ropeHiRef} stroke="rgba(255,255,255,.3)" strokeWidth={0.8} strokeLinecap="round" />
      </svg>
      <div ref={boxRef} className="pwh-charmbox" style={{ width: charmSize, height: charmSize * 1.2167 }}>
        <button
          ref={charmRef}
          type="button"
          className="pwh-charm"
          aria-label={charmLabel}
          onPointerDown={onCharmDown}
          onPointerMove={onCharmMove}
          onPointerUp={onCharmUp}
          onPointerCancel={onCharmUp}
          onKeyDown={onCharmKey}
          style={{ width: charmSize, height: charmSize * 1.2167 }}
        >
          <img src={charm} alt="" width={Math.round(charmSize)} height={Math.round(charmSize * 1.2167)} draggable={false} />
        </button>
      </div>
      <p style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)", margin: 0 }} aria-live="polite">
        {lines(questions[faces.R % questions.length]).join(" ") + " " + lines(answers[faces.L % answers.length]).join(" ")}
      </p>
    </div>
  )
}

// Drop-in: the cord pays out from 55% to full length with a springy landing.
function dropIn(t: number) {
  const u = Math.max(0, t - 0.15)
  if (u <= 0) return 0.55
  const k = 1 - Math.exp(-5.2 * u) * Math.cos(7.5 * u)
  return 0.55 + 0.45 * Math.min(1.04, k)
}

export default PendulumWipeHero
