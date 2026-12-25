// Préparation des exports complets, en arrière-plan (une requête HTTP ne
// durerait pas assez longtemps) : ZIP chiffré dans un fichier temporaire,
// envoyé au stockage, puis marqué « ready » dans residence_exports.
//
//   * Une préparation à la fois par serveur : elle garde une connexion à la
//     base pendant toute sa durée.
//   * Le mot de passe du ZIP n'existe qu'en mémoire, le temps de la
//     préparation : jamais dans la base ni dans les journaux.
//   * Serveur arrêté en cours de route : l'export est déclaré échoué
//     (stop, ou cleanUp après STALE_MINUTES sans signe de vie).
import { randomInt } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'kysely';
import type { FastifyInstance } from 'fastify';
import { withResidence } from '../rls.js';
import { Archive, ArchiveTooLarge } from './archive.js';
import { buildResidenceExport } from './build.js';

const HEARTBEAT_MS = 30_000;
const STALE_MINUTES = 10;
const INTERRUPTED = 'interrupted';

export interface ExportRequest {
  id: string;
  residenceId: string;
  storageKey: string;
  password: string;
  includeMessaging: boolean;
  includeTrainingFiles: boolean;
}

// 25 caractères sans ambiguïté (ni 0/O, ni 1/I/L), par groupes de 5 : environ 123 bits
export function archivePassword(): string {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 5 }, () =>
    Array.from({ length: 5 }, () => alphabet[randomInt(alphabet.length)]).join('')).join('-');
}

class Interrupted extends Error {}

export class ResidenceExporter {
  private queue: Promise<void> = Promise.resolve();
  private stopping = false;

  constructor(private app: FastifyInstance) {}

  start(request: ExportRequest): void {
    // Signe de vie dès la mise en file : l'attente ne passe pas pour une panne
    const beat = setInterval(() => {
      this.app.db.updateTable('residence_exports').set({ heartbeat_at: sql<Date>`now()` })
        .where('id', '=', request.id).where('status', '=', 'running').execute()
        .catch((err: unknown) => this.app.log.warn({ err }, 'export : signe de vie'));
    }, HEARTBEAT_MS);
    beat.unref();
    this.queue = this.queue.then(() => this.run(request)).finally(() => clearInterval(beat));
  }

  // Attend les préparations en cours (tests)
  flush(): Promise<void> {
    return this.queue;
  }

  // Arrêt du serveur : interrompt la préparation entre deux fichiers
  async stop(): Promise<void> {
    this.stopping = true;
    await this.queue;
  }

  private async run(r: ExportRequest): Promise<void> {
    const { app } = this;
    let dir: string | undefined;
    let archive: Archive | undefined;
    try {
      dir = await mkdtemp(join(tmpdir(), 'havria-export-'));
      const path = join(dir, 'export.zip');
      const current = archive = await Archive.create(path, r.password, async () => {
        if (this.stopping) throw new Interrupted('serveur arrêté');
      });
      const { residents, missingFiles } = await app.db.transaction().setIsolationLevel('repeatable read').execute((trx) =>
        withResidence(trx, r.residenceId, async (db) => {
          // app_user est limité à 15 s par requête et 60 s sans activité (init/10-roles.sh)
          await sql`SELECT set_config('statement_timeout', '5min', true), set_config('idle_in_transaction_session_timeout', '0', true)`.execute(db);
          return buildResidenceExport(current, {
            db, storage: app.storage, residenceId: r.residenceId, exportedAt: new Date(),
            includeMessaging: r.includeMessaging, includeTrainingFiles: r.includeTrainingFiles,
          });
        }));
      const files = archive.inventory.length;
      const { size, sha256 } = await archive.close();
      await app.storage.writeFile(r.storageKey, path, 'application/zip');
      const ready = await app.db.updateTable('residence_exports').set({
        status: 'ready', size_bytes: size, sha256, resident_count: residents, file_count: files, missing_file_count: missingFiles, ready_at: sql<Date>`now()`,
        expires_at: sql<Date>`now() + make_interval(days => ${app.config.EXPORT_KEEP_DAYS})`,
      }).where('id', '=', r.id).where('status', '=', 'running').returning('id').executeTakeFirst();
      // Déclaré échoué entre-temps : son fichier ne servira pas
      if (!ready) await app.storage.remove(r.storageKey);
    } catch (err) {
      await archive?.abort();
      const error = err instanceof Interrupted ? INTERRUPTED : err instanceof ArchiveTooLarge ? 'too_large' : 'internal';
      app.log.error({ err, export: r.id }, 'export d’une résidence');
      await app.db.updateTable('residence_exports').set({ status: 'failed', error })
        .where('id', '=', r.id).where('status', '=', 'running').execute()
        .catch((e: unknown) => app.log.error({ err: e, export: r.id }, 'export : échec non enregistré'));
    } finally {
      if (dir) await rm(dir, { recursive: true, force: true }).catch((err: unknown) => app.log.error({ err }, 'export : fichier temporaire'));
    }
  }

  // Tâche périodique (app.ts) : préparations sans signe de vie, puis fichiers
  // qui ne doivent plus exister. Sans danger sur plusieurs serveurs à la fois.
  async cleanUp(): Promise<void> {
    const { db, storage } = this.app;
    await db.updateTable('residence_exports').set({ status: 'failed', error: INTERRUPTED })
      .where('status', '=', 'running').where('heartbeat_at', '<', sql<Date>`now() - make_interval(mins => ${STALE_MINUTES})`).execute();
    await db.updateTable('residence_exports').set({ status: 'expired' })
      .where('status', '=', 'ready').where('expires_at', '<=', sql<Date>`now()`).execute();
    const rows = await db.selectFrom('residence_exports').select(['id', 'storage_key'])
      .where('file_deleted_at', 'is', null).where('status', 'in', ['failed', 'expired', 'deleted']).execute();
    for (const row of rows) {
      try {
        await storage.remove(row.storage_key);
        await db.updateTable('residence_exports').set({ file_deleted_at: sql<Date>`now()` }).where('id', '=', row.id).execute();
      } catch (err) {
        this.app.log.error({ err, export: row.id }, 'export : suppression du fichier');   // nouvel essai au prochain passage
      }
    }
  }
}
