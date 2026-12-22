// Tablette de pointage de la résidence (/borne), sans compte :
//   1. pas encore activée : code d'activation donné par la responsable ;
//   2. toucher son nom ; 3. NIP ; 4. commencer, pause, terminer ; 5. confirmation.
//
// Le NIP reste en mémoire le temps des boutons (l'API le revérifie à chaque
// action). Sans geste pendant IDLE_MS, ou après un pointage, retour à la liste :
// la personne suivante ne tombe jamais sur l'état de la précédente.
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ApiError } from '../api/client';
import { activateKiosk, kioskIdentify, kioskPunch, useKioskScreen } from '../api/hooks';
import type { KioskEmployee, KioskScreen, PunchKind, TimeclockMe } from '../api/types';
import { Avatar } from '../components/Avatar';
import { LanguageSwitch } from '../components/LanguageSwitch';
import { Logo } from '../components/Logo';
import { Badge, Button, Card, EmptyState, ErrorMessage, Loading, TextField } from '../components/ui';
import { currentLocale } from '../i18n';
import { cx } from '../lib/cx';
import { formatDuration } from '../lib/schedule';

const IDLE_MS = 30_000;
const DONE_MS = 5_000;
const SEARCH_FROM = 13;   // moins de noms : tout tient à l'écran

export function KioskPage() {
  const { t } = useTranslation();
  const screen = useKioskScreen();
  const inactive = screen.error instanceof ApiError && screen.error.code === 'kiosk_inactive';

  if (screen.isPending) return <Loading />;
  // Panne passagère : la dernière liste reste affichée
  if (screen.data && !inactive && !(screen.error instanceof ApiError && screen.error.status === 403)) {
    return <Kiosk screen={screen.data} fetchedAt={screen.dataUpdatedAt} />;
  }
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-4 py-8">
      <LanguageSwitch />
      <Card className="flex w-full max-w-md flex-col gap-4 p-6">
        <Logo className="mx-auto size-24" />
        {inactive ? <Activation /> : (
          <>
            <ErrorMessage error={screen.error} />
            <Button busy={screen.isFetching} onClick={() => void screen.refetch()}>{t('timeclock.kiosk.disconnected')}</Button>
          </>
        )}
      </Card>
    </main>
  );
}

function Activation() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await activateKiosk(code);
      await client.resetQueries({ queryKey: ['kiosk'] });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <h1 className="text-center text-xl font-bold">{t('timeclock.kiosk.activateTitle')}</h1>
      <p className="text-sm text-muted">{t('timeclock.kiosk.activateHint')}</p>
      <TextField label={t('timeclock.kiosk.code')} required autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={40}
        value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
      <ErrorMessage error={error} />
      <Button type="submit" variant="primary" busy={busy}>{t('timeclock.kiosk.activate')}</Button>
    </form>
  );
}

function Kiosk({ screen, fetchedAt }: { screen: KioskScreen; fetchedAt: number }) {
  const { t } = useTranslation();
  const [person, setPerson] = useState<KioskEmployee | null>(null);
  const reset = useCallback(() => setPerson(null), []);
  return (
    <main className="mx-auto flex min-h-dvh max-w-5xl flex-col gap-6 px-4 py-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">{screen.residence}</h1>
          <p className="text-sm text-muted">{t('timeclock.kiosk.title')} · {screen.name}</p>
        </div>
        <Clock timeZone={screen.timeZone} offset={new Date(screen.serverTime).getTime() - fetchedAt} />
        <LanguageSwitch />
      </header>
      {person ? <Session key={person.id} person={person} timeZone={screen.timeZone} onDone={reset} />
        : <People employees={screen.employees} onPick={setPerson} />}
    </main>
  );
}

const timeIn = (timeZone: string, date: Date) =>
  new Intl.DateTimeFormat(currentLocale(), { hour: '2-digit', minute: '2-digit', timeZone }).format(date);

