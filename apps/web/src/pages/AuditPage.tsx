// Journal d'audit (responsable) : qui a fait quoi, et quand. Filtres par
// type d'élément et par employé, conservés dans l'adresse.
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { useAccounts, useAudit, type AuditFilters } from '../api/hooks';
import type { AuditEntry } from '../api/types';
import { Button, Chip, EmptyState, ErrorMessage, Loading, PageHeader, SelectField } from '../components/ui';
import { useAccess, type Need } from '../lib/access';
import { auditActor, describeAudit } from '../lib/audit';
import { formatFull, fullName } from '../lib/format';

// Filtres par type d'élément ('' : tout). Un filtre peut regrouper plusieurs
// types (l'API accepte une liste séparée par des virgules) ; ceux des modules
// masqués n'apparaissent pas.
const FILTERS: { key: string; entities: string; needs?: Need[] }[] = [
  { key: '', entities: '' },
  { key: 'resident', entities: 'resident' },
  { key: 'note', entities: 'note' },
  { key: 'follow_up', entities: 'follow_up' },
  { key: 'health', entities: 'health_profile,medication,medication_administration,document', needs: [['health'], ['medications'], ['mar'], ['documents']] },
  { key: 'incident', entities: 'incident,incident_register', needs: [['incidents']] },
  { key: 'schedule', entities: 'shift,shift_type,shift_offer,absence,absence_settings,absence_blackout,vacation', needs: [['schedule']] },
  { key: 'user', entities: 'user' },
  { key: 'note_category', entities: 'note_category' },
  { key: 'assistance', entities: 'assistance' },
];
const HEALTH = ['health_profile', 'medication', 'document'];

function Target({ entry }: { entry: AuditEntry }) {
  const { t } = useTranslation();
  if (!entry.entityId) return null;
  if (entry.entity === 'resident') return <Link className="text-primary hover:underline" to={`/residents/${entry.entityId}`}>{t('admin.audit.seeFile')}</Link>;
  if (entry.entity === 'note') return <Link className="text-primary hover:underline" to={`/notes/${entry.entityId}`}>{t('admin.audit.seeNote')}</Link>;
  if (entry.entity === 'incident') return <Link className="text-primary hover:underline" to={`/incidents/${entry.entityId}`}>{t('admin.audit.seeIncident')}</Link>;
  // Profil de santé : l'élément est le résident ; médicament, document : le résident est dans le détail
  const resident = entry.entity === 'health_profile' ? entry.entityId
    : HEALTH.includes(entry.entity) && typeof entry.details?.resident === 'string' ? entry.details.resident : null;
  if (resident) return <Link className="text-primary hover:underline" to={`/residents/${resident}`}>{t('admin.audit.seeFile')}</Link>;
  return null;
}

export function AuditPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const staff = useAccounts();   // comptes désactivés et intervenants compris
  const { canAny } = useAccess();
  const filters: AuditFilters = {
    entity: FILTERS.find((f) => f.key && f.key === params.get('type'))?.entities,
    userId: params.get('employe') || undefined,
  };
  const audit = useAudit(filters);
  const items = audit.data?.pages.flatMap((p) => p.items) ?? [];

  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
  };

  return (
    <>
      <PageHeader
        title={t('admin.audit.title')}
        subtitle={t('admin.audit.subtitle')}
      />

      <div className="mb-5 flex flex-col gap-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('admin.audit.entityType')}>
          {FILTERS.filter((f) => !f.needs || canAny(f.needs)).map(({ key }) => (
            <Chip key={key} active={(params.get('type') ?? '') === key} onClick={() => setFilter('type', key)}>
              {t(`admin.audit.filters.${(key || 'all') as 'all'}`)}
            </Chip>
          ))}
        </div>
        <div className="max-w-xs">
          <SelectField label={t('admin.audit.employee')} value={filters.userId ?? ''} onChange={(e) => setFilter('employe', e.target.value)}>
            <option value="">{t('admin.audit.all')}</option>
            {staff.data?.map((s) => <option key={s.id} value={s.id}>{fullName(s)}</option>)}
          </SelectField>
        </div>
      </div>

      {audit.isPending ? <Loading /> : audit.isError ? <ErrorMessage error={audit.error} /> :
        items.length === 0 ? <EmptyState>{t('admin.audit.empty')}</EmptyState> : (
          <>
            <ul className="card divide-y divide-line px-5 py-1 [&>li]:px-0">
              {items.map((entry) => (
                <li key={entry.id} className="flex flex-col gap-1 px-4 py-3 text-sm sm:flex-row sm:items-center sm:gap-4">
                  <time dateTime={entry.at} className="shrink-0 text-xs text-muted sm:w-44">{formatFull(entry.at)}</time>
                  <span className="flex-1">
                    <strong>{auditActor(entry)}</strong>{' '}
                    {describeAudit(entry)}
                  </span>
                  <Target entry={entry} />
                </li>
              ))}
            </ul>
            {audit.hasNextPage && (
              <div className="mt-4 flex justify-center">
                <Button busy={audit.isFetchingNextPage} onClick={() => audit.fetchNextPage()}>{t('admin.audit.more')}</Button>
              </div>
            )}
          </>
        )}
    </>
  );
}
