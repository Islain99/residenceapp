// Plateforme › Utilisation : toutes les résidences actives (activité,
// adoption par rôle, usage des modules). Des chiffres seulement.
import { useTranslation } from 'react-i18next';
import { UsageView } from '../../components/stats/Usage';
import { PageHeader } from '../../components/ui';

export function PlatformUsagePage() {
  const { t } = useTranslation();
  return (
    <>
      <PageHeader title={t('stats.usage.title')} subtitle={t('stats.usage.subtitle')} />
      <UsageView />
    </>
  );
}
