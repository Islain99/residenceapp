// Profil de santé d'un résident (fiche) : infirmière et responsable.
// Lecture ; modification (module Dossier de santé en Complet) ; versions précédentes.
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useHealthHistory, useHealthProfile, useSaveHealthProfile } from '../../api/hooks';
import type { CareLevel, HealthFields, HealthProfile, Mobility } from '../../api/types';
import { useAccess } from '../../lib/access';
import { formatDate, formatWhen, fullName } from '../../lib/format';
import { Button, Card, Checkbox, Dialog, ErrorMessage, Loading, SelectField, TextArea, TextField } from '../ui';

const CARE_LEVELS: CareLevel[] = ['A', 'B', 'C', 'D'];
const MOBILITY: Mobility[] = ['autonomous', 'aid', 'assisted', 'wheelchair', 'bedridden'];

export function HealthProfileSection({ residentId }: { residentId: string }) {
  const { t } = useTranslation();
  const { can, allowed } = useAccess();
  const profile = useHealthProfile(residentId, allowed('health'));
  const [dialog, setDialog] = useState<'edit' | 'history' | null>(null);
  const close = () => setDialog(null);
  const canEdit = can('health', 'full');

  return (
    <section className="mt-8">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">
          {t('health.profile.title')} <span className="text-sm font-normal text-muted">{t('health.profile.who')}</span>
        </h2>
        <div className="flex gap-2">
          {!!profile.data?.versionCount && (
            <Button variant="ghost" className="min-h-9" onClick={() => setDialog('history')}>
              {t('health.profile.history', { count: profile.data.versionCount })}
            </Button>
          )}
          {canEdit && profile.data && (
            <Button className="min-h-9" onClick={() => setDialog('edit')}>
              {profile.data.version === 0 ? t('health.profile.create') : t('health.profile.edit')}
            </Button>
          )}
        </div>
      </div>
      {profile.isPending ? <Loading /> : profile.isError ? <ErrorMessage error={profile.error} /> : (
        <Card className="p-4"><ProfileView profile={profile.data} /></Card>
      )}
      <Dialog open={dialog === 'edit'} onClose={close} title={t('health.profile.editTitle')}>
        {profile.data && <HealthForm profile={profile.data} onDone={close} />}
      </Dialog>
      <Dialog open={dialog === 'history'} onClose={close} title={t('health.profile.historyTitle')}>
        <HealthHistory residentId={residentId} />
      </Dialog>
    </section>
  );
}

function ProfileView({ profile: p }: { profile: HealthProfile }) {
  const { t } = useTranslation();
  if (p.version === 0) return <p className="text-sm text-muted">{t('health.profile.empty')}</p>;
  const none = t('health.profile.notSet');
  const cpr = p.cpr === null ? none : p.cpr ? t('health.profile.fields.cprYes') : t('health.profile.fields.cprNo');
  const risks = [p.fallRisk && t('health.profile.fields.fallRisk'), p.wanderingRisk && t('health.profile.fields.wanderingRisk'),
    p.swallowingRisk && t('health.profile.fields.swallowingRisk')].filter(Boolean).join(' · ');
  const rows: [string, string][] = [
    [t('health.profile.fields.allergies'), p.allergies ?? none],
    [t('health.profile.fields.careLevel'), p.careLevel
      ? `${t(`health.profile.careLevels.${p.careLevel}`)}${p.careLevelDate ? ` (${formatDate(p.careLevelDate)})` : ''}` : none],
    [t('health.profile.fields.cpr'), cpr],
    [t('health.profile.fields.mobility'), p.mobility ? t(`health.profile.mobilities.${p.mobility}`) : none],
    [t('health.profile.fields.risks'), risks || none],
    [t('health.profile.fields.diet'), p.diet ?? none],
    [t('health.profile.fields.physician'), p.physician ?? none],
    [t('health.profile.fields.pharmacy'), p.pharmacy ?? none],
  ];
  return (
    <>
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        {rows.map(([label, value]) => (
          <div key={label}><dt className="text-muted">{label}</dt><dd className="whitespace-pre-line">{value}</dd></div>
        ))}
      </dl>
      {p.diagnoses && (
        <div className="mt-3 text-sm">
          <p className="text-muted">{t('health.profile.fields.diagnoses')}</p>
          <p className="whitespace-pre-line">{p.diagnoses}</p>
        </div>
      )}
      {p.otherAlerts && (
        <div className="mt-3 text-sm">
          <p className="text-muted">{t('health.profile.fields.otherAlerts')}</p>
          <p className="whitespace-pre-line">{p.otherAlerts}</p>
        </div>
      )}
      {p.updatedAt && p.updatedBy && (
        <p className="mt-3 text-xs text-muted">{t('health.profile.updated', { when: formatWhen(p.updatedAt), name: fullName(p.updatedBy) })}</p>
      )}
    </>
  );
}

