// Barre du haut (tablette et ordinateur), partagée par la résidence et la
// plateforme : recherche, thème, avis, aide, profil et sortie. Sur téléphone,
// l'en-tête et la barre du bas de chaque cadre en tiennent lieu.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, NavLink, useLocation, useNavigate } from 'react-router';
import { useHandover, useMessagingSummary, useResidents } from '../api/hooks';
import { useSupportUnread } from '../api/support';
import { useAuth, useUser } from '../auth/session';
import { PAGE_NEEDS, useAccess } from '../lib/access';
import { cx } from '../lib/cx';
import { fullName } from '../lib/format';
import { setThemePreference, useResolvedTheme } from '../lib/theme';
import { Avatar } from './Avatar';
import { DoorPlate } from './DoorPlate';
import { NavIcon, type NavIconName } from './NavIcon';
import { SearchField } from './ui';

const ROUND = 'flex size-11 shrink-0 items-center justify-center rounded-full bg-surface text-muted shadow-card transition hover:-translate-y-0.5 hover:text-ink';
const PANEL = 'card absolute top-full z-20 mt-2 p-2';

export function TopBar({ help, profile, role, notices, children }: {
  help: string; profile: string; role: string; notices?: ReactNode; children?: ReactNode;
}) {
  const { t } = useTranslation();
  const user = useUser();
  const { logout } = useAuth();
  const dark = useResolvedTheme() === 'dark';
  const theme = t(dark ? 'shell.top.light' : 'shell.top.dark');
  return (
    <div className="hidden items-center gap-3 bg-page py-4 md:flex">
      {children}
      <div className="ml-auto flex shrink-0 items-center gap-2 lg:gap-3">
        <button type="button" className={ROUND} aria-label={theme} title={theme} onClick={() => setThemePreference(dark ? 'light' : 'dark')}>
          <NavIcon name={dark ? 'soleil' : 'lune'} className="size-5" />
        </button>
        {notices}
        <NavLink to={help} data-tour="header-help" aria-label={t('help.nav')} title={t('help.nav')} className={ROUND}>
          <NavIcon name="aide" className="size-5" />
        </NavLink>
        <NavLink to={profile} data-tour="header-profile" title={t('shell.nav.profile')} aria-label={t('shell.nav.profileOf', { name: fullName(user) })}
          className="flex items-center gap-3 rounded-full pr-1 hover:[&_.name]:underline">
          <Avatar person={user} className="size-11!" />
          <span className="hidden max-w-44 leading-tight xl:block">
            <span className="name block truncate font-semibold underline-offset-4">{fullName(user)}</span>
            <span className="block truncate text-sm text-muted">{role}</span>
          </span>
        </NavLink>
        <button type="button" className={ROUND} aria-label={t('common.logout')} title={t('common.logout')} onClick={() => void logout()}>
          <NavIcon name="sortie" className="size-5" />
        </button>
      </div>
    </div>
  );
}

// Ferme un panneau au clic à l'extérieur, à Échap et au changement de page
function usePanel() {
  const ref = useRef<HTMLDivElement>(null);
  const { pathname, search } = useLocation();
  const here = pathname + search;
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === here;
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpenOn(null);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);
  return { ref, open, setOpen: (value: boolean) => setOpenOn(value ? here : null) };
}

