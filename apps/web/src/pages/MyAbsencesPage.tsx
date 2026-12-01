// Horaires › Mes absences : mon solde de vacances, les périodes bloquées,
// mes demandes et absences signalées ; « Demander un congé », « Je ne peux
// pas venir », annuler (ou demander l'annulation d'une absence approuvée).
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAbsences, useAbsenceSettings, useVacationBalance } from '../api/hooks';
import type { Absence } from '../api/types';
import { useUser } from '../auth/session';
import { AbsenceForm } from '../components/absences/AbsenceForm';
import { AbsenceItem } from '../components/absences/AbsenceItem';
import { DecisionDialog, type DecisionKind } from '../components/absences/Decision';
import { ScheduleTabs } from '../components/absences/ScheduleTabs';
import { Button, Card, Dialog, EmptyState, ErrorMessage, Loading, PageHeader } from '../components/ui';
import { absencePeriod, dayParam, formatDays } from '../lib/absences';
import { useAccess } from '../lib/access';
import { formatDate } from '../lib/format';

export function MyAbsencesPage() {
  const { t } = useTranslation();
  const user = useUser();
  const { can } = useAccess();
  const full = can('absences', 'full');
  const manager = user.role === 'responsable';
  const absences = useAbsences({ userId: user.id });
  const [form, setForm] = useState<'request' | 'report' | null>(null);
  const [decision, setDecision] = useState<{ absence: Absence; kind: DecisionKind } | null>(null);
  const today = dayParam(0);

  const actions = (a: Absence) => {
    if (!full || a.endDate < today) return null;
    if (a.status === 'pending') {
      return <Button onClick={() => setDecision({ absence: a, kind: 'cancel' })}>{t('absences.mine.cancel')}</Button>;
    }
    if (a.status === 'approved' && !a.cancelRequestedAt) {
      return manager
        ? <Button onClick={() => setDecision({ absence: a, kind: 'cancel' })}>{t('absences.mine.cancel')}</Button>
        : <Button onClick={() => setDecision({ absence: a, kind: 'askCancel' })}>{t('absences.mine.askCancel')}</Button>;
    }
    return null;
  };

  return (
    <>
      <PageHeader
        title={t('schedule.title')}
        actions={full && <>
          <Button onClick={() => setForm('report')}>{t('absences.mine.report')}</Button>
          <Button variant="primary" onClick={() => setForm('request')}>{t('absences.mine.request')}</Button>
        </>}
      />
      <ScheduleTabs />

      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <section className="flex flex-col gap-3" aria-label={t('absences.mine.title')}>
          <p className="text-sm text-muted">{t('absences.mine.subtitle')}</p>
          {absences.isPending ? <Loading /> : absences.isError ? <ErrorMessage error={absences.error} />
            : absences.data.length === 0 ? <EmptyState>{t('absences.mine.none')}</EmptyState>
              : absences.data.map((a) => <AbsenceItem key={a.id} absence={a} actions={actions(a)} />)}
        </section>
        <aside className="order-first flex flex-col gap-4 lg:order-none">
          <Balance />
          <Blackouts />
        </aside>
      </div>

      <Dialog open={form !== null} onClose={() => setForm(null)}
        title={form === 'report' ? t('absences.mine.report') : t('absences.mine.request')}>
        {form && <AbsenceForm mode={form} onDone={() => setForm(null)} />}
      </Dialog>
      <DecisionDialog absence={decision?.absence ?? null} kind={decision?.kind ?? null} onClose={() => setDecision(null)} />
    </>
  );
}

function Balance() {
  const { t } = useTranslation();
  const balance = useVacationBalance();
  if (balance.isPending) return <Loading />;
  if (balance.isError) return <ErrorMessage error={balance.error} />;
  const b = balance.data;
  return (
    <Card className="p-4">
      <h2 className="font-semibold">{t('absences.balance.title')}</h2>
      <p className="mb-2 text-xs text-muted">{t('absences.balance.year', { from: formatDate(b.yearStart), to: formatDate(b.yearEnd) })}</p>
      {b.remaining === null ? <p className="text-sm text-muted">{t('absences.balance.notSet')}</p> : (
        <>
          <p className="text-2xl font-semibold text-primary">{t('absences.balance.remaining', { count: b.remaining })}</p>
          <p className="mt-1 text-xs text-muted">
            {t('absences.balance.detail', {
              entitlement: formatDays(b.entitlement ?? 0), adjustments: formatDays(b.adjustments), taken: formatDays(b.taken), pending: formatDays(b.pending),
            })}
          </p>
        </>
      )}
    </Card>
  );
}

function Blackouts() {
  const { t } = useTranslation();
  const settings = useAbsenceSettings();
  const today = dayParam(0);
  const upcoming = settings.data?.blackouts.filter((b) => b.endDate >= today) ?? [];
  if (upcoming.length === 0) return null;
  return (
    <Card className="p-4">
      <h2 className="mb-2 font-semibold">{t('absences.mine.blackouts')}</h2>
      <ul className="flex flex-col gap-1 text-sm">
        {upcoming.map((b) => <li key={b.id}><strong>{b.label}</strong> — <span>{absencePeriod({ ...b, shiftId: null })}</span></li>)}
      </ul>
    </Card>
  );
}
