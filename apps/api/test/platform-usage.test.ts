// Utilisation de la plateforme : activité par jour, comparaison avec la
// période précédente, usage des modules par résidence (et modules masqués),
// adoption par rôle. Administration de la plateforme seulement ; des chiffres,
// jamais de contenu.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { App } from '../src/app.js';
import { USAGE_MODULES } from '../src/routes/platform-usage.js';
import { buildTestApp, caller, loginAll, RESIDENCE_A } from './helpers.js';

let app: App;
let call: ReturnType<typeof caller>;

beforeAll(async () => {
  app = await buildTestApp();
  call = caller(app, await loginAll(app, ['admin', 'responsable']));
});

afterAll(async () => {
  await app.close();
});

describe('utilisation', () => {
  it('toutes les résidences : un point par jour, totaux, modules, adoption', async () => {
    const res = await call('admin', 'GET', '/platform/usage');
    expect(res.statusCode, res.body).toBe(200);
    const u = res.json();
    expect(u.days).toBe(30);
    expect(u.activity).toHaveLength(30);
    expect(u.activity[29].date).toBe(u.to);
    expect(u.activity[0].date).toBe(u.from);
    expect(u.activity.reduce((n: number, d: { notes: number }) => n + d.notes, 0)).toBe(u.totals.notes);
    expect(u.activity.reduce((n: number, d: { logins: number }) => n + d.logins, 0)).toBe(u.totals.logins);
    expect(u.totals.notes).toBeGreaterThan(0);
    expect(u.totals.activeUsers).toBeGreaterThan(0);
    expect(Math.max(...u.activity.map((d: { activeUsers: number }) => d.activeUsers))).toBeLessThanOrEqual(u.totals.activeUsers);

    const a = u.modules.find((m: { residenceId: string }) => m.residenceId === RESIDENCE_A);
    expect(Object.keys(a.counts).sort()).toEqual(USAGE_MODULES.map((m) => m.key).sort());
    expect(a.counts.notes).toBeGreaterThan(0);
    expect(a.hidden).toEqual(expect.any(Array));

    expect(u.adoption.map((r: { role: string }) => r.role)).toEqual(['prepose', 'infirmiere', 'responsable', 'intervenant']);
    for (const r of u.adoption) {
      expect(r.active7).toBeLessThanOrEqual(r.active30);
      expect(r.active30 + r.never).toBeLessThanOrEqual(r.total);
    }
    // La responsable vient de se connecter
    expect(u.adoption.find((r: { role: string }) => r.role === 'responsable').active7).toBeGreaterThanOrEqual(1);
  });

  it('une résidence, 90 jours ; refusé hors de l’administration de la plateforme', async () => {
    const u = (await call('admin', 'GET', `/platform/usage?days=90&residenceId=${RESIDENCE_A}`)).json();
    expect(u.activity).toHaveLength(90);
    expect(u.modules.map((m: { residenceId: string }) => m.residenceId)).toEqual([RESIDENCE_A]);
    expect(u.timezone).toBe('America/Toronto');
    expect((await call('admin', 'GET', '/platform/usage?days=7')).statusCode).toBe(400);
    expect((await call('admin', 'GET', `/platform/usage?residenceId=${crypto.randomUUID()}`)).statusCode).toBe(404);
    expect((await call('responsable', 'GET', '/platform/usage')).statusCode).toBe(403);
  });
});
