// Lamp — adapté pour Havria.
//
// Un faisceau de lampe sarcelle qui s'ouvre au-dessus du titre, sur le bleu
// nuit du site. Comme l'original (deux cônes en dégradé conique, une ligne de
// lumière, un halo), mais :
//   - couleurs Havria (navy-deep, sarcelle du logo) au lieu de slate/cyan ;
//   - hauteur fixe d'en-tête de page au lieu de min-h-screen ;
//   - les cônes s'ouvrent en échelle (scaleX) : ils restent proportionnés au
//     téléphone, où 2 × 30rem débordaient ;
//   - aucun mouvement si la personne a demandé moins d'animations.
import { motion, useReducedMotion } from 'framer-motion';
import type { ReactNode } from 'react';
import { cx } from '@/lib/cx';

const TEAL = '0 163 145';
const BG = 'var(--color-navy-deep)';
const EASE = { delay: 0.25, duration: 0.9, ease: 'easeInOut' } as const;

export function LampContainer({ children, className }: { children: ReactNode; className?: string }) {
  const still = useReducedMotion();
  // Au rendu serveur et sans mouvement : directement l'état final
  const open = (from: Record<string, number>, to: Record<string, number>) =>
    still ? { initial: false as const, animate: to } : { initial: from, whileInView: to, viewport: { once: true }, transition: EASE };

  return (
    <div className={cx('relative isolate z-0 w-full overflow-hidden bg-navy-deep', className)}>
      {/* La scène de la lampe : la ligne de lumière est à 6rem du haut */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[30rem]">
        <div className="absolute left-1/2 top-[6rem] w-0">
          {/* Cône gauche */}
          <motion.div {...open({ opacity: 0.5, scaleX: 0.5 }, { opacity: 1, scaleX: 1 })}
            className="absolute right-0 top-0 h-[17rem] w-[min(30rem,48vw)] origin-right"
            style={{ backgroundImage: `conic-gradient(from 70deg at 50% 0%, rgb(${TEAL}), transparent 50%, transparent)` }}>
            <div className="absolute inset-x-0 bottom-0 h-40 [mask-image:linear-gradient(to_top,white,transparent)]" style={{ background: BG }} />
            <div className="absolute inset-y-0 left-0 w-40 [mask-image:linear-gradient(to_right,white,transparent)]" style={{ background: BG }} />
          </motion.div>
          {/* Cône droit */}
          <motion.div {...open({ opacity: 0.5, scaleX: 0.5 }, { opacity: 1, scaleX: 1 })}
            className="absolute left-0 top-0 h-[17rem] w-[min(30rem,48vw)] origin-left"
            style={{ backgroundImage: `conic-gradient(from 290deg at 50% 0%, transparent, transparent 50%, rgb(${TEAL}))` }}>
            <div className="absolute inset-y-0 right-0 w-40 [mask-image:linear-gradient(to_left,white,transparent)]" style={{ background: BG }} />
            <div className="absolute inset-x-0 bottom-0 h-40 [mask-image:linear-gradient(to_top,white,transparent)]" style={{ background: BG }} />
          </motion.div>
          {/* Halo large et halo vif sous la ligne */}
          <div className="absolute left-1/2 top-0 h-36 w-[min(28rem,80vw)] -translate-x-1/2 -translate-y-1/2 rounded-full bg-teal opacity-40 blur-3xl" />
          <motion.div {...open({ scaleX: 0.5 }, { scaleX: 1 })}
            className="absolute left-1/2 top-0 -ml-[min(8rem,30vw)] h-28 w-[min(16rem,60vw)] -translate-y-1/2 rounded-full bg-teal-bright/70 blur-2xl" />
          {/* La ligne de lumière */}
          <motion.div {...open({ scaleX: 0.5 }, { scaleX: 1 })}
            className="absolute left-1/2 top-0 -ml-[min(15rem,45vw)] h-0.5 w-[min(30rem,90vw)] bg-teal-bright shadow-[0_0_18px_2px_rgb(47_209_188/0.7)]" />
          {/* Rien ne s'éclaire au-dessus de la lampe */}
          <div className="absolute bottom-0 left-1/2 h-[12rem] w-[200vw] -translate-x-1/2" style={{ background: BG }} />
        </div>
        {/* Voile doux qui fond le faisceau dans la page */}
        <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-b from-transparent to-navy-deep" />
      </div>

      <div className="relative flex flex-col items-center px-5">{children}</div>
    </div>
  );
}
