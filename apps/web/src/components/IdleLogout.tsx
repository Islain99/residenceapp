// Fin de session côté interface, selon les réglages de la plateforme
// (Plateforme › Sécurité › Sessions) reçus de l'API à la connexion et à chaque
// renouvellement :
//   * inactivité (3 h par défaut, 15 min sur un appareil partagé) : avertissement
//     peu avant, puis déconnexion ;
//   * durée maximale depuis la connexion (12 h par défaut) : avertissement
//     5 minutes avant, puis déconnexion.
// L'API applique les mêmes limites : cette partie sert à prévenir la personne
// et à fermer l'écran à temps (renseignements des résidents à l'écran).
import { useEffect, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { isSharedDevice, sessionInfo } from '../api/client';
import { useAuth } from '../auth/session';
import { lastActivity, markActivity, trackActivity } from '../lib/activity';
import { Button, Dialog } from './ui';

const CHECK_EVERY_MS = 5_000;
const MAX_WARNING_MS = 5 * 60_000;

// Avertissement d'inactivité : 1 min sur un appareil partagé, 2 min sinon
const idleWarningMs = () => (isSharedDevice() ? 60_000 : 2 * 60_000);

export function IdleLogout() {
  const { t } = useTranslation();
  const { logout } = useAuth();
  const [idleSecondsLeft, setIdleSecondsLeft] = useState<number | null>(null);
  const [maxEndsAt, setMaxEndsAt] = useState<string | null>(null);   // avertissement de fin
  const [maxSeen, setMaxSeen] = useState(false);

  useEffect(() => {
    trackActivity();
    const timer = window.setInterval(() => {
      const info = sessionInfo();
      if (!info) return;
      const now = Date.now();
      const idleLimit = info.idleMinutes * 60_000;
      const idle = now - lastActivity();
      const maxLeft = Date.parse(info.maxEndsAt) - now;

      if (maxLeft <= 0) {
        window.clearInterval(timer);
        void logout(t('shell.idle.maxReached'));
        return;
      }
      if (idle >= idleLimit) {
        window.clearInterval(timer);
        void logout(isSharedDevice()
          ? t('shell.idle.closedShared', { minutes: info.idleMinutes })
          : t('shell.idle.closed', { duration: duration(info.idleMinutes, t) }));
        return;
      }
      setIdleSecondsLeft(idle >= idleLimit - idleWarningMs() ? Math.ceil((idleLimit - idle) / 1000) : null);
      setMaxEndsAt(maxLeft <= MAX_WARNING_MS ? info.maxEndsAt : null);
    }, CHECK_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [logout, t]);

  const stay = () => {
    markActivity(true);
    setIdleSecondsLeft(null);
  };

  if (idleSecondsLeft !== null) {
    return (
      <Dialog open onClose={stay} title={t('shell.idle.title')}>
        <p className="mb-5">
          <Trans
            i18nKey={isSharedDevice() ? 'shell.idle.bodyShared' : 'shell.idle.body'}
            values={{ seconds: idleSecondsLeft }}
            components={{ strong: <strong /> }}
          />
        </p>
        <div className="flex justify-end gap-2">
          <Button onClick={() => void logout()}>{t('shell.idle.logout')}</Button>
          <Button variant="primary" onClick={stay}>{t('shell.idle.stay')}</Button>
        </div>
      </Dialog>
    );
  }

  // Fin au plus tard : rien à prolonger, on prévient une fois
  return (
    <Dialog open={maxEndsAt !== null && !maxSeen} onClose={() => setMaxSeen(true)} title={t('shell.idle.maxTitle')}>
      <p className="mb-5">
        <Trans
          i18nKey="shell.idle.maxBody"
          values={{ time: maxEndsAt ? new Date(maxEndsAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : '' }}
          components={{ strong: <strong /> }}
        />
      </p>
      <div className="flex justify-end">
        <Button variant="primary" onClick={() => setMaxSeen(true)}>{t('shell.idle.maxOk')}</Button>
      </div>
    </Dialog>
  );
}

// 180 → « 3 h », 90 → « 1 h 30 », 45 → « 45 min »
function duration(minutes: number, t: TFunction) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return t('shell.idle.minutes', { count: m });
  return m === 0 ? t('shell.idle.hours', { count: h }) : t('shell.idle.hoursMinutes', { h, m: String(m).padStart(2, '0') });
}
