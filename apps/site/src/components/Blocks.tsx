// Blocs communs aux pages : en-tête de page, bandeau final de démonstration
import type { ReactNode } from 'react';
import { useMessages } from '../i18n';
import { DemoButton } from './DemoButton';
import { cx } from '../lib/cx';
import { LOGIN_URL } from '../lib/config';
import { Mark } from './Logo';

export function Container({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('mx-auto w-full max-w-[84rem] px-5 sm:px-8', className)}>{children}</div>;
}

// Haut d'une page intérieure : titre et introduction, alignés à gauche
export function PageIntro({ title, intro, children }: { title: string; intro: string; children?: ReactNode }) {
  return (
    <header className="relative overflow-hidden bg-paper pb-14 pt-[calc(var(--header-h)+3.5rem)] sm:pb-20 sm:pt-[calc(var(--header-h)+5rem)]">
      <Container>
        <div className="max-w-4xl">
          <h1 className="display page-in text-[clamp(2.5rem,5.2vw,4.5rem)] text-navy">{title}</h1>
          <p className="lede page-in mt-6 max-w-2xl text-stone [animation-delay:90ms]">{intro}</p>
          {children && <div className="page-in mt-8 [animation-delay:160ms]">{children}</div>}
        </div>
      </Container>
    </header>
  );
}

// Titre de section, avec introduction facultative
export function SectionHeading({ title, intro, tone = 'light', className, id }: {
  title: string; intro?: string; tone?: 'light' | 'dark'; className?: string; id?: string;
}) {
  return (
    <div className={cx('max-w-3xl', className)} data-reveal>
      <h2 id={id} className={cx('heading text-[clamp(2rem,3.6vw,3.1rem)]', tone === 'dark' ? 'text-white' : 'text-navy')}>{title}</h2>
      {intro && <p className={cx('lede mt-5 max-w-2xl', tone === 'dark' ? 'text-haze' : 'text-stone')}>{intro}</p>}
    </div>
  );
}

// Bandeau final : l'invitation à la démonstration, sur toutes les pages
export function DemoBand({ title, body }: { title?: string; body?: string }) {
  const m = useMessages();
  return (
    <section aria-labelledby="demo-band" className="bg-paper py-20 sm:py-28">
      <Container>
        <div data-reveal="scale"
          className="relative isolate overflow-hidden rounded-[2rem] bg-navy px-6 py-14 text-white sm:px-14 sm:py-20 lg:px-20">
          <Mark tone="dark" className="pointer-events-none absolute -bottom-16 -right-10 -z-10 w-[19rem] opacity-[0.16] sm:w-[26rem] lg:-bottom-24 lg:right-6 lg:w-[30rem] lg:opacity-100" />
          <div className="pointer-events-none absolute inset-y-0 right-0 -z-10 hidden w-2/3 bg-[radial-gradient(60%_60%_at_75%_60%,rgb(0_163_145/0.22),transparent_70%)] lg:block" />
          <div className="max-w-2xl">
            <h2 id="demo-band" className="display text-[clamp(2.25rem,4.6vw,4rem)]">{title ?? m.home.finalCta.title}</h2>
            <p className="lede mt-6 max-w-xl text-haze">{body ?? m.home.finalCta.body}</p>
            {/* Le camion emporte la demande, puis on ouvre la page de démonstration */}
            <div className="mt-10 flex flex-col items-start gap-5">
              <div className="w-full max-w-[26rem] rounded-[1.75rem] bg-paper p-3 shadow-[0_24px_60px_-28px_rgb(0_0_0/0.8)]">
                <DemoButton />
              </div>
              <a href={LOGIN_URL} className="link text-[1rem] font-medium text-haze hover:text-white">{m.common.cta.account}</a>
            </div>
          </div>
        </div>
      </Container>
    </section>
  );
}
