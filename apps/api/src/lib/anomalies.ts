// Anomalies du pointage (migration 0019, table time_anomalies) : détection.
// Fonction pure, testée dans anomalies.test.ts ; l'enregistrement (une seule
// fois par anomalie, grâce à dedupe_key) est fait par syncAnomalies.
//
// Détectées sur une période de paie, pour un employé, à partir des mêmes
// calculs que la feuille de temps (time-calc.ts, timesheet.ts) :
//   1. double_punch          pointage en double (ignoré dans le calcul)
//   2. missing_end           départ jamais pointé (quart remplacé, ou ouvert
//                            depuis plus que la durée maximale d'un quart)
//   3. open_break            pause jamais terminée
//   4. over_scheduled        heures travaillées d'une journée au-delà des
//                            heures prévues (+ OVER_SCHEDULED_MINUTES)
//   5. overtime              heures supplémentaires d'une journée
//   6. overlap               travail pendant un quart couvert par une absence
//                            approuvée (module Absences)
//   7. break_outside_shift   pause pointée hors d'une période de travail
//   8. manual_edit           pointage saisi ou corrigé par la responsable
//   9. unexplained_absence   quart prévu terminé, aucun pointage, aucune
//                            absence approuvée (une absence approuvée n'est
//                            jamais une absence non justifiée). Seulement
//                            après le premier pointage de l'employé : les
//                            quarts d'avant l'adoption du pointage ne comptent pas.
//  10. rule_violation        hors des règles : late (arrivée après la
//                            tolérance), left_early (départ avant la fin
//                            prévue, même tolérance), outside_zone, break_too_long,
//                            shift_too_long
//
// Une période encore en cours n'est pas une anomalie (départ non pointé
// seulement au-delà de la durée maximale d'un quart). Aucun texte libre dans
// details : des paramètres, affichés en français ou en anglais.
import { covers } from './presence.js';
import { localDate, type BreakRule, type PunchIssue, type WorkSession } from './time-calc.js';
import type { PlannedShift, PunchRow, TimeclockSettings } from './timeclock.js';
import type { TimesheetDay } from './timesheet.js';

export const ANOMALY_KINDS = [
  'double_punch', 'missing_end', 'open_break', 'over_scheduled', 'overtime', 'overlap',
  'break_outside_shift', 'manual_edit', 'unexplained_absence', 'rule_violation',
] as const;
export type AnomalyKind = (typeof ANOMALY_KINDS)[number];
export const RULES = ['late', 'left_early', 'outside_zone', 'break_too_long', 'shift_too_long'] as const;
export type Rule = (typeof RULES)[number];
export type Severity = 'low' | 'medium' | 'high';

// Journée plus longue que prévu : au-delà de 15 minutes
export const OVER_SCHEDULED_MINUTES = 15;

export interface DetectedAnomaly {
  kind: AnomalyKind;
  severity: Severity;
  workDate: string;
  punchId: string | null;
  shiftId: string | null;
  details: Record<string, string | number | null>;
  dedupeKey: string;
}

const MIN = 60_000;
const minutesBetween = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / MIN);

