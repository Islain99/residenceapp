// Menu plein écran (téléphone et tablette) : grandes cibles, ordre de lecture
// naturel, Échap ou « Fermer » pour sortir, focus gardé dans le menu, page
// figée derrière. Les liens arrivent l'un après l'autre à l'ouverture.
import { useEffect, useRef } from 'react';
import { useMessages } from '../i18n';
import { cx } from '../lib/cx';
import { LOGIN_URL } from '../lib/config';
import { DemoButton } from './DemoButton';
import { Icon } from './Icon';
import { LanguageSwitch } from './LanguageSwitch';
import { Logo } from './Logo';
import { SiteNavLink } from './SiteLink';

export function MobileMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const m = useMessages().common;
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const root = document.documentElement;
    const scrollbar = window.innerWidth - root.clientWidth;
    root.style.overflow = 'hidden';
    root.style.paddingRight = `${scrollbar}px`;
    panel.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { onClose(); return; }
      if (e.key !== 'Tab' || !panel.current) return;
      const items = panel.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled])');
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      root.style.overflow = '';
      root.style.paddingRight = '';
      previous?.focus();
    };
  }, [open, onClose]);

  const pages = ['home', 'platform', 'residences', 'security'] as const;

  return (
    <div id="mobile-menu" ref={panel} role="dialog" aria-modal="true" aria-label={m.nav.menu} hidden={!open}
      className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-navy-deep text-white lg:hidden">
      <div className="flex h-(--header-h) shrink-0 items-center justify-between px-5 sm:px-8">
        <Logo tone="dark" />
        <button type="button" onClick={onClose} data-autofocus
          className="-mr-2 inline-flex size-11 items-center justify-center rounded-full hover:bg-white/10">
          <Icon name="close" className="size-6" />
          <span className="sr-only">{m.nav.closeMenu}</span>
        </button>
      </div>

      <nav aria-label={m.nav.label} className="flex-1 px-5 pt-6 sm:px-8">
        <ul className="space-y-1">
          {pages.map((page, i) => (
            <li key={page} className={cx(open && 'menu-item')} style={{ animationDelay: `${60 + i * 55}ms` }}>
              <SiteNavLink page={page} onClick={onClose}
                className={({ isActive }) => cx(
                  'group flex items-center justify-between border-b border-white/10 py-4 font-display text-[2rem] font-semibold leading-tight [font-stretch:86%]',
                  isActive ? 'text-teal-bright' : 'text-white',
                )}>
                {m.nav[page]}
                <Icon name="chevron" className="size-6 text-white/40 transition-transform group-hover:translate-x-1" />
              </SiteNavLink>
            </li>
          ))}
        </ul>
      </nav>

      <div className={cx('space-y-3 px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-8 sm:px-8', open && 'menu-item')}
        style={{ animationDelay: '320ms' }}>
        <DemoButton tone="dark" onLeave={onClose} className="max-w-none!" />
        <a href={LOGIN_URL} className="btn btn-ghost w-full text-white">{m.cta.account}</a>
        <div className="flex justify-center pt-2">
          <LanguageSwitch tone="dark" />
        </div>
      </div>
    </div>
  );
}
