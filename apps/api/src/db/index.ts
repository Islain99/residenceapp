import { Kysely, PostgresDialect, type Transaction } from 'kysely';
import pg from 'pg';
import type { DB } from './types.js';

export type Database = Kysely<DB>;
// La base ou une transaction en cours (request.db, lib/rls.ts)
export type Db = Database | Transaction<DB>;

// Colonnes « date » (naissance, admission…) : chaîne AAAA-MM-JJ telle quelle.
// Par défaut, pg en fait une Date à minuit heure locale (décalage d'un jour possible).
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);

// Connexion en tant que app_user : pas de DELETE, audit en ajout seul
// (droits définis dans database/migrations).
export function createDb(connectionString: string): Database {
  return new Kysely<DB>({
    dialect: new PostgresDialect({
      // Délai d'attente d'une connexion : sous forte charge, une erreur plutôt
      // qu'une attente sans fin (chaque route tient sa connexion le temps de
      // sa transaction, lib/rls.ts)
      pool: new pg.Pool({ connectionString, max: 10, connectionTimeoutMillis: 10_000 }),
    }),
  });
}