// Heure du serveur (celle qui sera enregistrée), pas celle de la tablette
function Clock({ timeZone, offset }: { timeZone: string; offset: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <p className="text-4xl font-bold tabular-nums">{timeIn(timeZone, new Date(now + offset))}</p>;
}

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function People({ employees, onPick }: { employees: KioskEmployee[]; onPick: (e: KioskEmployee) => void }) {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const shown = employees.filter((e) => plain(`${e.firstName} ${e.lastName}`).includes(plain(search.trim())));
  if (employees.length === 0) return <EmptyState>{t('timeclock.kiosk.empty')}</EmptyState>;
  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-center text-2xl font-semibold">{t('timeclock.kiosk.choose')}</h2>
      {employees.length >= SEARCH_FROM && (
        <TextField label={t('timeclock.kiosk.search')} type="search" autoComplete="off" value={search} onChange={(e) => setSearch(e.target.value)} />
      )}
      {shown.length === 0 && <EmptyState>{t('timeclock.kiosk.noMatch')}</EmptyState>}
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {shown.map((e) => (
          <li key={e.id}>
            <button type="button" onClick={() => onPick(e)}
              className="flex h-full w-full flex-col items-center gap-2 rounded-2xl border border-line bg-surface p-4 text-lg font-medium hover:bg-sunken">
              <Avatar person={e} size="lg" />
              <span>{e.firstName} {e.lastName}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Session({ person, timeZone, onDone }: { person: KioskEmployee; timeZone: string; onDone: () => void }) {
  const { t } = useTranslation();
  const [pin, setPin] = useState('');
  const [state, setState] = useState<TimeclockMe | null>(null);
  const [done, setDone] = useState<PunchKind | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  // Retour à la liste : repart à chaque geste (chiffre, réponse, pointage)
  useEffect(() => {
    if (busy) return;
    const timer = setTimeout(onDone, done ? DONE_MS : IDLE_MS);
    return () => clearTimeout(timer);
  }, [pin, state, done, busy, onDone]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err);
      if (!state) setPin('');
    } finally {
      setBusy(false);
    }
  }

  function type(digit: string) {
    if (busy || state || pin.length >= 4) return;
    const next = pin + digit;
    setPin(next);
    setError(null);
    if (next.length === 4) void run(async () => setState(await kioskIdentify(person.id, next)));
  }
  const erase = () => { if (!busy) setPin((p) => p.slice(0, -1)); };

  // Clavier physique, s'il y en a un
  useEffect(() => {
    if (state) return;
    const onKey = (e: KeyboardEvent) => {
      if (/^[0-9]$/.test(e.key)) type(e.key);
      else if (e.key === 'Backspace') erase();
      else if (e.key === 'Escape') onDone();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const punch = (kind: PunchKind, breakTypeId?: string) => void run(async () => {
    setState(await kioskPunch({ userId: person.id, pin, kind, ...(breakTypeId ? { breakTypeId } : {}) }));
    setDone(kind);
  });
  const big = 'min-h-16 w-full text-lg!';

  return (
    <Card className="mx-auto flex w-full max-w-md flex-col items-center gap-5 p-6">
      <Avatar person={person} size="lg" />
      <h2 className="text-2xl font-semibold">{t('timeclock.kiosk.hello', { name: person.firstName })}</h2>

      {!state ? (
        <>
          <p>{t('timeclock.kiosk.enterPin')}</p>
          <div role="status" aria-label={t('timeclock.kiosk.digit', { count: pin.length })} className="flex gap-4">
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className={cx('size-4 rounded-full border-2 border-primary', i < pin.length && 'bg-primary')} />
            ))}
          </div>
          <ErrorMessage error={error} />
          <div className="grid w-full grid-cols-3 gap-3">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <Button key={d} disabled={busy} className="min-h-16 text-2xl!" onClick={() => type(d)}>{d}</Button>)}
            <span />
            <Button disabled={busy} className="min-h-16 text-2xl!" onClick={() => type('0')}>0</Button>
            <Button variant="ghost" disabled={busy || !pin} className="min-h-16" onClick={erase}>{t('timeclock.kiosk.erase')}</Button>
          </div>
          <Button variant="ghost" onClick={onDone}>{t('timeclock.kiosk.back')}</Button>
        </>
      ) : done ? (
        <>
          <p role="status" className="w-full rounded-lg bg-positive-soft px-4 py-4 text-center text-lg font-medium text-positive">
            {t(`timeclock.done.${done}`, { time: timeIn(timeZone, new Date(state.serverTime)) })}
          </p>
          <p className="text-sm text-muted">{t('timeclock.kiosk.today', { duration: formatDuration(state.today.workedMinutes) })}</p>
          <Button className={big} onClick={onDone}>{t('timeclock.kiosk.finish')}</Button>
          <p className="text-xs text-muted">{t('timeclock.kiosk.returning')}</p>
        </>
      ) : (
        <>
          <div className="flex flex-col items-center gap-2 text-center">
            <Badge tone={state.status === 'working' ? 'positive' : state.status === 'on_break' ? 'info' : 'neutral'}>{t(`timeclock.status.${state.status}`)}</Badge>
            <p className="text-sm text-muted">
              {state.plannedShift
                ? t('timeclock.planned', {
                  label: state.plannedShift.label,
                  times: `${timeIn(timeZone, new Date(state.plannedShift.start))} – ${timeIn(timeZone, new Date(state.plannedShift.end))}`,
                })
                : t('timeclock.noPlanned')}
            </p>
          </div>
          <ErrorMessage error={error} />
          <div className="flex w-full flex-col gap-3">
            {state.status === 'off' && <Button variant="primary" busy={busy} className={big} onClick={() => punch('shift_start')}>{t('timeclock.actions.start')}</Button>}
            {state.status === 'working' && state.breakTypes.map((b) => (
              <Button key={b.id} busy={busy} className={big} onClick={() => punch('break_start', b.id)}>{t('timeclock.actions.startBreak', { label: b.label })}</Button>
            ))}
            {state.status === 'on_break' && <Button variant="primary" busy={busy} className={big} onClick={() => punch('break_end')}>{t('timeclock.actions.endBreak')}</Button>}
            {state.status !== 'off' && <Button variant={state.status === 'working' ? 'primary' : 'secondary'} busy={busy} className={big} onClick={() => punch('shift_end')}>{t('timeclock.actions.end')}</Button>}
          </div>
          <Button variant="ghost" onClick={onDone}>{t('timeclock.kiosk.finish')}</Button>
        </>
      )}
    </Card>
  );
}
