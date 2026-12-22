// Pointage de l'employé (préposé, infirmière) : commencer et terminer son
// quart et ses pauses, voir ses heures du jour, de la semaine, et ses 14
// derniers jours. Pensé pour le téléphone : gros boutons, un geste par action.
//
// L'heure enregistrée est celle du serveur. Zone géographique activée : la
// position est demandée au moment du pointage, envoyée une fois pour calculer
// la distance, jamais gardée (ni ici, ni par l'API).
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { MyPinCard } from '../components/MyPin';
import { usePunch, useTimeclockHistory, useTimeclockMe } from '../api/hooks';
import type { PunchInput, PunchKind, PunchResult, TimeclockMe, WorkSession } from '../api/types';
import { Badge, Button, Card, Dialog, EmptyState, ErrorMessage, Loading, PageHeader } from '../components/ui';
import { formatDate, formatTime } from '../lib/format';
import { formatDuration } from '../lib/schedule';

// Date AAAA-MM-JJ décalée de n jours
function shiftDate(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Heure courante, rafraîchie régulièrement (durées en direct)
function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

// Position au moment du pointage (si la zone est vérifiée)
function locate(): Promise<Pick<PunchInput, 'location' | 'locationError'>> {
  if (!('geolocation' in navigator)) return Promise.resolve({ locationError: 'unavailable' });
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ location: { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy } }),
      (e) => resolve({ locationError: e.code === e.PERMISSION_DENIED ? 'denied' : 'unavailable' }),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 },
    );
  });
}

const minutesSince = (iso: string, now: number) => Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));

export function TimeClockPage() {
  const { t } = useTranslation();
  const me = useTimeclockMe();

  return (
    <>
      <PageHeader title={t('timeclock.title')} subtitle={me.data ? formatDate(me.data.today.date) : undefined} />
      {me.isPending ? <Loading /> : me.isError ? <ErrorMessage error={me.error} /> : (
        <div className="flex flex-col gap-6">
          <StatusCard me={me.data} fetchedAt={me.dataUpdatedAt} />
          {me.data.modes.kiosk && <MyPinCard hasPin={me.data.hasPin} />}
          <History today={me.data.today.date} />
        </div>
      )}
    </>
  );
}

