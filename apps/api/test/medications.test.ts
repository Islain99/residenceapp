// Médicaments et feuille d'administration (FADM) : liste, corrections avec
// historique, arrêt, doses prévues du jour, inscription unique, annulation.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import type { App } from '../src/app.js';
import { buildTestApp, caller, ensureResidenceB, loginAll, RESIDENCE_A, seedIds, testResident } from './helpers.js';

let app: App;
let call: ReturnType<typeof caller>;
let ids: Awaited<ReturnType<typeof seedIds>>;
let residentId: string;
let localNow: string;     // HH:MM, heure de la résidence
let today: string;
let tomorrow: string;

const med = (extra: object = {}) => ({
  name: 'Metformine 500 mg', dose: '1 comprimé', route: 'oral', times: [localNow], startDate: '2026-01-01',
  instructions: 'Avec le repas', prescriber: 'Dre Tremblay', ...extra,
});

async function create(extra: object = {}) {
  const res = await call('infirmiere', 'POST', `/residents/${residentId}/medications`, med(extra));
  expect(res.statusCode, res.body).toBe(201);
  return res.json();
}

async function doseOf(medicationId: string, date = today) {
  const mar = await call('prepose1', 'GET', `/mar?date=${date}&residentId=${residentId}`);
  expect(mar.statusCode, mar.body).toBe(200);
  return mar.json().doses.find((d: { medication: { id: string } }) => d.medication.id === medicationId);
}

beforeAll(async () => {
  app = await buildTestApp();
  await ensureResidenceB(app);
  call = caller(app, await loginAll(app, ['responsable', 'infirmiere', 'prepose1', 'prepose2', 'prepose-b']));
  ids = await seedIds(app);
  // Un résident fictif propre à ce fichier (les fichiers de tests tournent en parallèle)
  residentId = await testResident(app, '114');
  const { rows } = await sql<{ now: string; today: string; tomorrow: string }>`
    SELECT to_char(now() AT TIME ZONE timezone, 'HH24:MI') AS now,
           (now() AT TIME ZONE timezone)::date::text AS today,
           ((now() AT TIME ZONE timezone)::date + 1)::text AS tomorrow
    FROM residences WHERE id = ${RESIDENCE_A}`.execute(app.db);
  ({ now: localNow, today, tomorrow } = rows[0]!);
});

afterAll(async () => { await app.close(); });

describe('médicaments', () => {
  it('infirmière : ajoute ; préposé : consulte sans modifier', async () => {
    const m = await create();
    expect(m).toMatchObject({
      name: 'Metformine 500 mg', times: [localNow], asNeeded: false, status: 'active',
      resident: { id: residentId }, createdBy: { id: ids.userId('infirmiere') }, versionCount: 0,
    });
    const list = await call('prepose1', 'GET', `/residents/${residentId}/medications`);
    expect(list.json().map((x: { id: string }) => x.id)).toContain(m.id);
    expect((await call('prepose1', 'POST', `/residents/${residentId}/medications`, med())).statusCode).toBe(403);
    expect((await call('prepose1', 'PATCH', `/medications/${m.id}`, { dose: '2 comprimés' })).statusCode).toBe(403);
  });

  it('refuse : sans heure (et pas au besoin), fin avant le début, heure mal écrite', async () => {
    const errors = await Promise.all([
      call('infirmiere', 'POST', `/residents/${residentId}/medications`, med({ times: [] })),
      call('infirmiere', 'POST', `/residents/${residentId}/medications`, med({ endDate: '2025-12-31' })),
      call('infirmiere', 'POST', `/residents/${residentId}/medications`, med({ times: ['8h00'] })),
    ]);
    expect(errors.map((r) => r.statusCode)).toEqual([400, 400, 400]);
    expect(errors.slice(0, 2).map((r) => r.json().error)).toEqual(['times_required', 'invalid_end_date']);
  });

  it('correction : l’état précédent est gardé ; heures triées sans doublon', async () => {
    const m = await create({ times: ['20:00', '08:00'] });
    const fixed = await call('infirmiere', 'PATCH', `/medications/${m.id}`, { dose: '2 comprimés', times: ['20:00', '08:00', '08:00'] });
    expect(fixed.json()).toMatchObject({ dose: '2 comprimés', times: ['08:00', '20:00'], versionCount: 1 });
    const detail = await call('prepose1', 'GET', `/medications/${m.id}`);
    expect(detail.json().versions[0].previous).toMatchObject({ dose: '1 comprimé' });
  });

  it('arrêt : motif obligatoire ; un médicament cessé ne se modifie plus', async () => {
    const m = await create({ times: ['09:00'] });
    expect((await call('infirmiere', 'POST', `/medications/${m.id}/stop`, { reason: '  ' })).statusCode).toBe(400);
    const stopped = await call('infirmiere', 'POST', `/medications/${m.id}/stop`, { reason: 'Cessé par le médecin' });
    expect(stopped.json()).toMatchObject({ status: 'stopped', stopReason: 'Cessé par le médecin', stoppedBy: { id: ids.userId('infirmiere') } });
    expect((await call('infirmiere', 'PATCH', `/medications/${m.id}`, { dose: 'x' })).json().error).toBe('medication_stopped');
    expect((await call('infirmiere', 'POST', `/medications/${m.id}/stop`, { reason: 'encore' })).json().error).toBe('medication_stopped');
    const active = await call('infirmiere', 'GET', `/residents/${residentId}/medications`);
    expect(active.json().map((x: { id: string }) => x.id)).not.toContain(m.id);
  });
});