// Recherche : résidents trouvés en tapant ; Entrée cherche dans le journal
export function QuickSearch() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { can, allowed } = useAccess();
  const { ref, open, setOpen } = usePanel();
  const [text, setText] = useState('');
  const q = text.trim();
  const enough = q.length >= 2;
  const residents = useResidents('actif', enough ? q : '', allowed('residents') && open && enough);
  if (!can('residents') && !can('journal')) return null;
  const found = residents.data?.slice(0, 6) ?? [];
  const journal = `/journal?q=${encodeURIComponent(q)}`;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!enough) return;
    if (can('journal')) void navigate(journal);
    else if (found[0]) void navigate(`/residents/${found[0].id}`);
  }
  return (
    <div ref={ref} className="relative w-full max-w-md">
      <form role="search" onSubmit={submit}>
        <SearchField className="[&_input]:rounded-full! [&_input]:border-transparent [&_input]:shadow-card" value={text} aria-label={t('shell.top.search')}
          placeholder={t('shell.top.search')} onFocus={() => setOpen(true)} onChange={(e) => { setText(e.target.value); setOpen(true); }} />
      </form>
      {open && enough && (
        <div className={cx(PANEL, 'inset-x-0')}>
          {found.map((r) => (
            <Link key={r.id} to={`/residents/${r.id}`} className="flex items-center gap-3 rounded-xl p-2 font-medium hover:bg-sunken">
              <DoorPlate room={r.room} small />{fullName(r)}
            </Link>
          ))}
          {residents.isSuccess && found.length === 0 && <p className="p-3 text-sm text-muted">{t('shell.top.noResident')}</p>}
          {can('journal') && (
            <Link to={journal} className="mt-1 flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium text-primary hover:bg-sunken">
              <NavIcon name="journal" className="size-5 shrink-0" />{t('shell.top.inJournal', { text: q })}
            </Link>
          )}
        </div>
      )}
    </div>
  );
}

// Avis : ce qui attend la personne, avec le lien pour s'en occuper
export function NoticeTray() {
  const { t } = useTranslation();
  const { allowed, allowedAny } = useAccess();
  const { ref, open, setOpen } = usePanel();
  const handover = useHandover(allowed('handover', 'full')).data;
  const messages = useMessagingSummary(allowedAny(PAGE_NEEDS['/messages']!)).data;
  const toConfirm = handover?.notes.filter((n) => n.isPriority && !n.readByMe).length ?? 0;
  const announcements = messages?.announcements ?? [];
  const replies = useSupportUnread('residence');
  const items: { key: 'priority' | 'announcements' | 'overdue' | 'unread' | 'messages' | 'support'; count: number; to: string; icon: NavIconName; urgent?: boolean }[] = [
    { key: 'priority' as const, count: toConfirm, to: '/', icon: 'incidents' as const, urgent: true },
    { key: 'announcements' as const, count: announcements.length, to: '/', icon: 'annonce' as const, urgent: true },
    { key: 'overdue' as const, count: allowed('followUps') ? handover?.followUps.filter((f) => f.isOverdue).length ?? 0 : 0, to: '/suivis', icon: 'suivis' as const, urgent: true },
    { key: 'unread' as const, count: (handover?.counts.unread ?? 0) - toConfirm, to: '/journal?unread=true', icon: 'journal' as const },
    { key: 'messages' as const, count: messages?.unread ?? 0, to: '/messages', icon: 'messages' as const },
    { key: 'support' as const, count: replies, to: '/contact', icon: 'courriel' as const },
  ].filter((i) => i.count > 0);
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-expanded={open} className={cx(ROUND, 'relative')} title={t('shell.top.notices')}
        aria-label={items.length ? t('shell.top.noticesWaiting') : t('shell.top.notices')} onClick={() => setOpen(!open)}>
        <NavIcon name="cloche" className="size-5" />
        {items.length > 0 && <span aria-hidden className={cx('absolute top-2.5 right-2.5 size-2.5 rounded-full ring-2 ring-surface', items[0]!.urgent ? 'bg-window' : 'bg-chart')} />}
      </button>
      {open && (
        <div className={cx(PANEL, 'right-0 w-80')}>
          <p className="px-3 pt-2 pb-1 text-lg font-semibold">{t('shell.top.notices')}</p>
          {items.length === 0 && <p className="px-3 pt-1 pb-3 text-muted">{t('shell.top.nothing')}</p>}
          {items.map((i) => (
            <Link key={i.key} to={i.to} onClick={() => setOpen(false)} className="flex items-center gap-3 rounded-xl p-2 font-medium hover:bg-sunken">
              <span className={cx('flex size-10 shrink-0 items-center justify-center rounded-full', i.urgent ? 'bg-priority-soft text-priority' : 'bg-info-soft text-primary')}>
                <NavIcon name={i.icon} className="size-5" />
              </span>
              {t(`shell.top.items.${i.key}`, { count: i.count })}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
