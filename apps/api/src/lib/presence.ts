// Présence d'un employé maintenant (tableau de bord de la responsable), à
// partir de ses périodes de travail (time-calc.ts) et de son horaire prévu.
// Fonction pure, testée dans presence.test.ts.
//
// Statuts, du plus urgent au plus calme :
//   incomplete  quart resté ouvert au-delà de la durée maximale, ou départ
//               non pointé (hier ou aujourd'hui)
//   late        quart prévu commencé (tolérance passée), aucun pointage
//   absent      quart prévu terminé, aucun pointage
//   on_break    en pause
//   working     en service
//   done        a travaillé aujourd'hui, quart terminé
//   upcoming    quart prévu plus tard aujourd'hui
//   away        en congé : quart du jour couvert par une absence approuvée
//               (module Absences), donc pas attendu
//   off         ni prévu ni pointé aujourd'hui
import { addDays, clockStatus, localDate, sessionTotals, toMinutes, type BreakRule, type WorkSession } from './time-calc.js';
import type { PlannedShift } from './timeclock.js';

export const PRESENCE_STATUSES = ['incomplete', 'late', 'absent', 'on_break', 'working', 'done', 'upcoming', 'away', 'off'] as const;
export type PresenceStatus = (typeof PRESENCE_STATUSES)[number];

export interface PresenceRules {
  timeZone: string;
  lateGraceMinutes: number;
  earlyStartMinutes: number;
  maxShiftHours: number;
}

export interface Presence {
  status: PresenceStatus;
  since: Date | null;                 // début du quart, de la pause, ou fin du dernier quart
  plannedShift: PlannedShift | null;  // le quart qui concerne maintenant
  workedTodayMinutes: number;
  lateMinutes: number | null;         // arrivée après le début prévu (au-delà de la tolérance)
  currentBreak: { breakTypeId: string; start: Date; overMax: boolean } | null;
}

const MIN = 60_000;

// Une période de travail couvre-t-elle (au moins en partie) ce quart prévu ?
// (aussi utilisé par les feuilles de temps : absences)
export const covers = (s: WorkSession, shift: PlannedShift, early: number, now: Date) =>
  s.start.getTime() <= shift.end.getTime() && (s.end ?? now).getTime() >= shift.start.getTime() - early * MIN;

export function presenceOf(sessions: WorkSession[], allShifts: PlannedShift[], rules: Map<string, BreakRule>,
  r: PresenceRules, now: Date): Presence {
  const today = localDate(now, r.timeZone);
  // Quarts couverts par une absence approuvée : pas attendus
  const shifts = allShifts.filter((s) => !s.absence);
  const yesterday = addDays(today, -1);
  const t = now.getTime();
  // Quart ouvert depuis plus que la durée maximale : rendu à part (stale), incomplet
  const state = clockStatus(sessions, now, r.maxShiftHours * 3600_000);
  const recent = sessions.filter((s) => localDate(s.start, r.timeZone) >= yesterday);
  const todays = sessions.filter((s) => localDate(s.start, r.timeZone) === today);
  const worked = todays.reduce((sum, s) => sum + sessionTotals(s, rules, now).workedSeconds, 0);

  // Quarts qui concernent aujourd'hui : ceux d'aujourd'hui, et celui d'hier encore en cours (nuit)
  const relevant = shifts.filter((s) => s.workDate === today || (s.workDate === yesterday && s.end.getTime() > t));
  const current = relevant.find((s) => t >= s.start.getTime() - r.earlyStartMinutes * MIN && t <= s.end.getTime());
  const next = relevant.find((s) => s.start.getTime() > t);
  const missed = relevant.filter((s) => t > s.start.getTime() + r.lateGraceMinutes * MIN
    && !sessions.some((w) => covers(w, s, r.earlyStartMinutes, now)));

  // Retard d'arrivée : période en cours (ou du jour) rattachée à son quart prévu
  const session = state.session ?? todays.at(-1) ?? null;
  const matched = session ? relevant.find((s) => covers(session, s, r.earlyStartMinutes, now)) : undefined;
  const late = session && matched ? Math.floor((session.start.getTime() - matched.start.getTime()) / MIN) : null;

  const base = {
    workedTodayMinutes: toMinutes(worked),
    lateMinutes: late !== null && late > r.lateGraceMinutes ? late : null,
    currentBreak: null as Presence['currentBreak'],
  };

  if (state.session) {
    const open = state.openBreak;
    const rule = open ? rules.get(open.breakTypeId) : undefined;
    const currentBreak = open ? {
      breakTypeId: open.breakTypeId, start: open.start,
      overMax: rule?.maxMinutes != null && t - open.start.getTime() > rule.maxMinutes * MIN,
    } : null;
    const status: PresenceStatus = state.status === 'on_break' ? 'on_break' : 'working';
    return { ...base, status, since: open?.start ?? state.session.start, plannedShift: matched ?? current ?? null, currentBreak };
  }
  const abandoned = state.stale ?? recent.find((s) => s.abandoned);
  if (abandoned) return { ...base, status: 'incomplete', since: abandoned.start, plannedShift: current ?? null };
  const lastMissed = missed.at(-1);
  if (lastMissed && lastMissed.end.getTime() > t) return { ...base, status: 'late', since: lastMissed.start, plannedShift: lastMissed };
  if (lastMissed && todays.length === 0) return { ...base, status: 'absent', since: lastMissed.start, plannedShift: lastMissed };
  const lastDone = todays.at(-1);
  if (lastDone) return { ...base, status: 'done', since: lastDone.end, plannedShift: matched ?? null };
  // Attendu : quart plus tard, ou commencé depuis moins que la tolérance
  const expected = next ?? current;
  if (expected) return { ...base, status: 'upcoming', since: null, plannedShift: expected };
  const away = allShifts.find((s) => s.absence && s.workDate === today);
  if (away) return { ...base, status: 'away', since: null, plannedShift: away };
  return { ...base, status: 'off', since: null, plannedShift: null };
}
