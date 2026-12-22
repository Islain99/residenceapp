// Barre latérale (tablette et ordinateur), partagée par la résidence (Layout)
// et la plateforme (PlatformLayout). Tablette : icône et petit libellé dessous ;
// à partir de 1024 px : libellés à côté, regroupés par usage.
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';
import { useAuth, useUser } from '../auth/session';
import { cx } from '../lib/cx';
import { fullName } from '../lib/format';
import { Avatar } from './Avatar';
import { NavIcon, type NavIconName } from './NavIcon';

export interface SideItem { to: string; label: string; icon: NavIconName; end?: boolean; tour: string; badge?: ReactNode }
export interface SideGroup { title?: string; items: SideItem[] }

const ITEM = 'relative flex flex-col items-center gap-1 rounded-lg px-1 py-2 text-xs font-medium lg:min-h-10 lg:flex-row lg:gap-3 lg:px-3 lg:py-1 lg:text-base';
const IDLE = 'text-side-text hover:bg-side-hover hover:text-white';

// Page ouverte : l'icône prend la couleur de la fenêtre allumée du logo
function Item({ item }: { item: SideItem }) {
  return (
    <NavLink to={item.to} end={item.end} data-tour={item.tour}
      className={({ isActive }) => cx(ITEM, isActive ? 'bg-side-hover text-white' : IDLE)}>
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

export function Sidebar({ label, groups, help, profile, role }: {
  label: string; groups: SideGroup[]; help: string; profile: string; role: string;
}) {
  const { t } = useTranslation();
  const user = useUser();
  const { logout } = useAuth();
  return (
    <aside className="sticky top-0 hidden h-dvh flex-col bg-side text-side-text md:flex">
      <div className="flex shrink-0 items-center justify-center gap-3 px-3 py-4 lg:justify-start lg:px-6">
        <img src="/logo-dark.png" alt="" className="size-10 object-contain" />
        <span className="hidden text-2xl font-bold tracking-tight text-white lg:block">{t('common.appName')}</span>
      </div>

      <nav aria-label={label} className="min-h-0 flex-1 overflow-y-auto px-2 pb-4 [scrollbar-width:thin] [scrollbar-color:var(--color-side-hover)_transparent] lg:px-3">
        {groups.filter((g) => g.items.length > 0).map((group, i) => (
          <div key={group.title ?? i} className={cx(i > 0 && 'mt-2 border-t border-side-hover pt-2 lg:mt-3.5 lg:border-0 lg:pt-0')}>
            {group.title && <p className="mb-0.5 hidden px-3 text-sm text-side-text/75 lg:block">{group.title}</p>}
            <div className="flex flex-col gap-0.5">
              {group.items.map((item) => <Item key={item.to} item={item} />)}
            </div>
          </div>
        ))}
      </nav>

      <div className="flex shrink-0 flex-col gap-0.5 border-t border-side-hover px-2 py-3 lg:px-3">
        <NavLink to={profile} data-tour="header-profile" title={t('shell.nav.profile')}
          aria-label={t('shell.nav.profileOf', { name: fullName(user) })}
          className={({ isActive }) => cx('flex items-center justify-center gap-3 rounded-lg py-2 lg:justify-start lg:px-3', isActive ? 'bg-side-hover text-white' : IDLE)}>
          <Avatar person={user} size="sm" />
          <span className="hidden min-w-0 leading-tight lg:block">
            <span className="block truncate font-medium text-white">{fullName(user)}</span>
            <span className="block truncate text-sm">{role}</span>
          </span>
        </NavLink>
        <div className="flex flex-col gap-0.5 lg:flex-row">
        <Item item={{ to: help, label: t('help.nav'), icon: 'aide', tour: 'header-help' }} />
        <button type="button" onClick={() => void logout()} className={cx(ITEM, IDLE, 'lg:flex-1')}>
          <NavIcon name="sortie" className="size-6 shrink-0 lg:size-5" />
          <span className="max-w-full truncate">{t('common.logout')}</span>
        </button>
        </div>
      </div>
    </aside>
  );
}
