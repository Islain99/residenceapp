// Feuilles de temps : statuts, couleurs, période affichée
import type { PayPeriod, TimesheetStatus } from '../api/types';
import { formatRange, fromDateParam } from './format';

export const SHEET_STATUSES: TimesheetStatus[] = ['pending', 'correction_requested', 'rejected', 'approved'];

export const SHEET_TONE: Record<TimesheetStatus, 'neutral' | 'priority' | 'danger' | 'positive'> = {
  pending: 'neutral', correction_requested: 'priority', rejected: 'danger', approved: 'positive',
};

// « 4 janv. 2026 – 17 janv. 2026 »
export const periodRange = (p: PayPeriod) => formatRange(fromDateParam(p.start)!, fromDateParam(p.end)!);