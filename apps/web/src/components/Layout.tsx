// Cadre des pages connectées : barre du haut (ordinateur) et barre du bas (téléphone).
import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import type shellFr from '../i18n/fr/shell';
import { useEndAssistance, useHandover, useMessagingSummary } from '../api/hooks';
import { isSupervisor, useAuth, useUser } from '../auth/session';
import { PAGE_NEEDS, useAccess } from '../lib/access';
import { formatWhen, fullName } from '../lib/format';
import { cx } from '../lib/cx';
import { Avatar } from './Avatar';
import { IdleLogout } from './IdleLogout';
import { Logo } from './Logo';
import { NavIcon, type NavIconName } from './NavIcon';
import { OfflineBanner } from './OfflineBanner';
import { TourHost, TourOffer } from './Tour';

type NavLabel = keyof typeof shellFr.nav;
// employeesOnly : pas pour la responsable (le pointage : elle ne pointe pas)
// managerOnly : la responsable seulement (présences)
interface NavItem { to: string; label: NavLabel; icon: NavIconName; end: boolean; employeesOnly?: boolean; managerOnly?: boolean }

const LINKS: NavItem[] = [
  { to: '/', label: 'handover', icon: 'releve', end: true },
  { to: '/journal', label: 'journal', icon: 'journal', end: false },
  { to: '/suivis', label: 'followUps', icon: 'suivis', end: false },
  { to: '/messages', label: 'messages', icon: 'messages', end: false },
  { to: '/agenda', label: 'agenda', icon: 'agenda', end: false },
  { to: '/horaires', label: 'schedule', icon: 'horaires', end: false },
  { to: '/pointage', label: 'timeclock', icon: 'pointage', end: false, employeesOnly: true },
  { to: '/presences', label: 'presence', icon: 'pointage', end: false, managerOnly: true },
  { to: '/residents', label: 'residents', icon: 'residents', end: false },
  { to: '/medicaments', label: 'mar', icon: 'medicaments', end: false },
  { to: '/incidents', label: 'incidents', icon: 'incidents', end: false },
  { to: '/statistiques', label: 'statistics', icon: 'statistiques', end: false },
  { to: '/formations', label: 'trainings', icon: 'formations', end: false },
];
// Responsable : équipe, catégories, quarts, journal d'audit
const ADMIN_LINK: NavItem = { to: '/administration', label: 'admin', icon: 'admin', end: false };

// Ordinateur : à partir de quelle largeur un onglet tient dans la barre du
// haut ; plus étroit, il passe dans le menu « Plus » (CSS seulement).
// 'more' : toujours dans « Plus » (l'en-tête ne s'élargit pas au-delà de 1280 px)
type Bp = 'md' | 'lg' | 'xl' | '2xl' | 'more';
const SHOW: Record<string, Bp> = {
  '/': 'md', '/journal': 'md', '/suivis': 'md', '/messages': 'md',
  '/agenda': 'lg', '/residents': 'lg', '/administration': 'lg',
  '/horaires': 'xl',
  '/medicaments': 'xl', '/incidents': 'xl', '/statistiques': 'more', '/formations': 'more',
};
const BAR: Record<Bp, string> = { md: 'flex', lg: 'hidden lg:flex', xl: 'hidden xl:flex', '2xl': 'hidden 2xl:flex', more: 'hidden' };
const IN_MORE: Record<Bp, string> = { md: 'hidden', lg: 'flex lg:hidden', xl: 'flex xl:hidden', '2xl': 'flex 2xl:hidden', more: 'flex' };
const MORE_BUTTON: Record<Bp, string> = { md: 'hidden', lg: 'md:flex lg:hidden', xl: 'md:flex xl:hidden', '2xl': 'md:flex 2xl:hidden', more: 'md:flex' };
const ORDER: Bp[] = ['md', 'lg', 'xl', '2xl', 'more'];

// Téléphone : les 5 écrans du quotidien en bas, le reste dans « Plus »
const MOBILE_MAIN = ['/', '/journal', '/suivis', '/messages', '/residents'];

// Pastille : non lues de la relève, ou messages non lus + annonces à confirmer
function NavBadge({ to }: { to: string }) {
  if (to === '/') return <HandoverBadge />;
  if (to === '/messages') return <MessagesBadge />;
  return null;
}

