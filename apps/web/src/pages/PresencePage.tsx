// Présences (responsable) : chaque employé qui pointe, maintenant — en
// service, en pause, terminé, en retard, absent, incomplet, prévu. Relu
// toutes les 30 s. Le statut est calculé par l'API (lib/presence.ts).
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usePresence } from '../api/hooks';
import type { PresenceRow, PresenceStatus } from '../api/types';
import { Avatar } from '../components/Avatar';
import { Badge, Chip, EmptyState, ErrorMessage, Loading, PageHeader, SelectField, TextField } from '../components/ui';
import { formatDate, formatTime, formatWhen, fullName } from '../lib/format';
import { formatDuration } from '../lib/schedule';

const STATUSES: PresenceStatus[] = ['incomplete', 'late', 'absent', 'on_break', 'working', 'done', 'upcoming', 'away', 'off'];

// Couleur de chaque statut : à traiter (rouge, orange), en cours (vert, bleu), calme (gris)
const TONE: Record<PresenceStatus, 'danger' | 'priority' | 'positive' | 'info' | 'neutral'> = {
  incomplete: 'danger', absent: 'danger', late: 'priority', on_break: 'info', working: 'positive',
  done: 'neutral', upcoming: 'neutral', away: 'info', off: 'neutral',
};

const normalize = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

export function PresencePage() {
  const { t } = useTranslation();
  const board = usePresence();
  const [status, setStatus] = useState<PresenceStatus | 'all'>('all');
  const [role, setRole] = useState<'all' | 'prepose' | 'infirmiere'>('all');
  const [query, setQuery] = useState('');

  const data = board.data;
  const rows = (data?.employees ?? []).filter((r) => (status === 'all' || r.status === status)
    && (role === 'all' || r.user.role === role)
    && (!query.trim() || normalize(fullName(r.user)).includes(normalize(query.trim()))));

  return (
    <>
      <PageHeader title={t('timeclock.presence.title')}
        subtitle={data ? t('timeclock.presence.updated', { date: formatDate(data.date), time: formatTime(data.generatedAt) }) : undefined} />
      {board.isPending ? <Loading /> : board.isError ? <ErrorMessage error={board.error} /> :
        data!.employees.length === 0 ? <EmptyState>{t('timeclock.presence.empty')}</EmptyState> : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap gap-2" role="group" aria-label={t('timeclock.presence.title')}>
              <Chip active={status === 'all'} onClick={() => setStatus('all')}>
                {t('timeclock.presence.all')} ({data!.employees.length})
              </Chip>
              {STATUSES.filter((s) => data!.counts[s] > 0).map((s) => (
                <Chip key={s} active={status === s} onClick={() => setStatus(status === s ? 'all' : s)}>
                  {t(`timeclock.presence.statuses.${s}`)} ({data!.counts[s]})
                </Chip>
              ))}
            </div>
            <div className="grid gap-3 sm:grid-cols-[1fr_14rem]">
              <TextField label={t('timeclock.presence.search')} type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
              <SelectField label={t('timeclock.presence.role')} value={role} onChange={(e) => setRole(e.target.value as typeof role)}>
                <option value="all">{t('timeclock.presence.allRoles')}</option>
                <option value="prepose">{t('common.roles.prepose')}</option>
                <option value="infirmiere">{t('common.roles.infirmiere')}</option>
              </SelectField>
            </div>
            {rows.length === 0 ? <EmptyState>{t('timeclock.presence.noMatch')}</EmptyState> : (
              <ul className="grid gap-2 md:grid-cols-2">
                {rows.map((row) => <PresenceCard key={row.user.id} row={row} />)}
              </ul>
            )}
          </div>
        )}
    </>
  );
}

function PresenceCard({ row }: { row: PresenceRow }) {
  const { t } = useTranslation();
  const shift = row.plannedShift;
  const times = shift ? `${formatTime(shift.start)} – ${formatTime(shift.end)}` : '';
  const worked = formatDuration(row.workedTodayMinutes);

  let detail: string;
  switch (row.status) {
    case 'working': detail = t('timeclock.presence.detail.working', { time: formatTime(row.since!), worked }); break;
    case 'on_break': detail = t('timeclock.presence.detail.on_break', { label: row.currentBreak?.label ?? '', time: formatTime(row.since!), worked }); break;
    case 'done': detail = t('timeclock.presence.detail.done', { time: row.since ? formatTime(row.since) : '?', worked }); break;
    case 'late': detail = t('timeclock.presence.detail.late', { shift: shift?.label ?? '', time: shift ? formatTime(shift.start) : '' }); break;
    case 'absent': detail = t('timeclock.presence.detail.absent', { shift: shift?.label ?? '', times }); break;
    case 'incomplete': detail = t('timeclock.presence.detail.incomplete', { when: row.since ? formatWhen(row.since) : '?' }); break;
    case 'away': detail = t('timeclock.presence.detail.away', {
      absence: shift?.absence ? t(`absences.types.${shift.absence}`) : '', shift: shift?.label ?? '', times,
    }); break;
    case 'upcoming': detail = t('timeclock.presence.detail.upcoming', { shift: shift?.label ?? '', time: shift ? formatTime(shift.start) : '' }); break;
    default: detail = t('timeclock.presence.detail.off');
  }
  const showPlanned = row.status === 'working' || row.status === 'on_break' || row.status === 'done';

  return (
    <li className="flex gap-3 rounded-xl border border-line bg-surface p-3">
      <Avatar person={row.user} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-medium">{fullName(row.user)}</span>
          <span className="text-xs text-muted">{t(`common.roles.${row.user.role}`)}</span>
          <span className="ml-auto"><Badge tone={TONE[row.status]}>{t(`timeclock.presence.statuses.${row.status}`)}</Badge></span>
        </div>
        <p className="mt-1 text-sm">{detail}</p>
        {showPlanned && (
          <p className="text-xs text-muted">
            {shift ? t('timeclock.presence.planned', { shift: shift.label, times }) : t('timeclock.presence.unplanned')}
          </p>
        )}
        {(row.lateMinutes !== null || row.currentBreak?.overMax || row.outsideZone) && (
          <div className="mt-2 flex flex-wrap gap-1">
            {row.lateMinutes !== null && <Badge tone="priority">{t('timeclock.presence.lateBy', { minutes: row.lateMinutes })}</Badge>}
            {row.currentBreak?.overMax && <Badge tone="priority">{t('timeclock.presence.breakOverMax')}</Badge>}
            {row.outsideZone && <Badge tone="priority">{t('timeclock.presence.outsideZone')}</Badge>}
          </div>
        )}
      </div>
    </li>
  );
}
