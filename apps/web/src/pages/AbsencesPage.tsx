// Horaires › Absences (responsable) : demandes à traiter (signaux, quarts
// touchés, solde), quarts à combler (offrir, choisir, placer), absences à
// venir, historique par année et soldes de vacances de l'équipe.
// Section dans l'adresse : ?section=todo|uncovered|upcoming|history|balances
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import {
  useAbsence, useAbsencePreview, useAbsences, useUncoveredShifts, useVacationAction, useVacationAdjustments, useVacationBalance, useVacationBalances,
} from '../api/hooks';
import type { Absence, VacationBalance } from '../api/types';
import { AbsenceForm } from '../components/absences/AbsenceForm';
import { AbsenceItem } from '../components/absences/AbsenceItem';
import { DecisionDialog, type DecisionKind } from '../components/absences/Decision';
import { UncoveredItem } from '../components/absences/Replacements';
import { ScheduleTabs } from '../components/absences/ScheduleTabs';
import { Badge, Button, Card, Chip, Dialog, EmptyState, ErrorMessage, Loading, PageHeader, SelectField, TextField } from '../components/ui';
import { absencePeriod, dayParam, formatDays } from '../lib/absences';
import { useAccess } from '../lib/access';
import { formatDate, formatWhen, fullName } from '../lib/format';
import { formatShiftTimes } from '../lib/schedule';

const SECTIONS = ['todo', 'uncovered', 'upcoming', 'history', 'balances'] as const;
type Section = (typeof SECTIONS)[number];

export function AbsencesPage() {
  const { t } = useTranslation();
  const { can } = useAccess();
  const full = can('absences', 'full');
  const [params, setParams] = useSearchParams();
  const section = (SECTIONS as readonly string[]).includes(params.get('section') ?? '') ? params.get('section') as Section : 'todo';
  const [recording, setRecording] = useState(false);
  const todo = useAbsences({ status: 'open' });
  const uncovered = useUncoveredShifts();

  const counts: Partial<Record<Section, number>> = { todo: todo.data?.length, uncovered: uncovered.data?.length };
  const go = (s: Section) => {
    const next = new URLSearchParams(params);
    if (s === 'todo') next.delete('section'); else next.set('section', s);
    setParams(next, { replace: true });
  };

  return (
    <>
      <PageHeader
        title={t('schedule.title')}
        actions={full && <Button variant="primary" onClick={() => setRecording(true)}>{t('absences.manage.record')}</Button>}
      />
      <ScheduleTabs />
      <p className="mb-4 text-sm text-muted">{t('absences.manage.subtitle')}</p>
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label={t('absences.manage.title')}>
        {SECTIONS.map((s) => (
          <Chip key={s} active={section === s} onClick={() => go(s)}>
            {t(`absences.manage.sections.${s}`)}{counts[s] ? ` (${counts[s]})` : ''}
          </Chip>
        ))}
      </div>

      {section === 'todo' && <AbsenceList query={todo} empty={t('absences.manage.noTodo')} full={full} />}
      {section === 'uncovered' && (
        uncovered.isPending ? <Loading /> : uncovered.isError ? <ErrorMessage error={uncovered.error} />
          : uncovered.data.length === 0 ? <EmptyState>{t('absences.manage.noUncovered')}</EmptyState>
            : <ul className="flex flex-col gap-3">{uncovered.data.map((s) => <li key={s.shiftId}><UncoveredItem shift={s} manage={full} /></li>)}</ul>
      )}
      {section === 'upcoming' && <Upcoming full={full} />}
      {section === 'history' && <History full={full} />}
      {section === 'balances' && <Balances full={full} />}

      <Dialog open={recording} onClose={() => setRecording(false)} title={t('absences.form.recordTitle')}>
        {recording && <AbsenceForm mode="record" onDone={() => setRecording(false)} />}
      </Dialog>
    </>
  );
}

function Upcoming({ full }: { full: boolean }) {
  const { t } = useTranslation();
  const query = useAbsences({ status: 'approved', from: dayParam(0) });
  return <AbsenceList query={query} empty={t('absences.manage.noUpcoming')} full={full} />;
}

