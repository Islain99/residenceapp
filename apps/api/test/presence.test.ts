// Présence d'un employé (lib/presence.ts) : fonction pure, sans base.
import { describe, expect, it } from 'vitest';
import { presenceOf } from '../src/lib/presence.js';
import { buildSessions, type BreakRule, type CalcPunch, type PunchKind } from '../src/lib/time-calc.js';
import type { PlannedShift } from '../src/lib/timeclock.js';

const RULES = { timeZone: 'America/Toronto', lateGraceMinutes: 5, earlyStartMinutes: 30, maxShiftHours: 16 };
const REPAS: BreakRule = { id: 'repas', label: 'Repas', paid: false, maxMinutes: 60 };
const BREAKS = new Map([[REPAS.id, REPAS]]);
const at = (local: string) => new Date(`${local.replace(' ', 'T')}:00-05:00`);
let n = 0;
const p = (kind: PunchKind, when: string, breakTypeId: string | null = null): CalcPunch => ({ id: `p${++n}`, kind, at: at(when), breakTypeId });
const JOUR: PlannedShift = { id: 's1', label: 'Jour', workDate: '2026-03-02', start: at('2026-03-02 07:00'), end: at('2026-03-02 15:00'), absence: null };

const presence = (punches: CalcPunch[], shifts: PlannedShift[], now: string) =>
  presenceOf(buildSessions(punches, 16 * 3600_000).sessions, shifts, BREAKS, RULES, at(now));

describe('présence maintenant', () => {
  it('prévu plus tard, puis en retard, puis absent', () => {
    expect(presence([], [JOUR], '2026-03-02 06:00').status).toBe('upcoming');
    expect(presence([], [JOUR], '2026-03-02 07:03').status).toBe('upcoming');     // tolérance de 5 min
    expect(presence([], [JOUR], '2026-03-02 07:10')).toMatchObject({ status: 'late', plannedShift: { id: 's1' } });
    expect(presence([], [JOUR], '2026-03-02 15:30').status).toBe('absent');
    expect(presence([], [], '2026-03-02 10:00').status).toBe('off');
  });

  it('en service avec le retard d’arrivée, en pause (durée maximale dépassée), terminé', () => {
    const start = [p('shift_start', '2026-03-02 07:20')];
    expect(presence(start, [JOUR], '2026-03-02 09:20')).toMatchObject({ status: 'working', lateMinutes: 20, workedTodayMinutes: 120 });
    const onBreak = [...start, p('break_start', '2026-03-02 11:00', 'repas')];
    expect(presence(onBreak, [JOUR], '2026-03-02 12:30')).toMatchObject({ status: 'on_break', currentBreak: { overMax: true } });
    const done = [...onBreak, p('break_end', '2026-03-02 11:30'), p('shift_end', '2026-03-02 15:00')];
    expect(presence(done, [JOUR], '2026-03-02 16:00')).toMatchObject({ status: 'done', workedTodayMinutes: 430 });
  });

  it('arrivée un peu avant le quart : pas de retard', () => {
    expect(presence([p('shift_start', '2026-03-02 06:50')], [JOUR], '2026-03-02 08:00')).toMatchObject({ status: 'working', lateMinutes: null });
  });

  it('incomplet : quart ouvert depuis trop longtemps, ou départ non pointé hier', () => {
    expect(presence([p('shift_start', '2026-03-01 07:00')], [], '2026-03-02 08:00').status).toBe('incomplete');
    const forgotten = [p('shift_start', '2026-03-01 07:00'), p('shift_start', '2026-03-02 07:00')];
    expect(presence(forgotten, [JOUR], '2026-03-02 08:00').status).toBe('working');   // en service : prioritaire
    const forgottenThenDone = [...forgotten, p('shift_end', '2026-03-02 15:00')];
    expect(presence(forgottenThenDone, [JOUR], '2026-03-02 16:00').status).toBe('incomplete');
  });

  it('en congé : quart couvert par une absence approuvée, ni retard ni absence', () => {
    const conge: PlannedShift = { ...JOUR, absence: 'vacation' };
    expect(presence([], [conge], '2026-03-02 06:00')).toMatchObject({ status: 'away', plannedShift: { id: 's1', absence: 'vacation' } });
    expect(presence([], [conge], '2026-03-02 10:00').status).toBe('away');
    expect(presence([], [conge], '2026-03-02 16:00').status).toBe('away');
  });

  it('quart de nuit commencé hier : en service ce matin', () => {
    const nuit: PlannedShift = { id: 's2', label: 'Nuit', workDate: '2026-03-01', start: at('2026-03-01 23:00'), end: at('2026-03-02 07:00'), absence: null };
    expect(presence([p('shift_start', '2026-03-01 22:55')], [nuit], '2026-03-02 05:00')).toMatchObject({ status: 'working', plannedShift: { id: 's2' } });
    expect(presence([], [nuit], '2026-03-02 05:00').status).toBe('late');
  });
});
