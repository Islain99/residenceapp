// Statistiques de la résidence (infirmière, responsable) : onglets Résidents
// (/statistiques) et Incidents (/statistiques/incidents), selon les modules
// offerts. Période ou année dans l'adresse, donc partageable.
import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';
import { isSupervisor, useUser } from '../auth/session';
import { IncidentStatsView } from '../components/stats/IncidentStats';
import { ResidentsOverview } from '../components/stats/ResidentsOverview';
import { EmptyState, PageHeader } from '../components/ui';
import { useAccess } from '../lib/access';

export function StatisticsPage({ tab }: { tab: 'residents' | 'incidents' }) {
  const { t } = useTranslation();
  const user = useUser();
  const { can } = useAccess();
  const tabs = [
    ...(can('stats') ? [{ key: 'residents', to: '/statistiques', label: t('stats.tabs.residents') }] : []),
    ...(can('incidents') ? [{ key: 'incidents', to: '/statistiques/incidents', label: t('stats.tabs.incidents') }] : []),
  ];
  if (!isSupervisor(user.role)) return <EmptyState>{t('residents.stats.supervisorsOnly')}</EmptyState>;
  return (
    <>
      <PageHeader title={t('stats.title')} subtitle={t('stats.subtitle')} />
      {tabs.length > 1 && (
        <nav aria-label={t('stats.tabs.label')} className="tabs mb-6">
          {tabs.map((x) => (
            <NavLink key={x.key} to={x.to} end
              >
              {x.label}
            </NavLink>
          ))}
        </nav>
      )}
      {tab === 'residents' ? <ResidentsOverview /> : <IncidentStatsView />}
    </>
  );
}
