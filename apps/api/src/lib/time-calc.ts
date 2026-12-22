// Calcul des heures de travail (pointage, migration 0020). Seul endroit où
// les heures sont calculées : page de l'employé, présences, feuilles de
// temps, rapports et exports utilisent ces fonctions, et donnent donc
// toujours les mêmes chiffres.
//
// Fonctions pures (aucun accès à la base), testées dans time-calc.test.ts.
//
// Règles :
//   * Une période de travail va d'un début de quart à la fin de quart qui
//     suit ; les pauses s'y placent.
//   * Heures travaillées = présence − pauses non payées. Une pause payée
//     au-delà de sa durée maximale : le surplus n'est pas payé.
//   * Une période appartient à la date LOCALE (fuseau de la résidence) de
//     son début, comme un quart de l'horaire : une nuit compte pour le jour
//     où elle commence. Les durées se calculent sur les instants réels :
//     les changements d'heure sont donc justes.
//   * Heures supplémentaires : au-delà du seuil quotidien (s'il y en a un),
//     puis au-delà du seuil de la semaine (40 h) ; ce sont les dernières
//     heures de la semaine qui deviennent supplémentaires.
//   * Un pointage incohérent (double début, pause hors d'un quart…) est
//     ignoré pour le calcul et signalé (issues), pour les anomalies.

export const PUNCH_KINDS = ['shift_start', 'shift_end', 'break_start', 'break_end'] as const;
export type PunchKind = (typeof PUNCH_KINDS)[number];

export interface CalcPunch {
  id: string;
  kind: PunchKind;
  at: Date;
  breakTypeId: string | null;
}

export interface BreakRule {
  id: string;
  label: string;
  paid: boolean;
  maxMinutes: number | null;
}

export interface BreakSpan {
  breakTypeId: string;
  start: Date;
  end: Date | null;          // null : pause en cours (ou jamais terminée)
  startPunchId: string;
  endPunchId: string | null;
}

export interface WorkSession {
  start: Date;
  end: Date | null;          // null : en cours, ou départ jamais pointé
  startPunchId: string;
  endPunchId: string | null;
  // Quart resté ouvert (départ jamais pointé) : un nouveau début de quart
  // l'a remplacé après la durée maximale d'un quart
  abandoned: boolean;
  breaks: BreakSpan[];
}

export type IssueKind = 'double_punch' | 'missing_end' | 'open_break' | 'break_outside_shift';
export interface PunchIssue { kind: IssueKind; punchId: string; at: Date }

export type ClockStatus = 'off' | 'working' | 'on_break';

// Ordre de deux événements au même instant : on termine avant de commencer
const SAME_INSTANT_ORDER: Record<PunchKind, number> = { break_end: 0, shift_end: 1, shift_start: 2, break_start: 3 };

export function sortPunches<T extends CalcPunch>(punches: T[]): T[] {
  return [...punches].sort((a, b) => a.at.getTime() - b.at.getTime() || SAME_INSTANT_ORDER[a.kind] - SAME_INSTANT_ORDER[b.kind]);
}

