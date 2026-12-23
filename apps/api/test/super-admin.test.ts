// Super admin : tout ce que fait l'administrateur de la plateforme, plus la
// gestion des comptes administrateurs, qu'un simple admin ne peut plus toucher.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { App } from '../src/app.js';
import { buildTestApp, caller, loginAll, RESIDENCE_A } from './helpers.js';

let app: App;
let call: ReturnType<typeof caller>;
let counter = 0;

beforeAll(async () => {
  app = await buildTestApp();
  call = caller(app, await loginAll(app, ['superadmin', 'admin', 'responsable']));
});
afterAll(async () => { await app.close(); });

const person = () => ({ email: `sa${++counter}-${Date.now()}@exemple.test`, firstName: 'Ana', lastName: 'Admin' });
const idOf = async (email: string) =>
  (await app.db.selectFrom('users').select('id').where('email', '=', email).executeTakeFirstOrThrow()).id;

describe('super admin', () => {
  it('a tous les droits de l’administrateur, sans aucun accès au contenu d’une résidence', async () => {
    for (const url of ['/platform/residences', '/platform/security', '/platform/audit', '/platform/admins', '/platform/usage',
      '/platform/session-policy', '/platform/trainings', `/platform/residences/${RESIDENCE_A}/features`]) {
      expect((await call('superadmin', 'GET', url)).statusCode, url).toBe(200);
    }
    const resident = await app.db.selectFrom('notes').select('resident_id').where('residence_id', '=', RESIDENCE_A)
      .where('resident_id', 'is not', null).limit(1).executeTakeFirstOrThrow();
    for (const url of ['/residents', '/notes', '/handover', '/health-alerts', '/mar', '/incidents',
      `/residents/${resident.resident_id}`, `/residents/${resident.resident_id}/health`]) {
      expect((await call('superadmin', 'GET', url)).statusCode, url).toBe(403);
    }
  });

  it('un simple admin voit les administrateurs mais ne les gère pas', async () => {
    const target = await idOf('superadmin@exemple.test');
    expect((await call('admin', 'GET', '/platform/admins')).statusCode).toBe(200);
    const tries = [
      await call('admin', 'POST', '/platform/admins', person()),
      await call('admin', 'PATCH', `/platform/admins/${target}`, { role: 'admin' }),
      await call('admin', 'PATCH', `/platform/users/${target}`, { isActive: false }),
      ...await Promise.all(['invite', 'reset-password', 'reset-mfa', 'unlock', 'revoke-sessions']
        .map((a) => call('admin', 'POST', `/platform/users/${target}/${a}`))),
    ];
    for (const res of tries) {
      expect(res.statusCode).toBe(403);
      expect(res.json().error).toBe('super_admin_only');
    }
    // Ni se nommer lui-même
    const self = await idOf('admin@exemple.test');
    expect((await call('admin', 'PATCH', `/platform/admins/${self}`, { role: 'super_admin' })).json().error).toBe('super_admin_only');
    expect((await call('responsable', 'POST', '/platform/admins', person())).statusCode).toBe(403);
  });

  it('invite un admin ou un super admin, change le rôle, désactive', async () => {
    const plain = await call('superadmin', 'POST', '/platform/admins', person());
    expect(plain.json()).toMatchObject({ role: 'admin', status: 'invited' });
    const id = plain.json().id;
    expect((await call('superadmin', 'PATCH', `/platform/admins/${id}`, { role: 'super_admin' })).json().role).toBe('super_admin');
    expect((await call('superadmin', 'PATCH', `/platform/admins/${id}`, { role: 'admin' })).json().role).toBe('admin');
    expect((await call('superadmin', 'PATCH', `/platform/users/${id}`, { isActive: false })).json().status).toBe('inactive');
    const second = await call('superadmin', 'POST', '/platform/admins', { ...person(), role: 'super_admin' });
    expect(second.json().role).toBe('super_admin');
    await call('superadmin', 'PATCH', `/platform/users/${second.json().id}`, { isActive: false });
  });

  it('ne se retire pas lui-même, et ne transforme pas une responsable en admin', async () => {
    const me = await idOf('superadmin@exemple.test');
    expect((await call('superadmin', 'PATCH', `/platform/admins/${me}`, { role: 'admin' })).json().error).toBe('cannot_modify_self');
    expect((await call('superadmin', 'PATCH', `/platform/users/${me}`, { isActive: false })).json().error).toBe('cannot_modify_self');
    const sophie = await idOf('responsable@exemple.test');
    expect((await call('superadmin', 'PATCH', `/platform/admins/${sophie}`, { role: 'admin' })).statusCode).toBe(404);
  });
});
