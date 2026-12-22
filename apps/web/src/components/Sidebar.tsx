// Barre latérale (tablette et ordinateur), partagée par la résidence (Layout)
// et la plateforme (PlatformLayout) : un panneau bleu nuit détaché du bord.
// Tablette : icône et petit libellé dessous ; à partir de 1024 px : libellés à
// côté, regroupés par usage. Profil, aide et sortie : dans la barre du haut.
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink, useLocation } from 'react-router';
import { cx } from '../lib/cx';
import { NavIcon, type NavIconName } from './NavIcon';

export interface SideItem { to: string; label: string; icon: NavIconName; end?: boolean; tour: string; badge?: ReactNode }
export interface SideGroup { title?: string; items: SideItem[] }

// Page ouverte : l'icône prend la couleur de la fenêtre allumée du logo
function Item({ item }: { item: SideItem }) {
  return (
    <NavLink to={item.to} end={item.end} data-tour={item.tour}
      className={({ isActive }) => cx(
        'relative mx-2 flex flex-col items-center gap-1 rounded-xl px-1 py-2 text-xs transition-colors lg:mx-3 lg:min-h-10 lg:flex-row lg:gap-3.5 lg:px-4 lg:py-1 lg:text-base',
        isActive ? 'bg-white/10 font-semibold text-white' : 'font-medium text-side-text hover:bg-white/5 hover:text-white')}>
      {({ isActive }) => (
        <>
          <NavIcon name={item.icon} className={cx('size-6 shrink-0 lg:size-5', isActive && 'text-window')} />
          <span className="max-w-full truncate">{item.label}</span>
          {item.badge && <span className="absolute top-1 right-3 lg:static lg:ml-auto">{item.badge}</span>}
        </>
      )}
    </NavLink>
  );
}

// card : encart du bas, seulement si l'écran est assez haut pour tout le menu
export function Sidebar({ label, groups, card }: { label: string; groups: SideGroup[]; card?: ReactNode }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const nav = useRef<HTMLElement>(null);
  const rail = useRef<HTMLSpanElement>(null);

  // Repère ambré au bord du menu : glisse jusqu'à la page ouverte
  useLayoutEffect(() => {
    const place = () => {
      const current = nav.current?.querySelector<HTMLElement>('a[aria-current="page"]');
      if (!rail.current) return;
      rail.current.style.opacity = current ? '1' : '0';
      if (current) rail.current.style.transform = `translateY(${current.offsetTop + current.offsetHeight / 2 - 16}px)`;
    };
    place();
    const observer = new ResizeObserver(place);
    if (nav.current) observer.observe(nav.current);
    return () => observer.disconnect();
  }, [pathname, groups.length]);

  return (
    <aside className="night night-calm sticky top-4 hidden h-[calc(100dvh-2rem)] flex-col rounded-[1.625rem] md:flex">
      <div className="flex shrink-0 items-center justify-center gap-3 px-3 pt-5 pb-4 lg:justify-start lg:px-7">
        <img src="/logo-dark.png" alt="" className="size-10 object-contain" />
        <span className="hidden text-2xl font-bold tracking-tight text-white lg:block">{t('common.appName')}</span>
      </div>

      <nav ref={nav} aria-label={label} className="relative min-h-0 flex-1 overflow-y-auto pb-4 [scrollbar-width:thin] [scrollbar-color:var(--color-side-hover)_transparent]">
        <span ref={rail} aria-hidden className="absolute top-0 left-0 h-8 w-1 rounded-r-full bg-window opacity-0 transition-transform duration-500 ease-out" />
        {groups.filter((g) => g.items.length > 0).map((group, i) => (
          <div key={group.title ?? i} className={cx(i > 0 && 'mt-2 border-t border-white/10 pt-2 lg:mt-4 lg:border-0 lg:pt-0')}>
            {group.title && <p className="mb-1 hidden px-7 text-sm text-side-text/75 lg:block">{group.title}</p>}
            <div className="flex flex-col gap-0.5">
              {group.items.map((item) => <Item key={item.to} item={item} />)}
            </div>
          </div>
        ))}
      </nav>
      {card && <div className="hidden shrink-0 p-4 lg:[@media(min-height:53rem)]:block">{card}</div>}
    </aside>
  );
}
