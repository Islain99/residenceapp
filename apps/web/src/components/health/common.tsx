// Éléments communs du dossier de santé : alertes d'un résident, formulaire de
// motif (arrêt, annulation, archivage), taille de fichier.
import { useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useHealthAlerts } from '../../api/hooks';
import type { HealthAlerts } from '../../api/types';
import { useAccess } from '../../lib/access';
import { Badge, Button, ErrorMessage, TextArea } from '../ui';

// Pastilles d'alertes (allergies, niveau de soins, risques…)
export function AlertChips({ alerts, compact = false }: { alerts: HealthAlerts; compact?: boolean }) {
  const { t } = useTranslation();
  const items: { tone: 'danger' | 'priority' | 'info'; text: string }[] = [];
  if (alerts.allergies) items.push({ tone: 'danger', text: t('health.alerts.allergies', { value: alerts.allergies }) });
  if (alerts.cpr === false) items.push({ tone: 'danger', text: t('health.alerts.noCpr') });
  if (alerts.careLevel) items.push({ tone: 'info', text: t('health.alerts.careLevel', { level: alerts.careLevel }) });
  if (alerts.fallRisk) items.push({ tone: 'priority', text: t('health.alerts.fall') });
  if (alerts.wanderingRisk) items.push({ tone: 'priority', text: t('health.alerts.wandering') });
  if (alerts.swallowingRisk) items.push({ tone: 'priority', text: t('health.alerts.swallowing') });
  if (alerts.diet) items.push({ tone: 'info', text: t('health.alerts.diet', { value: alerts.diet }) });
  if (alerts.mobility && !compact) {
    items.push({ tone: 'info', text: t('health.alerts.mobility', { value: t(`health.profile.mobilities.${alerts.mobility}`) }) });
  }
  if (alerts.otherAlerts && !compact) items.push({ tone: 'info', text: t('health.alerts.other', { value: alerts.otherAlerts }) });
  if (!items.length) return null;
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label={t('health.alerts.title')}>
      {items.map((item) => <li key={item.text}><Badge tone={item.tone}>{item.text}</Badge></li>)}
    </ul>
  );
}

// Alertes d'un résident (fiche) : pour toute l'équipe, module Dossier de santé
export function ResidentAlerts({ residentId }: { residentId: string }) {
  const { t } = useTranslation();
  const { allowed } = useAccess();
  const alerts = useHealthAlerts(residentId, allowed('health'));
  const mine = alerts.data?.[0];
  if (!mine) return null;
  return (
    <div className="mt-4 rounded-lg border border-danger/30 bg-danger-soft/40 p-3">
      <p className="mb-2 text-sm font-semibold text-danger">{t('health.alerts.title')}</p>
      <AlertChips alerts={mine} />
    </div>
  );
}

// Motif obligatoire, puis confirmation
export function ReasonForm({ explain, label, submitLabel, onSubmit, onCancel, busy, error, danger = true }: {
  explain?: ReactNode; label: string; submitLabel: string; busy: boolean; error: unknown; danger?: boolean;
  onSubmit: (reason: string) => Promise<unknown>; onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [reason, setReason] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    await onSubmit(reason.trim());
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      {explain && <p className="text-sm">{explain}</p>}
      <TextArea label={label} required maxLength={500} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
      <ErrorMessage error={error} />
      <div className="flex justify-end gap-2">
        <Button onClick={onCancel}>{t('common.cancel')}</Button>
        <Button type="submit" variant={danger ? 'danger' : 'primary'} busy={busy} disabled={!reason.trim()}>{submitLabel}</Button>
      </div>
    </form>
  );
}
