// Formations › une formation › Assigner et suivre (responsable) :
// assignations (par rôle ou par personne, échéance), état de chaque
// personne, formation suivie ailleurs, annulation d'une réussite.
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { useStaff } from '../../api/hooks';
import {
  downloadCertificate, useAssign, useRecordCompletion, useRevokeCompletion, useTraining, useTrainingAssignments,
  useTrainingPeople, useUnassign,
} from '../../api/trainings';
import type { TrainingAssignment, TrainingPerson, TrainingState } from '../../api/types';
import { DueLine, Progress, StatusBadge, TrainingMeta } from '../../components/trainings/common';
import { Badge, Button, Card, Checkbox, Dialog, EmptyState, ErrorMessage, Loading, SelectField, TextArea, TextField } from '../../components/ui';
import { formatWhen, fullName, toDateParam } from '../../lib/format';

const ROLES = ['prepose', 'infirmiere', 'responsable'] as const;

export function TrainingTeamPage() {
  const { t } = useTranslation();
  const { id = '' } = useParams();
  const training = useTraining(id);
  const assignments = useTrainingAssignments(id);
  const people = useTrainingPeople(id);
  const unassign = useUnassign();
  const [assigning, setAssigning] = useState(false);
  const [recording, setRecording] = useState<TrainingPerson | 'pick' | null>(null);
  const [revoking, setRevoking] = useState<{ person: TrainingPerson; state: TrainingState } | null>(null);
  const [removing, setRemoving] = useState<TrainingAssignment | null>(null);
  const [error, setError] = useState<unknown>(null);

  if (training.isPending) return <Loading />;
  if (!training.data) return <ErrorMessage error={training.error} />;
  const tr = training.data;

  return (
    <div>
      <Link to="/formations/catalogue" className="mb-3 inline-block text-sm text-primary hover:underline">{t('trainings.editor.back')}</Link>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1.5">
          <p className="text-sm text-muted">{t('trainings.team.title')}</p>
          <h1 className="text-2xl font-bold tracking-tight">{tr.title}</h1>
          <TrainingMeta training={tr} />
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to={`/formations/${id}`} className="inline-flex min-h-10 items-center rounded-full border border-muted/45 bg-surface px-4 text-sm font-semibold hover:border-primary hover:bg-info-soft">
            {t('trainings.editor.preview')}
          </Link>
          {tr.canManage && (
            <Link to={`/formations/${id}/modifier`} className="inline-flex min-h-10 items-center rounded-full border border-muted/45 bg-surface px-4 text-sm font-semibold hover:border-primary hover:bg-info-soft">
              {t('trainings.view.manage')}
            </Link>
          )}
        </div>
      </div>

      <section className="mb-8" aria-labelledby="assignments">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 id="assignments" className="text-xl font-bold">{t('trainings.team.assignments')}</h2>
          {tr.status === 'published' && <Button variant="primary" onClick={() => setAssigning(true)}>{t('trainings.team.assign')}</Button>}
        </div>
        <ErrorMessage error={assignments.error} />
        {assignments.data?.length === 0 && <EmptyState>{t('trainings.team.noAssignments')}</EmptyState>}
        <ul className="flex flex-col gap-2">
          {assignments.data?.map((a) => (
            <li key={a.id}>
              <Card className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {a.role ? t(`trainings.team.role.${a.role}`) : a.user ? fullName(a.user) : ''}
                    {a.role && <span className="ml-2 text-xs font-normal text-muted">({t('trainings.team.roleHint')})</span>}
                  </p>
                  <p className="text-xs text-muted">
                    {a.dueDays !== null ? t('trainings.team.dueDays', { count: a.dueDays }) : t('trainings.team.dueNone')}
                    {' · '}{t('trainings.team.by', { name: fullName(a.createdBy), when: formatWhen(a.createdAt) })}
                  </p>
                </div>
                <Button onClick={() => setRemoving(a)}>{t('trainings.team.unassign')}</Button>
              </Card>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="people">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 id="people" className="text-xl font-bold">{t('trainings.team.people')}</h2>
          {tr.status === 'published' && <Button onClick={() => setRecording('pick')}>{t('trainings.team.record')}</Button>}
        </div>
        <ErrorMessage error={people.error ?? error} />
        {people.isPending && <Loading />}
        {people.data?.length === 0 && <EmptyState>{t('trainings.team.noPeople')}</EmptyState>}
        <ul className="flex flex-col gap-2">
          {people.data?.map(({ person, state, attempts }) => (
            <li key={person.id}>
              <Card className="flex flex-col gap-2 px-4 py-3 md:flex-row md:items-center">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{fullName(person)}</span>
                    <span className="text-xs text-muted">{t(`common.roles.${person.role}`)}</span>
                    <StatusBadge status={state.status} />
                    {state.completion?.source === 'external' && <Badge>{t('trainings.team.external')}</Badge>}
                    {state.completion?.score !== null && state.completion?.score !== undefined && (
                      <span className="text-xs text-muted">{t('trainings.team.score', { score: state.completion.score })}</span>
                    )}
                    {attempts > 0 && <span className="text-xs text-muted">{t('trainings.team.attempts', { count: attempts })}</span>}
                  </div>
                  <DueLine state={state} />
                  <Progress state={state} />
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  {state.completion && (
                    <>
                      <Button className="min-h-10 text-xs" onClick={() => { setError(null); downloadCertificate(state.completion!.id, tr.title).catch(setError); }}>
                        {t('trainings.team.certificate')}
                      </Button>
                      <Button className="min-h-10 text-xs" onClick={() => setRevoking({ person, state })}>{t('trainings.team.revoke')}</Button>
                    </>
                  )}
                  {tr.validityMonths && state.status !== 'done' && (
                    <Button className="min-h-10 text-xs" onClick={() => setRecording(person)}>{t('trainings.record.submit')}</Button>
                  )}
                </div>
              </Card>
            </li>
          ))}
        </ul>
      </section>

      {assigning && <AssignDialog trainingId={id} onClose={() => setAssigning(false)} />}
      {recording && <RecordDialog trainingId={id} person={recording === 'pick' ? null : recording} onClose={() => setRecording(null)} />}
      {revoking && <RevokeDialog completionId={revoking.state.completion!.id} person={revoking.person} onClose={() => setRevoking(null)} />}
      <Dialog open={removing !== null} onClose={() => setRemoving(null)} title={t('trainings.team.unassign')}>
        <p className="mb-4 text-sm">{t('trainings.team.unassignConfirm')}</p>
        <ErrorMessage error={unassign.error} />
        <div className="flex justify-end gap-2">
          <Button onClick={() => setRemoving(null)}>{t('common.cancel')}</Button>
          <Button variant="primary" busy={unassign.isPending}
            onClick={() => removing && unassign.mutate(removing.id, { onSuccess: () => setRemoving(null) })}>
            {t('trainings.team.unassign')}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}

function AssignDialog({ trainingId, onClose }: { trainingId: string; onClose: () => void }) {
  const { t } = useTranslation();
  const staff = useStaff();
  const assign = useAssign(trainingId);
  const [roles, setRoles] = useState<string[]>([]);
  const [userIds, setUserIds] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [due, setDue] = useState('30');
  const visible = useMemo(() => (staff.data ?? [])
    .filter((p) => p.role !== 'admin' && !roles.includes(p.role))
    .filter((p) => fullName(p).toLowerCase().includes(search.trim().toLowerCase())), [staff.data, roles, search]);
  const toggle = (list: string[], value: string) => (list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);

  return (
    <Dialog open onClose={onClose} title={t('trainings.assign.title')}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          assign.mutate({
            roles, userIds: userIds.filter((u) => !roles.includes(staff.data?.find((p) => p.id === u)?.role ?? '')),
            dueDays: due === '' ? null : Number(due),
          }, { onSuccess: onClose });
        }}
      >
        <fieldset>
          <legend className="mb-2 text-sm font-medium">{t('trainings.assign.roles')}</legend>
          <div className="flex flex-col gap-1">
            {ROLES.map((r) => (
              <Checkbox key={r} label={<>{t(`trainings.team.role.${r}`)} <span className="text-xs text-muted">({t('trainings.team.roleHint')})</span></>}
                checked={roles.includes(r)} onChange={() => setRoles((l) => toggle(l, r))} />
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-2 text-sm font-medium">{t('trainings.assign.people')}</legend>
          <TextField label={t('trainings.assign.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
          <div className="mt-2 max-h-56 overflow-y-auto rounded-lg border border-line p-2">
            {visible.map((p) => (
              <Checkbox key={p.id} label={<>{fullName(p)} <span className="text-xs text-muted">{t(`common.roles.${p.role}`)}</span></>}
                checked={userIds.includes(p.id)} onChange={() => setUserIds((l) => toggle(l, p.id))} />
            ))}
          </div>
          {userIds.length > 0 && <p className="mt-1 text-xs text-muted">{t('trainings.assign.selected', { count: userIds.length })}</p>}
        </fieldset>
        <SelectField label={t('trainings.assign.due')} hint={t('trainings.assign.dueHint')} value={due} onChange={(e) => setDue(e.target.value)}>
          <option value="">{t('trainings.assign.dueOptions.none')}</option>
          {(['7', '14', '30', '60', '90'] as const).map((d) => <option key={d} value={d}>{t(`trainings.assign.dueOptions.d${d}`)}</option>)}
        </SelectField>
        <ErrorMessage error={assign.error} />
        <div className="flex justify-end gap-2">
          <Button type="button" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" busy={assign.isPending} disabled={!roles.length && !userIds.length}>{t('trainings.assign.submit')}</Button>
        </div>
      </form>
    </Dialog>
  );
}

function RecordDialog({ trainingId, person, onClose }: { trainingId: string; person: TrainingPerson | null; onClose: () => void }) {
  const { t } = useTranslation();
  const staff = useStaff();
  const record = useRecordCompletion(trainingId);
  const [userId, setUserId] = useState(person?.id ?? '');
  const [today] = useState(() => toDateParam(new Date()));
  const [date, setDate] = useState(today);
  const [note, setNote] = useState('');
  return (
    <Dialog open onClose={onClose} title={t('trainings.record.title')}>
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); record.mutate({ userId, completedAt: date, note }, { onSuccess: onClose }); }}>
        <p className="text-sm text-muted">{t('trainings.record.hint')}</p>
        {person ? <p className="font-medium">{fullName(person)}</p> : (
          <SelectField label={t('trainings.record.person')} required value={userId} onChange={(e) => setUserId(e.target.value)}>
            <option value="" />
            {(staff.data ?? []).filter((p) => p.role !== 'admin').map((p) => <option key={p.id} value={p.id}>{fullName(p)}</option>)}
          </SelectField>
        )}
        <TextField label={t('trainings.record.date')} type="date" required max={today} value={date} onChange={(e) => setDate(e.target.value)} />
        <TextField label={t('trainings.record.note')} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        <ErrorMessage error={record.error} />
        <div className="flex justify-end gap-2">
          <Button type="button" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" busy={record.isPending} disabled={!userId || !date}>{t('trainings.record.submit')}</Button>
        </div>
      </form>
    </Dialog>
  );
}

function RevokeDialog({ completionId, person, onClose }: { completionId: string; person: TrainingPerson; onClose: () => void }) {
  const { t } = useTranslation();
  const revoke = useRevokeCompletion();
  const [reason, setReason] = useState('');
  return (
    <Dialog open onClose={onClose} title={`${t('trainings.team.revokeTitle')}, ${fullName(person)}`}>
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); revoke.mutate({ id: completionId, reason }, { onSuccess: onClose }); }}>
        <p className="text-sm text-muted">{t('trainings.team.revokeHint')}</p>
        <TextArea label={t('trainings.team.reason')} required maxLength={500} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
        <ErrorMessage error={revoke.error} />
        <div className="flex justify-end gap-2">
          <Button type="button" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" busy={revoke.isPending} disabled={!reason.trim()}>{t('trainings.team.revoke')}</Button>
        </div>
      </form>
    </Dialog>
  );
}