function StatusCard({ me, fetchedAt }: { me: TimeclockMe; fetchedAt: number }) {
  const { t } = useTranslation();
  const now = useNow();
  const punch = usePunch();
  const [locating, setLocating] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [done, setDone] = useState<{ kind: PunchKind; result: PunchResult } | null>(null);

  async function send(kind: PunchKind, breakTypeId?: string) {
    setDone(null);
    let where: Pick<PunchInput, 'location' | 'locationError'> = {};
    if (me.geofence.enabled) {
      setLocating(true);
      where = await locate();
      setLocating(false);
    }
    const result = await punch.mutateAsync({ kind, ...(breakTypeId ? { breakTypeId } : {}), ...where });
    setDone({ kind, result });
    setConfirmEnd(false);
  }

  // Heures du jour en direct : le temps écoulé depuis la lecture compte si
  // l'employé travaille (ou est en pause payée)
  const counting = me.status === 'working' || (me.status === 'on_break' && me.currentBreak?.paid);
  const elapsed = counting ? Math.max(0, Math.floor((now - fetchedAt) / 60_000)) : 0;
  const busy = locating || punch.isPending;
  const breakMinutes = me.currentBreak ? minutesSince(me.currentBreak.start, now) : 0;
  const overMax = me.currentBreak?.maxMinutes != null && breakMinutes > me.currentBreak.maxMinutes;

  return (
    <>
      <Card className="flex flex-col gap-4 p-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Badge tone={me.status === 'working' ? 'positive' : me.status === 'on_break' ? 'info' : 'neutral'}>
            {t(`timeclock.status.${me.status}`)}
          </Badge>
          <span className="text-sm text-muted">
            {me.currentBreak
              ? t('timeclock.breakSince', { label: me.currentBreak.label, time: formatTime(me.currentBreak.start) })
              : me.sessionStart ? t('timeclock.since', { time: formatTime(me.sessionStart) }) : null}
          </span>
        </div>

        {me.currentBreak && (
          <p className={overMax ? 'text-sm font-medium text-danger' : 'text-sm text-muted'}>
            <span className="text-2xl font-bold tabular-nums text-ink">{formatDuration(breakMinutes)}</span>{' · '}
            {overMax
              ? t('timeclock.breakOver', { duration: formatDuration(me.currentBreak.maxMinutes!) })
              : t('timeclock.breakExpected', { duration: formatDuration(me.currentBreak.expectedMinutes) })}
          </p>
        )}

        <p className="text-sm">
          {me.plannedShift
            ? t('timeclock.planned', { label: me.plannedShift.label, times: `${formatTime(me.plannedShift.start)} – ${formatTime(me.plannedShift.end)}` })
            : <span className="text-muted">{t('timeclock.noPlanned')}</span>}
        </p>

        {!me.canPunch ? <p className="rounded-lg bg-sunken px-3 py-2 text-sm text-muted">{t(me.modes.account ? 'timeclock.readOnly' : 'timeclock.kioskOnly')}</p> : (
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            {me.status === 'off' && (
              <BigButton variant="primary" busy={busy} onClick={() => void send('shift_start')}>{t('timeclock.actions.start')}</BigButton>
            )}
            {me.status === 'working' && me.breakTypes.map((b) => (
              <BigButton key={b.id} busy={busy} onClick={() => void send('break_start', b.id)}>
                <span className="flex flex-col leading-tight">
                  <span>{t('timeclock.actions.startBreak', { label: b.label })}</span>
                  <span className="text-xs font-normal text-muted">
                    {t(b.paid ? 'timeclock.actions.breakDetail_paid' : 'timeclock.actions.breakDetail_unpaid', { duration: formatDuration(b.expectedMinutes) })}
                  </span>
                </span>
              </BigButton>
            ))}
            {me.status === 'on_break' && (
              <BigButton variant="primary" busy={busy} onClick={() => void send('break_end')}>{t('timeclock.actions.endBreak')}</BigButton>
            )}
            {me.status !== 'off' && (
              <BigButton busy={busy} onClick={() => setConfirmEnd(true)}>{t('timeclock.actions.end')}</BigButton>
            )}
          </div>
        )}

        {locating && <p role="status" className="text-sm text-muted">{t('timeclock.geo.locating')}</p>}
        <ErrorMessage error={punch.error} />
        {done && <PunchFeedback kind={done.kind} result={done.result} />}
        {me.geofence.enabled && me.canPunch && (
          <p className="text-xs text-muted">{t('timeclock.geo.notice', { radius: me.geofence.radiusM })}</p>
        )}
      </Card>

      <div className="grid gap-3 sm:grid-cols-3">
        <Tile label={t('timeclock.tiles.today')} value={formatDuration(me.today.workedMinutes + elapsed)} />
        <Tile label={t('timeclock.tiles.week')} value={formatDuration(me.week.workedMinutes + elapsed)}
          hint={me.week.overtimeMinutes > 0 ? t('timeclock.tiles.weekOvertime', { duration: formatDuration(me.week.overtimeMinutes) }) : undefined} />
        <Tile label={t('timeclock.tiles.breaks')} value={formatDuration(me.today.paidBreakMinutes + me.today.unpaidBreakMinutes)}
          hint={t('timeclock.tiles.breaksDetail', { paid: formatDuration(me.today.paidBreakMinutes), unpaid: formatDuration(me.today.unpaidBreakMinutes) })} />
      </div>

      <Dialog open={confirmEnd} onClose={() => setConfirmEnd(false)} title={t('timeclock.confirmEnd.title')}>
        <p className="text-sm">{t('timeclock.confirmEnd.body')}</p>
        {me.status === 'on_break' && <p className="mt-2 text-sm text-muted">{t('timeclock.confirmEnd.bodyOnBreak')}</p>}
        <ErrorMessage error={punch.error} />
        <div className="mt-4 flex justify-end gap-2">
          <Button onClick={() => setConfirmEnd(false)}>{t('common.cancel')}</Button>
          <Button variant="primary" busy={busy} onClick={() => void send('shift_end')}>{t('timeclock.confirmEnd.confirm')}</Button>
        </div>
      </Dialog>
    </>
  );
}