// Événements (valides, d'une personne) → périodes de travail et incohérences
export function buildSessions(punches: CalcPunch[], maxShiftMs: number): { sessions: WorkSession[]; issues: PunchIssue[] } {
  const sessions: WorkSession[] = [];
  const issues: PunchIssue[] = [];
  let current: WorkSession | null = null;
  const openBreak = () => current?.breaks.find((b) => b.end === null) ?? null;

  for (const p of sortPunches(punches)) {
    switch (p.kind) {
      case 'shift_start': {
        if (current) {
          // Quart précédent jamais fermé : remplacé s'il est trop ancien,
          // sinon double pointage (ignoré)
          if (p.at.getTime() - current.start.getTime() < maxShiftMs) {
            issues.push({ kind: 'double_punch', punchId: p.id, at: p.at });
            break;
          }
          current.abandoned = true;
          issues.push({ kind: 'missing_end', punchId: current.startPunchId, at: current.start });
          const pending = openBreak();
          if (pending) issues.push({ kind: 'open_break', punchId: pending.startPunchId, at: pending.start });
        }
        current = { start: p.at, end: null, startPunchId: p.id, endPunchId: null, abandoned: false, breaks: [] };
        sessions.push(current);
        break;
      }
      case 'break_start': {
        if (!current) issues.push({ kind: 'break_outside_shift', punchId: p.id, at: p.at });
        else if (openBreak()) issues.push({ kind: 'double_punch', punchId: p.id, at: p.at });
        else current.breaks.push({ breakTypeId: p.breakTypeId!, start: p.at, end: null, startPunchId: p.id, endPunchId: null });
        break;
      }
      case 'break_end': {
        const pending = openBreak();
        if (pending) { pending.end = p.at; pending.endPunchId = p.id; }
        else issues.push({ kind: current ? 'double_punch' : 'break_outside_shift', punchId: p.id, at: p.at });
        break;
      }
      case 'shift_end': {
        if (!current) { issues.push({ kind: 'double_punch', punchId: p.id, at: p.at }); break; }
        const pending = openBreak();
        if (pending) {
          // Départ pendant une pause sans fin de pause : la pause s'arrête au départ
          issues.push({ kind: 'open_break', punchId: pending.startPunchId, at: pending.start });
          pending.end = p.at;
        }
        current.end = p.at;
        current.endPunchId = p.id;
        current = null;
        break;
      }
    }
  }
  return { sessions, issues };
}

// État actuel d'une personne : dernière période encore ouverte. Avec « now »
// et la durée maximale d'un quart : une période ouverte depuis plus longtemps
// n'est plus en cours (départ jamais pointé) ; elle est rendue à part (stale)
// et l'employé, hors service, peut commencer un nouveau quart.
export function clockStatus(sessions: WorkSession[], now?: Date, maxShiftMs?: number): {
  status: ClockStatus; session: WorkSession | null; openBreak: BreakSpan | null; stale: WorkSession | null;
} {
  const last = sessions.at(-1);
  if (!last || last.end !== null || last.abandoned) return { status: 'off', session: null, openBreak: null, stale: null };
  if (now && maxShiftMs !== undefined && now.getTime() - last.start.getTime() > maxShiftMs) {
    return { status: 'off', session: null, openBreak: null, stale: last };
  }
  const pending = last.breaks.find((b) => b.end === null) ?? null;
  return { status: pending ? 'on_break' : 'working', session: last, openBreak: pending, stale: null };
}

export interface SessionTotals {
  presenceSeconds: number;      // du début à la fin (ou jusqu'à « until »)
  workedSeconds: number;        // présence − pauses non payées
  paidBreakSeconds: number;
  unpaidBreakSeconds: number;
  overMaxBreakSeconds: number;  // partie non payée des pauses payées trop longues
}

const seconds = (from: Date, to: Date) => Math.max(0, (to.getTime() - from.getTime()) / 1000);

// Totaux d'une période. Encore ouverte : comptée jusqu'à « until » (page de
// l'employé, présences) ; null : comptée pour 0 (feuille de temps, tant que
// le départ n'est pas corrigé). Période abandonnée : toujours 0.
export function sessionTotals(session: WorkSession, rules: Map<string, BreakRule>, until: Date | null): SessionTotals {
  const zero = { presenceSeconds: 0, workedSeconds: 0, paidBreakSeconds: 0, unpaidBreakSeconds: 0, overMaxBreakSeconds: 0 };
  const end = session.end ?? (session.abandoned ? null : until);
  if (!end) return zero;
  const presence = seconds(session.start, end);
  let paid = 0;
  let unpaid = 0;
  let overMax = 0;
  for (const b of session.breaks) {
    // Pause bornée à la période de travail
    const start = new Date(Math.max(b.start.getTime(), session.start.getTime()));
    const stop = new Date(Math.min((b.end ?? end).getTime(), end.getTime()));
    const length = seconds(start, stop);
    const rule = rules.get(b.breakTypeId);
    if (rule?.paid) {
      const allowed = rule.maxMinutes === null ? length : Math.min(length, rule.maxMinutes * 60);
      paid += allowed;
      overMax += length - allowed;
    } else {
      unpaid += length;
    }
  }
  unpaid += overMax;
  return {
    presenceSeconds: presence,
    workedSeconds: Math.max(0, presence - unpaid),
    paidBreakSeconds: paid,
    unpaidBreakSeconds: unpaid,
    overMaxBreakSeconds: overMax,
  };
}

