// NIP de l'employé pour la tablette de pointage (page Pointage).
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useSaveMyPin } from '../api/hooks';
import { Button, Card, ErrorMessage, TextField } from './ui';

const digits = (value: string) => value.replace(/\D/g, '').slice(0, 4);

export function MyPinCard({ hasPin }: { hasPin: boolean }) {
  const { t } = useTranslation();
  const save = useSaveMyPin();
  const [open, setOpen] = useState(false);
  const [pin, setPin] = useState('');
  const [again, setAgain] = useState('');
  const mismatch = again.length === 4 && again !== pin;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pin !== again) return;
    await save.mutateAsync(pin);
    setOpen(false);
    setPin('');
    setAgain('');
  }
  const field = { type: 'password', inputMode: 'numeric', autoComplete: 'off', required: true, pattern: '[0-9]{4}', maxLength: 4 } as const;

  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">{t('timeclock.pin.title')}</h2>
          <p className="text-sm text-muted">{t(hasPin ? 'timeclock.pin.set' : 'timeclock.pin.unset')}</p>
        </div>
        {!open && (
          <Button variant={hasPin ? 'secondary' : 'primary'} onClick={() => { save.reset(); setOpen(true); }}>
            {t(hasPin ? 'timeclock.pin.change' : 'timeclock.pin.choose')}
          </Button>
        )}
      </div>
      {save.isSuccess && !open && <p role="status" className="text-sm text-positive">{t('timeclock.pin.saved')}</p>}
      {open && (
        <form onSubmit={(e) => void submit(e).catch(() => {})} className="flex flex-col gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField {...field} label={t('timeclock.pin.label')} hint={t('timeclock.pin.secret')} autoFocus value={pin} onChange={(e) => setPin(digits(e.target.value))} />
            <TextField {...field} label={t('timeclock.pin.again')} value={again} onChange={(e) => setAgain(digits(e.target.value))} />
          </div>
          {mismatch && <p role="alert" className="text-sm text-danger">{t('timeclock.pin.mismatch')}</p>}
          <ErrorMessage error={save.error} />
          <div className="flex gap-2">
            <Button onClick={() => setOpen(false)}>{t('common.cancel')}</Button>
            <Button type="submit" variant="primary" busy={save.isPending} disabled={mismatch}>{t('common.save')}</Button>
          </div>
        </form>
      )}
    </Card>
  );
}
