// Isolation des résidences par la base (Row Level Security, migration 0019).
//
// Les tables protégées ne montrent que les lignes de la résidence inscrite
// dans le réglage « app.residence_id ». Sans ce réglage : aucune ligne, et
// toute écriture est refusée.
//
// Transaction de résidence par route (residenceTransactions, app.ts) :
// une fois authenticate passé, le gestionnaire de la route s'exécute dans
// une transaction ouverte pour la résidence de la personne connectée, et
// request.db est cette transaction. Une nouvelle route est donc protégée
// sans rien faire de plus. Règles pour écrire une route :
//
//   * Toujours request.db, jamais app.db : app.db prendrait une deuxième
//     connexion, sans résidence (aucune ligne), et pourrait épuiser le pool
//     (test/rls.test.ts vérifie qu'aucune route de résidence ne l'utilise).
//   * Un bloc qui doit être atomique : transaction(db, async (trx) => …).
//     Dans la transaction de la route, c'est un SAVEPOINT : une erreur
//     n'annule que ce bloc, comme une transaction séparée auparavant.
//   * Une erreur levée (throw) annule TOUT ce que la route a écrit. Une
//     écriture qui doit rester malgré l'échec (compteur d'essais, audit d'un
//     refus) : throw keepWrites(erreur), qui enregistre puis répond l'erreur.
//   * Notifications push : différées après le COMMIT (afterCommit, utilisé
//     par le Notifier) ; aucune si la transaction est annulée.
//   * reply.send() est retenu jusqu'au COMMIT : la réponse ne part jamais
//     avant que les données soient enregistrées.
//
// Le réglage est local à la transaction (troisième argument de set_config à
// true) : PostgreSQL l'efface au COMMIT comme au ROLLBACK, avant que la
// connexion ne retourne au pool. Il ne peut donc pas fuiter vers la requête
// suivante qui reprend cette connexion (vérifié par test/rls.test.ts).
//
// Intervenant externe (migration 0022) : « app.intervenant_id » est inscrit en
// plus, et residents ne montre alors que ses résidents assignés. Les vues qui
// joignent residents (notes, rendez-vous) ajoutent intervenantScope.
//
// Hors d'une route (tâches de fond, scripts, routes publiques) :
// withResidence(db, residenceId, fn) ouvre la même transaction à la main.
import { AsyncLocalStorage } from 'node:async_hooks';
import type { FastifyInstance, FastifyReply, FastifyRequest, RouteHandlerMethod } from 'fastify';
import { sql, type Transaction } from 'kysely';
import type { DB } from '../db/types.js';
import type { Db } from '../db/index.js';

type Trx = Transaction<DB>;

declare module 'fastify' {
  interface FastifyRequest {
    // Base de la requête : transaction de la résidence après authenticate,
    // sinon la base sans résidence (routes publiques, plateforme)
    db: Db;
    // Résidence de la personne authentifiée (posée par authenticate)
    residenceId: string | null;
    // Intervenant externe : limité à ses résidents assignés (posé par authenticate)
    intervenantId: string | null;
  }
}

// --- Actions différées après le COMMIT ---------------------------------
interface Scope { jobs: (() => void)[]; state: 'open' | 'committed' | 'rolled_back' }
const scopes = new AsyncLocalStorage<Scope>();

// Exécute job après le COMMIT de la transaction en cours ; jamais si elle
// est annulée. Hors transaction : tout de suite.
export function afterCommit(job: () => void): void {
  const scope = scopes.getStore();
  if (!scope || scope.state === 'committed') job();
  else if (scope.state === 'open') scope.jobs.push(job);
}

async function inScope<T>(open: (scope: Scope) => Promise<T>): Promise<T> {
  const scope: Scope = { jobs: [], state: 'open' };
  let result: T;
  try {
    result = await scopes.run(scope, () => open(scope));
  } catch (err) {
    scope.state = 'rolled_back';
    throw err;
  }
  scope.state = 'committed';
  for (const job of scope.jobs) job();
  return result;
}

// --- Erreur qui garde les écritures -------------------------------------
const KEEP_WRITES = Symbol('keep-writes');

