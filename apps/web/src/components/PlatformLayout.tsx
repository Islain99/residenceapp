// Cadre des pages de l'administration de la plateforme (rôle « admin »).
import { useTranslation } from 'react-i18next';
import { NavLink, Outlet } from 'react-router';
import { useAuth, useUser } from '../auth/session';
import { IdleLogout } from './IdleLogout';
import type shellFr from '../i18n/fr/shell';
import { useScrollToTop } from '../lib/scroll';
import { cx } from '../lib/cx';
import { fullName } from '../lib/format';
import { Avatar } from './Avatar';
import { NavIcon, type NavIconName } from './NavIcon';
import { OfflineBanner } from './OfflineBanner';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';
import { SupportBadge } from './support';
import { TourHost, TourOffer } from './Tour';

const LINKS = [
  { to: '/plateforme', label: 'residences', icon: 'residence', end: true },
  { to: '/plateforme/utilisation', label: 'usage', icon: 'statistiques', end: false },
  { to: '/plateforme/formations', label: 'trainings', icon: 'formations', end: false },
  { to: '/plateforme/demandes', label: 'requests', icon: 'courriel', end: false },
  { to: '/plateforme/documentation', label: 'documentation', icon: 'journal', end: false },
  { to: '/plateforme/securite', label: 'security', icon: 'securite', end: false },
  { to: '/plateforme/journal', label: 'platformAudit', icon: 'releve', end: false },
  { to: '/plateforme/administrateurs', label: 'admins', icon: 'residents', end: false },
  { to: '/plateforme/compte', label: 'profile', icon: 'profil', end: false },
] as const satisfies { to: string; label: keyof typeof shellFr.nav; icon: NavIconName; end: boolean }[];

export function PlatformLayout() {
  useScrollToTop();
  const { t } = useTranslation();
  const user = useUser();
  const { logout, platformNotice, clearPlatformNotice } = useAuth();

  const links = LINKS.map((l) => ({ to: l.to, end: l.end, icon: l.icon, label: t(`shell.nav.${l.label}`), tour: `nav-${l.label}`,
    badge: l.label === 'requests' ? <SupportBadge side="platform" /> : undefined }));

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[6.5rem_minmax(0,1fr)] md:gap-4 md:px-4 md:pb-4 lg:grid-cols-[15.5rem_minmax(0,1fr)]">
      <IdleLogout />
      {/* « Mon profil » est déjà dans la barre du haut */}
      <Sidebar label={t('shell.nav.platformRole')} groups={[{ title: t('shell.nav.platform'), items: links.slice(0, -1) }]} />

      <div className="flex min-w-0 flex-col">
      <header className="sticky top-0 z-10">
        <OfflineBanner />
        <TopBar help="/plateforme/aide" profile="/plateforme/compte" role={user.role === 'super_admin' ? t('common.roles.super_admin') : t('shell.nav.platformRole')} />
        <div className="bg-side text-side-text md:hidden">
          <div className="flex h-14 items-center gap-1 px-4">
            <img src="/logo-dark.png" alt="" className="size-9 object-contain" />
            <span className="ml-1.5 text-xl font-bold tracking-tight text-white">{t('shell.nav.platform')}</span>
            <NavLink to="/plateforme/aide" data-tour="header-help" title={t('help.nav')} aria-label={t('help.nav')}
              className="ml-auto flex size-11 items-center justify-center"><NavIcon name="aide" /></NavLink>
            <NavLink to="/plateforme/compte" data-tour="header-profile" title={t('shell.nav.profile')}
              aria-label={t('shell.nav.profileOf', { name: fullName(user) })} className="flex size-11 items-center justify-center">
              <Avatar person={user} size="sm" />
            </NavLink>
            <button type="button" onClick={() => void logout()} aria-label={t('common.logout')} title={t('common.logout')}
              className="-mr-2 flex size-11 items-center justify-center"><NavIcon name="sortie" /></button>
          </div>
          {/* Téléphone : les pages sous l'en-tête, défilantes */}
          <nav aria-label={t('shell.nav.platformRole')} className="flex gap-1 overflow-x-auto px-2 pb-2">
            {links.map((link) => (
              <NavLink key={link.to} to={link.to} end={link.end} data-tour={link.tour}
                className={({ isActive }) => cx('flex min-h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3 text-sm font-medium',
                  isActive ? 'bg-side-hover text-white' : 'hover:text-white')}>
                {link.label}{link.badge}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>

      <main className="page-panel"><div>
        {platformNotice && (
          <p role="status" className="mb-4 flex items-start justify-between gap-3 rounded-lg bg-info-soft px-4 py-3 text-sm text-primary">
            {platformNotice}
            <button type="button" aria-label={t('common.close')} onClick={clearPlatformNotice} className="-my-1 flex size-8 items-center justify-center text-primary"><NavIcon name="fermer" className="size-5" /></button>
          </p>
        )}
        <Outlet />
      </div></main>
      </div>
      <TourOffer />
      <TourHost />
    </div>
  );
}
