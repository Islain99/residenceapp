// En-tête : logo, pages, langue, compte et démonstration.
//   * Se fait discret en descendant la page et revient dès qu'on remonte.
//   * Transparent en haut de l'accueil, posé sur le décor du quart affiché
//     (clair le jour, sombre le soir et la nuit) ; opaque ensuite.
//   * Téléphone et tablette : menu plein écran (components/MobileMenu.tsx).
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { useLang, useMessages } from '../i18n';
import { cx } from '../lib/cx';
import { LOGIN_URL } from '../lib/config';
import { pageOfPath, type PageId } from '../lib/pages';
import { useHeroTone } from '../lib/tone';
import { DemoButton } from './DemoButton';
import { Icon } from './Icon';
import { LanguageSwitch } from './LanguageSwitch';
import { Logo } from './Logo';
import { MobileMenu } from './MobileMenu';
import { SiteLink, SiteNavLink } from './SiteLink';

const NAV_PAGES: PageId[] = ['platform', 'residences', 'security'];

// Effet seulement dans le navigateur (pas d'avertissement au pré-rendu)
const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export function Header() {
  const m = useMessages().common;
  const lang = useLang();
  const { pathname } = useLocation();
  const heroTone = useHeroTone();
  const [scrolled, setScrolled] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const navRef = useRef<HTMLUListElement>(null);
  const [indicator, setIndicator] = useState<{ left: number; width: number } | null>(null);

  // Défilement : fond opaque après quelques pixels ; masqué en descendant
  useEffect(() => {
    let last = window.scrollY;
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        const y = window.scrollY;
        setScrolled(y > 8);
        if (Math.abs(y - last) > 6) {
          setHidden(y > last && y > 480);
          last = y;
        }
        ticking = false;
      });
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Changement de page : en-tête visible, menu fermé
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setHidden(false);
    setMenuOpen(false);
  }

  // Repère glissant sous la page active
  useIsoLayoutEffect(() => {
    const place = () => {
      const active = navRef.current?.querySelector<HTMLElement>('a[aria-current="page"]');
      setIndicator(active ? { left: active.offsetLeft, width: active.offsetWidth } : null);
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [pathname, lang]);

  const current = pageOfPath(pathname);
  // En-têtes sombres : l'accueil quand le pendule montre sa face nuit, la page Sécurité (la lampe)
  const dark = !scrolled && ((heroTone === 'dark' && current === 'home') || current === 'security');

  return (
    <>
      <header
        style={{ viewTransitionName: 'site-header' }}
        className={cx(
          'fixed inset-x-0 top-0 z-40 transition-[transform,background-color,box-shadow,color] duration-500 ease-out-soft',
          hidden && !menuOpen ? '-translate-y-full' : 'translate-y-0',
          scrolled ? 'bg-paper/85 shadow-[0_1px_0_var(--color-line)] backdrop-blur-xl backdrop-saturate-150' : 'bg-transparent',
          dark ? 'text-white' : 'text-ink',
        )}
      >
        <div className="mx-auto flex h-(--header-h) max-w-[84rem] items-center gap-6 px-5 sm:px-8">
          <SiteLink page="home" aria-label={m.nav.homeLink} className="shrink-0 rounded-lg">
            <Logo tone={dark ? 'dark' : 'light'} />
          </SiteLink>

          <nav aria-label={m.nav.label} className="hidden flex-1 justify-center lg:flex">
            <ul ref={navRef} className="relative flex items-center gap-1">
              {NAV_PAGES.map((page) => (
                <li key={page}>
                  <SiteNavLink page={page}
                    className={({ isActive }) => cx(
                      'relative block whitespace-nowrap rounded-full px-3 py-2 text-[0.95rem] font-medium transition-colors xl:px-4',
                      isActive ? '' : dark ? 'text-white/75 hover:text-white' : 'text-stone hover:text-ink',
                    )}>
                    {m.nav[page]}
                  </SiteNavLink>
                </li>
              ))}
              {indicator && (
                <li aria-hidden="true"
                  className={cx('pointer-events-none absolute -bottom-0.5 h-0.5 rounded-full transition-[left,width] duration-500 ease-out-soft',
                    dark ? 'bg-teal-bright' : 'bg-teal')}
                  style={{ left: indicator.left + 12, width: indicator.width - 24 }} />
              )}
            </ul>
          </nav>

          <div className="ml-auto hidden items-center gap-2 lg:flex">
            <LanguageSwitch tone={dark ? 'dark' : 'light'} />
            <a href={LOGIN_URL}
              className={cx('hidden whitespace-nowrap rounded-full px-4 py-2 text-[0.95rem] font-medium transition-colors xl:inline-block',
                dark ? 'text-white/80 hover:text-white' : 'text-stone hover:text-ink')}>
              {m.cta.account}
            </a>
            <DemoButton size="sm" />
          </div>

          <button type="button" onClick={() => setMenuOpen(true)} aria-expanded={menuOpen} aria-controls="mobile-menu"
            className={cx('ml-auto -mr-2 inline-flex size-11 items-center justify-center rounded-full transition-colors lg:hidden',
              dark ? 'hover:bg-white/10' : 'hover:bg-ink/5')}>
            <Icon name="menu" className="size-6" />
            <span className="sr-only">{m.nav.openMenu}</span>
          </button>
        </div>
      </header>
      <MobileMenu open={menuOpen} onClose={() => setMenuOpen(false)} />
    </>
  );
}