function BigButton({ variant = 'secondary', busy, onClick, children }:
  { variant?: 'primary' | 'secondary'; busy: boolean; onClick: () => void; children: ReactNode }) {
  return <Button variant={variant} busy={busy} onClick={onClick} className="min-h-14 w-full text-base sm:w-auto sm:min-w-56">{children}</Button>;
}

function PunchFeedback({ kind, result }: { kind: PunchKind; result: PunchResult }) {
  const { t } = useTranslation();
  const geo = result.geo;
  const warning = geo && geo.status !== 'inside'
    ? geo.status === 'outside' ? t('timeclock.geo.outside', { distance: geo.distanceM ?? '?' }) : t(`timeclock.geo.${geo.status}`)
    : null;
  return (
    <div role="status" className="flex flex-col gap-2">
      <p className="rounded-lg bg-positive-soft px-3 py-2 text-sm text-positive">
        {t(`timeclock.done.${kind}`, { time: formatTime(result.serverTime) })}
      </p>
      {warning && <p className="rounded-lg bg-priority-soft px-3 py-2 text-sm text-priority">{warning}</p>}
    </div>
  );
}

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-line bg-surface p-4">
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 text-3xl font-bold tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------
// 14 derniers jours
// ---------------------------------------------------------------------
function History({ today }: { today: string }) {
  const { t } = useTranslation();
  const history = useTimeclockHistory(shiftDate(today, -13), today);
  const data = history.data;
  const worked = data?.days.filter((d) => d.sessions.length > 0) ?? [];

  return (
    <section aria-labelledby="timeclock-history" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="timeclock-history" className="text-lg font-semibold">{t('timeclock.history.title')}</h2>
        {data && data.totals.workedMinutes > 0 && (
          <p className="text-sm text-muted">
            {data.totals.overtimeMinutes > 0
              ? t('timeclock.history.totalOvertime', { worked: formatDuration(data.totals.workedMinutes), overtime: formatDuration(data.totals.overtimeMinutes) })
              : t('timeclock.history.total', { worked: formatDuration(data.totals.workedMinutes) })}
          </p>
        )}
      </div>
      {history.isPending ? <Loading /> : history.isError ? <ErrorMessage error={history.error} /> :
        worked.length === 0 ? <EmptyState>{t('timeclock.history.empty')}</EmptyState> : (
          <ul className="flex flex-col gap-2">
            {worked.map((day) => (
              <li key={day.date} className="rounded-xl border border-line bg-surface p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-medium">{formatDate(day.date)}</span>
                  <span className="text-sm tabular-nums">
                    {t('timeclock.history.dayTotal', { worked: formatDuration(day.workedMinutes) })}
                    {day.overtimeMinutes > 0 && (
                      <span className="ml-2 text-priority">{t('timeclock.history.dayOvertime', { duration: formatDuration(day.overtimeMinutes) })}</span>
                    )}
                  </span>
                </div>
                <ul className="mt-1 flex flex-col gap-1">
                  {day.sessions.map((s) => <SessionLine key={s.start} session={s} />)}
                </ul>
              </li>
            ))}
          </ul>
        )}
    </section>
  );
}

// Une période de travail : heures, pastilles, pauses (aussi dans les feuilles de temps)
export function SessionLine({ session }: { session: WorkSession }) {
  const { t } = useTranslation();
  // Départ non pointé : signalé par la pastille
  const end = session.end ? formatTime(session.end) : session.abandoned ? '?' : t('timeclock.history.inProgress');
  return (
    <li className="text-sm">
      <span className="tabular-nums">{formatTime(session.start)} – {end}</span>
      {session.manual && <span className="ml-2"><Badge tone="info">{t('timeclock.history.manual')}</Badge></span>}
      {session.outsideZone && <span className="ml-2"><Badge tone="priority">{t('timeclock.history.outsideZone')}</Badge></span>}
      {session.abandoned && <span className="ml-2"><Badge tone="danger">{t('timeclock.history.noEnd')}</Badge></span>}
      {session.breaks.length > 0 && (
        <ul className="mt-0.5 pl-4 text-xs text-muted">
          {session.breaks.map((b) => (
            <li key={b.start}>
              {b.end
                ? t('timeclock.history.breakLine', { label: b.label, times: `${formatTime(b.start)} – ${formatTime(b.end)}` })
                : t('timeclock.history.breakOpen', { label: b.label, time: formatTime(b.start) })}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
