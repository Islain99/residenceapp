// Administration › Absences : réglages et périodes bloquées de la résidence
// (responsable ; lecture seule si le module est en Consultation).
import { AbsenceSettingsPanel } from '../components/absences/AbsenceSettings';
import { useAccess } from '../lib/access';

export function AbsenceSettingsPage() {
  const { can } = useAccess();
  return <AbsenceSettingsPanel readOnly={!can('absences', 'full')} />;
}
