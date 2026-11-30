// Une déclaration d'incident ou d'accident : faits, avis à la famille et au
// médecin, analyse et prévention, fermeture, historique des versions.
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { useIncident, useIncidentAction, useUpdateIncident } from '../api/hooks';
import type { IncidentDetail } from '../api/types';
import { ReasonForm } from '../components/health/common';
import { IncidentForm, SeverityBadge } from '../components/health/Incidents';
import { STATUS_TONE } from '../lib/health';
import { ResidentLink } from '../components/ResidentLink';
import { Badge, Button, Card, Dialog, ErrorMessage, Loading, TextArea } from '../components/ui';
import { useAccess } from '../lib/access';
import { formatFull, formatWhen, fullName } from '../lib/format';

export function IncidentDetailPage() {
  const { id = '' } = useParams();
  const incident = useIncident(id);
  if (incident.isPending) return <Loading />;
  if (incident.isError) return <ErrorMessage error={incident.error} />;
  return <IncidentView incident={incident.data} />;
}

function IncidentView({ incident: i }: { incident: IncidentDetail }) {
  const { t } = useTranslation();
  const { can } = useAccess();
  const action = useIncidentAction(i.id);
  const [dialog, setDialog] = useState<'edit' | 'review' | 'reopen' | 'cancel' | 'history' | null>(null);
  const close = () => setDialog(null);
  const write = can('incidents', 'full');
  const open = i.status === 'declared' || i.status === 'reviewing';
  const none = t('health.incidents.detail.notNotified');

  const facts: [string, string][] = [
    [t('health.incidents.fields.occurredAt'), formatFull(i.occurredAt)],
    [t('health.incidents.fields.location'), i.location ?? '—'],
    [t('health.incidents.fields.witnesses'), i.witnesses ?? '—'],
    [t('health.incidents.fields.familyNotifiedAt'), i.familyNotifiedAt
      ? `${formatFull(i.familyNotifiedAt)}${i.familyNotifiedWhom ? ` — ${i.familyNotifiedWhom}` : ''}` : none],
    [t('health.incidents.fields.physicianNotifiedAt'), i.physicianNotifiedAt ? formatFull(i.physicianNotifiedAt) : none],
  ];

  return (
    <>
      <Link to="/incidents" className="mb-4 inline-block text-sm text-primary hover:underline">{t('health.incidents.detail.back')}</Link>
      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="font-mono text-sm text-muted">{i.reference}</p>
            <h1 className="mt-1 flex flex-wrap items-center gap-2 text-2xl font-bold">
              {t(`health.incidents.types.${i.type}`)}
              <SeverityBadge severity={i.severity} />
              <Badge tone={i.kind === 'accident' ? 'danger' : 'neutral'}>{t(`health.incidents.kinds.${i.kind}`)}</Badge>
              <Badge tone={STATUS_TONE[i.status]}>{t(`health.incidents.statuses.${i.status}`)}</Badge>
            </h1>
            <p className="mt-1 text-sm text-muted">
              {i.resident && <><ResidentLink id={i.resident.id} className="font-medium text-ink hover:underline">{fullName(i.resident)}</ResidentLink>{' · '}</>}
              {t(`health.incidents.severities.${i.severity}`)}
            </p>
          </div>
          {write && (
            <div className="flex flex-wrap gap-2">
              {i.canEdit && <Button onClick={() => setDialog('edit')}>{t('health.incidents.detail.edit')}</Button>}
              {i.canReview && open && <Button onClick={() => setDialog('review')}>{t('health.incidents.detail.editReview')}</Button>}
              {i.canReview && open && (
                <Button variant="primary" busy={action.isPending && action.variables?.action === 'close'}
                  title={t('health.incidents.detail.closeHint')} onClick={() => action.mutate({ action: 'close' })}>
                  {t('health.incidents.detail.close')}
                </Button>
              )}
              {i.canReview && i.status === 'closed' && <Button onClick={() => setDialog('reopen')}>{t('health.incidents.detail.reopen')}</Button>}
              {i.canEdit && <Button variant="ghost" className="text-danger" onClick={() => setDialog('cancel')}>{t('health.incidents.detail.cancel')}</Button>}
            </div>
          )}
        </div>
        {action.variables?.action === 'close' && <ErrorMessage error={action.error} />}

        <h2 className="mt-5 mb-2 font-semibold">{t('health.incidents.detail.facts')}</h2>
        <p className="whitespace-pre-line">{i.description}</p>
        {i.immediateActions && (
          <div className="mt-3 text-sm"><p className="text-muted">{t('health.incidents.fields.immediateActions')}</p><p className="whitespace-pre-line">{i.immediateActions}</p></div>
        )}
        {i.consequences && (
          <div className="mt-3 text-sm"><p className="text-muted">{t('health.incidents.fields.consequences')}</p><p className="whitespace-pre-line">{i.consequences}</p></div>
        )}
        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
          {facts.map(([label, value]) => <div key={label}><dt className="text-muted">{label}</dt><dd>{value}</dd></div>)}
        </dl>
        {i.medicationAdministrationId && (
          <p className="mt-3 text-sm text-muted">{t('health.incidents.detail.medicationDose')}</p>
        )}
        <p className="mt-4 text-xs text-muted">{t('health.incidents.detail.declaredBy', { when: formatWhen(i.declaredAt), name: fullName(i.declaredBy) })}</p>
        {i.status === 'cancelled' && i.cancelledBy && i.cancelledAt && (
          <p className="mt-2 text-sm text-danger">{t('health.incidents.detail.cancelledBy', { when: formatWhen(i.cancelledAt), name: fullName(i.cancelledBy), reason: i.cancelReason })}</p>
        )}
      </Card>

      <section className="mt-6">
        <h2 className="mb-3 text-lg font-semibold">{t('health.incidents.detail.review')}</h2>
        <Card className="p-4 text-sm">
          {!i.analysis && !i.preventiveMeasures ? <p className="text-muted">{t('health.incidents.detail.reviewEmpty')}</p> : (
            <>
              <p className="text-muted">{t('health.incidents.fields.analysis')}</p>
              <p className="mb-3 whitespace-pre-line">{i.analysis ?? '—'}</p>
              <p className="text-muted">{t('health.incidents.fields.preventiveMeasures')}</p>
              <p className="whitespace-pre-line">{i.preventiveMeasures ?? '—'}</p>
            </>
          )}
          {i.reviewedBy && <p className="mt-3 text-xs text-muted">{t('health.incidents.detail.reviewedBy', { name: fullName(i.reviewedBy) })}</p>}
          {i.closedBy && i.closedAt && (
            <p className="mt-1 text-xs text-muted">{t('health.incidents.detail.closedBy', { when: formatWhen(i.closedAt), name: fullName(i.closedBy) })}</p>
          )}
        </Card>
      </section>

      {!!i.versions.length && (
        <Button variant="ghost" className="mt-4" onClick={() => setDialog('history')}>
          {t('health.incidents.detail.history', { count: i.versions.length })}
        </Button>
      )}

      <Dialog open={dialog === 'edit'} onClose={close} title={t('health.incidents.editTitle')}>
        <IncidentForm incident={i} onDone={close} />
      </Dialog>
      <Dialog open={dialog === 'review'} onClose={close} title={t('health.incidents.detail.reviewTitle')}>
        <ReviewForm incident={i} onDone={close} />
      </Dialog>
      <Dialog open={dialog === 'reopen'} onClose={close} title={t('health.incidents.detail.reopenTitle')}>
        <ReasonForm label={t('health.incidents.detail.reason')} submitLabel={t('health.incidents.detail.reopen')} danger={false}
          busy={action.isPending} error={action.error} onCancel={close}
          onSubmit={async (reason) => { await action.mutateAsync({ action: 'reopen', reason }); close(); }} />
      </Dialog>
      <Dialog open={dialog === 'cancel'} onClose={close} title={t('health.incidents.detail.cancelTitle')}>
        <ReasonForm explain={t('health.incidents.detail.cancelExplain')} label={t('health.incidents.detail.reason')}
          submitLabel={t('health.incidents.detail.cancel')} busy={action.isPending} error={action.error} onCancel={close}
          onSubmit={async (reason) => { await action.mutateAsync({ action: 'cancel', reason }); close(); }} />
      </Dialog>
      <Dialog open={dialog === 'history'} onClose={close} title={t('health.incidents.detail.history', { count: i.versions.length })}>
        <ol className="flex flex-col gap-3 text-sm">
          {i.versions.map((v) => (
            <li key={v.version} className="rounded-lg border border-line p-3">
              <p className="mb-2 text-xs text-muted">{t('health.incidents.detail.historyEntry', { version: v.version, when: formatWhen(v.editedAt), name: fullName(v.editedBy) })}</p>
              <VersionView previous={v.previous} />
            </li>
          ))}
        </ol>
      </Dialog>
    </>
  );
}

