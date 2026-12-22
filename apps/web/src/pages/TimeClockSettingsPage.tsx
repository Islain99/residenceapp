// Réglages du pointage (responsable, Administration › Pointage) : pauses,
// heures supplémentaires et période de paie, zone géographique ; façons de
// pointer, tablettes et NIP (components/KioskSettings.tsx).
import { useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useBreakTypes, useSaveBreakType, useSaveTimeclockSettings, useTimeclockSettings } from '../api/hooks';
import type { BreakType, TimeclockSettings } from '../api/types';
import { Badge, Button, Card, Checkbox, EmptyState, ErrorMessage, Loading, PageHeader, SelectField, TextField } from '../components/ui';
import { PunchModesSection } from '../components/KioskSettings';
import { formatDuration } from '../lib/schedule';

// 0 = dimanche (comme l'API)
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

export function TimeClockSettingsPage() {
  const { t } = useTranslation();
  const settings = useTimeclockSettings();
  return (
    <>
      <PageHeader title={t('timeclock.settings.title')} subtitle={t('timeclock.settings.subtitle')} />
      <div className="flex flex-col gap-8">
        {settings.data && <PunchModesSection settings={settings.data} />}
        <BreakTypesSection />
        {settings.isPending ? <Loading /> : settings.isError ? <ErrorMessage error={settings.error} /> : (
          <>
            <RulesSection settings={settings.data} />
            <GeofenceSection settings={settings.data} />
          </>
        )}
      </div>
    </>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-lg font-semibold">{title}</h2>
        {hint && <p className="mt-1 text-sm text-muted">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

// ---------------------------------------------------------------------
// Pauses
// ---------------------------------------------------------------------
function BreakTypesSection() {
  const { t } = useTranslation();
  const types = useBreakTypes(true);
  const list = types.data ?? [];
  return (
    <Section title={t('timeclock.settings.breaks')} hint={t('timeclock.settings.breaksHint')}>
      <BreakTypeForm nextOrder={Math.max(0, ...list.map((b) => b.sortOrder)) + 1} />
      {types.isPending ? <Loading /> : types.isError ? <ErrorMessage error={types.error} /> :
        list.length === 0 ? <EmptyState>{t('timeclock.settings.breaksEmpty')}</EmptyState> : (
          <ul className="flex flex-col gap-2">{list.map((b) => <BreakTypeRow key={b.id} type={b} />)}</ul>
        )}
    </Section>
  );
}

function BreakTypeForm({ type, nextOrder, onDone }: { type?: BreakType; nextOrder?: number; onDone?: () => void }) {
  const { t } = useTranslation();
  const save = useSaveBreakType(type?.id);
  const [label, setLabel] = useState(type?.label ?? '');
  const [paid, setPaid] = useState(type?.paid ?? true);
  const [expected, setExpected] = useState(String(type?.expectedMinutes ?? 15));
  const [max, setMax] = useState(type?.maxMinutes == null ? '' : String(type.maxMinutes));

  async function submit(event: FormEvent) {
    event.preventDefault();
    const input = { label, paid, expectedMinutes: Number(expected), maxMinutes: max === '' ? null : Number(max) };
    await save.mutateAsync(type ? input : { ...input, sortOrder: nextOrder });
    if (onDone) onDone(); else { setLabel(''); setPaid(true); setExpected('15'); setMax(''); }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <div className="grid gap-3 sm:grid-cols-[1fr_9rem_8rem_8rem_auto] sm:items-end">
        <TextField label={type ? t('timeclock.settings.breakName') : t('timeclock.settings.newBreak')} required maxLength={60}
          value={label} onChange={(e) => setLabel(e.target.value)} placeholder={t('timeclock.settings.breakNamePlaceholder')} />
        <SelectField label={t('timeclock.settings.paid')} value={paid ? 'paid' : 'unpaid'} onChange={(e) => setPaid(e.target.value === 'paid')}>
          <option value="paid">{t('timeclock.settings.paid')}</option>
          <option value="unpaid">{t('timeclock.settings.unpaid')}</option>
        </SelectField>
        <TextField label={t('timeclock.settings.expected')} type="number" required min={1} max={240} value={expected}
          onChange={(e) => setExpected(e.target.value)} />
        <TextField label={t('timeclock.settings.max')} type="number" min={1} max={480} value={max}
          onChange={(e) => setMax(e.target.value)} placeholder={t('timeclock.settings.maxHint')} />
        <div className="flex gap-2">
          {onDone && <Button onClick={onDone}>{t('common.cancel')}</Button>}
          <Button type="submit" variant="primary" busy={save.isPending}>{type ? t('common.save') : t('common.add')}</Button>
        </div>
      </div>
      <ErrorMessage error={save.error} />
    </form>
  );
}

function BreakTypeRow({ type }: { type: BreakType }) {
  const { t } = useTranslation();
  const save = useSaveBreakType(type.id);
  const [editing, setEditing] = useState(false);
  return (
    <li className="rounded-xl border border-line bg-surface p-3">
      {editing ? <BreakTypeForm type={type} onDone={() => setEditing(false)} /> : (
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
          <span className="flex-1">
            <span className="font-medium">{type.label}</span>{' '}
            <Badge tone={type.paid ? 'positive' : 'neutral'}>{type.paid ? t('timeclock.settings.paid') : t('timeclock.settings.unpaid')}</Badge>{' '}
            <span className="text-sm text-muted">
              {type.maxMinutes === null
                ? t('timeclock.settings.breakSummaryNoMax', { expected: formatDuration(type.expectedMinutes) })
                : t('timeclock.settings.breakSummary', { expected: formatDuration(type.expectedMinutes), max: formatDuration(type.maxMinutes) })}
            </span>{' '}
            {!type.isActive && <Badge>{t('timeclock.settings.disabled')}</Badge>}
          </span>
          <div className="-ml-3 flex gap-1 sm:ml-0">
            {type.isActive ? (
              <>
                <Button variant="ghost" onClick={() => setEditing(true)}>{t('common.edit')}</Button>
                <Button variant="ghost" className="text-danger" busy={save.isPending}
                  onClick={() => save.mutate({ isActive: false })}>{t('timeclock.settings.disable')}</Button>
              </>
            ) : <Button busy={save.isPending} onClick={() => save.mutate({ isActive: true })}>{t('timeclock.settings.enable')}</Button>}
          </div>
        </div>
      )}
      <ErrorMessage error={save.error} />
    </li>
  );
}

// ---------------------------------------------------------------------
// Heures supplémentaires, période de paie, tolérances
// ---------------------------------------------------------------------
function RulesSection({ settings }: { settings: TimeclockSettings }) {
  const { t } = useTranslation();
  const save = useSaveTimeclockSettings();
  const [form, setForm] = useState({
    weekly: String(settings.weeklyOvertimeHours),
    daily: settings.dailyOvertimeHours === null ? '' : String(settings.dailyOvertimeHours),
    weekStartsOn: String(settings.weekStartsOn),
    payPeriodWeeks: String(settings.payPeriodWeeks),
    anchor: settings.payPeriodAnchor,
    lateGrace: String(settings.lateGraceMinutes),
    earlyStart: String(settings.earlyStartMinutes),
    maxShift: String(settings.maxShiftHours),
  });
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });

  async function submit(event: FormEvent) {
    event.preventDefault();
    await save.mutateAsync({
      weeklyOvertimeHours: Number(form.weekly),
      dailyOvertimeHours: form.daily === '' ? null : Number(form.daily),
      weekStartsOn: Number(form.weekStartsOn),
      payPeriodWeeks: Number(form.payPeriodWeeks),
      // La semaine change de premier jour : l'API aligne la période de paie
      ...(Number(form.weekStartsOn) === settings.weekStartsOn ? { payPeriodAnchor: form.anchor } : {}),
      lateGraceMinutes: Number(form.lateGrace),
      earlyStartMinutes: Number(form.earlyStart),
      maxShiftHours: Number(form.maxShift),
    });
  }

  return (
    <Section title={t('timeclock.settings.rules')}>
      <Card className="p-4">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label={t('timeclock.settings.weeklyOvertime')} hint={t('timeclock.settings.weeklyOvertimeHint')}
              type="number" required min={1} max={80} step={0.5} value={form.weekly} onChange={set('weekly')} />
            <TextField label={t('timeclock.settings.dailyOvertime')} hint={t('timeclock.settings.dailyOvertimeHint')}
              type="number" min={1} max={24} step={0.5} value={form.daily} onChange={set('daily')} />
            <SelectField label={t('timeclock.settings.weekStartsOn')} value={form.weekStartsOn} onChange={set('weekStartsOn')}>
              {DAYS.map((d, i) => <option key={d} value={i}>{t(`timeclock.settings.days.${d}`)}</option>)}
            </SelectField>
            <SelectField label={t('timeclock.settings.payPeriodWeeks')} value={form.payPeriodWeeks} onChange={set('payPeriodWeeks')}>
              <option value="1">{t('timeclock.settings.oneWeek')}</option>
              <option value="2">{t('timeclock.settings.twoWeeks')}</option>
            </SelectField>
            <TextField label={t('timeclock.settings.payPeriodAnchor')} hint={t('timeclock.settings.payPeriodAnchorHint')}
              type="date" required value={form.anchor} onChange={set('anchor')}
              disabled={Number(form.weekStartsOn) !== settings.weekStartsOn} />
            <TextField label={t('timeclock.settings.lateGrace')} type="number" required min={0} max={60} value={form.lateGrace} onChange={set('lateGrace')} />
            <TextField label={t('timeclock.settings.earlyStart')} type="number" required min={0} max={180} value={form.earlyStart} onChange={set('earlyStart')} />
            <TextField label={t('timeclock.settings.maxShift')} hint={t('timeclock.settings.maxShiftHint')}
              type="number" required min={4} max={24} value={form.maxShift} onChange={set('maxShift')} />
          </div>
          <ErrorMessage error={save.error} />
          {save.isSuccess && <p role="status" className="text-sm text-positive">{t('timeclock.settings.saved')}</p>}
          <div><Button type="submit" variant="primary" busy={save.isPending}>{t('common.save')}</Button></div>
        </form>
      </Card>
    </Section>
  );
}

// ---------------------------------------------------------------------
// Zone géographique
// ---------------------------------------------------------------------
function GeofenceSection({ settings }: { settings: TimeclockSettings }) {
  const { t } = useTranslation();
  const save = useSaveTimeclockSettings();
  const zone = settings.geofence;
  const [enabled, setEnabled] = useState(zone.enabled);
  const [lat, setLat] = useState(zone.lat === null ? '' : String(zone.lat));
  const [lng, setLng] = useState(zone.lng === null ? '' : String(zone.lng));
  const [radius, setRadius] = useState(String(zone.radiusM));
  const [locating, setLocating] = useState(false);
  const [locateFailed, setLocateFailed] = useState(false);

  function locateHere() {
    setLocateFailed(false);
    if (!('geolocation' in navigator)) { setLocateFailed(true); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => { setLat(p.coords.latitude.toFixed(6)); setLng(p.coords.longitude.toFixed(6)); setLocating(false); },
      () => { setLocateFailed(true); setLocating(false); },
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    await save.mutateAsync({
      geofence: { enabled, lat: lat === '' ? null : Number(lat), lng: lng === '' ? null : Number(lng), radiusM: Number(radius) },
    });
  }

  return (
    <Section title={t('timeclock.settings.geofence')} hint={t('timeclock.settings.geofenceHint')}>
      <Card className="p-4">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Checkbox label={t('timeclock.settings.geofenceEnabled')} checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          <div className="grid gap-4 sm:grid-cols-3">
            <TextField label={t('timeclock.settings.lat')} type="number" step="0.000001" min={-90} max={90} required={enabled}
              value={lat} onChange={(e) => setLat(e.target.value)} />
            <TextField label={t('timeclock.settings.lng')} type="number" step="0.000001" min={-180} max={180} required={enabled}
              value={lng} onChange={(e) => setLng(e.target.value)} />
            <TextField label={t('timeclock.settings.radius')} type="number" required min={25} max={5000}
              value={radius} onChange={(e) => setRadius(e.target.value)} />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button busy={locating} onClick={locateHere}>{t('timeclock.settings.useHere')}</Button>
            <span className="text-xs text-muted">{t('timeclock.settings.useHereHint')}</span>
          </div>
          {locateFailed && <p role="alert" className="text-sm text-danger">{t('timeclock.settings.locationFailed')}</p>}
          <ErrorMessage error={save.error} />
          {save.isSuccess && <p role="status" className="text-sm text-positive">{t('timeclock.settings.saved')}</p>}
          <div><Button type="submit" variant="primary" busy={save.isPending}>{t('common.save')}</Button></div>
        </form>
      </Card>
    </Section>
  );
}
