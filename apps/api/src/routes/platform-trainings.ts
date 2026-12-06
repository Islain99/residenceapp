// Catalogue de formations de la plateforme (administration de la plateforme).
// Une formation publiée ici apparaît dans toutes les résidences : chacune
// l'assigne à son personnel et en garde les résultats.
//
//   GET  /platform/trainings      catalogue, avec l'usage (résidences qui l'assignent, réussites)
//   + édition (routes/training-editor.ts) sous /platform/trainings et
//     /platform/training-files (aperçu des fichiers compris)
import { Type, type FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { requireRole } from '../auth.js';
import type { Storage } from '../lib/storage.js';
import { summaryQuery, toSummary, TrainingSummary, trainingEditorRoutes } from './training-editor.js';

export const platformTrainingRoutes = (storage: Storage): FastifyPluginAsyncTypebox => async (app) => {
  const { db } = app;
  const admin = requireRole('admin');

  await app.register(trainingEditorRoutes({
    base: '/platform/trainings', files: '/platform/training-files', guard: admin, owner: () => null, storage, preview: true,
  }));

  app.get('/platform/trainings', {
    preHandler: admin,
    schema: {
      response: {
        200: Type.Array(Type.Object({
          ...TrainingSummary.properties,
          usage: Type.Object({ residences: Type.Integer(), completions: Type.Integer() }),
        })),
      },
    },
  }, async () => {
    const rows = await summaryQuery(db).where('t.residence_id', 'is', null).orderBy('t.title').execute();
    const ids = rows.map((r) => r.id);
    const [assigned, completed] = ids.length ? await Promise.all([
      db.selectFrom('training_assignments')
        .select(['training_id', (eb) => eb.fn.count<string>('residence_id').distinct().as('n')])
        .where('training_id', 'in', ids).where('removed_at', 'is', null).groupBy('training_id').execute(),
      db.selectFrom('training_completions')
        .select(['training_id', (eb) => eb.fn.countAll<string>().as('n')])
        .where('training_id', 'in', ids).where('revoked_at', 'is', null).groupBy('training_id').execute(),
    ]) : [[], []];
    return rows.map((t) => ({
      ...toSummary(t),
      usage: {
        residences: Number(assigned.find((a) => a.training_id === t.id)?.n ?? 0),
        completions: Number(completed.find((c) => c.training_id === t.id)?.n ?? 0),
      },
    }));
  });
};
