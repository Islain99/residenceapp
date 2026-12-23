// Cadre des pages connectées : barre latérale (tablette, ordinateur) ou barre du
// haut et barre du bas (téléphone).
import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import type shellFr from '../i18n/fr/shell';
import { useEndAssistance, useHandover, useMessagingSummary } from '../api/hooks';
import { isSupervisor, useAuth, useUser } from '../auth/session';
import { PAGE_NEEDS, useAccess } from '../lib/access';
import { formatWhen, fullName } from '../lib/format';
import { useScrollToTop } from '../lib/scroll';
import { cx } from '../lib/cx';
import { Avatar } from './Avatar';
import { IdleLogout } from './IdleLogout';
import { NavIcon, type NavIconName } from './NavIcon';
import { OfflineBanner } from './OfflineBanner';
import { Sidebar } from './Sidebar';
import { NoticeTray, QuickSearch, TopBar } from './TopBar';
import { SupportBadge } from './support';
import { TourHost, TourOffer } from './Tour';

type NavLabel = keyof typeof shellFr.nav;
interface NavItem { to: string; label: NavLabel; icon: NavIconName }

// Regroupées par usage : ce qu'on ouvre à chaque quart, les résidents, l'équipe
const GROUPS: { title: 'groupShift' | 'groupResidents' | 'groupTeam'; items: NavItem[] }[] = [
  { title: 'groupShift', items: [
    { to: '/', label: 'handover', icon: 'releve' },
    { to: '/journal', label: 'journal', icon: 'journal' },
    { to: '/suivis', label: 'followUps', icon: 'suivis' },
    { to: '/messages', label: 'messages', icon: 'messages' },
  ] },
  { title: 'groupResidents', items: [
    { to: '/residents', label: 'residents', icon: 'residents' },
    { to: '/medicaments', label: 'mar', icon: 'medicaments' },
    { to: '/agenda', label: 'agenda', icon: 'agenda' },
    { to: '/incidents', label: 'incidents', icon: 'incidents' },
  ] },
  { title: 'groupTeam', items: [
    { to: '/horaires', label: 'schedule', icon: 'horaires' },
    { to: '/formations', label: 'trainings', icon: 'formations' },
    { to: '/statistiques', label: 'statistics', icon: 'statistiques' },
    // Écrire aux administrateurs de la plateforme : tous les rôles
    { to: '/contact', label: 'contact', icon: 'courriel' },
    // Responsable : équipe, catégories, quarts, journal d'audit
    { to: '/administration', label: 'admin', icon: 'admin' },
  ] },
];

// Téléphone : les 5 écrans du quotidien en bas, le reste dans « Plus »
const MOBILE_MAIN = ['/', '/journal', '/suivis', '/messages', '/residents'];

// Pastille : non lues de la relève, messages non lus + annonces à confirmer, ou
// réponses des administrateurs
function NavBadge({ to }: { to: string }) {
  if (to === '/') return <HandoverBadge />;
  if (to === '/messages') return <MessagesBadge />;
  if (to === '/contact') return <SupportBadge side="residence" />;
  return null;
}

function MessagesBadge() {
  const { t } = useTranslation();
  const { allowedAny } = useAccess();
  const summary = useMessagingSummary(allowedAny(PAGE_NEEDS['/messages']!));
  const count = (summary.data?.unread ?? 0) + (summary.data?.announcements.length ?? 0);
  if (!count) return null;
  return (
    <span className="block min-w-5 rounded-full bg-[#0b8377] px-1.5 text-center text-xs leading-5 font-bold text-white" aria-label={t('shell.badges.messages', { count })}>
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
    <span className="block min-w-5 rounded-full bg-window px-1.5 text-center text-xs leading-5 font-bold text-[#12294a]" aria-label={t('shell.badges.unread', { count: unread })}>
      {unread > 99 ? '99+' : unread}
    </span>
  );
}

