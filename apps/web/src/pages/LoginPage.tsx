import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useLocation } from 'react-router';
import type { MfaChallenge, MfaSetup } from '../api/types';
import { useAuth } from '../auth/session';
import { dayPeriod } from '../lib/dayPeriod';
import { IconField } from '../components/IconField';
import { Marbles, type MarblesHandle } from '../components/Marbles';
import { PublicScreen } from '../components/PublicScreen';
import { NavIcon } from '../components/NavIcon';
import { BackupCodes, CodeForm, SetupInstructions } from '../components/mfa';
import { Button, Checkbox, ErrorMessage, Loading } from '../components/ui';

// Étapes : mot de passe → (responsable, admin) code de l'application,
// ou première fois : code QR, confirmation, codes de secours
type Step =
  | { kind: 'password' }
  | { kind: 'code'; challenge: MfaChallenge }
  | { kind: 'setup'; challenge: MfaChallenge; setup: MfaSetup | null }
  | { kind: 'backup'; codes: string[]; finish: () => void };

// Durée de l'ouverture des anneaux après la connexion (index.css, .portal-open)
const OPENING_MS = 650;

export function LoginPage() {
  const { t } = useTranslation();
  const { user, login, notice, verifyMfa, setupMfa, enableMfa } = useAuth();
  const [step, setStep] = useState<Step>({ kind: 'password' });
  const location = useLocation();
  // Arrivée depuis « choisir mon mot de passe » : courriel prérempli et message
  const state = location.state as { from?: string; email?: string; message?: string } | null;
  const [email, setEmail] = useState(state?.email ?? '');
  const [password, setPassword] = useState('');
  const [sharedDevice, setSharedDevice] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);
  const marbles = useRef<MarblesHandle>(null);

  // Déjà connecté en arrivant : aucune attente. Sinon, les anneaux s'ouvrent d'abord.
  const [arrivedSignedIn] = useState(() => user !== null);
  const [opened, setOpened] = useState(false);
  const entering = user !== null && step.kind !== 'backup';
  useEffect(() => {
    if (!entering) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = setTimeout(() => setOpened(true), still ? 0 : OPENING_MS);
    return () => clearTimeout(timer);
  }, [entering]);
  if (entering && (arrivedSignedIn || opened)) return <Navigate to={state?.from ?? '/'} replace />;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const challenge = await login(email, password, sharedDevice);
      if (challenge?.mfa === 'required') setStep({ kind: 'code', challenge });
      if (challenge?.mfa === 'setup') {
        setStep({ kind: 'setup', challenge, setup: null });
        const setup = await setupMfa(challenge.mfaToken);
        setStep({ kind: 'setup', challenge, setup });
      }
    } catch (err) {
      // Mot de passe refusé : ses points tombent comme des billes. Pas pour une
      // panne du réseau, où il n'est pas en cause.
      const code = (err as { code?: string }).code;
      if (passwordRef.current && (code === 'invalid_credentials' || code === 'account_locked')) {
        marbles.current?.drop(passwordRef.current);
      }
      setError(err);
      setPassword('');
      passwordRef.current?.focus();
    } finally {
      setBusy(false);
    }
  }

  // Étape 2 : code expiré ou refusé trop de fois → retour au mot de passe
  async function run(action: () => Promise<void>) {
    setError(null);
    setBusy(true);
    try {
      await action();
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === 'mfa_expired' || code === 'account_locked') {
        setStep({ kind: 'password' });
        setPassword('');
      }
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  const back = (
    <button type="button" className="mt-4 block w-full text-center text-sm text-primary hover:underline"
      onClick={() => { setStep({ kind: 'password' }); setPassword(''); setError(null); }}>
      {t('auth.login.backToLogin')}
    </button>
  );

  if (step.kind !== 'password') {
    const titles = { code: t('auth.mfa.titleCode'), setup: t('auth.mfa.titleSetup'), backup: t('auth.mfa.titleBackup') };
    return (
      <PublicScreen open={entering} title={titles[step.kind]} intro={step.kind === 'setup' ? t('auth.mfa.setupRequired') : undefined}>
          {step.kind === 'code' && (
            <>
              <CodeForm submitLabel={t('auth.mfa.validate')} allowBackup busy={busy} error={error}
                onSubmit={(code) => void run(() => verifyMfa(step.challenge.mfaToken, code))} />
              {back}
            </>
          )}
          {step.kind === 'setup' && (step.setup ? (
            <>
              <SetupInstructions setup={step.setup} />
              <div className="mt-4">
                <CodeForm submitLabel={t('auth.mfa.enable')} busy={busy} error={error} onSubmit={(code) => void run(async () => {
                  const { backupCodes, finish } = await enableMfa(step.challenge.mfaToken, code);
                  setStep({ kind: 'backup', codes: backupCodes, finish });
                })} />
              </div>
              {back}
            </>
          ) : <><Loading /><ErrorMessage error={error} /></>)}
          {step.kind === 'backup' && <BackupCodes codes={step.codes} onDone={() => { setStep({ kind: 'password' }); step.finish(); }} />}
      </PublicScreen>
    );
  }

  return (
    <PublicScreen open={entering} title={t(`auth.login.greeting.${dayPeriod()}`)} intro={t('auth.login.subtitle')}>
        {notice && !state?.message && (
          <p role="status" className="mb-4 rounded-lg bg-info-soft px-3 py-2 text-sm text-primary">{notice}</p>
        )}
        {state?.message && (
          <p role="status" className="mb-4 rounded-lg bg-positive-soft px-3 py-2 text-sm text-positive">{state.message}</p>
        )}
        <form onSubmit={submit} className="flex flex-col gap-4">
          <IconField label={t('common.email')} icon="courriel" type="email" autoComplete="username" required autoFocus={!state?.email}
            value={email} onChange={(e) => setEmail(e.target.value)} />
          <IconField label={t('common.password')} icon="cadenas" type="password" inputRef={passwordRef} autoComplete="current-password" required autoFocus={!!state?.email}
            value={password} onChange={(e) => setPassword(e.target.value)} />
          <Checkbox
            label={<span><strong>{t('auth.login.sharedDevice')}</strong> : {t('auth.login.sharedDeviceHint')}</span>}
            checked={sharedDevice} onChange={(e) => setSharedDevice(e.target.checked)} />
          <ErrorMessage error={error} />
          <Button type="submit" variant="primary" data-marble-ledge className="min-h-13 text-base" busy={busy || entering}>
            {t('auth.login.submit')}
            <NavIcon name="entrer" className="size-5" />
          </Button>
        </form>
        <Link to="/mot-de-passe-oublie" className="mx-auto mt-5 block w-fit text-primary hover:underline">
          {t('auth.login.forgot')}
        </Link>
        <Marbles ref={marbles} />
    </PublicScreen>
  );
}
