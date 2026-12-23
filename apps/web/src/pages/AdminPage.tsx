// Administration (responsable) : onglets Équipe, Catégories, Quarts, Absences, Messagerie,
// Fonctionnalités (lecture seule), Assistance, Export, Journal d'audit.
import { useTranslation } from 'react-i18next';
import { NavLink, Outlet } from 'react-router';
import { useAuth } from '../auth/session';
import { useAccess, type Need } from '../lib/access';

const TABS = [
  { to: 'equipe', label: 'team', needs: null },
  { to: 'categories', label: 'categories', needs: [['journal']] },
  { to: 'quarts', label: 'shifts', needs: [['schedule', 'full']] },
  { to: 'absences', label: 'absences', needs: [['absences']] },
  { to: 'messagerie', label: 'messaging', needs: null },
  { to: 'fonctionnalites', label: 'features', needs: null },
  { to: 'assistance', label: 'assistance', needs: null },
  { to: 'export', label: 'export', needs: null },
  { to: 'audit', label: 'audit', needs: null },
] as const satisfies { to: string; label: string; needs: Need[] | null }[];

export function AdminPage() {
  const { t } = useTranslation();
  const { assistance } = useAuth();
  const { canAny } = useAccess();
  // Assistance (admin plateforme) : la messagerie et l'export restent fermés. Catégories et
  // quarts suivent leur module (fonctionnalités activables).
  const tabs = TABS.filter((tab) => !(assistance && (tab.to === 'messagerie' || tab.to === 'export')) && (!tab.needs || canAny(tab.needs as Need[])));
  return (
    <>
      <nav aria-label={t('admin.tabs.label')} className="tabs mb-6">
        {tabs.map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            data-tour={`admin-tab-${tab.to}`}>
            {t(`admin.tabs.${tab.label}`)}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </>
  );
}