// Encart au bas de la barre latérale : où en est ma lecture de la relève
function HandoverCard() {
  const { t } = useTranslation();
  const { allowed } = useAccess();
  const counts = useHandover(allowed('handover', 'full')).data?.counts;
  if (!counts) return null;
  const read = counts.notes ? ((counts.notes - counts.unread) / counts.notes) * 100 : 100;
  return (
    <div className="rounded-[1.25rem] bg-white/10 p-4">
      <p className="text-lg leading-tight font-semibold text-white">{counts.unread ? t('journal.dash.toRead', { count: counts.unread }) : t('journal.dash.upToDate')}</p>
      <div aria-hidden className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/20"><div className="h-full rounded-full bg-[#4fd0bf] transition-[width] duration-700" style={{ width: `${read}%` }} /></div>
      <NavLink to="/" className="mt-4 block rounded-full bg-white/15 py-2 text-center text-sm font-semibold text-white hover:bg-white/25">{t('journal.dash.open')}</NavLink>
    </div>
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
    <span className={cx('flex h-16 flex-col items-center justify-center gap-1 text-xs',
      active ? 'font-semibold text-primary' : 'font-medium text-muted')}>
      <span className={cx('relative flex h-8 w-14 items-center justify-center rounded-full transition-colors',
        active && 'bg-info-soft')}>
        <NavIcon name={icon} />
        {/* Pastille sur l'icône : le libellé garde toute la largeur */}
        <span className="absolute -top-1 left-8">{badge}</span>
      </span>
      <span className="max-w-full truncate px-0.5">{label}</span>
    </span>
  );
}

export function Layout() {
  useScrollToTop();
  const { t } = useTranslation();
  const user = useUser();
  const { logout, assistance } = useAuth();
  const { canAny } = useAccess();
  // Modules masqués pour cette personne (fonctionnalités activables) ; en
  // assistance, la messagerie et les demandes restent privées (l'API les refuse aussi)
  const shown = (l: NavItem) => (l.to === '/administration' ? user.role === 'responsable'
    : l.to === '/contact' ? !assistance
    : canAny(PAGE_NEEDS[l.to]!) && !(assistance && l.to === '/messages')
      && (l.to !== '/statistiques' || isSupervisor(user.role)));
  const groups = GROUPS.map((g) => ({ title: g.title, items: g.items.filter(shown) }));
  const links = groups.flatMap((g) => g.items);
  const mobileMain = links.filter((l) => MOBILE_MAIN.includes(l.to));
  // « Mon profil » : rond avec les initiales en haut, et aussi dans « Plus » sur téléphone
  const mobileMore: { to: string; label: string; icon: NavIconName; tour: string }[] = [
    ...links.filter((l) => !MOBILE_MAIN.includes(l.to)).map((l) => ({ to: l.to, label: t(`shell.nav.${l.label}`), icon: l.icon, tour: `nav-${l.label}` })),
    ...(assistance ? [] : [{ to: '/compte', label: t('shell.nav.profile'), icon: 'profil' as const, tour: 'nav-profile' }]),
    { to: '/aide', label: t('help.nav'), icon: 'aide', tour: 'nav-help' },
  ];
  const location = useLocation();
  // Menu « Plus » ouvert sur la page courante : il se referme dès qu'on change de page
  const [moreOpenOn, setMoreOpenOn] = useState<string | null>(null);
  const moreOpen = moreOpenOn === location.pathname;
  const setMoreOpen = (open: boolean) => setMoreOpenOn(open ? location.pathname : null);
  const inMore = mobileMore.some((l) => location.pathname.startsWith(l.to));
  return (
    <div className="min-h-dvh pb-[var(--nav-h)] md:grid md:grid-cols-[6.5rem_minmax(0,1fr)] md:gap-4 md:px-4 md:pb-4 lg:grid-cols-[15.5rem_minmax(0,1fr)]">
      <IdleLogout />
      <Sidebar
        label={t('shell.nav.main')}
        groups={groups.map((g) => ({
          title: t(`shell.nav.${g.title}`),
          items: g.items.map((l) => ({
            to: l.to, icon: l.icon, end: l.to === '/', label: t(`shell.nav.${l.label}`), tour: `nav-${l.label}`,
            badge: ['/', '/messages', '/contact'].includes(l.to) ? <NavBadge to={l.to} /> : undefined,
          })),
        }))}
        card={<HandoverCard />}
      />

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-10">
          <OfflineBanner />
          <AssistanceBanner />
          <TopBar help="/aide" profile="/compte" role={assistance ? t('shell.assistance.role') : t(`common.roles.${user.role}`)}
            notices={<NoticeTray />}><QuickSearch /></TopBar>
          {/* Téléphone : le nom, le profil et la sortie ; les pages sont en bas */}
          <div className="flex h-14 items-center gap-1 bg-side px-4 text-side-text md:hidden">
            <img src="/logo-dark.png" alt="" className="size-9 object-contain" />
            <span className="ml-1.5 text-xl font-bold tracking-tight text-white">{t('common.appName')}</span>
            <NavLink to="/compte" data-tour="header-profile" title={t('shell.nav.profile')}
              aria-label={t('shell.nav.profileOf', { name: fullName(user) })} className="ml-auto flex size-11 items-center justify-center">
              <Avatar person={user} size="sm" />
            </NavLink>
            <button type="button" onClick={() => void logout()} aria-label={t('common.logout')} title={t('common.logout')}
              className="-mr-2 flex size-11 items-center justify-center rounded-lg hover:text-white">
              <NavIcon name="sortie" />
            </button>
          </div>
        </header>

        <main className="page-panel"><div><Outlet /></div></main>
      </div>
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
                  {link.to === '/contact' && <span className="ml-auto"><NavBadge to={link.to} /></span>}
                </NavLink>
              ))}
            </div>
          </div>
        </>
      )}

      {/* Téléphone : barre du bas, au-dessus de la barre d'accueil de l'iPhone
          (--nav-h, index.css). Onglet actif : icône dans une pastille colorée. */}
      <nav aria-label={t('shell.nav.main')}
        className="fixed inset-x-0 bottom-0 z-20 grid h-[var(--nav-h)] border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
        style={{ gridTemplateColumns: `repeat(${mobileMain.length + 1}, minmax(0, 1fr))` }}>
        {mobileMain.map((link) => (
          <NavLink key={link.to} to={link.to} end={link.to === '/'} className="min-w-0" data-tour={`nav-${link.label}`}>
            {({ isActive }) => <MobileTab icon={link.icon} label={t(`shell.nav.${link.label}`)} active={isActive && !moreOpen} badge={<NavBadge to={link.to} />} />}
          </NavLink>
        ))}
        <button type="button" aria-expanded={moreOpen} aria-controls="menu-plus" onClick={() => setMoreOpen(!moreOpen)} className="min-w-0" data-tour="nav-more">
          <MobileTab icon="plus" label={t('shell.nav.more')} active={moreOpen || inMore}
            badge={assistance ? undefined : <SupportBadge side="residence" />} />
        </button>
      </nav>
    </div>
  );
}
