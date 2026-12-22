// Incidents et accidents : formulaire de déclaration, ligne du registre,
// section de la fiche d'un résident.
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { useDeclareIncident, useIncidents, useResidents, useUpdateIncident } from '../../api/hooks';
import type { Incident, IncidentInput, IncidentType, Severity } from '../../api/types';
import { isSupervisor, useUser } from '../../auth/session';
import { useAccess } from '../../lib/access';
import { cx } from '../../lib/cx';
import { INCIDENT_TYPES, SERIOUS, SEVERITIES, STATUS_TONE, useNow } from '../../lib/health';
import { formatWhen, fromLocalInput, fullName, toLocalInput } from '../../lib/format';
import { Badge, Button, Dialog, EmptyState, ErrorMessage, Loading, SelectField, TextArea, TextField } from '../ui';

export function SeverityBadge({ severity }: { severity: Severity }) {
  const tone = SERIOUS.includes(severity) ? 'danger' : ['A', 'B'].includes(severity) ? 'neutral' : 'priority';
  return <Badge tone={tone}>{severity}</Badge>;
}

export function IncidentItem({ incident: i, showResident = true }: { incident: Incident; showResident?: boolean }) {
  const { t } = useTranslation();
  const cancelled = i.status === 'cancelled';
  return (
    <li className="row">
      <Link to={`/incidents/${i.id}`}
        className={cx('block hover:underline hover:decoration-line hover:underline-offset-4', cancelled && 'opacity-70')}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-sm text-muted">{i.reference}</span>
          <span className={cx('font-semibold', cancelled && 'line-through')}>{t(`health.incidents.types.${i.type}`)}</span>
          <SeverityBadge severity={i.severity} />
          <Badge tone={i.kind === 'accident' ? 'danger' : 'neutral'}>{t(`health.incidents.kinds.${i.kind}`)}</Badge>
          <Badge tone={STATUS_TONE[i.status]}>{t(`health.incidents.statuses.${i.status}`)}</Badge>
        </div>
        <p className="mt-1 flex flex-wrap gap-x-3 text-sm text-muted">
          <time dateTime={i.occurredAt}>{formatWhen(i.occurredAt)}</time>
          {showResident && i.resident && <span className="font-medium text-ink">{fullName(i.resident)}{i.resident.room && ` · ${i.resident.room}`}</span>}
          {i.location && <span>{i.location}</span>}
        </p>
        <p className="mt-2 line-clamp-2 text-sm">{i.description}</p>
      </Link>
    </li>
  );
}

// Valeurs du formulaire (dates au format du champ datetime-local)
interface FormState {
  residentId: string;
  occurredAt: string;
  location: string;
  type: IncidentType;
  severity: Severity;
  description: string;
  immediateActions: string;
  consequences: string;
  witnesses: string;
  familyNotifiedAt: string;
  familyNotifiedWhom: string;
  physicianNotifiedAt: string;
}

const local = (iso: string | null) => (iso ? toLocalInput(new Date(iso)) : '');
const iso = (value: string) => (value ? fromLocalInput(value) : null);
const text = (value: string) => value.trim() || null;

