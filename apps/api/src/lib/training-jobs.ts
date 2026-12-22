// Rappels des formations, pour toutes les résidences actives (app.ts).
import type { FastifyInstance } from 'fastify';
import { pushIn } from './locale.js';
import { dueTrainingReminders } from './trainings.js';

export async function runTrainingJobs(app: FastifyInstance, now = new Date()): Promise<number> {
  const residences = await app.db.selectFrom('residences').select('id').where('is_active', '=', true).execute();
  let total = 0;
  for (const { id } of residences) {
    const reminders = await dueTrainingReminders(app.db, id, now);
    for (const r of reminders) {
      const text = r.kind === 'expiring' ? pushIn((x) => x.trainingExpiring)
        : r.kind === 'overdue' ? pushIn((x) => x.trainingOverdue) : pushIn((x) => x.trainingDueSoon);
      app.notifier.notify([r.userId], 'trainings', { text, url: `/formations/${r.trainingId}`, tag: `training-${r.trainingId}` });
    }
    total += reminders.length;
  }
  return total;
}
