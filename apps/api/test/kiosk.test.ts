// Pointage sur tablette avec NIP (routes/kiosk.ts, migration 0021) : façons
// de pointer, activation, NIP, blocage, retrait, rôles, isolation.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { App } from '../src/app.js';
import { hashPassword } from '../src/lib/passwords.js';
import { withResidence } from '../src/lib/rls.js';
import { isWeakPin, KIOSK_COOKIE, MAX_FAILURES } from '../src/routes/kiosk.js';
import { buildTestApp, caller, ensureResidenceB, loginAll, PASSWORD, RESIDENCE_A, RESIDENCE_B, seedIds } from './helpers.js';

let app: App;
let call: ReturnType<typeof caller>;
let userId: (name: string) => string;
let cookie: string;      // tablette activée de la résidence A
let kioskId: string;

const PIN = '4827';
const settings = (payload: object) => call('responsable', 'PATCH', '/timeclock/settings', payload);
const tablet = (method: 'GET' | 'POST', url: string, payload?: object, token: string | null = cookie) =>
  app.inject({ method, url, payload, ...(token ? { cookies: { [KIOSK_COOKIE]: token } } : {}) });
const activate = (code: string) => app.inject({ method: 'POST', url: '/kiosk/activate', payload: { code } });
const cookieOf = (res: Awaited<ReturnType<typeof activate>>) => res.cookies.find((c) => c.name === KIOSK_COOKIE)!;

beforeAll(async () => {
  app = await buildTestApp();
  await ensureResidenceB(app);
  // Employés propres à ce fichier : d'autres verrouillent les périodes des comptes fictifs
  await app.db.insertInto('users').values(await Promise.all(['borne1', 'borne2'].map(async (name) => ({
    residence_id: RESIDENCE_A, email: `${name}@exemple.test`, password_hash: await hashPassword(PASSWORD),
    first_name: name, last_name: 'Tablette', role: 'prepose',
  })))).execute();
  call = caller(app, await loginAll(app, ['responsable', 'borne1', 'borne2', 'prepose-b']));
  ({ userId } = await seedIds(app));
  expect((await settings({ kioskEnabled: true })).statusCode).toBe(200);
  const created = await call('responsable', 'POST', '/timeclock/kiosks', { name: 'Entrée du personnel' });
  expect(created.statusCode).toBe(201);
  kioskId = created.json().id;
  const { code } = created.json();
  // Saisi en minuscules, avec un tiret : accepté
  const res = await activate(`${code.slice(0, 5).toLowerCase()}-${code.slice(5)}`);
  expect(res.statusCode).toBe(200);
  expect(cookieOf(res)).toMatchObject({ httpOnly: true, sameSite: 'Strict' });
  cookie = cookieOf(res).value;
  expect((await activate(code)).json().error).toBe('invalid_kiosk_code');   // une seule fois
  expect((await call('borne1', 'PUT', '/timeclock/me/pin', { pin: PIN })).statusCode).toBe(204);
});

afterEach(async () => { await settings({ accountEnabled: true, kioskEnabled: true }); });
afterAll(async () => {
  await settings({ accountEnabled: true, kioskEnabled: false });
  await app.db.updateTable('users').set({ is_active: false }).where('email', 'in', ['borne1@exemple.test', 'borne2@exemple.test']).execute();
  await app.close();
});

const punch = (kind: string, extra: object = {}) => tablet('POST', '/kiosk/punch', { userId: userId('borne1'), pin: PIN, kind, ...extra });