// Erreur levée APRÈS une écriture qui doit rester (compteur d'échecs, audit
// d'un refus) : la transaction de la route est validée, puis l'erreur
// répondue. Hors transaction de route : sans effet.
export function keepWrites<E extends Error>(error: E): E {
  return Object.assign(error, { [KEEP_WRITES]: true });
}
const keepsWrites = (err: unknown) => err instanceof Error && (err as { [KEEP_WRITES]?: true })[KEEP_WRITES] === true;

// --- Transactions -------------------------------------------------------
let savepoints = 0;

// Bloc atomique : nouvelle transaction, ou SAVEPOINT dans celle en cours
export async function transaction<T>(db: Db, fn: (trx: Trx) => Promise<T>): Promise<T> {
  if (!db.isTransaction) return inScope(() => db.transaction().execute(fn));
  const trx = db as Trx;
  const name = sql.id(`sp_${++savepoints}`);
  await sql`SAVEPOINT ${name}`.execute(trx);
  try {
    const result = await fn(trx);
    await sql`RELEASE SAVEPOINT ${name}`.execute(trx);
    return result;
  } catch (err) {
    await sql`ROLLBACK TO SAVEPOINT ${name}`.execute(trx);
    throw err;
  }
}

// Transaction de la résidence (réutilise la transaction en cours, s'il y en a une)
export async function withResidence<T>(db: Db, residenceId: string, fn: (trx: Trx) => Promise<T>,
  intervenantId: string | null = null): Promise<T> {
  const run = async (trx: Trx) => {
    await sql`SELECT set_config('app.residence_id', ${residenceId}, true),
      set_config('app.intervenant_id', ${intervenantId ?? ''}, true)`.execute(trx);
    return fn(trx);
  };
  return db.isTransaction ? run(db as Trx) : inScope(() => db.transaction().execute(run));
}

// Condition à ajouter à une vue qui joint residents (alias donné) sans être
// elle-même sous RLS : pour un intervenant, seulement les lignes d'un résident
// qu'il voit ; une ligne sans résident (note générale) lui reste cachée.
export const intervenantScope = (residentId: string) =>
  sql<boolean>`(coalesce(current_setting('app.intervenant_id', true), '') = '' OR ${sql.ref(residentId)} IS NOT NULL)`;

// --- Transaction de résidence pour chaque route --------------------------
const WRAPPED = Symbol('residence-transaction');

export function residenceTransactions(app: FastifyInstance): void {
  app.decorateRequest('db', null as unknown as Db);
  app.decorateRequest('residenceId', null);
  app.decorateRequest('intervenantId', null);
  app.addHook('onRequest', async (request) => {
    request.db = app.db;
  });

  app.addHook('onRoute', (route) => {
    const handler = route.handler as RouteHandlerMethod & { [WRAPPED]?: true };
    if (handler[WRAPPED]) return;   // route HEAD créée à partir de la route GET
    const wrapped = async function (this: FastifyInstance, request: FastifyRequest, reply: FastifyReply) {
      const residenceId = request.residenceId;
      if (!residenceId) return handler.call(this, request, reply);
      // reply.send() retenu : envoyé après le COMMIT, jamais si la route échoue.
      // reply.then masqué aussi : reply est « thenable » (il attend l'envoi),
      // et « return reply.send(…) » dans un gestionnaire async attendrait un
      // envoi qui n'a lieu qu'après lui.
      let held: { payload: unknown } | null = null;
      const patched = reply as unknown as { send?: (payload?: unknown) => FastifyReply; then?: unknown };
      patched.send = (payload?: unknown) => {
        held = { payload };
        return reply;
      };
      patched.then = undefined;
      let outcome: { result: unknown } | { kept: unknown };
      try {
        outcome = await withResidence(app.db, residenceId, async (trx) => {
          request.db = trx;
          try {
            return { result: await handler.call(this, request, reply) };
          } catch (err) {
            if (keepsWrites(err)) return { kept: err };   // COMMIT, puis l'erreur
            throw err;                                     // ROLLBACK
          } finally {
            request.db = app.db;   // transaction terminée : plus utilisable ensuite
          }
        }, request.intervenantId);
      } finally {
        // Méthodes d'origine (prototype)
        delete patched.send;
        delete patched.then;
      }
      if ('kept' in outcome) throw outcome.kept;
      if (held) return reply.send((held as { payload: unknown }).payload);
      return outcome.result;
    } as RouteHandlerMethod & { [WRAPPED]?: true };
    wrapped[WRAPPED] = true;
    route.handler = wrapped;
  });
}