// Déclarer (incident absent) ou compléter une déclaration
export function IncidentForm({ incident, defaultResidentId, medicationAdministrationId, defaultType, onDone }: {
  incident?: Incident; defaultResidentId?: string; medicationAdministrationId?: string; defaultType?: IncidentType;
  onDone: (incident?: Incident) => void;
}) {
  const { t } = useTranslation();
  const residents = useResidents('actif');
  const declare = useDeclareIncident();
  const update = useUpdateIncident(incident?.id ?? '');
  const mutation = incident ? update : declare;
  const [form, setForm] = useState<FormState>(() => ({
    residentId: incident ? incident.resident?.id ?? '' : defaultResidentId ?? '',
    occurredAt: incident ? local(incident.occurredAt) : toLocalInput(new Date()),
    location: incident?.location ?? '',
    type: incident?.type ?? defaultType ?? 'fall',
    severity: incident?.severity ?? 'C',
    description: incident?.description ?? '',
    immediateActions: incident?.immediateActions ?? '',
    consequences: incident?.consequences ?? '',
    witnesses: incident?.witnesses ?? '',
    familyNotifiedAt: local(incident?.familyNotifiedAt ?? null),
    familyNotifiedWhom: incident?.familyNotifiedWhom ?? '',
    physicianNotifiedAt: local(incident?.physicianNotifiedAt ?? null),
  }));
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));
  const now = toLocalInput(new Date(useNow()));

  async function submit(event: FormEvent) {
    event.preventDefault();
    const input: IncidentInput = {
      residentId: form.residentId || null, occurredAt: fromLocalInput(form.occurredAt), location: text(form.location),
      type: form.type, severity: form.severity, description: form.description.trim(),
      immediateActions: text(form.immediateActions), consequences: text(form.consequences), witnesses: text(form.witnesses),
      familyNotifiedAt: iso(form.familyNotifiedAt), familyNotifiedWhom: text(form.familyNotifiedWhom),
      physicianNotifiedAt: iso(form.physicianNotifiedAt),
      ...(medicationAdministrationId ? { medicationAdministrationId } : {}),
    };
    const saved = incident
      ? await update.mutateAsync({ ...input, version: incident.version })
      : await declare.mutateAsync(input);
    onDone(saved);
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <SelectField label={t('health.incidents.fields.resident')} value={form.residentId} onChange={(e) => set('residentId', e.target.value)}>
        <option value="">{t('health.incidents.fields.noResident')}</option>
        {residents.data?.map((r) => <option key={r.id} value={r.id}>{fullName(r)}{r.room ? ` · ${r.room}` : ''}</option>)}
        {/* Résident parti depuis la déclaration : garder le choix actuel */}
        {incident?.resident && !residents.data?.some((r) => r.id === incident.resident!.id) && (
          <option value={incident.resident.id}>{fullName(incident.resident)}</option>
        )}
      </SelectField>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={t('health.incidents.fields.occurredAt')} type="datetime-local" required max={now}
          value={form.occurredAt} onChange={(e) => set('occurredAt', e.target.value)} />
        <TextField label={t('health.incidents.fields.location')} maxLength={200} value={form.location} onChange={(e) => set('location', e.target.value)} />
        <SelectField label={t('health.incidents.fields.type')} value={form.type} onChange={(e) => set('type', e.target.value as IncidentType)}>
          {INCIDENT_TYPES.map((type) => <option key={type} value={type}>{t(`health.incidents.types.${type}`)}</option>)}
        </SelectField>
        <SelectField label={t('health.incidents.fields.severity')} hint={t('health.incidents.kindHint')} value={form.severity}
          onChange={(e) => set('severity', e.target.value as Severity)}>
          {SEVERITIES.map((s) => <option key={s} value={s}>{t(`health.incidents.severities.${s}`)}</option>)}
        </SelectField>
      </div>
      <TextArea label={t('health.incidents.fields.description')} hint={t('health.incidents.fields.descriptionHint')} required
        maxLength={5000} value={form.description} onChange={(e) => set('description', e.target.value)} />
      <TextArea label={t('health.incidents.fields.immediateActions')} rows={3} maxLength={3000}
        value={form.immediateActions} onChange={(e) => set('immediateActions', e.target.value)} />
      <TextArea label={t('health.incidents.fields.consequences')} rows={2} maxLength={3000}
        value={form.consequences} onChange={(e) => set('consequences', e.target.value)} />
      <TextField label={t('health.incidents.fields.witnesses')} maxLength={500} value={form.witnesses} onChange={(e) => set('witnesses', e.target.value)} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={t('health.incidents.fields.familyNotifiedAt')} type="datetime-local" max={now}
          value={form.familyNotifiedAt} onChange={(e) => set('familyNotifiedAt', e.target.value)} />
        <TextField label={t('health.incidents.fields.familyNotifiedWhom')} maxLength={200}
          value={form.familyNotifiedWhom} onChange={(e) => set('familyNotifiedWhom', e.target.value)} />
        <TextField label={t('health.incidents.fields.physicianNotifiedAt')} type="datetime-local" max={now}
          value={form.physicianNotifiedAt} onChange={(e) => set('physicianNotifiedAt', e.target.value)} />
      </div>
      <ErrorMessage error={mutation.error} />
      <div className="flex justify-end gap-2">
        <Button onClick={() => onDone()}>{t('common.cancel')}</Button>
        <Button type="submit" variant="primary" busy={mutation.isPending}>{incident ? t('common.save') : t('health.incidents.declare')}</Button>
      </div>
    </form>
  );
}

// Fiche d'un résident : ses déclarations (infirmière, responsable) et bouton « Déclarer »
export function ResidentIncidents({ resident }: { resident: { id: string; firstName: string; lastName: string } }) {
  const { t } = useTranslation();
  const user = useUser();
  const navigate = useNavigate();
  const { can, allowed } = useAccess();
  const supervisor = isSupervisor(user.role);
  const incidents = useIncidents({ residentId: resident.id }, supervisor && allowed('incidents'));
  const [open, setOpen] = useState(false);
  return (
    <section className="mt-8">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-bold">{t('health.incidents.recent')}</h2>
        <div className="flex gap-2">
          {supervisor && <Link to="/incidents" className="self-center text-sm text-primary hover:underline">{t('health.incidents.seeAll')}</Link>}
          {can('incidents', 'full') && <Button className="min-h-10" onClick={() => setOpen(true)}>{t('health.incidents.declare')}</Button>}
        </div>
      </div>
      {supervisor && (incidents.isPending ? <Loading /> : !incidents.data?.length
        ? <EmptyState>{t('health.incidents.noneForResident')}</EmptyState> : (
          <ul className="flex flex-col gap-2">
            {incidents.data.slice(0, 5).map((i) => <IncidentItem key={i.id} incident={i} showResident={false} />)}
          </ul>
        ))}
      <Dialog open={open} onClose={() => setOpen(false)} title={t('health.incidents.declareFor', { name: fullName(resident) })}>
        <IncidentForm defaultResidentId={resident.id} onDone={(saved) => {
          setOpen(false);
          if (saved) navigate(`/incidents/${saved.id}`);
        }} />
      </Dialog>
    </section>
  );
}
