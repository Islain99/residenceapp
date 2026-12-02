// Dossier de santé et incidents : listes de valeurs et petites fonctions
// partagées par les écrans (components/health, pages).
import { useEffect, useState } from 'react';
import type { IncidentStatus, IncidentType, Severity } from '../api/types';
import { currentLocale } from '../i18n';

export const INCIDENT_TYPES: IncidentType[] = ['fall', 'medication', 'behaviour', 'wandering', 'injury', 'choking', 'equipment', 'care', 'other'];
export const SEVERITIES: Severity[] = ['A', 'B', 'C', 'D', 'E1', 'E2', 'F', 'G', 'H', 'I'];
export const SERIOUS: Severity[] = ['F', 'G', 'H', 'I'];

export const STATUS_TONE: Record<IncidentStatus, 'priority' | 'info' | 'positive' | 'neutral'> = {
  declared: 'priority', reviewing: 'info', closed: 'positive', cancelled: 'neutral',
};

// « 240 ko », « 1,2 Mo » / « 240 kB », « 1.2 MB »
export function formatSize(bytes: number): string {
  const [value, unit] = bytes < 1024 * 1024 ? [Math.max(1, Math.round(bytes / 1024)), 'kilobyte'] : [bytes / 1024 / 1024, 'megabyte'];
  return new Intl.NumberFormat(currentLocale(), { style: 'unit', unit, maximumFractionDigits: 1 }).format(value);
}

// Date du jour à l'heure de l'appareil, AAAA-MM-JJ
export const todayParam = () => new Date().toLocaleDateString('en-CA');

// Heure courante (ms), remise à jour chaque minute : états qui changent avec
// l'heure (dose trop tôt, annulation encore permise)
export function useNow(intervalMs = 60_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}
