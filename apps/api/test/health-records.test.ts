// Profil de santé : complet pour l'infirmière et la responsable, alertes
// seulement pour les préposés ; historique des modifications ; conflits.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { App } from '../src/app.js';
import { buildTestApp, caller, ensureResidenceB, loginAll, RESIDENCE_A, seedIds, testResident } from './helpers.js';

let app: App;
let call: ReturnType<typeof caller>;
let ids: Awaited<ReturnType<typeof seedIds>>;
let residentId: string;

const profile = (extra: object = {}) => ({
  allergies: 'Pénicilline', diagnoses: 'Diabète type 2, hypertension', physician: 'Dre Tremblay, 514 555-0100',
  pharmacy: 'Pharmacie du Parc', careLevel: 'C', cpr: false, careLevelDate: '2026-01-15', mobility: 'aid',
  diet: 'Purée, liquides épaissis', fallRisk: true, wanderingRisk: false, swallowingRisk: true,
  otherAlerts: null, version: 0, ...extra,
});

beforeAll(async () => {
  app = await buildTestApp();
  await ensureResidenceB(app);
  call = caller(app, await loginAll(app, ['responsable', 'infirmiere', 'prepose1', 'prepose-b']));
  ids = await seedIds(app);
  // Un résident fictif propre à ce fichier (les fichiers de tests tournent en parallèle)
  residentId = await testResident(app, '115');
});

afterAll(async () => { await app.close(); });

describe('profil complet', () => {
  it('vide au départ (version 0) ; réservé à l’infirmière et à la responsable', async () => {
    const empty = await call('infirmiere', 'GET', `/residents/${residentId}/health`);
    expect(empty.statusCode).toBe(200);
    expect(empty.json()).toMatchObject({ version: 0, allergies: null, fallRisk: false, updatedBy: null });
    expect((await call('prepose1', 'GET', `/residents/${residentId}/health`)).statusCode).toBe(403);
    expect((await call('prepose1', 'PUT', `/residents/${residentId}/health`, profile())).statusCode).toBe(403);
  });

  it('enregistré, puis modifié avec historique ; audit sans contenu clinique', async () => {
    const created = await call('infirmiere', 'PUT', `/residents/${residentId}/health`, profile());
    expect(created.statusCode, created.body).toBe(200);
    expect(created.json()).toMatchObject({ version: 1, allergies: 'Pénicilline', careLevel: 'C', cpr: false, updatedBy: { id: ids.userId('infirmiere') } });

    const updated = await call('responsable', 'PUT', `/residents/${residentId}/health`, profile({ allergies: 'Pénicilline, arachides', version: 1 }));
    expect(updated.json()).toMatchObject({ version: 2, allergies: 'Pénicilline, arachides', versionCount: 1 });

    const history = await call('responsable', 'GET', `/residents/${residentId}/health/history`);
    expect(history.json()).toHaveLength(1);
    expect(history.json()[0]).toMatchObject({ version: 1, editedBy: { id: ids.userId('responsable') }, previous: { allergies: 'Pénicilline' } });

    const logs = await app.db.selectFrom('audit_log').select(['action', 'details'])
      .where('entity', '=', 'health_profile').where('entity_id', '=', residentId).orderBy('id').execute();
    expect(logs.map((l) => l.action)).toEqual(['view', 'create', 'update', 'view']);
    expect(logs[2]!.details).toEqual({ fields: ['allergies'] });
    expect(JSON.stringify(logs)).not.toContain('Pénicilline');
  });

  it('version périmée : 409, rien n’est écrasé', async () => {
    const stale = await call('infirmiere', 'PUT', `/residents/${residentId}/health`, profile({ allergies: 'Aucune', version: 1 }));
    expect(stale.statusCode).toBe(409);
    expect(stale.json().error).toBe('health_conflict');
    expect((await call('infirmiere', 'GET', `/residents/${residentId}/health`)).json().allergies).toBe('Pénicilline, arachides');
  });

  it('valeurs refusées : niveau de soins ou mobilité inconnus', async () => {
    const errors = await Promise.all([
      call('infirmiere', 'PUT', `/residents/${residentId}/health`, profile({ careLevel: 'E', version: 2 })),
      call('infirmiere', 'PUT', `/residents/${residentId}/health`, profile({ mobility: 'vole', version: 2 })),
    ]);
    expect(errors.map((r) => r.statusCode)).toEqual([400, 400]);
  });

  it('une autre résidence ne voit pas ce résident', async () => {
    expect((await call('prepose-b', 'GET', `/health-alerts?residentId=${residentId}`)).json()).toEqual([]);
    const other = await call('prepose-b', 'GET', `/residents/${residentId}/medications`);
    expect(other.statusCode).toBe(404);
  });
});

describe('alertes', () => {
  it('préposé : alertes sans diagnostics, médecin ni pharmacie', async () => {
    const res = await call('prepose1', 'GET', `/health-alerts?residentId=${residentId}`);
    expect(res.statusCode).toBe(200);
    const [alert] = res.json();
    expect(alert).toMatchObject({
      resident: { id: residentId }, allergies: 'Pénicilline, arachides', careLevel: 'C', cpr: false,
      mobility: 'aid', diet: 'Purée, liquides épaissis', fallRisk: true, swallowingRisk: true,
    });
    expect(alert).not.toHaveProperty('diagnoses');
    expect(alert).not.toHaveProperty('physician');
    expect(alert).not.toHaveProperty('pharmacy');
  });

  it('liste de la résidence : seulement les résidents actuels qui ont une alerte', async () => {
    const all = (await call('prepose1', 'GET', '/health-alerts')).json() as { resident: { id: string } }[];
    expect(all.some((a) => a.resident.id === residentId)).toBe(true);
  });

  it('module masqué pour une personne : alertes refusées', async () => {
    const exception = await app.db.insertInto('user_features')
      .values({ residence_id: RESIDENCE_A, user_id: ids.userId('prepose1'), feature: 'health', level: 'off' })
      .returning('id').executeTakeFirstOrThrow();
    app.features.invalidate(RESIDENCE_A);
    try {
      const res = await call('prepose1', 'GET', '/health-alerts');
      expect(res.statusCode).toBe(403);
      expect(res.json()).toMatchObject({ error: 'feature_disabled', feature: 'health' });
    } finally {
      await app.db.updateTable('user_features').set({ revoked_at: new Date(), revoke_reason: 'removed' })
        .where('id', '=', exception.id).execute();
      app.features.invalidate(RESIDENCE_A);
    }
  });
});