function HealthForm({ profile, onDone }: { profile: HealthProfile; onDone: () => void }) {
  const { t } = useTranslation();
  const save = useSaveHealthProfile(profile.residentId);
  const [form, setForm] = useState<HealthFields>(() => ({
    allergies: profile.allergies, diagnoses: profile.diagnoses, physician: profile.physician, pharmacy: profile.pharmacy,
    careLevel: profile.careLevel, cpr: profile.cpr, careLevelDate: profile.careLevelDate, mobility: profile.mobility,
    diet: profile.diet, fallRisk: profile.fallRisk, wanderingRisk: profile.wanderingRisk,
    swallowingRisk: profile.swallowingRisk, otherAlerts: profile.otherAlerts,
  }));
  const set = <K extends keyof HealthFields>(key: K, value: HealthFields[K]) => setForm((f) => ({ ...f, [key]: value }));
  const text = (key: 'allergies' | 'diagnoses' | 'physician' | 'pharmacy' | 'diet' | 'otherAlerts') => ({
    value: form[key] ?? '', onChange: (e: { target: { value: string } }) => set(key, e.target.value || null),
  });

  async function submit(event: FormEvent) {
    event.preventDefault();
    await save.mutateAsync({ ...form, version: profile.version });
    onDone();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <TextArea label={t('health.profile.fields.allergies')} hint={t('health.profile.fields.allergiesHint')} rows={2} maxLength={2000} {...text('allergies')} />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label={t('health.profile.fields.careLevel')} value={form.careLevel ?? ''}
          onChange={(e) => set('careLevel', (e.target.value || null) as CareLevel | null)}>
          <option value="">{t('health.profile.fields.careLevelNone')}</option>
          {CARE_LEVELS.map((l) => <option key={l} value={l}>{t(`health.profile.careLevels.${l}`)}</option>)}
        </SelectField>
        <SelectField label={t('health.profile.fields.cpr')} value={form.cpr === null ? '' : String(form.cpr)}
          onChange={(e) => set('cpr', e.target.value === '' ? null : e.target.value === 'true')}>
          <option value="">{t('health.profile.fields.cprUnknown')}</option>
          <option value="true">{t('health.profile.fields.cprYes')}</option>
          <option value="false">{t('health.profile.fields.cprNo')}</option>
        </SelectField>
        <TextField label={t('health.profile.fields.careLevelDate')} type="date" value={form.careLevelDate ?? ''}
          onChange={(e) => set('careLevelDate', e.target.value || null)} />
        <SelectField label={t('health.profile.fields.mobility')} value={form.mobility ?? ''}
          onChange={(e) => set('mobility', (e.target.value || null) as Mobility | null)}>
          <option value="">{t('health.profile.fields.mobilityNone')}</option>
          {MOBILITY.map((m) => <option key={m} value={m}>{t(`health.profile.mobilities.${m}`)}</option>)}
        </SelectField>
      </div>
      <fieldset>
        <legend className="mb-1 text-sm font-medium">{t('health.profile.fields.risks')}</legend>
        <div className="flex flex-wrap gap-x-6">
          <Checkbox label={t('health.profile.fields.fallRisk')} checked={form.fallRisk} onChange={(e) => set('fallRisk', e.target.checked)} />
          <Checkbox label={t('health.profile.fields.wanderingRisk')} checked={form.wanderingRisk} onChange={(e) => set('wanderingRisk', e.target.checked)} />
          <Checkbox label={t('health.profile.fields.swallowingRisk')} checked={form.swallowingRisk} onChange={(e) => set('swallowingRisk', e.target.checked)} />
        </div>
      </fieldset>
      <TextField label={t('health.profile.fields.diet')} maxLength={500} {...text('diet')} />
      <TextArea label={t('health.profile.fields.diagnoses')} rows={3} maxLength={5000} {...text('diagnoses')} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={t('health.profile.fields.physician')} hint={t('health.profile.fields.physicianHint')} maxLength={200} {...text('physician')} />
        <TextField label={t('health.profile.fields.pharmacy')} maxLength={200} {...text('pharmacy')} />
      </div>
      <TextArea label={t('health.profile.fields.otherAlerts')} hint={t('health.profile.fields.otherAlertsHint')} rows={2} maxLength={1000} {...text('otherAlerts')} />
      <ErrorMessage error={save.error} />
      <div className="flex justify-end gap-2">
        <Button onClick={onDone}>{t('common.cancel')}</Button>
        <Button type="submit" variant="primary" busy={save.isPending}>{t('health.profile.save')}</Button>
      </div>
    </form>
  );
}

function HealthHistory({ residentId }: { residentId: string }) {
  const { t } = useTranslation();
  const history = useHealthHistory(residentId);
  if (history.isPending) return <Loading />;
  if (history.isError) return <ErrorMessage error={history.error} />;
  if (!history.data.length) return <p className="text-sm text-muted">{t('health.profile.historyEmpty')}</p>;
  return (
    <ol className="flex flex-col gap-3">
      {history.data.map((v) => (
        <li key={v.version} className="rounded-lg border border-line p-3 text-sm">
          <p className="mb-2 text-xs text-muted">{t('health.profile.historyEntry', { when: formatWhen(v.editedAt), name: fullName(v.editedBy) })}</p>
          <ProfileView profile={{
            ...(v.previous as HealthFields), residentId, version: v.version, updatedAt: null, updatedBy: null, versionCount: 0,
          }} />
        </li>
      ))}
    </ol>
  );
}
