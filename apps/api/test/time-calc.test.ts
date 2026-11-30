// Calcul des heures (lib/time-calc.ts) : fonctions pures, sans base.
import { describe, expect, it } from 'vitest';
import {
  applyOvertime, buildSessions, clockStatus, dayTotals, localDate, payPeriod, sessionTotals, weekStart,
  type BreakRule, type CalcPunch, type PunchKind,
} from '../src/lib/time-calc.js';

const TZ = 'America/Toronto';
const MAX_SHIFT = 16 * 3600_000;
const PAUSE: BreakRule = { id: 'pause', label: 'Pause', paid: true, maxMinutes: 20 };
const REPAS: BreakRule = { id: 'repas', label: 'Repas', paid: false, maxMinutes: 60 };
const RULES = new Map([[PAUSE.id, PAUSE], [REPAS.id, REPAS]]);

let n = 0;
// Heure locale de Montréal « 2026-03-02 08:00 » → instant
const at = (local: string, offset = '-05:00') => new Date(`${local.replace(' ', 'T')}:00${offset}`);
const punch = (kind: PunchKind, when: Date, breakTypeId: string | null = null): CalcPunch =>
  ({ id: `p${++n}`, kind, at: when, breakTypeId });

describe('périodes de travail', () => {
  it('quart avec une pause payée et un repas non payé', () => {
    const { sessions, issues } = buildSessions([
      punch('shift_start', at('2026-03-02 08:00')),
      punch('break_start', at('2026-03-02 10:00'), 'pause'),
      punch('break_end', at('2026-03-02 10:15')),
      punch('break_start', at('2026-03-02 12:00'), 'repas'),
      punch('break_end', at('2026-03-02 12:30')),
      punch('shift_end', at('2026-03-02 16:00')),
    ], MAX_SHIFT);
    expect(issues).toEqual([]);
    expect(sessions).toHaveLength(1);
    const totals = sessionTotals(sessions[0]!, RULES, null);
    expect(totals.presenceSeconds).toBe(8 * 3600);
    expect(totals.paidBreakSeconds).toBe(15 * 60);
    expect(totals.unpaidBreakSeconds).toBe(30 * 60);
    expect(totals.workedSeconds).toBe(7.5 * 3600);
  });

  it('pause payée trop longue : le surplus n’est pas payé', () => {
    const { sessions } = buildSessions([
      punch('shift_start', at('2026-03-02 08:00')),
      punch('break_start', at('2026-03-02 10:00'), 'pause'),
      punch('break_end', at('2026-03-02 10:35')),      // 35 min, maximum 20
      punch('shift_end', at('2026-03-02 16:00')),
    ], MAX_SHIFT);
    const totals = sessionTotals(sessions[0]!, RULES, null);
    expect(totals.paidBreakSeconds).toBe(20 * 60);
    expect(totals.overMaxBreakSeconds).toBe(15 * 60);
    expect(totals.workedSeconds).toBe(8 * 3600 - 15 * 60);
  });

  it('ordre indépendant de l’arrivée des événements ; fin de pause et départ au même instant', () => {
    const end = at('2026-03-02 16:00');
    const { sessions, issues } = buildSessions([
      punch('shift_end', end),
      punch('break_end', end),
      punch('break_start', at('2026-03-02 15:30'), 'repas'),
      punch('shift_start', at('2026-03-02 08:00')),
    ], MAX_SHIFT);
    expect(issues).toEqual([]);
    expect(sessionTotals(sessions[0]!, RULES, null).workedSeconds).toBe(7.5 * 3600);
  });

  it('incohérences : double début, pause hors quart, départ sans arrivée', () => {
    const { sessions, issues } = buildSessions([
      punch('break_start', at('2026-03-02 07:00'), 'pause'),
      punch('shift_start', at('2026-03-02 08:00')),
      punch('shift_start', at('2026-03-02 08:01')),
      punch('shift_end', at('2026-03-02 16:00')),
      punch('shift_end', at('2026-03-02 16:01')),
    ], MAX_SHIFT);
    expect(sessions).toHaveLength(1);
    expect(issues.map((i) => i.kind)).toEqual(['break_outside_shift', 'double_punch', 'double_punch']);
  });

  it('départ pendant une pause : la pause s’arrête au départ, signalée', () => {
    const { sessions, issues } = buildSessions([
      punch('shift_start', at('2026-03-02 08:00')),
      punch('break_start', at('2026-03-02 15:00'), 'repas'),
      punch('shift_end', at('2026-03-02 16:00')),
    ], MAX_SHIFT);
    expect(issues.map((i) => i.kind)).toEqual(['open_break']);
    expect(sessionTotals(sessions[0]!, RULES, null).unpaidBreakSeconds).toBe(3600);
  });

  it('quart oublié : remplacé par le suivant après la durée maximale, compté 0', () => {
    const { sessions, issues } = buildSessions([
      punch('shift_start', at('2026-03-02 08:00')),
      punch('shift_start', at('2026-03-03 08:00')),
    ], MAX_SHIFT);
    expect(sessions).toHaveLength(2);
    expect(sessions[0]!.abandoned).toBe(true);
    expect(issues.map((i) => i.kind)).toEqual(['missing_end']);
    expect(sessionTotals(sessions[0]!, RULES, at('2026-03-03 09:00')).workedSeconds).toBe(0);
    expect(clockStatus(sessions).status).toBe('working');
  });

  it('quart ouvert au-delà de la durée maximale : hors service, rendu à part', () => {
    const { sessions } = buildSessions([punch('shift_start', at('2026-03-02 08:00'))], MAX_SHIFT);
    expect(clockStatus(sessions, at('2026-03-02 20:00'), MAX_SHIFT).status).toBe('working');
    const later = clockStatus(sessions, at('2026-03-03 08:00'), MAX_SHIFT);
    expect(later).toMatchObject({ status: 'off', session: null, stale: { startPunchId: sessions[0]!.startPunchId } });
  });

  it('période en cours : comptée jusqu’à maintenant, ou 0 pour la feuille de temps', () => {
    const { sessions } = buildSessions([
      punch('shift_start', at('2026-03-02 08:00')),
      punch('break_start', at('2026-03-02 10:00'), 'repas'),
    ], MAX_SHIFT);
    expect(clockStatus(sessions).status).toBe('on_break');
    const now = at('2026-03-02 10:20');
    expect(sessionTotals(sessions[0]!, RULES, now).workedSeconds).toBe(2 * 3600);
    expect(sessionTotals(sessions[0]!, RULES, null).workedSeconds).toBe(0);
  });
});