describe('tablette', () => {
  it('liste les employés, sans rôle, courriel ni état de service', async () => {
    const res = await tablet('GET', '/kiosk');
    expect(res.statusCode).toBe(200);
    const person = res.json().employees.find((e: { id: string }) => e.id === userId('borne1'));
    expect(Object.keys(person).sort()).toEqual(['avatar', 'avatarColor', 'firstName', 'id', 'lastName']);
    expect(person.lastName).toMatch(/^.\.$/);
    expect(res.json().employees.some((e: { id: string }) => e.id === userId('responsable'))).toBe(false);
  });

  it('pointe un quart complet ; la tablette est notée et visible dans le compte', async () => {
    const identified = await tablet('POST', '/kiosk/identify', { userId: userId('borne1'), pin: PIN });
    expect(identified.json()).toMatchObject({ status: 'off', hasPin: true });
    const pause = identified.json().breakTypes[0].id;
    expect((await punch('shift_start')).json().status).toBe('working');
    expect((await punch('shift_start')).json().error).toBe('already_on_shift');
    expect((await punch('break_start', { breakTypeId: pause })).json().status).toBe('on_break');
    expect((await call('borne1', 'GET', '/timeclock/me')).json().status).toBe('on_break');
    // Commencé sur la tablette, terminé depuis le compte : les deux façons se mélangent
    expect((await call('borne1', 'POST', '/timeclock/punch', { kind: 'shift_end' })).json().status).toBe('off');
    const rows = await withResidence(app.db, RESIDENCE_A, (db) => db.selectFrom('time_punches').select(['kind', 'kiosk_id', 'method'])
      .where('user_id', '=', userId('borne1')).orderBy('recorded_at').execute());
    expect(rows.slice(-4).map((r) => [r.kind, r.kiosk_id])).toEqual([
      ['shift_start', kioskId], ['break_start', kioskId], ['break_end', null], ['shift_end', null],
    ]);
    expect(rows.every((r) => r.method === 'self')).toBe(true);
  });

  it('zone géographique activée : jamais vérifiée sur la tablette', async () => {
    await settings({ geofence: { enabled: true, lat: 45.5, lng: -73.5 } });
    try {
      expect((await punch('shift_start')).statusCode).toBe(201);
      expect((await punch('shift_end')).statusCode).toBe(201);
      const row = await withResidence(app.db, RESIDENCE_A, (db) => db.selectFrom('time_punches').select('geo_status')
        .where('user_id', '=', userId('borne1')).orderBy('recorded_at', 'desc').limit(1).executeTakeFirstOrThrow());
      expect(row.geo_status).toBeNull();
    } finally {
      await settings({ geofence: { enabled: false, lat: null, lng: null } });
    }
  });

  it('sans jeton, ou avec le jeton d’une autre résidence : refusé', async () => {
    expect((await tablet('GET', '/kiosk', undefined, null)).json().error).toBe('kiosk_inactive');
    expect((await tablet('GET', '/kiosk', undefined, 'nimporte.quoi')).json().error).toBe('kiosk_inactive');
    expect((await tablet('GET', '/kiosk', undefined, cookie.replace(RESIDENCE_A, RESIDENCE_B))).json().error).toBe('kiosk_inactive');
    const other = await tablet('POST', '/kiosk/identify', { userId: userId('prepose-b'), pin: PIN });
    expect(other.statusCode).toBe(404);
  });
});

describe('façons de pointer', () => {
  it('tablette seulement : le compte ne pointe plus, mais montre les heures', async () => {
    await settings({ accountEnabled: false });
    expect((await call('borne1', 'POST', '/timeclock/punch', { kind: 'shift_start' })).json().error).toBe('account_punch_disabled');
    expect((await call('borne1', 'GET', '/timeclock/me')).json()).toMatchObject({ canPunch: false, modes: { account: false, kiosk: true } });
    expect((await punch('shift_start')).statusCode).toBe(201);
    expect((await punch('shift_end')).statusCode).toBe(201);
  });

  it('compte seulement : la tablette est refusée ; jamais aucune des deux', async () => {
    await settings({ kioskEnabled: false });
    expect((await tablet('GET', '/kiosk')).json().error).toBe('kiosk_disabled');
    expect((await punch('shift_start')).json().error).toBe('kiosk_disabled');
    expect((await settings({ accountEnabled: false })).json().error).toBe('punch_mode_required');
  });
});