function MessagesBadge() {
  const { t } = useTranslation();
  const { allowedAny } = useAccess();
  const summary = useMessagingSummary(allowedAny(PAGE_NEEDS['/messages']!));
  const count = (summary.data?.unread ?? 0) + (summary.data?.announcements.length ?? 0);
  if (!count) return null;
  return (
    <span className="ml-1 rounded-full bg-primary px-1.5 text-xs font-bold text-on-primary" aria-label={t('shell.badges.messages', { count })}>
      {count > 99 ? '99+' : count}
    </span>
  );
}

function HandoverBadge() {
  const { t } = useTranslation();
  const { allowed } = useAccess();
  const handover = useHandover(allowed('handover', 'full'));
  const unread = handover.data?.counts.unread ?? 0;
  if (!unread) return null;
  return (
    <span className="ml-1 rounded-full bg-priority px-1.5 text-xs font-bold text-white" aria-label={t('shell.badges.unread', { count: unread })}>
      {unread > 99 ? '99+' : unread}
    </span>
  );
}

// Admin plateforme en consultation : bandeau toujours visible, sortie en un clic
function AssistanceBanner() {
  const { t } = useTranslation();
  const { assistance, leaveAssistance } = useAuth();
  const end = useEndAssistance();
  const navigate = useNavigate();
  // Tentative de modification : rappel bien visible pendant quelques secondes
  const [refusedAt, setRefusedAt] = useState(0);
  useEffect(() => {
    const onRefused = () => setRefusedAt(Date.now());
    window.addEventListener('assistance-refused', onRefused);
    return () => window.removeEventListener('assistance-refused', onRefused);
  }, []);
  useEffect(() => {
    if (!refusedAt) return;
    const timer = setTimeout(() => setRefusedAt(0), 5000);
    return () => clearTimeout(timer);
  }, [refusedAt]);
  if (!assistance) return null;
  const leave = (notice?: string) => {
    leaveAssistance(notice);
    void navigate('/plateforme');
  };
  return (
    <div role="status" className="bg-priority px-4 py-2 text-sm text-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2">
        <p className="min-w-0 flex-1">
          {refusedAt > 0 && (
            <strong role="alert" className="mr-2 inline-block rounded bg-white px-2 text-priority">
              {t('shell.assistance.refused')}
            </strong>
          )}
          <strong>{t('shell.assistance.title', { residence: assistance.residence.name })}</strong>
          {' · '}{t('shell.assistance.rules')}
          {' · '}{t('shell.assistance.until', { when: formatWhen(assistance.expiresAt) })}
        </p>
        <div className="flex gap-2">
          <button type="button" onClick={() => leave()} className="min-h-9 rounded-lg bg-white/15 px-3 font-medium hover:bg-white/25">
            {t('shell.assistance.backToPlatform')}
          </button>
          <button
            type="button"
            disabled={end.isPending}
            onClick={() => end.mutate(assistance.grantId, { onSettled: () => leave(t('shell.assistance.ended')) })}
            className="min-h-9 rounded-lg bg-white px-3 font-medium text-priority hover:bg-white/90"
          >
            {t('shell.assistance.end')}
          </button>
        </div>
      </div>
    </div>
  );
}

// Un onglet de la barre du bas : icône (dans une pastille si actif), pastille
// de compteur sur l'icône, libellé dessous
function MobileTab({ icon, label, active, badge }: { icon: NavIconName; label: string; active: boolean; badge?: ReactNode }) {
  return (
    <span className={cx('flex h-16 flex-col items-center justify-center gap-1 text-[11px]',
      active ? 'font-semibold text-primary' : 'font-medium text-muted')}>
      <span className={cx('relative flex h-8 w-14 items-center justify-center rounded-full transition-colors',
        active && 'bg-info-soft')}>
        <NavIcon name={icon} />
        {/* Pastille sur l'icône : le libellé garde toute la largeur */}
        <span className="absolute -top-1 left-8 text-[11px] leading-4">{badge}</span>
      </span>
      <span className="max-w-full truncate px-0.5">{label}</span>
    </span>
  );
}