describe('dates locales et changements d’heure', () => {
  it('quart de nuit : compte pour le jour où il commence', () => {
    const { sessions } = buildSessions([
      punch('shift_start', at('2026-03-02 23:00')),
      punch('shift_end', at('2026-03-03 07:00')),
    ], MAX_SHIFT);
    const days = dayTotals(sessions, RULES, TZ, null);
    expect(days.map((d) => [d.date, d.workedSeconds])).toEqual([['2026-03-02', 8 * 3600]]);
  });

  it('nuit du passage à l’heure avancée : 7 h réelles de 23 h à 7 h', () => {
    // 8 mars 2026, 2 h → 3 h à Montréal
    const { sessions } = buildSessions([
      punch('shift_start', at('2026-03-07 23:00', '-05:00')),
      punch('shift_end', at('2026-03-08 07:00', '-04:00')),
    ], MAX_SHIFT);
    expect(sessionTotals(sessions[0]!, RULES, null).workedSeconds).toBe(7 * 3600);
  });

  it('date locale, semaine et période de paie', () => {
    expect(localDate(new Date('2026-03-03T03:00:00Z'), TZ)).toBe('2026-03-02');   // 22 h la veille
    expect(weekStart('2026-03-04', 0)).toBe('2026-03-01');                         // mercredi → dimanche
    expect(weekStart('2026-03-01', 0)).toBe('2026-03-01');
    expect(payPeriod('2026-01-04', '2026-01-04', 2)).toEqual({ start: '2026-01-04', end: '2026-01-17' });
    expect(payPeriod('2026-01-20', '2026-01-04', 2)).toEqual({ start: '2026-01-18', end: '2026-01-31' });
    expect(payPeriod('2025-12-31', '2026-01-04', 2)).toEqual({ start: '2025-12-21', end: '2026-01-03' });
  });
});

describe('heures supplémentaires', () => {
  const day = (date: string, hours: number) =>
    ({ date, workedSeconds: hours * 3600, paidBreakSeconds: 0, unpaidBreakSeconds: 0, regularSeconds: 0, overtimeSeconds: 0 });
  const rules = { weeklyHours: 40, dailyHours: null, weekStartsOn: 0 };

  it('au-delà de 40 h dans la semaine : les dernières heures', () => {
    // Dimanche 1er mars → samedi 7 mars : 5 × 9 h = 45 h
    const result = applyOvertime(['2026-03-01', '2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05']
      .map((d) => day(d, 9)), rules);
    expect(result.map((d) => d.overtimeSeconds / 3600)).toEqual([0, 0, 0, 0, 5]);
    expect(result.map((d) => d.regularSeconds / 3600)).toEqual([9, 9, 9, 9, 4]);
  });

  it('le compteur repart à zéro chaque semaine', () => {
    const result = applyOvertime([day('2026-03-07', 38), day('2026-03-08', 8)], rules);   // samedi, puis dimanche
    expect(result.map((d) => d.overtimeSeconds)).toEqual([0, 0]);
  });

  it('seuil quotidien facultatif, sans compter deux fois', () => {
    const result = applyOvertime([day('2026-03-01', 10), day('2026-03-02', 8)], { ...rules, dailyHours: 8 });
    expect(result.map((d) => [d.regularSeconds / 3600, d.overtimeSeconds / 3600])).toEqual([[8, 2], [8, 0]]);
  });
});
