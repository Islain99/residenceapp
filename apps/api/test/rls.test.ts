// Isolation des résidences par la base (RLS, migration 0014) : table residents.
// Directement en SQL, avec le compte de l'API (app_user), sans passer par les
// routes : c'est le filet de sécurité si une requête oubliait son filtre.
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import type { Database } from '../src/db/index.js';
import type { DB } from '../src/db/types.js';
import type { Db } from '../src/lib/note-view.js';
import { withResidence } from '../src/lib/rls.js';
import { TEST_DB } from './global-setup.js';
import { RESIDENCE_A, RESIDENCE_B } from './helpers.js';

// Une seule connexion : chaque requête reprend celle de la précédente, donc un
// réglage qui survivrait à sa transaction se verrait forcément
let db: Database;

beforeAll(() => {
  const url = new URL(loadConfig({ NODE_ENV: 'test' }).DATABASE_URL);
  url.pathname = `/${TEST_DB}`;
  db = new Kysely<DB>({
    dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString: url.toString(), max: 1 }) }),
  });
});

afterAll(async () => { await db.destroy(); });

const countResidents = (q: Db) =>
  q.selectFrom('residents').select((eb) => eb.fn.countAll<string>().as('n'))
    .executeTakeFirstOrThrow().then((r) => Number(r.n));

// Résidence inscrite sur la connexion (null : aucune)
const currentResidence = async () => (await sql<{ r: string | null }>`
  SELECT NULLIF(current_setting('app.residence_id', true), '') AS r`.execute(db)).rows[0]!.r;

describe('RLS sur residents', () => {
  it('est activée et forcée (le propriétaire y est soumis aussi)', async () => {
    const { rows: [t] } = await sql<{ enabled: boolean; forced: boolean }>`
      SELECT relrowsecurity AS enabled, relforcerowsecurity AS forced
      FROM pg_class WHERE oid = 'residents'::regclass`.execute(db);
    expect(t).toEqual({ enabled: true, forced: true });
  });

  it('sans app.residence_id : aucune ligne, même sans filtre', async () => {
    expect(await currentResidence()).toBeNull();
    expect(await countResidents(db)).toBe(0);
    // … alors que la résidence A en a bien (données fictives)
    expect(await withResidence(db, RESIDENCE_A, countResidents)).toBeGreaterThan(0);
  });

  it('sans app.residence_id : toute écriture est refusée', async () => {
    await expect(db.insertInto('residents')
      .values({ residence_id: RESIDENCE_A, first_name: 'Sans', last_name: 'Résidence' }).execute())
      .rejects.toMatchObject({ code: '42501' });   // insufficient_privilege : politique RLS
    const updated = await db.updateTable('residents').set({ room: '999' })
      .where('residence_id', '=', RESIDENCE_A).executeTakeFirst();
    expect(updated.numUpdatedRows).toBe(0n);
  });

  it('le réglage ne fuit pas vers la requête suivante sur la même connexion', async () => {
    await withResidence(db, RESIDENCE_A, async (trx) => {
      expect((await sql<{ r: string }>`SELECT current_setting('app.residence_id') AS r`.execute(trx)).rows[0]!.r)
        .toBe(RESIDENCE_A);
    });
    expect(await currentResidence()).toBeNull();
    expect(await countResidents(db)).toBe(0);

    // Après une erreur (ROLLBACK) non plus
    await expect(withResidence(db, RESIDENCE_A, async (trx) => {
      await countResidents(trx);
      throw new Error('échec voulu');
    })).rejects.toThrow('échec voulu');
    expect(await currentResidence()).toBeNull();
    expect(await countResidents(db)).toBe(0);
  });

  it("une résidence ne voit ni ne modifie les résidents d'une autre", async () => {
    await withResidence(db, RESIDENCE_B, async (trx) => {
      // Même en demandant explicitement la résidence A
      const rows = await trx.selectFrom('residents').select('id').where('residence_id', '=', RESIDENCE_A).execute();
      expect(rows).toEqual([]);
      const updated = await trx.updateTable('residents').set({ room: '999' })
        .where('residence_id', '=', RESIDENCE_A).executeTakeFirst();
      expect(updated.numUpdatedRows).toBe(0n);
    });
    // Ni en créer un au nom de la résidence A
    await expect(withResidence(db, RESIDENCE_B, (trx) => trx.insertInto('residents')
      .values({ residence_id: RESIDENCE_A, first_name: 'Intrus', last_name: 'B' }).execute()))
      .rejects.toMatchObject({ code: '42501' });
  });

  it('la plateforme ne lit que des totaux (residents_active_count)', async () => {
    const { rows: [r] } = await sql<{ n: string }>`SELECT residents_active_count(${RESIDENCE_A}::uuid) AS n`.execute(db);
    expect(Number(r!.n)).toBeGreaterThan(0);
  });
});
