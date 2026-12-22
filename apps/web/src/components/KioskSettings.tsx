// Réglages du pointage (responsable) : façons de pointer, tablettes de la
// résidence et NIP des employés. Le code d'activation et un NIP donné par la
// responsable ne s'affichent qu'une fois : l'API n'en garde que le hachage.
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  useCreateKioskCode, useEmployeePins, useKioskDevices, useResetPin, useRevokeKiosk, useSaveTimeclockSettings,
} from '../api/hooks';
import type { EmployeePin, KioskCode, KioskDevice, TimeclockSettings } from '../api/types';
import { formatTime, formatWhen } from '../lib/format';
import { Badge, Button, Card, Checkbox, Dialog, EmptyState, ErrorMessage, Loading, TextField } from './ui';

function Heading({ title, hint }: { title: string; hint: string }) {
  return (
    <div>
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mt-1 text-sm text-muted">{hint}</p>
    </div>
  );
}

export function PunchModesSection({ settings }: { settings: TimeclockSettings }) {
  const { t } = useTranslation();
  const save = useSaveTimeclockSettings();
  const { accountEnabled, kioskEnabled } = settings;
  return (
    <>
      <section className="flex flex-col gap-3">
        <Heading title={t('timeclock.modes.title')} hint={t('timeclock.modes.hint')} />
        <Card className="flex flex-col gap-1 p-4">
          {/* La dernière façon active ne se décoche pas (l'API refuse aussi) */}
          <Checkbox label={t('timeclock.modes.account')} checked={accountEnabled} disabled={save.isPending || (accountEnabled && !kioskEnabled)}
            onChange={(e) => save.mutate({ accountEnabled: e.target.checked })} />
          <Checkbox label={t('timeclock.modes.kiosk')} checked={kioskEnabled} disabled={save.isPending || (kioskEnabled && !accountEnabled)}
            onChange={(e) => save.mutate({ kioskEnabled: e.target.checked })} />
          {accountEnabled !== kioskEnabled && <p className="text-xs text-muted">{t('timeclock.modes.atLeastOne')}</p>}
          <ErrorMessage error={save.error} />
        </Card>
      </section>
      {kioskEnabled && <><KiosksSection /><PinsSection /></>}
    </>
  );
}

function KiosksSection() {
  const { t } = useTranslation();
  const devices = useKioskDevices();
  const create = useCreateKioskCode();
  const revoke = useRevokeKiosk();
  const [name, setName] = useState('');
  const [code, setCode] = useState<KioskCode | null>(null);
  const [removing, setRemoving] = useState<KioskDevice | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setCode(await create.mutateAsync({ name }));
    setName('');
  }

  return (
    <section className="flex flex-col gap-3">
      <Heading title={t('timeclock.kiosks.title')} hint={t('timeclock.kiosks.hint', { url: `${window.location.host}/borne` })} />
      <form onSubmit={(e) => void submit(e).catch(() => {})} className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <TextField label={t('timeclock.kiosks.name')} placeholder={t('timeclock.kiosks.namePlaceholder')} required maxLength={60}
          value={name} onChange={(e) => setName(e.target.value)} />
        <Button type="submit" variant="primary" busy={create.isPending}>{t('timeclock.kiosks.create')}</Button>
      </form>
      <ErrorMessage error={create.error} />
      {devices.isPending ? <Loading /> : devices.isError ? <ErrorMessage error={devices.error} /> :
        devices.data.length === 0 ? <EmptyState>{t('timeclock.kiosks.empty')}</EmptyState> : (
          <ul className="flex flex-col gap-2">
            {devices.data.map((k) => {
              const waiting = k.codeExpiresAt !== null && new Date(k.codeExpiresAt).getTime() > devices.dataUpdatedAt;
              return (
                <li key={k.id} className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-3 sm:flex-row sm:items-center">
                  <span className="flex-1">
                    <span className="font-medium">{k.name}</span>{' '}
                    <Badge tone={k.activatedAt ? 'positive' : 'neutral'}>{t(k.activatedAt ? 'timeclock.kiosks.active' : 'timeclock.kiosks.notActive')}</Badge>{' '}
                    {waiting && <Badge tone="info">{t('timeclock.kiosks.waiting')}</Badge>}
                    {k.lastSeenAt && <span className="block text-sm text-muted">{t('timeclock.kiosks.lastSeen', { when: formatWhen(k.lastSeenAt) })}</span>}
                  </span>
                  <span className="-ml-3 flex gap-1 sm:ml-0">
                    <Button variant="ghost" onClick={() => void create.mutateAsync({ id: k.id }).then(setCode, () => {})}>{t('timeclock.kiosks.newCode')}</Button>
                    <Button variant="ghost" className="text-danger" onClick={() => { revoke.reset(); setRemoving(k); }}>{t('timeclock.kiosks.revoke')}</Button>
                  </span>
                </li>
              );
            })}
          </ul>
        )}

      <Dialog open={code !== null} onClose={() => setCode(null)} title={t('timeclock.kiosks.codeTitle')}>
        {code && (
          <>
            <p className="text-center font-mono text-3xl font-bold tracking-widest">{code.code.slice(0, 5)}-{code.code.slice(5)}</p>
            <p className="mt-3 text-sm text-muted">{t('timeclock.kiosks.codeHint', { time: formatTime(code.expiresAt) })}</p>
          </>
        )}
      </Dialog>
      <Dialog open={removing !== null} onClose={() => setRemoving(null)} title={t('timeclock.kiosks.revokeTitle')}>
        <p className="text-sm">{t('timeclock.kiosks.revokeBody', { name: removing?.name })}</p>
        <ErrorMessage error={revoke.error} />
        <div className="mt-4 flex justify-end gap-2">
          <Button onClick={() => setRemoving(null)}>{t('common.cancel')}</Button>
          <Button variant="danger" busy={revoke.isPending}
            onClick={() => void revoke.mutateAsync(removing!.id).then(() => setRemoving(null), () => {})}>{t('timeclock.kiosks.revoke')}</Button>
        </div>
      </Dialog>
    </section>
  );
}