describe('NIP', () => {
  it('trop faciles refusés ; la responsable n’a pas de NIP', async () => {
    expect(['0000', '1234', '9876', '7777'].every(isWeakPin)).toBe(true);
    expect(isWeakPin('4827')).toBe(false);
    expect((await call('borne2', 'PUT', '/timeclock/me/pin', { pin: '1234' })).json().error).toBe('weak_pin');
    expect((await call('responsable', 'PUT', '/timeclock/me/pin', { pin: PIN })).json().error).toBe('timeclock_employees_only');
  });

  it('erreurs de suite : bloqué, même avec le bon NIP ; un nouveau NIP débloque', async () => {
    const id = userId('borne2');
    const identify = (pin: string) => tablet('POST', '/kiosk/identify', { userId: id, pin });
    expect((await identify('5555')).json().error).toBe('pin_not_set');
    const first = await call('responsable', 'POST', `/timeclock/pins/${id}/reset`);
    const { pin } = first.json();
    expect(pin).toMatch(/^\d{4}$/);
    expect((await identify(pin)).statusCode).toBe(200);
    const wrong = pin === '5938' ? '5939' : '5938';
    for (let i = 1; i < MAX_FAILURES; i++) expect((await identify(wrong)).json().error).toBe('invalid_pin');
    expect((await identify(wrong)).json().error).toBe('pin_locked');
    expect((await identify(pin)).json().error).toBe('pin_locked');
    const list = (await call('responsable', 'GET', '/timeclock/pins')).json();
    expect(list.find((p: { user: { id: string } }) => p.user.id === id)).toMatchObject({ hasPin: true, locked: true });
    const next = (await call('responsable', 'POST', `/timeclock/pins/${id}/reset`)).json().pin;
    expect((await identify(next)).statusCode).toBe(200);
  });

  it('le NIP n’est jamais gardé en clair', async () => {
    const row = await withResidence(app.db, RESIDENCE_A, (db) => db.selectFrom('timeclock_pins').select('pin_hash')
      .where('user_id', '=', userId('borne1')).executeTakeFirstOrThrow());
    expect(row.pin_hash).toMatch(/^\$argon2id\$/);
  });
});

describe('gestion des tablettes', () => {
  it('réservée à la responsable', async () => {
    expect((await call('borne1', 'GET', '/timeclock/kiosks')).statusCode).toBe(403);
    expect((await call('borne1', 'POST', '/timeclock/kiosks', { name: 'X' })).statusCode).toBe(403);
    expect((await call('borne1', 'POST', `/timeclock/pins/${userId('borne2')}/reset`)).statusCode).toBe(403);
  });

  it('code expiré refusé', async () => {
    const { id, code } = (await call('responsable', 'POST', '/timeclock/kiosks', { name: 'Étage 2' })).json();
    await withResidence(app.db, RESIDENCE_A, (db) => db.updateTable('timeclock_kiosks')
      .set({ activation_expires_at: new Date(Date.now() - 1000) }).where('id', '=', id).execute());
    expect((await activate(code)).json().error).toBe('invalid_kiosk_code');
  });

  it('nouveau code : l’ancienne tablette perd l’accès une fois la nouvelle activée ; retirée : plus d’accès', async () => {
    const { code } = (await call('responsable', 'POST', `/timeclock/kiosks/${kioskId}/code`)).json();
    expect((await tablet('GET', '/kiosk')).statusCode).toBe(200);
    const next = cookieOf(await activate(code)).value;
    expect((await tablet('GET', '/kiosk')).json().error).toBe('kiosk_inactive');
    expect((await tablet('GET', '/kiosk', undefined, next)).statusCode).toBe(200);
    expect((await call('responsable', 'POST', `/timeclock/kiosks/${kioskId}/revoke`)).statusCode).toBe(204);
    expect((await tablet('GET', '/kiosk', undefined, next)).json().error).toBe('kiosk_inactive');
  });

  it('RLS : sans résidence, aucune tablette ni aucun NIP visible', async () => {
    expect(await app.db.selectFrom('timeclock_kiosks').select('id').execute()).toEqual([]);
    expect(await app.db.selectFrom('timeclock_pins').select('user_id').execute()).toEqual([]);
  });
});