// ---------------------------------------------------------------------
// Dates locales
// ---------------------------------------------------------------------
const dateFormats = new Map<string, Intl.DateTimeFormat>();

// Date locale AAAA-MM-JJ d'un instant dans un fuseau (America/Toronto…)
export function localDate(at: Date, timeZone: string): string {
  let format = dateFormats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
    dateFormats.set(timeZone, format);
  }
  return format.format(at);   // en-CA : AAAA-MM-JJ
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();   // 0 = dimanche

// Premier jour de la semaine qui contient « date » (weekStartsOn : 0 = dimanche)
export function weekStart(date: string, weekStartsOn: number): string {
  return addDays(date, -((weekday(date) - weekStartsOn + 7) % 7));
}

export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

// Période de paie qui contient « date » : commence à anchor + n × weeks semaines
export function payPeriod(date: string, anchor: string, weeks: number): { start: string; end: string } {
  const length = weeks * 7;
  const offset = ((daysBetween(anchor, date) % length) + length) % length;
  const start = addDays(date, -offset);
  return { start, end: addDays(start, length - 1) };
}

// ---------------------------------------------------------------------
// Journées et heures supplémentaires
// ---------------------------------------------------------------------
export interface DayTotals {
  date: string;
  workedSeconds: number;
  paidBreakSeconds: number;
  unpaidBreakSeconds: number;
  regularSeconds: number;
  overtimeSeconds: number;
}

export interface OvertimeRules {
  weeklyHours: number;          // 40
  dailyHours: number | null;    // facultatif
  weekStartsOn: number;         // 0 = dimanche
}

// Périodes → totaux par date locale de début (sans heures supplémentaires)
export function dayTotals(sessions: WorkSession[], rules: Map<string, BreakRule>, timeZone: string, until: Date | null): DayTotals[] {
  const days = new Map<string, DayTotals>();
  for (const session of sessions) {
    const date = localDate(session.start, timeZone);
    const totals = sessionTotals(session, rules, until);
    const day = days.get(date) ?? {
      date, workedSeconds: 0, paidBreakSeconds: 0, unpaidBreakSeconds: 0, regularSeconds: 0, overtimeSeconds: 0,
    };
    day.workedSeconds += totals.workedSeconds;
    day.paidBreakSeconds += totals.paidBreakSeconds;
    day.unpaidBreakSeconds += totals.unpaidBreakSeconds;
    days.set(date, day);
  }
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
}

// Répartit les heures de chaque jour en régulières et supplémentaires.
// « days » doit contenir des semaines COMPLÈTES (depuis leur premier jour) :
// sinon les heures d'avant la période ne comptent pas dans le seuil de la
// semaine. Les jours sont traités dans l'ordre.
export function applyOvertime(days: DayTotals[], rules: OvertimeRules): DayTotals[] {
  const weekly = rules.weeklyHours * 3600;
  const daily = rules.dailyHours === null ? Infinity : rules.dailyHours * 3600;
  const regularInWeek = new Map<string, number>();
  return [...days].sort((a, b) => a.date.localeCompare(b.date)).map((day) => {
    const week = weekStart(day.date, rules.weekStartsOn);
    const before = regularInWeek.get(week) ?? 0;
    const dailyRegular = Math.min(day.workedSeconds, daily);
    const regular = Math.max(0, Math.min(dailyRegular, weekly - before));
    regularInWeek.set(week, before + regular);
    return { ...day, regularSeconds: regular, overtimeSeconds: day.workedSeconds - regular };
  });
}

// Secondes → minutes entières (affichage, feuilles de temps)
export const toMinutes = (s: number) => Math.round(s / 60);
