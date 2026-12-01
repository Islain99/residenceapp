// Statistiques : dates des périodes (mois, année) et petites fonctions
// partagées par les pages de statistiques (résident, résidence, plateforme).
import type { StatsPeriod } from '../api/types';
import { currentLocale } from '../i18n';
import { formatWith } from './format';

// Dates AAAA-MM-JJ de l'API : affichées sans conversion de fuseau
export const utc = (date: string) => new Date(`${date}T00:00:00Z`);
export const monthTitle = (d: Date) => formatWith(d, { month: 'long', year: 'numeric', timeZone: 'UTC' });
export const monthShort = (d: Date) => formatWith(d, { month: 'short', timeZone: 'UTC' });
export const dayTitle = (d: Date) => formatWith(d, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
export const dayShort = (d: Date) => formatWith(d, { day: 'numeric', month: 'short', timeZone: 'UTC' });

export function periodLabel(unit: StatsPeriod, start: string) {
  return unit === 'month' ? monthTitle(utc(start)) : start.slice(0, 4);
}

// Jour au milieu de la période voisine (évite les bords de mois)
export function shiftPeriod(unit: StatsPeriod, start: string, direction: -1 | 1) {
  const d = utc(start);
  if (unit === 'month') d.setUTCMonth(d.getUTCMonth() + direction, 15);
  else d.setUTCFullYear(d.getUTCFullYear() + direction, 6, 1);
  return d.toISOString().slice(0, 10);
}

// Étiquette d'axe d'un jour : le 1er et tous les 5 jours, pour alléger
export const sparseDay = (d: Date) => (d.getUTCDate() === 1 || d.getUTCDate() % 5 === 0 ? String(d.getUTCDate()) : '');

// 12,5 → « 12,5 » ; null → « — »
export const formatNumber = (n: number | null, digits = 1) =>
  n === null ? '—' : new Intl.NumberFormat(currentLocale(), { maximumFractionDigits: digits }).format(n);

// Part en pour cent, arrondie ; 0 si le total est nul
export const percent = (part: number, total: number) => (total ? Math.round((part / total) * 100) : 0);