// Contenu d'une version précédente : les champs remplis, avec leur libellé
function VersionView({ previous: p }: { previous: Record<string, unknown> }) {
  const { t } = useTranslation();
  const fields = ['description', 'immediateActions', 'consequences', 'witnesses', 'location', 'familyNotifiedWhom', 'analysis', 'preventiveMeasures'] as const;
  return (
    <dl className="flex flex-col gap-1">
      <div><dt className="inline text-muted">{t('health.incidents.fields.type')} : </dt><dd className="inline">{t(`health.incidents.types.${String(p.type)}` as 'health.incidents.types.fall')} · {String(p.severity)} · {t(`health.incidents.statuses.${String(p.status)}` as 'health.incidents.statuses.declared')}</dd></div>
      {typeof p.occurredAt === 'string' && <div><dt className="inline text-muted">{t('health.incidents.fields.occurredAt')} : </dt><dd className="inline">{formatFull(p.occurredAt)}</dd></div>}
      {typeof p.familyNotifiedAt === 'string' && <div><dt className="inline text-muted">{t('health.incidents.fields.familyNotifiedAt')} : </dt><dd className="inline">{formatFull(p.familyNotifiedAt)}</dd></div>}
      {fields.filter((f) => typeof p[f] === 'string').map((f) => (
        <div key={f}><dt className="inline text-muted">{t(`health.incidents.fields.${f}`)} : </dt><dd className="inline whitespace-pre-line">{String(p[f])}</dd></div>
      ))}
    </dl>
  );
}

function ReviewForm({ incident, onDone }: { incident: IncidentDetail; onDone: () => void }) {
  const { t } = useTranslation();
  const update = useUpdateIncident(incident.id);
  const [analysis, setAnalysis] = useState(incident.analysis ?? '');
  const [measures, setMeasures] = useState(incident.preventiveMeasures ?? '');
  async function submit(event: FormEvent) {
    event.preventDefault();
    await update.mutateAsync({ version: incident.version, analysis: analysis.trim() || null, preventiveMeasures: measures.trim() || null });
    onDone();
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <TextArea label={t('health.incidents.fields.analysis')} rows={5} maxLength={5000} value={analysis} onChange={(e) => setAnalysis(e.target.value)} />
      <TextArea label={t('health.incidents.fields.preventiveMeasures')} rows={5} maxLength={5000} value={measures} onChange={(e) => setMeasures(e.target.value)} />
      <ErrorMessage error={update.error} />
      <div className="flex justify-end gap-2">
        <Button onClick={onDone}>{t('common.cancel')}</Button>
        <Button type="submit" variant="primary" busy={update.isPending}>{t('common.save')}</Button>
      </div>
    </form>
  );
}
