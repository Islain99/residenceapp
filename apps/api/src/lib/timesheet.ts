// Feuille de temps d'un employé pour une période de paie : heures prévues,
// travaillées, régulières et supplémentaires, pauses, absences. Construite
// avec les mêmes calculs que le reste du pointage (time-calc.ts) ; les
// rapports et les exports la réutiliseront telle quelle.
//
// Règles propres à la feuille de temps :
//   * Une période de travail encore ouverte (en cours, ou départ jamais
//     pointé) compte pour 0 tant qu'elle n'est pas terminée ou corrigée :
//     une feuille de temps ne contient que des heures pointées des deux bouts.
//   * Absence : quart prévu à l'horaire, terminé, sans aucun pointage qui le
//     couvre ; comptée pour sa durée prévue.
//   * Quart couvert par une absence approuvée (module Absences : vacances,
//     maladie…) : montré avec son motif, mais ni prévu ni absence ici.
//   * Les périodes de paie sont faites de semaines complètes : les heures
//     supplémentaires (40 h par semaine) se calculent donc sans débordement.
import { covers } from './presence.js';
import {
  applyOvertime, dayTotals, localDate, toMinutes, type BreakRule, type WorkSession,
} from './time-calc.js';
import type { PlannedShift, PunchRow, TimeclockSettings } from './timeclock.js';

export interface TimesheetTotals {
  plannedMinutes: number;
  workedMinutes: number;
  regularMinutes: number;
  overtimeMinutes: number;
  paidBreakMinutes: number;
  unpaidBreakMinutes: number;
  absenceMinutes: number;
}

export interface TimesheetDay extends TimesheetTotals {
  date: string;
  sessions: WorkSession[];
  shifts: PlannedShift[];
  missedShiftIds: string[];
}

export interface Timesheet {
  days: TimesheetDay[];            // jours avec un quart prévu ou un pointage
  totals: TimesheetTotals;
  daysWorked: number;
  openSessions: number;            // en cours ou départ non pointé : comptées 0
  manualPunches: number;
  outsideZonePunches: number;
}

const ZERO: TimesheetTotals = {
  plannedMinutes: 0, workedMinutes: 0, regularMinutes: 0, overtimeMinutes: 0,
  paidBreakMinutes: 0, unpaidBreakMinutes: 0, absenceMinutes: 0,
};

const minutesBetween = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / 60_000);

export function computeTimesheet(input: {
  sessions: WorkSession[];          // toutes les périodes chargées (marges comprises)
  punches: PunchRow[];
  shifts: PlannedShift[];           // quarts prévus dont la date est dans la période
  rules: Map<string, BreakRule>;
  settings: TimeclockSettings;
  timeZone: string;
  period: { start: string; end: string };
  now: Date;
}): Timesheet {
  const { period, timeZone, now, settings } = input;
  const inPeriod = (date: string) => date >= period.start && date <= period.end;
  const sessions = input.sessions.filter((s) => inPeriod(localDate(s.start, timeZone)));

  // Heures pointées (périodes fermées seulement), puis heures supplémentaires
  const worked = applyOvertime(dayTotals(sessions, input.rules, timeZone, null), {
    weeklyHours: settings.weeklyOvertimeHours, dailyHours: settings.dailyOvertimeHours, weekStartsOn: settings.weekStartsOn,
  });

  const dates = new Set([...worked.map((d) => d.date), ...input.shifts.map((s) => s.workDate)].filter(inPeriod));
  const days: TimesheetDay[] = [...dates].sort().map((date) => {
    const w = worked.find((d) => d.date === date);
    const shifts = input.shifts.filter((s) => s.workDate === date);
    const expected = shifts.filter((s) => !s.absence);
    const missed = expected.filter((s) => s.end.getTime() < now.getTime()
      && !input.sessions.some((x) => covers(x, s, settings.earlyStartMinutes, now)));
    return {
      date,
      sessions: sessions.filter((s) => localDate(s.start, timeZone) === date),
      shifts,
      missedShiftIds: missed.map((s) => s.id),
      plannedMinutes: expected.reduce((sum, s) => sum + minutesBetween(s.start, s.end), 0),
      workedMinutes: toMinutes(w?.workedSeconds ?? 0),
      regularMinutes: toMinutes(w?.regularSeconds ?? 0),
      overtimeMinutes: toMinutes(w?.overtimeSeconds ?? 0),
      paidBreakMinutes: toMinutes(w?.paidBreakSeconds ?? 0),
      unpaidBreakMinutes: toMinutes(w?.unpaidBreakSeconds ?? 0),
      absenceMinutes: missed.reduce((sum, s) => sum + minutesBetween(s.start, s.end), 0),
    };
  });

  const totals = { ...ZERO };
  for (const day of days) {
    for (const key of Object.keys(ZERO) as (keyof TimesheetTotals)[]) totals[key] += day[key];
  }
  const ids = new Set(sessions.flatMap((s) => [s.startPunchId, s.endPunchId, ...s.breaks.flatMap((b) => [b.startPunchId, b.endPunchId])]));
  const own = input.punches.filter((p) => ids.has(p.id));
  return {
    days,
    totals,
    daysWorked: days.filter((d) => d.workedMinutes > 0).length,
    openSessions: sessions.filter((s) => s.end === null).length,
    manualPunches: own.filter((p) => p.method === 'manual').length,
    outsideZonePunches: own.filter((p) => p.geoStatus === 'outside').length,
  };
}