describe('feuille d’administration', () => {
  it('dose du moment : à donner, inscrite une seule fois, puis faite', async () => {
    const m = await create();
    const dose = await doseOf(m.id);
    expect(dose).toMatchObject({ time: localNow, state: 'due', administration: null });

    const given = await call('prepose1', 'POST', '/medication-administrations', {
      medicationId: m.id, scheduledFor: dose.scheduledFor, outcome: 'given',
    });
    expect(given.statusCode, given.body).toBe(201);
    expect(given.json()).toMatchObject({ outcome: 'given', recordedBy: { id: ids.userId('prepose1') }, status: 'active' });

    const twice = await call('prepose2', 'POST', '/medication-administrations', {
      medicationId: m.id, scheduledFor: dose.scheduledFor, outcome: 'given',
    });
    expect(twice.statusCode).toBe(409);
    expect(twice.json().error).toBe('already_recorded');
    expect(await doseOf(m.id)).toMatchObject({ state: 'done', administration: { id: given.json().id } });
  });

  it('annulation : motif ; par l’auteur ou l’infirmière, pas par un autre préposé ; la dose se réinscrit', async () => {
    const m = await create();
    const dose = await doseOf(m.id);
    const given = (await call('prepose1', 'POST', '/medication-administrations', {
      medicationId: m.id, scheduledFor: dose.scheduledFor, outcome: 'given',
    })).json();
    expect((await call('prepose2', 'POST', `/medication-administrations/${given.id}/cancel`, { reason: 'Erreur' })).statusCode).toBe(403);
    const cancelled = await call('prepose1', 'POST', `/medication-administrations/${given.id}/cancel`, { reason: 'Mauvais résident' });
    expect(cancelled.json()).toMatchObject({ status: 'cancelled', cancelReason: 'Mauvais résident' });
    expect((await doseOf(m.id)).state).toBe('due');
    const again = await call('prepose2', 'POST', '/medication-administrations', {
      medicationId: m.id, scheduledFor: dose.scheduledFor, outcome: 'refused', reason: 'Refuse, dit avoir déjà pris',
    });
    expect(again.statusCode).toBe(201);
    expect((await call('infirmiere', 'POST', `/medication-administrations/${again.json().id}/cancel`, { reason: 'Vérifié' })).statusCode).toBe(200);
  });

  it('refuse : dose non donnée sans motif, heure non prévue, trop tôt, médicament inconnu', async () => {
    const m = await create();
    const dose = await doseOf(m.id);
    const tomorrowDose = await doseOf(m.id, tomorrow);
    const shifted = new Date(new Date(dose.scheduledFor).getTime() - 7 * 60_000).toISOString();
    const post = (body: object) => call('prepose1', 'POST', '/medication-administrations', body);
    const errors = await Promise.all([
      post({ medicationId: m.id, scheduledFor: dose.scheduledFor, outcome: 'refused' }),
      post({ medicationId: m.id, scheduledFor: shifted, outcome: 'given' }),
      post({ medicationId: m.id, scheduledFor: tomorrowDose.scheduledFor, outcome: 'given' }),
      post({ medicationId: crypto.randomUUID(), scheduledFor: dose.scheduledFor, outcome: 'given' }),
      post({ medicationId: m.id, outcome: 'given', reason: 'Douleur' }),
    ]);
    expect(errors.map((r) => r.json().error)).toEqual([
      'reason_required', 'invalid_dose', 'dose_too_early', 'invalid_medication', 'invalid_dose',
    ]);
  });

  it('au besoin : raison obligatoire, seulement « donné » ; apparaît dans la journée', async () => {
    const prn = await create({ name: 'Acétaminophène 500 mg', times: [], asNeeded: true, instructions: 'Douleur, max 4 fois par jour' });
    const post = (body: object) => call('prepose1', 'POST', '/medication-administrations', { medicationId: prn.id, ...body });
    expect((await post({ outcome: 'given' })).json().error).toBe('reason_required');
    expect((await post({ outcome: 'refused', reason: 'x' })).json().error).toBe('invalid_outcome');
    const given = await post({ outcome: 'given', reason: 'Douleur au genou' });
    expect(given.statusCode).toBe(201);
    const mar = (await call('prepose1', 'GET', `/mar?residentId=${residentId}`)).json();
    expect(mar.asNeeded.map((x: { id: string }) => x.id)).toContain(prn.id);
    expect(mar.other.map((x: { id: string }) => x.id)).toContain(given.json().id);
  });

  it('médicament cessé : plus de dose prévue après l’arrêt', async () => {
    const m = await create();
    await call('infirmiere', 'POST', `/medications/${m.id}/stop`, { reason: 'Fin du traitement' });
    expect(await doseOf(m.id, tomorrow)).toBeUndefined();
  });

  it('historique d’un résident ; autre résidence : refusé', async () => {
    const from = new Date(Date.now() - 86_400_000).toISOString();
    const to = new Date(Date.now() + 60_000).toISOString();
    const history = await call('infirmiere', 'GET', `/residents/${residentId}/medication-administrations?from=${from}&to=${to}`);
    expect(history.statusCode).toBe(200);
    expect(history.json().length).toBeGreaterThan(2);
    expect(history.json()[0].medication.resident.id).toBe(residentId);
    expect((await call('prepose-b', 'GET', `/mar?residentId=${residentId}`)).json().doses).toEqual([]);
    const m = await create();
    const dose = await doseOf(m.id);
    const other = await call('prepose-b', 'POST', '/medication-administrations', { medicationId: m.id, scheduledFor: dose.scheduledFor, outcome: 'given' });
    expect(other.json().error).toBe('invalid_medication');
  });
});