function History({ full }: { full: boolean }) {
  const { t } = useTranslation();
  const [thisYear] = useState(() => new Date().getFullYear());
  const [year, setYear] = useState(thisYear);
  const query = useAbsences({ from: `${year}-01-01`, to: `${year}-12-31` });
  return (
    <>
      <div className="mb-4 w-32">
        <SelectField label={t('absences.manage.year')} value={year} onChange={(e) => setYear(Number(e.target.value))}>
          {Array.from({ length: 8 }, (_, i) => thisYear + 1 - i).map((y) => <option key={y} value={y}>{y}</option>)}
        </SelectField>
      </div>
      <AbsenceList query={query} empty={t('absences.mine.none')} full={full} history />
    </>
  );
}

function AbsenceList({ query, empty, full, history }: {
  query: ReturnType<typeof useAbsences>; empty: string; full: boolean; history?: boolean;
}) {
  const { t } = useTranslation();
  const [decision, setDecision] = useState<{ absence: Absence; kind: DecisionKind } | null>(null);
  const today = dayParam(0);
  if (query.isPending) return <Loading />;
  if (query.isError) return <ErrorMessage error={query.error} />;
  if (query.data.length === 0) return <EmptyState>{empty}</EmptyState>;

  const actions = (a: Absence) => {
    if (!full || a.endDate < today) return null;
    const open = (kind: DecisionKind) => () => setDecision({ absence: a, kind });
    if (a.status === 'pending') return <>
      <Button variant="primary" onClick={open('approve')}>{t('absences.manage.approve')}</Button>
      <Button onClick={open('refuse')}>{t('absences.manage.refuse')}</Button>
    </>;
    if (a.status === 'approved' && a.cancelRequestedAt) return <>
      <Button variant="primary" onClick={open('cancel')}>{t('absences.manage.cancelAbsence')}</Button>
      <Button onClick={open('keep')}>{t('absences.manage.keep')}</Button>
    </>;
    if (a.status === 'approved' && !history) return <Button variant="ghost" onClick={open('cancel')}>{t('absences.manage.cancelAbsence')}</Button>;
    return null;
  };

  return (
    <>
      <ul className="flex flex-col gap-3">
        {query.data.map((a) => (
          <li key={a.id}>
            <AbsenceItem absence={a} showUser showFlags actions={actions(a)}>
              {a.cancelRequestedAt && a.status === 'approved' && <p className="text-sm font-medium text-priority">{t('absences.manage.cancelRequestedBy')}</p>}
              <Details absence={a} />
            </AbsenceItem>
          </li>
        ))}
      </ul>
      <DecisionDialog absence={decision?.absence ?? null} kind={decision?.kind ?? null} onClose={() => setDecision(null)} />
    </>
  );
}

