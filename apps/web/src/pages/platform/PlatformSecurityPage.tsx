// Plateforme — sécurité : comptes bloqués, refus de connexion, événements suspects.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import {
  usePlatformAccountAction, usePlatformEmail, usePlatformSecurity, usePlatformSessionPolicy, useSaveSessionPolicy, useSendTestEmail,
} from '../../api/hooks';
import type { SessionPolicy, SessionPolicySettings } from '../../api/types';
import { useUser } from '../../auth/session';
import { Button, Card, EmptyState, ErrorMessage, Loading, PageHeader, TextField } from '../../components/ui';
import { formatFull, formatWhen, fullName } from '../../lib/format';

const EVENTS = ['refresh_reuse', 'login_failed'] as const;   // textes : i18n, platform.security.eventTypes

export function PlatformSecurityPage() {
  const { t } = useTranslation();
  const security = usePlatformSecurity();
  const unlock = usePlatformAccountAction();
  const [notice, setNotice] = useState<string | null>(null);

  return (
    <>
      <PageHeader title={t('platform.security.title')} subtitle={t('platform.security.subtitle')} />
      {notice && <p role="status" className="mb-4 rounded-lg bg-positive-soft px-4 py-3 text-sm text-positive">{notice}</p>}

      <SessionSettings />
      <EmailCheck />

      {security.isPending ? <Loading /> : security.isError ? <ErrorMessage error={security.error} /> : (
        <div className="flex flex-col gap-8">
          <section>
            <h2 className="mb-3 text-lg font-semibold">{t('platform.security.locked')}</h2>
            {security.data.locked.length === 0 ? <EmptyState>{t('platform.security.noLocked')}</EmptyState> : (
              <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
                {security.data.locked.map((u) => (
                  <li key={u.id} className="flex flex-col gap-2 px-4 py-3 text-sm sm:flex-row sm:items-center sm:gap-4">
                    <span className="flex-1">
                      <strong>{fullName(u)}</strong> · {t(`common.roles.${u.role}`)} · {u.residence?.name ?? t('platform.security.platform')}
                      <span className="block text-muted">{u.email} · {t('platform.security.lockedUntil', { when: formatWhen(u.lockedUntil) })}</span>
                    </span>
                    <Button busy={unlock.isPending} onClick={() => unlock.mutate({ id: u.id, action: 'unlock' }, {
                      onSuccess: () => setNotice(t('platform.security.unlocked', { name: fullName(u) })),
                    })}>{t('platform.account.unlock')}</Button>
                  </li>
                ))}
              </ul>
            )}
            <ErrorMessage error={unlock.error} />
          </section>

          <section>
            <h2 className="mb-3 text-lg font-semibold">{t('platform.security.failed')}</h2>
            {security.data.failedLogins24h.length === 0 ? <EmptyState>{t('platform.security.none')}</EmptyState> : (
              <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
                {security.data.failedLogins24h.map((f) => (
                  <li key={f.residence?.id ?? 'none'} className="flex items-center justify-between px-4 py-3 text-sm">
                    {f.residence
                      ? <Link to={`/plateforme/residences/${f.residence.id}`} className="text-primary hover:underline">{f.residence.name}</Link>
                      : <span>{t('platform.security.unknownOrAdmins')}</span>}
                    <strong className="tabular-nums">{f.count}</strong>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <h2 className="mb-3 text-lg font-semibold">{t('platform.security.events')}</h2>
            {security.data.events.length === 0 ? <EmptyState>{t('platform.security.nothing')}</EmptyState> : (
              <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
                {security.data.events.map((e) => (
                  <li key={e.id} className="flex flex-col gap-1 px-4 py-3 text-sm sm:flex-row sm:gap-4">
                    <time dateTime={e.at} className="shrink-0 text-xs text-muted sm:w-44">{formatFull(e.at)}</time>
                    <span className="flex-1">
                      <strong>{e.user ? fullName(e.user) : t('platform.security.unknownAccount')}</strong>
                      {e.residence && <> · {e.residence.name}</>}
                      <span className="block text-muted">
                        {(EVENTS as readonly string[]).includes(e.action) ? t(`platform.security.eventTypes.${e.action as (typeof EVENTS)[number]}`) : e.action}
                        {e.ip && t('platform.security.address', { ip: e.ip })}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </>
  );
}

const PROVIDERS: Record<string, string> = { resend: 'Resend (API)', brevo: 'Brevo (API)', smtp: 'SMTP' };

// Envoi des courriels : fournisseur configuré et courriel d'essai
function EmailCheck() {
  const { t } = useTranslation();
  const email = usePlatformEmail();
  const test = useSendTestEmail();
  const me = useUser();
  const [to, setTo] = useState(me.email);
  if (!email.data) return null;
  const resendTest = email.data.provider === 'resend' && email.data.from.includes('@resend.dev');
  return (
    <Card className="mb-8 p-4">
      <h2 className="text-lg font-semibold">{t('platform.security.email')}</h2>
      <p className="text-sm text-muted">
        {t('platform.security.emailInfo', { provider: PROVIDERS[email.data.provider] ?? email.data.provider, from: email.data.from })}
      </p>
      {resendTest && (
        <p className="mt-2 rounded-lg bg-priority-soft px-3 py-2 text-sm text-priority">
          {t('platform.security.resendTest')}
        </p>
      )}
      <form className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end" onSubmit={(e) => { e.preventDefault(); test.mutate(to.trim()); }}>
        <div className="flex-1">
          <TextField label={t('platform.security.testTo')} type="email" required maxLength={254} value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <Button type="submit" busy={test.isPending}>{t('platform.security.sendTest')}</Button>
      </form>
      {test.isSuccess && (
        <p role="status" className="mt-3 rounded-lg bg-positive-soft px-3 py-2 text-sm text-positive">
          {t('platform.security.testSent', { to: test.data.to })}
        </p>
      )}
      <div className="mt-3"><ErrorMessage error={test.error} /></div>
    </Card>
  );
}

const FIELDS = ['idleMinutes', 'sharedIdleMinutes', 'maxHours'] as const;

// Durée des sessions : une politique pour toute la plateforme (résidences et
// administration). L'API l'applique aux sessions ouvertes à leur prochain
// renouvellement (15 minutes au plus).
function SessionSettings() {
  const { t } = useTranslation();
  const settings = usePlatformSessionPolicy();
  if (!settings.data) return settings.isError ? <div className="mb-8"><ErrorMessage error={settings.error} /></div> : null;
  return <SessionForm key={settings.data.updatedAt ?? 'initial'} data={settings.data} title={t('platform.security.sessions.title')} />;
}

function SessionForm({ data, title }: { data: SessionPolicySettings; title: string }) {
  const { t } = useTranslation();
  const save = useSaveSessionPolicy();
  const [values, setValues] = useState<Record<keyof SessionPolicy, string>>({
    idleMinutes: String(data.policy.idleMinutes),
    sharedIdleMinutes: String(data.policy.sharedIdleMinutes),
    maxHours: String(data.policy.maxHours),
  });
  const parsed: SessionPolicy = {
    idleMinutes: Number(values.idleMinutes), sharedIdleMinutes: Number(values.sharedIdleMinutes), maxHours: Number(values.maxHours),
  };
  const tooLong = parsed.idleMinutes > parsed.maxHours * 60 || parsed.sharedIdleMinutes > parsed.maxHours * 60;
  const changed = FIELDS.some((f) => parsed[f] !== data.policy[f]);
  const isDefault = FIELDS.every((f) => data.policy[f] === data.defaults[f]);

  return (
    <Card className="mb-8 p-4">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="text-sm text-muted">{t('platform.security.sessions.intro')}</p>
      <form
        className="mt-3 flex flex-col gap-3"
        onSubmit={(e) => { e.preventDefault(); if (!tooLong) save.mutate(parsed); }}
      >
        <div className="grid gap-3 sm:grid-cols-3">
          {FIELDS.map((f) => (
            <TextField
              key={f}
              type="number"
              inputMode="numeric"
              required
              step={1}
              min={data.limits[f].min}
              max={data.limits[f].max}
              label={t(`platform.security.sessions.${f}`)}
              hint={t('platform.security.sessions.range', {
                min: data.limits[f].min, max: data.limits[f].max, default: data.defaults[f],
              })}
              value={values[f]}
              onChange={(e) => setValues((v) => ({ ...v, [f]: e.target.value }))}
            />
          ))}
        </div>
        {tooLong && <p role="alert" className="text-sm text-danger">{t('platform.security.sessions.tooLong')}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" variant="primary" busy={save.isPending} disabled={!changed || tooLong}>
            {t('platform.security.sessions.save')}
          </Button>
          {!isDefault && (
            <Button type="button" onClick={() => setValues({
              idleMinutes: String(data.defaults.idleMinutes),
              sharedIdleMinutes: String(data.defaults.sharedIdleMinutes),
              maxHours: String(data.defaults.maxHours),
            })}>{t('platform.security.sessions.defaults')}</Button>
          )}
          <span className="text-xs text-muted">
            {data.updatedBy && data.updatedAt
              ? t('platform.security.sessions.updated', { name: fullName(data.updatedBy), when: formatWhen(data.updatedAt) })
              : t('platform.security.sessions.neverChanged')}
          </span>
        </div>
        {save.isSuccess && !changed && (
          <p role="status" className="rounded-lg bg-positive-soft px-3 py-2 text-sm text-positive">{t('platform.security.sessions.saved')}</p>
        )}
        <ErrorMessage error={save.error} />
      </form>
    </Card>
  );
}
