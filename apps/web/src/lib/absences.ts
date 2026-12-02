// Absences : listes de valeurs et petites fonctions partagées par les écrans
// (components/absences, pages Mes absences, Quarts offerts, Absences).
import type { Absence, AbsenceStatus, AbsenceType, Shift } from '../api/types';
import i18n, { currentLocale } from '../i18n';
import { addDays, formatDate, toDateParam } from './format';

export const ABSENCE_TYPES: AbsenceType[] = ['vacation', 'personal', 'training', 'other', 'sick', 'unforeseen'];
export const REQUEST_TYPES: AbsenceType[] = ['vacation', 'personal', 'training', 'other'];
export const REPORTED_TYPES: AbsenceType[] = ['sick', 'unforeseen'];

export const STATUS_TONE: Record<AbsenceStatus, 'priority' | 'positive' | 'danger' | 'neutral'> = {
  pending: 'priority', approved: 'positive', refused: 'danger', cancelled: 'neutral',
};

// « Le 3 décembre 2026 », « Du 3 au 7 décembre… », « Quart du 3 décembre… »
export function absencePeriod(a: Pick<Absence, 'startDate' | 'endDate' | 'shiftId'>): string {
  if (a.shiftId) return i18n.t('absences.oneShift', { date: formatDate(a.startDate) });
  if (a.startDate === a.endDate) return i18n.t('absences.oneDay', { date: formatDate(a.startDate) });
  return i18n.t('absences.period', { from: formatDate(a.startDate), to: formatDate(a.endDate) });
}

export const dayParam = (offset: number) => toDateParam(addDays(new Date(), offset));

// 12.5 → « 12,5 » / « 12.5 »
export const formatDays = (n: number) => new Intl.NumberFormat(currentLocale(), { maximumFractionDigits: 1 }).format(n);

// Couleur d'un quart dans l'horaire : absent·e (barré, en retrait), remplaçant
// choisi (vert), remplaçant confirmé automatiquement (violet), heures ajustées
// (ambre), quart ordinaire.
export function shiftClasses(s: Shift): string {
  if (s.absent) return 'bg-sunken text-muted';
  if (s.replaces) return s.autoConfirmed ? 'bg-auto-soft text-auto' : 'bg-positive-soft text-positive';
  return s.adjusted ? 'bg-priority-soft text-priority' : 'bg-info-soft text-primary';
}

// Quarts réellement travaillés (sans ceux d'un employé absent)
export const worked = (shifts: Shift[]) => shifts.filter((s) => !s.absent);
