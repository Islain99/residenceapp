// Cadre commun à toutes les pages d'une langue : textes de la langue,
// en-tête, contenu, pied de page, titre et description de la page.
import { useEffect, useMemo, useState } from 'react';
import { I18nextProvider } from 'react-i18next';
import { Outlet, ScrollRestoration, useLocation } from 'react-router';
import { I18N, messagesOf } from '../i18n';
import { pageOfPath, type Lang } from '../lib/pages';
import { useRevealOnScroll } from '../lib/reveal';
import { applyHead, headFor } from '../lib/seo';
import { ToneContext, type Tone } from '../lib/tone';
import { Footer } from './Footer';
import { Header } from './Header';

export function Layout({ lang }: { lang: Lang }) {
  return (
    <I18nextProvider i18n={I18N[lang]}>
      <Frame lang={lang} />
    </I18nextProvider>
  );
}

function Frame({ lang }: { lang: Lang }) {
  const { pathname } = useLocation();
  const [tone, setTone] = useState<Tone>('light');
  const toneValue = useMemo(() => ({ tone, setTone }), [tone]);
  useRevealOnScroll();

  useEffect(() => { applyHead(headFor(pageOfPath(pathname), lang)); }, [pathname, lang]);

  return (
    <ToneContext.Provider value={toneValue}>
      <a href="#contenu"
        className="sr-only z-50 rounded-full bg-navy px-4 py-2 text-white focus:not-sr-only focus:fixed focus:left-4 focus:top-4">
        {messagesOf(lang).common.skip}
      </a>
      <Header />
      <main id="contenu" tabIndex={-1} className="outline-none">
        <Outlet />
      </main>
      <Footer />
      <ScrollRestoration />
    </ToneContext.Provider>
  );
}