const nameOf = (p: EmployeePin) => `${p.user.firstName} ${p.user.lastName}`;

function PinsSection() {
  const { t } = useTranslation();
  const pins = useEmployeePins();
  const reset = useResetPin();
  const [target, setTarget] = useState<EmployeePin | null>(null);
  const [pin, setPin] = useState<string | null>(null);

  const close = () => { setTarget(null); setPin(null); };
  return (
    <section className="flex flex-col gap-3">
      <Heading title={t('timeclock.pins.title')} hint={t('timeclock.pins.hint')} />
      {pins.isPending ? <Loading /> : pins.isError ? <ErrorMessage error={pins.error} /> :
        pins.data.length === 0 ? <EmptyState>{t('timeclock.pins.empty')}</EmptyState> : (
          <Card>
            <ul className="divide-y divide-line">
              {pins.data.map((p) => (
                <li key={p.user.id} className="flex items-center gap-2 px-3 py-1">
                  <span className="flex-1 text-sm">{nameOf(p)}</span>
                  {p.locked && <Badge tone="danger">{t('timeclock.pins.locked')}</Badge>}
                  <Badge tone={p.hasPin ? 'positive' : 'neutral'}>{t(p.hasPin ? 'timeclock.pins.set' : 'timeclock.pins.unset')}</Badge>
                  <Button variant="ghost" onClick={() => { reset.reset(); setTarget(p); }}>{t('timeclock.pins.reset')}</Button>
                </li>
              ))}
            </ul>
          </Card>
        )}
      <Dialog open={target !== null} onClose={close}
        title={t(pin ? 'timeclock.pins.resultTitle' : 'timeclock.pins.resetTitle', { name: target ? nameOf(target) : '' })}>
        {pin ? (
          <>
            <p className="text-center font-mono text-4xl font-bold tracking-widest">{pin}</p>
            <p className="mt-3 text-sm text-muted">{t('timeclock.pins.resultHint')}</p>
          </>
        ) : (
          <>
            {target?.hasPin && <p className="text-sm">{t('timeclock.pins.resetBody', { name: nameOf(target) })}</p>}
            <ErrorMessage error={reset.error} />
            <div className="mt-4 flex justify-end gap-2">
              <Button onClick={close}>{t('common.cancel')}</Button>
              <Button variant="primary" busy={reset.isPending}
                onClick={() => void reset.mutateAsync(target!.user.id).then((r) => setPin(r.pin), () => {})}>{t('timeclock.pins.reset')}</Button>
            </div>
          </>
        )}
      </Dialog>
    </section>
  );
}