// Détails : en attente, l'aperçu (quarts qui seraient touchés, qui d'autre
// est absent) ; approuvée, les quarts touchés et leur remplaçant. Pour des
// vacances, le solde de l'employé.
function Details({ absence: a }: { absence: Absence }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const pending = a.status === 'pending';
  const detail = useAbsence(open && !pending ? a.id : null);
  const preview = useAbsencePreview(open && pending && a.type
    ? { type: a.type, startDate: a.startDate, endDate: a.endDate, shiftId: a.shiftId ?? undefined, userId: a.user.id }
    : null);
  const balance = useVacationBalance(a.user.id, a.startDate, open && a.type === 'vacation');
  const query = pending ? preview : detail;
  const others = preview.data?.othersAbsent.filter((o) => o.user.id !== a.user.id) ?? [];
  return (
    <div>
      <button type="button" className="text-sm font-medium text-primary underline-offset-2 hover:underline" aria-expanded={open}
        onClick={() => setOpen(!open)}>
        {open ? t('absences.manage.hideDetails') : t('absences.manage.details')}
      </button>
      {open && (query.isPending ? <Loading /> : query.isError ? <ErrorMessage error={query.error} /> : (
        <div className="mt-2 flex flex-col gap-2 text-sm">
          {pending ? (
            preview.data!.shifts.length === 0 ? <p className="text-muted">{t('absences.noShiftAffected')}</p> : (
              <ul className="flex flex-col gap-1">
                {preview.data!.shifts.map((s) => (
                  <li key={s.shiftId} className="first-letter:uppercase">{formatDate(s.workDate)} — {s.shiftType}, {formatShiftTimes(s.startTime, s.endTime)}</li>
                ))}
              </ul>
            )
          ) : detail.data!.shifts.length === 0 ? <p className="text-muted">{t('absences.noShiftAffected')}</p> : (
            <ul className="flex flex-col gap-1">
              {detail.data!.shifts.map((s) => (
                <li key={s.shiftId} className="flex flex-wrap items-center gap-2">
                  <span className="first-letter:uppercase">{formatDate(s.workDate)} — {s.shiftType}, {formatShiftTimes(s.startTime, s.endTime)}</span>
                  {s.status === 'uncovered' && <Badge tone="danger">{t('absences.schedule.toFill')}</Badge>}
                  {s.status === 'offered' && <Badge tone="priority">{t('absences.schedule.offered')}</Badge>}
                  {s.replacement && (
                    <Badge tone={s.replacement.autoConfirmed ? 'priority' : 'positive'}>
                      {t('absences.schedule.replacedBy', { name: fullName(s.replacement.user) })}
                      {s.replacement.autoConfirmed && ` · ${t('absences.schedule.autoConfirmed')}`}
                    </Badge>
                  )}
                </li>
              ))}
            </ul>
          )}
          {others.length > 0 && (
            <div>
              <p className="font-semibold">{t('absences.form.othersAbsent')}</p>
              <ul className="list-inside list-disc">
                {others.map((o) => (
                  <li key={`${o.user.id}-${o.startDate}`}>
                    {fullName(o.user)} ({t(`common.roles.${o.user.role}`)}) — {absencePeriod({ ...o, shiftId: null })}
                    {o.status === 'pending' && ` · ${t('absences.statuses.pending')}`}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {balance.data && balance.data.remaining !== null && (
            <p className="text-muted">
              {t('absences.balance.detail', {
                entitlement: formatDays(balance.data.entitlement ?? 0), adjustments: formatDays(balance.data.adjustments),
                taken: formatDays(balance.data.taken), pending: formatDays(balance.data.pending),
              })} · {t('absences.balances.remaining')} {formatDays(balance.data.remaining)}
            </p>
          )}
        </div>
      ))}
    </div>
  );
}

function Balances({ full }: { full: boolean }) {
  const { t } = useTranslation();
  const [date, setDate] = useState(dayParam(0));
  const balances = useVacationBalances(date);
  const [editing, setEditing] = useState<VacationBalance | null>(null);
  const first = balances.data?.[0];
  return (
    <>
      <div className="mb-4 flex flex-wrap items-end gap-4">
        <div className="w-72">
          <TextField label={t('absences.balances.year')} type="date" required value={date} onChange={(e) => setDate(e.target.value || dayParam(0))} />
        </div>
        {first && <p className="pb-3 text-sm text-muted">{t('absences.balance.year', { from: formatDate(first.yearStart), to: formatDate(first.yearEnd) })}</p>}
      </div>
      {balances.isPending ? <Loading /> : balances.isError ? <ErrorMessage error={balances.error} /> : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[36rem] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-muted">
                <th scope="col" className="px-3 py-2 font-semibold">{t('absences.balances.employee')}</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">{t('absences.balances.entitlement')}</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">{t('absences.balances.adjustments')}</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">{t('absences.balances.taken')}</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">{t('absences.balances.pending')}</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">{t('absences.balances.remaining')}</th>
                {full && <th scope="col" className="px-3 py-2"><span className="sr-only">{t('absences.balances.edit')}</span></th>}
              </tr>
            </thead>
            <tbody>
              {balances.data.map((b) => (
                <tr key={b.user.id} className="border-b border-line last:border-0">
                  <th scope="row" className="px-3 py-2 text-left font-medium">
                    {fullName(b.user)} <span className="text-xs font-normal text-muted">{t(`common.roles.${b.user.role}`)}</span>
                  </th>
                  <td className="px-3 py-2 text-right tabular-nums">{b.entitlement === null ? <span className="text-muted">{t('absences.balances.notSet')}</span> : formatDays(b.entitlement)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatDays(b.adjustments)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatDays(b.taken)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatDays(b.pending)}</td>
                  <td className={`px-3 py-2 text-right font-semibold tabular-nums ${b.remaining !== null && b.remaining < 0 ? 'text-danger' : ''}`}>
                    {b.remaining === null ? '—' : formatDays(b.remaining)}
                  </td>
                  {full && <td className="px-3 py-2 text-right"><Button variant="ghost" onClick={() => setEditing(b)}>{t('absences.balances.edit')}</Button></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      <Dialog open={editing !== null} onClose={() => setEditing(null)} title={editing ? t('absences.balances.editTitle', { name: fullName(editing.user) }) : ''}>
        {editing && <BalanceForm balance={balances.data?.find((b) => b.user.id === editing.user.id) ?? editing} />}
      </Dialog>
    </>
  );
}

function BalanceForm({ balance: b }: { balance: VacationBalance }) {
  const { t } = useTranslation();
  const action = useVacationAction();
  const adjustments = useVacationAdjustments(b.user.id, b.yearStart);
  const [entitlement, setEntitlement] = useState(b.entitlement?.toString() ?? '');
  const [days, setDays] = useState('');
  const [reason, setReason] = useState('');

  async function saveEntitlement(event: FormEvent) {
    event.preventDefault();
    await action.mutateAsync({ entitlement: { userId: b.user.id, yearStart: b.yearStart, days: Number(entitlement) } });
  }
  async function addAdjustment(event: FormEvent) {
    event.preventDefault();
    await action.mutateAsync({ adjustment: { userId: b.user.id, yearStart: b.yearStart, days: Number(days), reason: reason.trim() } });
    setDays(''); setReason('');
  }

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-muted">{t('absences.balance.year', { from: formatDate(b.yearStart), to: formatDate(b.yearEnd) })}</p>
      <form onSubmit={saveEntitlement} className="flex flex-wrap items-end gap-3">
        <div className="w-48">
          <TextField label={t('absences.balances.entitlementLabel')} type="number" min={0} max={366} step={0.5} required
            value={entitlement} onChange={(e) => setEntitlement(e.target.value)} />
        </div>
        <Button type="submit" variant="primary" busy={action.isPending}>{t('absences.balances.saveEntitlement')}</Button>
      </form>
      <form onSubmit={addAdjustment} className="flex flex-col gap-3">
        <h3 className="font-semibold">{t('absences.balances.adjustTitle')}</h3>
        <div className="grid gap-3 sm:grid-cols-[8rem_1fr]">
          <TextField label={t('absences.balances.adjustDays')} type="number" min={-366} max={366} step={0.5} required
            value={days} onChange={(e) => setDays(e.target.value)} />
          <TextField label={t('absences.balances.adjustReason')} required maxLength={500} placeholder={t('absences.balances.adjustReasonPlaceholder')}
            value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        <div><Button type="submit" busy={action.isPending} disabled={Number(days) === 0}>{t('absences.balances.addAdjustment')}</Button></div>
      </form>
      <ErrorMessage error={action.error} />
      {(adjustments.data?.length ?? 0) > 0 && (
        <div>
          <h3 className="mb-1 font-semibold">{t('absences.balances.history')}</h3>
          <ul className="flex flex-col gap-1 text-sm">
            {adjustments.data!.map((j) => (
              <li key={j.id}>{t('absences.balances.historyEntry', {
                days: `${j.days > 0 ? '+' : ''}${formatDays(j.days)}`, reason: j.reason, name: fullName(j.createdBy), when: formatWhen(j.createdAt),
              })}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
