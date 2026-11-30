// Onglets des Horaires : l'horaire, mes absences, les quarts offerts (préposés,
// infirmières) et la gestion des absences (responsable). Sans le module
// Absences : pas d'onglets.
import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';
import { useShiftOffers } from '../../api/hooks';
import { useUser } from '../../auth/session';
import { useAccess } from '../../lib/access';
import { cx } from '../../lib/cx';

export function ScheduleTabs() {
  const { t } = useTranslation();
  const user = useUser();
  const { can } = useAccess();
  const enabled = can('absences');
  const manager = user.role === 'responsable';
  const offers = useShiftOffers(enabled && !manager);
  if (!enabled) return null;
  const waiting = offers.data?.filter((o) => o.myResponse === null).length ?? 0;
  const tabs = [
    { to: '/horaires', label: t('absences.tabs.schedule'), end: true },
    { to: '/horaires/mes-absences', label: t('absences.tabs.mine') },
    ...(!manager ? [{ to: '/horaires/quarts-offerts', label: t('absences.tabs.offers'), count: waiting }] : []),
    ...(manager ? [{ to: '/horaires/absences', label: t('absences.tabs.manage') }] : []),
  ];
  return (
    <nav aria-label={t('absences.tabs.label')} className="mb-6 flex gap-1 overflow-x-auto border-b border-line">
      {tabs.map((tab) => (
        <NavLink key={tab.to} to={tab.to} end={'end' in tab}
          className={({ isActive }) => cx('-mb-px flex items-center gap-2 whitespace-nowrap border-b-2 px-4 py-3 text-sm font-medium',
            isActive ? 'border-primary text-primary' : 'border-transparent text-muted hover:text-ink')}>
          {tab.label}
          {'count' in tab && (tab.count ?? 0) > 0 && (
            <span className="rounded-full bg-primary px-1.5 text-xs text-on-primary">{tab.count}</span>
          )}
        </NavLink>
      ))}
    </nav>
  );
}
