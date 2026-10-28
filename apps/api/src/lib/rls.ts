// Isolation des résidences par la base (Row Level Security, migration 0015).
//
// Les tables protégées ne montrent que les lignes de la résidence inscrite
// dans le réglage « app.residence_id ». Sans ce réglage : aucune ligne, et
// toute écriture est refusée. withResidence ouvre une transaction, y inscrit
// la résidence, puis exécute fn avec cette transaction :
//
//   return withResidence(db, residenceOf(request), async (db) => { … });
//
// Le réglage est local à la transaction (troisième argument de set_config à
// true) : PostgreSQL l'efface au COMMIT comme au ROLLBACK, avant que la
// connexion ne retourne au pool. Il ne peut donc pas fuiter vers la requête
// suivante qui reprend cette connexion (vérifié par test/rls.test.ts).
//
// Appelé avec une transaction déjà ouverte (route déjà enveloppée), il la
// réutilise : pas de transaction imbriquée, que Kysely ne permet pas.
import { sql, type Transaction } from 'kysely';
import type { DB } from '../db/types.js';
import type { Db } from './note-view.js';

export async function withResidence<T>(
  db: Db, residenceId: string, fn: (trx: Transaction<DB>) => Promise<T>,
): Promise<T> {
  const run = async (trx: Transaction<DB>) => {
    await sql`SELECT set_config('app.residence_id', ${residenceId}, true)`.execute(trx);
    return fn(trx);
  };
  return db.isTransaction ? run(db as Transaction<DB>) : db.transaction().execute(run);
}