export function Layout() {
  const { t } = useTranslation();
  const user = useUser();
  const { logout, assistance } = useAuth();
  const { canAny } = useAccess();
  // Modules masqués pour cette personne (fonctionnalités activables) ; en
  // assistance, la messagerie reste privée (l'API la refuse aussi)
  const base = LINKS.filter((l) => canAny(PAGE_NEEDS[l.to]!) && !(assistance && l.to === '/messages')
    && !(l.employeesOnly && user.role === 'responsable') && !(l.managerOnly && user.role !== 'responsable')
    && (l.to !== '/statistiques' || isSupervisor(user.role)));
  const links = user.role === 'responsable' ? [...base, ADMIN_LINK] : base;
  // Employé qui pointe : Pointage (tous les jours) prend la place de Résidents,
  // qui passe dans « Plus »
  const mainPaths = links.some((l) => l.to === '/pointage')
    ? [...MOBILE_MAIN.filter((to) => to !== '/residents'), '/pointage'] : MOBILE_MAIN;
  const mobileMain = links.filter((l) => mainPaths.includes(l.to));
  // « Mon profil » : rond avec les initiales en haut, et aussi dans « Plus » sur téléphone
  const mobileMore: { to: string; label: string; icon: NavIconName; tour: string }[] = [
    ...links.filter((l) => !mainPaths.includes(l.to)).map((l) => ({ to: l.to, label: t(`shell.nav.${l.label}`), icon: l.icon, tour: `nav-${l.label}` })),
    ...(assistance ? [] : [{ to: '/compte', label: t('shell.nav.profile'), icon: 'profil' as const, tour: 'nav-profile' }]),
    { to: '/aide', label: t('help.nav'), icon: 'aide', tour: 'nav-help' },
  ];
  const location = useLocation();
  // Menu « Plus » ouvert sur la page courante : il se referme dès qu'on change de page
  const [moreOpenOn, setMoreOpenOn] = useState<string | null>(null);
  const moreOpen = moreOpenOn === location.pathname;
  const setMoreOpen = (open: boolean) => setMoreOpenOn(open ? location.pathname : null);
  const inMore = mobileMore.some((l) => location.pathname.startsWith(l.to));
  // Ordinateur : onglets repliés dans « Plus » selon la largeur
  const bp = (to: string) => SHOW[to] ?? '2xl';
  const widest = links.reduce<Bp>((m, l) => (ORDER.indexOf(bp(l.to)) > ORDER.indexOf(m) ? bp(l.to) : m), 'md');
  const [deskMoreOn, setDeskMoreOn] = useState<string | null>(null);
  const deskMoreOpen = deskMoreOn === location.pathname;
  const folded = links.filter((l) => bp(l.to) !== 'md');
  const foldedActive = folded.find((l) => location.pathname.startsWith(l.to) && l.to !== '/');

  return (
    <div className="min-h-dvh pb-[var(--nav-h)] md:pb-0">
      <IdleLogout />
      <header className="sticky top-0 z-10 border-b border-line bg-surface/95 backdrop-blur">
        <OfflineBanner />
        <AssistanceBanner />
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-4 px-4 lg:gap-6">
          <span className="flex shrink-0 items-center gap-2 font-bold">
            <Logo className="size-10" />
            {/* Ordinateur : le nom laisse la place aux onglets, sauf sur grand écran */}
            <span className="whitespace-nowrap md:hidden min-[1700px]:inline">{t('common.appName')}</span>
          </span>
          <nav aria-label={t('shell.nav.main')} className="hidden min-w-0 gap-1 md:flex">
            {links.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                end={link.end}
                data-tour={`nav-${link.label}`}
                className={({ isActive }) => cx(
                  BAR[bp(link.to)], 'items-center whitespace-nowrap rounded-lg px-2.5 py-2 text-sm font-medium',
                  isActive ? 'bg-info-soft text-primary' : 'text-muted hover:bg-sunken hover:text-ink',
                )}
              >
                {t(`shell.nav.${link.label}`)}
                <NavBadge to={link.to} />
              </NavLink>
            ))}
            {widest !== 'md' && (
              <div className={cx('relative hidden', MORE_BUTTON[widest])}>
                <button type="button" aria-expanded={deskMoreOpen} aria-controls="menu-plus-bureau"
                  onClick={() => setDeskMoreOn(deskMoreOpen ? null : location.pathname)}
                  className={cx('flex items-center gap-1 whitespace-nowrap rounded-lg px-2.5 py-2 text-sm font-medium',
                    foldedActive || deskMoreOpen ? 'bg-info-soft text-primary' : 'text-muted hover:bg-sunken hover:text-ink')}>
                  {t('shell.nav.more')} <span aria-hidden>▾</span>
                </button>
                {deskMoreOpen && (
                  <>
                    <button type="button" aria-label={t('shell.nav.closeMenu')} className="fixed inset-0 z-10 cursor-default" onClick={() => setDeskMoreOn(null)} />
                    <div id="menu-plus-bureau" className="absolute left-0 top-full z-20 mt-1 flex min-w-48 flex-col rounded-xl border border-line bg-surface p-1.5 shadow-lg">
                      {folded.map((link) => (
                        <NavLink key={link.to} to={link.to} end={link.end}
                          className={({ isActive }) => cx(IN_MORE[bp(link.to)], 'items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium',
                            isActive ? 'bg-info-soft text-primary' : 'text-ink hover:bg-sunken')}>
                          <NavIcon name={link.icon} className="size-5" />
                          {t(`shell.nav.${link.label}`)}
                        </NavLink>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm">
            <NavLink to="/aide" data-tour="header-help" title={t('help.nav')} aria-label={t('help.nav')}
              className={({ isActive }) => cx('hidden rounded-full p-2 md:block', isActive ? 'bg-info-soft text-primary' : 'text-muted hover:bg-sunken hover:text-ink')}>
              <NavIcon name="aide" className="size-6" />
            </NavLink>
            {/* Rond avec les initiales, puis le nom (le nom seul disparaît quand la place manque) */}
            <NavLink to="/compte" data-tour="header-profile" title={t('shell.nav.profile')} aria-label={t('shell.nav.profileOf', { name: fullName(user) })}
              className="flex items-center gap-2 rounded-full py-1 pr-1 pl-1 hover:bg-sunken min-[1700px]:rounded-lg min-[1700px]:pr-2">
              <Avatar person={user} />
              <span className="hidden text-left leading-tight sm:block md:hidden min-[1700px]:block">
                <span className="block whitespace-nowrap font-medium">{fullName(user)}</span>
                <span className="block text-xs text-muted">{assistance ? t('shell.assistance.role') : t(`common.roles.${user.role}`)}</span>
              </span>
            </NavLink>
            <button type="button" onClick={() => void logout()} className="whitespace-nowrap rounded-lg px-3 py-2 text-muted hover:bg-sunken hover:text-ink">
              {t('common.logout')}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-6">
        <Outlet />
      </main>
      <TourOffer />
      <TourHost />

      {/* Menu « Plus » : panneau qui monte du bas, au-dessus de la barre */}
      {moreOpen && (
        <>
          <button type="button" aria-label={t('shell.nav.closeMenu')} className="fixed inset-0 z-10 bg-ink/30 md:hidden"
            onClick={() => setMoreOpen(false)} />
          <div id="menu-plus"
            className="fixed inset-x-0 bottom-[var(--nav-h)] z-20 rounded-t-2xl border-t border-line bg-surface px-3 pt-2 pb-3 shadow-[0_-8px_24px_rgb(0_0_0/0.12)] md:hidden">
            <span aria-hidden className="mx-auto mb-2 block h-1 w-10 rounded-full bg-line" />
            <div className="grid grid-cols-2 gap-1">
              {mobileMore.map((link) => (
                <NavLink
                  key={link.to}
                  to={link.to}
                  data-tour={link.tour}
                  className={({ isActive }) => cx(
                    'flex min-h-12 items-center gap-3 rounded-xl px-3 font-medium',
                    isActive ? 'bg-info-soft text-primary' : 'text-ink hover:bg-sunken',
                  )}
                >
                  <NavIcon name={link.icon} className="size-5 shrink-0" />
                  {link.label}
                </NavLink>
              ))}
            </div>
          </div>
        </>
      )}

      {/* Téléphone : barre du bas, au-dessus de la barre d'accueil de l'iPhone
          (--nav-h, index.css). Onglet actif : icône dans une pastille colorée. */}
      <nav aria-label={t('shell.nav.main')}
        className="fixed inset-x-0 bottom-0 z-20 grid h-[var(--nav-h)] border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_rgb(0_0_0/0.06)] md:hidden"
        style={{ gridTemplateColumns: `repeat(${mobileMain.length + 1}, minmax(0, 1fr))` }}>
        {mobileMain.map((link) => (
          <NavLink key={link.to} to={link.to} end={link.end} className="min-w-0" data-tour={`nav-${link.label}`}>
            {({ isActive }) => <MobileTab icon={link.icon} label={t(`shell.nav.${link.label}`)} active={isActive && !moreOpen} badge={<NavBadge to={link.to} />} />}
          </NavLink>
        ))}
        <button type="button" aria-expanded={moreOpen} aria-controls="menu-plus" onClick={() => setMoreOpen(!moreOpen)} className="min-w-0" data-tour="nav-more">
          <MobileTab icon="plus" label={t('shell.nav.more')} active={moreOpen || inMore} />
        </button>
      </nav>
    </div>
  );
}
