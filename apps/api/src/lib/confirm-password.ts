// Mot de passe redemandé avant une action sensible (changement de mot de
// passe, export de la résidence). Un échec compte comme à la connexion : au
// bout de LOGIN_MAX_ATTEMPTS, le compte est bloqué LOGIN_LOCK_MINUTES.
import { sql } from 'kysely';
import type { FastifyRequest } from 'fastify';
import { audit } from './audit.js';
import { verifyPassword } from './passwords.js';

export type PasswordCheck = 'ok' | 'wrong' | 'locked';

// L'appelant répond ACCOUNT_LOCKED (429) directement, comme à la connexion :
// le gestionnaire d'erreurs (app.ts) remplacerait le code par « too_many_requests »
export const ACCOUNT_LOCKED = {
  error: 'account_locked', message: 'Trop de mots de passe erronés : compte bloqué quelques minutes.',
};

export async function confirmPassword(request: FastifyRequest, password: string, failedAction: string): Promise<PasswordCheck> {
  const { db } = request;
  const { config } = request.server;
  const user = await db.selectFrom('users').select(['id', 'residence_id', 'password_hash', 'locked_until'])
    .where('id', '=', request.user.sub).executeTakeFirstOrThrow();
  if (user.locked_until && user.locked_until > new Date()) return 'locked';
  if (user.password_hash && await verifyPassword(user.password_hash, password)) return 'ok';

  const max = config.LOGIN_MAX_ATTEMPTS;
  const row = await db.updateTable('users')
    .set({
      failed_login_count: sql<number>`CASE WHEN failed_login_count + 1 >= ${max} THEN 0 ELSE failed_login_count + 1 END`,
      locked_until: sql<Date | null>`CASE WHEN failed_login_count + 1 >= ${max}
        THEN now() + make_interval(mins => ${config.LOGIN_LOCK_MINUTES}) ELSE locked_until END`,
    })
    .where('id', '=', user.id).returning(['locked_until']).executeTakeFirstOrThrow();
  const nowLocked = row.locked_until !== null && row.locked_until > new Date();
  await audit(db, {
    action: failedAction, entity: 'user', entityId: user.id, userId: user.id,
    residenceId: user.residence_id, ...(nowLocked ? { details: { locked: true } } : {}), ip: request.ip,
  });
  return nowLocked ? 'locked' : 'wrong';
}
