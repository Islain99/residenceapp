// Pointage sur une tablette de la résidence, avec un NIP (migration 0021).
//
//   Tablette (sans compte : cookie de la tablette)
//     POST /kiosk/activate                { code } : la tablette reçoit son jeton
//     GET  /kiosk                         résidence et employés qui pointent
//     POST /kiosk/identify                { userId, pin } : état de l'employé
//     POST /kiosk/punch                   { userId, pin, kind, breakTypeId? }
//   Responsable
//     GET  /timeclock/kiosks              tablettes de la résidence
//     POST /timeclock/kiosks              { name } : code d'activation (montré une fois)
//     POST /timeclock/kiosks/:id/code     nouveau code (tablette remplacée ou réinitialisée)
//     POST /timeclock/kiosks/:id/revoke
//     GET  /timeclock/pins                employés : NIP choisi ou non, bloqué ou non
//     POST /timeclock/pins/:id/reset      nouveau NIP au hasard (montré une fois)
//   Employé
//     PUT  /timeclock/me/pin              { pin }
//
// Règles :
//   * Le NIP est vérifié à CHAQUE action : la tablette ne garde aucune session.
//   * Après MAX_FAILURES erreurs de suite, la personne est bloquée LOCK_MINUTES
//     minutes sur les tablettes. L'erreur est levée APRÈS la transaction, pour
//     que le compteur reste enregistré.
//   * La tablette ne montre ni qui est en service, ni aucune heure, avant le NIP.
//   * Erreurs de la tablette : 403, jamais 401 (l'interface tenterait de
//     renouveler la session d'un compte).
//   * Routes sans compte : withResidence avec la résidence du jeton, vérifiée
//     par son hachage sous RLS.
import { randomBytes, randomInt } from 'node:crypto';
import { Type, type FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { sql } from 'kysely';
import { authenticate, requireRole, residenceOf } from '../auth.js';
import type { Db } from '../db/index.js';
import { audit } from '../lib/audit.js';
import { badRequest, HttpError, notFound } from '../lib/errors.js';
import { hashPassword, verifyPassword } from '../lib/passwords.js';
import { transaction, withResidence } from '../lib/rls.js';
import { IdParams, Nullable, Text, Uuid } from '../lib/schemas.js';
import { PUNCH_KINDS } from '../lib/time-calc.js';
import { loadSettings } from '../lib/timeclock.js';
import { hashToken } from '../lib/tokens.js';
import { EMPLOYEE_ROLES, iso, MeBody, punchState, recordPunch, type Puncher } from './timeclock.js';

export const KIOSK_COOKIE = 'kiosk_token';
const COOKIE_DAYS = 365;            // renouvelé à chaque ouverture de l'écran
const CODE_MINUTES = 30;
const CODE_LENGTH = 10;
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   // sans 0/O, 1/I/L
export const MAX_FAILURES = 5;
export const LOCK_MINUTES = 5;

const Pin = Type.String({ pattern: '^[0-9]{4}$' });
const newCode = () => Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
const normalizeCode = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');

// 0000, 1234, 9876… : devinés du premier coup
export function isWeakPin(pin: string): boolean {
  const steps = new Set([...pin].slice(1).map((d, i) => Number(d) - Number(pin[i])));
  return steps.size === 1 && [0, 1, -1].includes([...steps][0]!);
}
function randomPin(): string {
  for (;;) {
    const pin = String(randomInt(10_000)).padStart(4, '0');
    if (!isWeakPin(pin)) return pin;
  }
}

const inactive = () => new HttpError(403, 'kiosk_inactive', 'Cette tablette n’est pas activée, ou elle a été retirée.');

interface Kiosk { id: string; name: string; residenceId: string; residenceName: string }

const KioskBody = Type.Object({
  id: Type.String(), name: Type.String(), createdAt: Type.String(), activatedAt: Nullable(Type.String()),
  lastSeenAt: Nullable(Type.String()), codeExpiresAt: Nullable(Type.String()),
});
const KioskCode = Type.Object({ id: Type.String(), code: Type.String(), expiresAt: Type.String() });

const kioskRoutes: FastifyPluginAsyncTypebox = async (app) => {
  const { features } = app;

  function setKioskCookie(reply: FastifyReply, token: string) {
    reply.setCookie(KIOSK_COOKIE, token, {
      path: '/', httpOnly: true, sameSite: 'strict', secure: app.config.NODE_ENV === 'production',
      maxAge: COOKIE_DAYS * 86_400,
    });
  }

  // Tablette du cookie : jeton « résidence.secret », vérifié à chaque requête
  async function withKiosk<T>(request: FastifyRequest, fn: (db: Db, kiosk: Kiosk) => Promise<T>): Promise<T> {
    const token = request.cookies[KIOSK_COOKIE];
    const residenceId = token?.split('.')[0] ?? '';
    if (!token || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(residenceId)) throw inactive();
    return withResidence(request.db, residenceId, async (db) => {
      const row = await db.selectFrom('timeclock_kiosks as k').innerJoin('residences as r', 'r.id', 'k.residence_id')
        .select(['k.id', 'k.name', 'r.name as residence_name'])
        .where('k.token_hash', '=', hashToken(token)).where('k.revoked_at', 'is', null).where('r.is_active', '=', true)
        .executeTakeFirst();
      if (!row) throw inactive();
      if (!(await loadSettings(db, residenceId)).kioskEnabled) {
        throw new HttpError(403, 'kiosk_disabled', 'Le pointage sur tablette est désactivé dans cette résidence.');
      }
      return fn(db, { id: row.id, name: row.name, residenceId, residenceName: row.residence_name });
    });
  }

  // Employés actifs qui pointent (module Pointage en Complet)
  async function punchers(db: Db, residenceId: string) {
    const staff = await db.selectFrom('users')
      .select(['id', 'first_name', 'last_name', 'role', 'avatar', 'avatar_color'])
      .where('residence_id', '=', residenceId).where('is_active', '=', true).where('role', 'in', EMPLOYEE_ROLES)
      .orderBy('first_name').orderBy('last_name').execute();
    const levels = await Promise.all(staff.map((u) => features.level(residenceId, u.id, u.role as 'prepose', 'timeclock')));
    return staff.filter((_, i) => levels[i] === 'full');
  }

  // NIP vérifié : la personne, ou l'erreur à lever une fois la transaction
  // terminée (le compteur d'essais doit rester)
  async function checkPin(db: Db, kiosk: Kiosk, userId: string, pin: string, ip: string): Promise<Puncher | HttpError> {
    const user = await db.selectFrom('users').select(['id', 'role'])
      .where('id', '=', userId).where('residence_id', '=', kiosk.residenceId).where('is_active', '=', true)
      .where('role', 'in', EMPLOYEE_ROLES).executeTakeFirst();
    if (!user || await features.level(kiosk.residenceId, user.id, user.role as 'prepose', 'timeclock') !== 'full') {
      return notFound('Employé introuvable.');
    }
    const row = await db.selectFrom('timeclock_pins').select(['pin_hash', 'failed_count', 'locked_until'])
      .where('user_id', '=', user.id).forUpdate().executeTakeFirst();
    if (!row) return new HttpError(403, 'pin_not_set', 'Aucun NIP : choisissez-le dans votre compte, ou demandez-le à la responsable.');
    const locked = new HttpError(403, 'pin_locked', `Trop d’erreurs : réessayez dans ${LOCK_MINUTES} minutes, ou demandez un nouveau NIP à la responsable.`);
    if (row.locked_until && row.locked_until.getTime() > Date.now()) return locked;
    if (await verifyPassword(row.pin_hash, pin)) {
      if (row.failed_count > 0 || row.locked_until) {
        await db.updateTable('timeclock_pins').set({ failed_count: 0, locked_until: null }).where('user_id', '=', user.id).execute();
      }
      return { residenceId: kiosk.residenceId, userId: user.id, role: user.role };
    }
    const failures = row.failed_count + 1;
    const lock = failures >= MAX_FAILURES;
    await db.updateTable('timeclock_pins').set({
      failed_count: lock ? 0 : failures, locked_until: lock ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null,
    }).where('user_id', '=', user.id).execute();
    if (!lock) return new HttpError(403, 'invalid_pin', 'NIP incorrect.');
    await audit(db, {
      action: 'pin_locked', entity: 'timeclock_pin', entityId: user.id, residenceId: kiosk.residenceId, ip,
      details: { kiosk: kiosk.id, user: user.id },
    });
    return locked;
  }

  // -------------------------------------------------------------------
  // Tablette
  // -------------------------------------------------------------------
  app.post('/kiosk/activate', {
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    schema: {
      body: Type.Object({ code: Type.String({ minLength: 1, maxLength: 40 }) }),
      response: { 200: Type.Object({ name: Type.String() }) },
    },
  }, async (request, reply) => {
    const invalid = () => badRequest('invalid_kiosk_code', 'Code inconnu, déjà utilisé ou expiré.');
    const codeHash = hashToken(normalizeCode(request.body.code));
    const { rows: [found] } = await sql<{ id: string; residence_id: string }>`
      SELECT id, residence_id FROM timeclock_kiosk_by_code(${codeHash})`.execute(request.db);
    if (!found) throw invalid();
    const token = `${found.residence_id}.${randomBytes(32).toString('base64url')}`;
    const name = await withResidence(request.db, found.residence_id, async (db) => {
      // Condition sur le code : deux tablettes en même temps, une seule l'obtient
      const row = await db.updateTable('timeclock_kiosks').set({
        token_hash: hashToken(token), activated_at: new Date(), last_seen_at: new Date(),
        activation_code_hash: null, activation_expires_at: null,
      }).where('id', '=', found.id).where('activation_code_hash', '=', codeHash).where('revoked_at', 'is', null)
        .returning('name').executeTakeFirst();
      if (!row) throw invalid();
      await audit(db, { action: 'activate', entity: 'timeclock_kiosk', entityId: found.id, residenceId: found.residence_id, ip: request.ip });
      return row.name;
    });
    setKioskCookie(reply, token);
    return { name };
  });

  app.get('/kiosk', {
    schema: {
      response: {
        200: Type.Object({
          name: Type.String(), residence: Type.String(), serverTime: Type.String(), timeZone: Type.String(),
          employees: Type.Array(Type.Object({
            id: Type.String(), firstName: Type.String(), lastName: Type.String(),
            avatar: Nullable(Type.String()), avatarColor: Nullable(Type.String()),
          })),
        }),
      },
    },
  }, async (request, reply) => {
    const body = await withKiosk(request, async (db, kiosk) => {
      await db.updateTable('timeclock_kiosks').set({ last_seen_at: new Date() }).where('id', '=', kiosk.id).execute();
      const { timezone } = await db.selectFrom('residences').select('timezone').where('id', '=', kiosk.residenceId).executeTakeFirstOrThrow();
      const people = await punchers(db, kiosk.residenceId);
      // Écran visible des visiteurs : initiale du nom, sauf deux personnes
      // qui se confondraient
      const short = (u: (typeof people)[number]) => `${u.first_name} ${u.last_name.slice(0, 1)}`.toLowerCase();
      return {
        name: kiosk.name, residence: kiosk.residenceName, serverTime: iso(new Date()), timeZone: timezone,
        employees: people.map((u) => ({
          id: u.id, firstName: u.first_name, avatar: u.avatar, avatarColor: u.avatar_color,
          lastName: people.filter((o) => short(o) === short(u)).length > 1 ? u.last_name : `${u.last_name.slice(0, 1)}.`,
        })),
      };
    });
    setKioskCookie(reply, request.cookies[KIOSK_COOKIE]!);
    return body;
  });

  // Toute la résidence pointe au changement de quart, depuis la même adresse
  const pinLimit = { rateLimit: { max: 120, timeWindow: '1 minute' } };
  const unwrap = <T>(result: T | HttpError): T => {
    if (result instanceof HttpError) throw result;
    return result;
  };

  app.post('/kiosk/identify', {
    config: pinLimit,
    schema: { body: Type.Object({ userId: Uuid, pin: Pin }), response: { 200: MeBody } },
  }, async (request) => unwrap(await withKiosk(request, async (db, kiosk) => {
    const who = await checkPin(db, kiosk, request.body.userId, request.body.pin, request.ip);
    return who instanceof HttpError ? who : (await punchState(db, features, who)).body;
  })));

  app.post('/kiosk/punch', {
    config: pinLimit,
    schema: {
      body: Type.Object({
        userId: Uuid, pin: Pin,
        kind: Type.Union(PUNCH_KINDS.map((k) => Type.Literal(k))),
        breakTypeId: Type.Optional(Uuid),
      }),
      response: { 201: MeBody },
    },
  }, async (request, reply) => {
    const { userId, pin, kind, breakTypeId } = request.body;
    const body = unwrap(await withKiosk(request, async (db, kiosk) => {
      const who = await checkPin(db, kiosk, userId, pin, request.ip);
      if (who instanceof HttpError) return who;
      await recordPunch(db, features, who, { kind, ...(breakTypeId ? { breakTypeId } : {}) }, kiosk.id);
      return (await punchState(db, features, who)).body;
    }));
    return reply.code(201).send(body);
  });

  // -------------------------------------------------------------------
  // Responsable : tablettes
  // -------------------------------------------------------------------
  const manager = requireRole('responsable');
  const activation = () => {
    const code = newCode();
    return { code, hash: hashToken(code), expiresAt: new Date(Date.now() + CODE_MINUTES * 60_000) };
  };

  app.get('/timeclock/kiosks', {
    preHandler: manager,
    schema: { response: { 200: Type.Array(KioskBody) } },
  }, async (request) => {
    const rows = await request.db.selectFrom('timeclock_kiosks')
      .select(['id', 'name', 'created_at', 'activated_at', 'last_seen_at', 'activation_expires_at'])
      .where('residence_id', '=', residenceOf(request)).where('revoked_at', 'is', null).orderBy('name').execute();
    return rows.map((k) => ({
      id: k.id, name: k.name, createdAt: iso(k.created_at), activatedAt: k.activated_at ? iso(k.activated_at) : null,
      lastSeenAt: k.last_seen_at ? iso(k.last_seen_at) : null,
      codeExpiresAt: k.activation_expires_at ? iso(k.activation_expires_at) : null,
    }));
  });

  app.post('/timeclock/kiosks', {
    preHandler: manager,
    schema: { body: Type.Object({ name: Text(60) }), response: { 201: KioskCode } },
  }, async (request, reply) => {
    const residenceId = residenceOf(request);
    const name = request.body.name.trim();
    if (!name) throw badRequest('invalid_label', 'Nom obligatoire.');
    const { code, hash, expiresAt } = activation();
    const id = await transaction(request.db, async (trx) => {
      const row = await trx.insertInto('timeclock_kiosks').values({
        residence_id: residenceId, name, activation_code_hash: hash, activation_expires_at: expiresAt, created_by: request.user.sub,
      }).returning('id').executeTakeFirstOrThrow();
      await audit(trx, { action: 'create', entity: 'timeclock_kiosk', entityId: row.id, userId: request.user.sub, residenceId, ip: request.ip });
      return row.id;
    });
    return reply.code(201).send({ id, code, expiresAt: iso(expiresAt) });
  });

  // L'ancienne tablette continue de fonctionner jusqu'à l'utilisation du code
  app.post('/timeclock/kiosks/:id/code', {
    preHandler: manager,
    schema: { params: IdParams, response: { 200: KioskCode } },
  }, async (request) => {
    const residenceId = residenceOf(request);
    const { code, hash, expiresAt } = activation();
    const row = await request.db.updateTable('timeclock_kiosks').set({ activation_code_hash: hash, activation_expires_at: expiresAt })
      .where('id', '=', request.params.id).where('residence_id', '=', residenceId).where('revoked_at', 'is', null)
      .returning('id').executeTakeFirst();
    if (!row) throw notFound('Tablette introuvable.');
    await audit(request.db, { action: 'new_code', entity: 'timeclock_kiosk', entityId: row.id, userId: request.user.sub, residenceId, ip: request.ip });
    return { id: row.id, code, expiresAt: iso(expiresAt) };
  });

  app.post('/timeclock/kiosks/:id/revoke', {
    preHandler: manager,
    schema: { params: IdParams },
  }, async (request, reply) => {
    const residenceId = residenceOf(request);
    const row = await request.db.updateTable('timeclock_kiosks').set({
      revoked_at: new Date(), revoked_by: request.user.sub, token_hash: null, activation_code_hash: null, activation_expires_at: null,
    }).where('id', '=', request.params.id).where('residence_id', '=', residenceId).where('revoked_at', 'is', null)
      .returning('id').executeTakeFirst();
    if (!row) throw notFound('Tablette introuvable.');
    await audit(request.db, { action: 'revoke', entity: 'timeclock_kiosk', entityId: row.id, userId: request.user.sub, residenceId, ip: request.ip });
    return reply.code(204).send();
  });

  // -------------------------------------------------------------------
  // NIP
  // -------------------------------------------------------------------
  async function savePin(db: Db, residenceId: string, userId: string, pin: string, by: string, ip: string) {
    const values = { pin_hash: await hashPassword(pin), failed_count: 0, locked_until: null, updated_at: new Date(), updated_by: by };
    await transaction(db, async (trx) => {
      await trx.insertInto('timeclock_pins').values({ user_id: userId, residence_id: residenceId, ...values })
        .onConflict((oc) => oc.column('user_id').doUpdateSet(values)).execute();
      await audit(trx, { action: 'set_pin', entity: 'timeclock_pin', entityId: userId, userId: by, residenceId, ip, details: { user: userId } });
    });
  }

  app.put('/timeclock/me/pin', {
    preHandler: authenticate,
    schema: { body: Type.Object({ pin: Pin }) },
  }, async (request, reply) => {
    if (!EMPLOYEE_ROLES.includes(request.user.role)) {
      throw new HttpError(403, 'timeclock_employees_only', 'Le pointage est réservé aux employés (préposés, infirmières).');
    }
    if (isWeakPin(request.body.pin)) throw badRequest('weak_pin', 'NIP trop facile à deviner : évitez 0000, 1234…');
    await savePin(request.db, residenceOf(request), request.user.sub, request.body.pin, request.user.sub, request.ip);
    return reply.code(204).send();
  });

  app.get('/timeclock/pins', {
    preHandler: manager,
    schema: {
      response: {
        200: Type.Array(Type.Object({
          user: Type.Object({ id: Type.String(), firstName: Type.String(), lastName: Type.String() }),
          hasPin: Type.Boolean(), locked: Type.Boolean(),
        })),
      },
    },
  }, async (request) => {
    const residenceId = residenceOf(request);
    const people = await punchers(request.db, residenceId);
    const pins = await request.db.selectFrom('timeclock_pins').select(['user_id', 'locked_until'])
      .where('residence_id', '=', residenceId).execute();
    return people.map((u) => {
      const pin = pins.find((p) => p.user_id === u.id);
      return {
        user: { id: u.id, firstName: u.first_name, lastName: u.last_name },
        hasPin: pin !== undefined, locked: (pin?.locked_until?.getTime() ?? 0) > Date.now(),
      };
    });
  });

  app.post('/timeclock/pins/:id/reset', {
    preHandler: manager,
    schema: { params: IdParams, response: { 200: Type.Object({ pin: Type.String() }) } },
  }, async (request) => {
    const residenceId = residenceOf(request);
    if (!(await punchers(request.db, residenceId)).some((u) => u.id === request.params.id)) throw notFound('Employé introuvable.');
    const pin = randomPin();
    await savePin(request.db, residenceId, request.params.id, pin, request.user.sub, request.ip);
    return { pin };
  });
};

export default kioskRoutes;