export function detectAnomalies(input: {
  userId: string;
  sessions: WorkSession[];          // toutes les périodes chargées (marges comprises)
  issues: PunchIssue[];
  punches: PunchRow[];
  shifts: PlannedShift[];           // quarts dont la date est dans la période
  days: TimesheetDay[];             // feuille de temps de la période
  rules: Map<string, BreakRule>;
  settings: TimeclockSettings;
  timeZone: string;
  period: { start: string; end: string };
  now: Date;
  trackedSince: Date | null;        // premier pointage de l'employé (null : jamais pointé)
}): DetectedAnomaly[] {
  const { userId, settings, timeZone, period, now } = input;
  const inPeriod = (date: string) => date >= period.start && date <= period.end;
  const dateOf = (at: Date) => localDate(at, timeZone);
  const found = new Map<string, DetectedAnomaly>();
  const add = (a: Omit<DetectedAnomaly, 'dedupeKey'>, key: string) => {
    if (!inPeriod(a.workDate)) return;
    const dedupeKey = `${a.kind}:${key}`;
    if (!found.has(dedupeKey)) found.set(dedupeKey, { ...a, dedupeKey });
  };
  const punchKind = new Map(input.punches.map((p) => [p.id, p.kind]));
  const maxShiftMs = settings.maxShiftHours * 3600_000;

  // 1, 2, 3, 7 : incohérences relevées en construisant les périodes
  const severityOf: Record<PunchIssue['kind'], Severity> = {
    double_punch: 'low', missing_end: 'high', open_break: 'medium', break_outside_shift: 'low',
  };
  for (const issue of input.issues) {
    add({
      kind: issue.kind, severity: severityOf[issue.kind], workDate: dateOf(issue.at), punchId: issue.punchId, shiftId: null,
      details: { at: issue.at.toISOString(), punch: punchKind.get(issue.punchId) ?? null },
    }, issue.punchId);
  }
  // 2 : dernière période encore ouverte au-delà de la durée maximale
  for (const s of input.sessions) {
    if (s.end === null && !s.abandoned && now.getTime() - s.start.getTime() > maxShiftMs) {
      add({
        kind: 'missing_end', severity: 'high', workDate: dateOf(s.start), punchId: s.startPunchId, shiftId: null,
        details: { at: s.start.toISOString(), punch: 'shift_start' },
      }, s.startPunchId);
    }
  }

  // 8 et 10 (zone) : un pointage à la fois
  for (const p of input.punches) {
    const details = { at: p.at.toISOString(), punch: p.kind };
    if (p.method === 'manual') {
      add({ kind: 'manual_edit', severity: 'low', workDate: dateOf(p.at), punchId: p.id, shiftId: null, details }, p.id);
    }
    if (p.geoStatus === 'outside') {
      add({
        kind: 'rule_violation', severity: 'medium', workDate: dateOf(p.at), punchId: p.id, shiftId: null,
        details: { ...details, rule: 'outside_zone' },
      }, `outside_zone:${p.id}`);
    }
  }

  // 10 : pauses trop longues, quarts trop longs (périodes terminées)
  for (const s of input.sessions) {
    for (const b of s.breaks) {
      const max = input.rules.get(b.breakTypeId)?.maxMinutes;
      if (b.end === null || max == null) continue;
      const length = minutesBetween(b.start, b.end);
      if (length > max) {
        add({
          kind: 'rule_violation', severity: 'low', workDate: dateOf(b.start), punchId: b.startPunchId, shiftId: null,
          details: { rule: 'break_too_long', at: b.start.toISOString(), minutes: length, maxMinutes: max },
        }, `break_too_long:${b.startPunchId}`);
      }
    }
    if (s.end !== null && s.end.getTime() - s.start.getTime() > maxShiftMs) {
      add({
        kind: 'rule_violation', severity: 'medium', workDate: dateOf(s.start), punchId: s.startPunchId, shiftId: null,
        details: { rule: 'shift_too_long', at: s.start.toISOString(), minutes: minutesBetween(s.start, s.end), maxMinutes: settings.maxShiftHours * 60 },
      }, `shift_too_long:${s.startPunchId}`);
    }
  }

  // Quarts prévus
  const grace = settings.lateGraceMinutes;
  for (const shift of input.shifts) {
    const worked = input.sessions.filter((s) => covers(s, shift, settings.earlyStartMinutes, now));
    const shiftDetails = { label: shift.label, start: shift.start.toISOString(), end: shift.end.toISOString() };
    if (shift.absence) {
      // 6 : a travaillé pendant une absence approuvée
      if (worked.length > 0) {
        add({
          kind: 'overlap', severity: 'medium', workDate: shift.workDate, punchId: worked[0]!.startPunchId, shiftId: shift.id,
          details: { ...shiftDetails, absence: shift.absence },
        }, shift.id);
      }
      continue;
    }
    if (worked.length === 0) continue;   // 9 : voir les journées plus bas
    // 10 : retard, départ hâtif (par rapport à ce quart)
    const first = worked[0]!;
    const last = worked.at(-1)!;
    const late = minutesBetween(shift.start, first.start);
    if (late > grace) {
      add({
        kind: 'rule_violation', severity: 'low', workDate: shift.workDate, punchId: first.startPunchId, shiftId: shift.id,
        details: { ...shiftDetails, rule: 'late', minutes: late },
      }, `late:${shift.id}`);
    }
    if (last.end !== null) {
      const early = minutesBetween(last.end, shift.end);
      if (early > grace) {
        add({
          kind: 'rule_violation', severity: 'low', workDate: shift.workDate, punchId: last.endPunchId, shiftId: shift.id,
          details: { ...shiftDetails, rule: 'left_early', minutes: early },
        }, `left_early:${shift.id}`);
      }
    }
  }

  // 4, 5, 9 : journées de la feuille de temps
  for (const day of input.days) {
    for (const id of day.missedShiftIds) {
      const shift = day.shifts.find((s) => s.id === id)!;
      if (!input.trackedSince || shift.start.getTime() < input.trackedSince.getTime()) continue;
      add({
        kind: 'unexplained_absence', severity: 'high', workDate: day.date, punchId: null, shiftId: id,
        details: { label: shift.label, start: shift.start.toISOString(), end: shift.end.toISOString(), minutes: minutesBetween(shift.start, shift.end) },
      }, id);
    }
    if (day.plannedMinutes > 0 && day.workedMinutes > day.plannedMinutes + OVER_SCHEDULED_MINUTES) {
      add({
        kind: 'over_scheduled', severity: 'low', workDate: day.date, punchId: null, shiftId: null,
        details: { plannedMinutes: day.plannedMinutes, workedMinutes: day.workedMinutes },
      }, `${userId}:${day.date}`);
    }
    if (day.overtimeMinutes > 0) {
      add({
        kind: 'overtime', severity: 'low', workDate: day.date, punchId: null, shiftId: null,
        details: { overtimeMinutes: day.overtimeMinutes, workedMinutes: day.workedMinutes },
      }, `${userId}:${day.date}`);
    }
  }

  return [...found.values()].sort((a, b) => a.workDate.localeCompare(b.workDate) || a.kind.localeCompare(b.kind));
}
