import Fastify, { type FastifyError } from 'fastify';
import cookie from '@fastify/cookie';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import type { Config } from './config.js';
import type { Database } from './db/index.js';
import { FeatureDisabled, routeKey, ruleFor } from './lib/feature-routes.js';
import { HttpError } from './lib/errors.js';
import { FeatureStore } from './lib/features.js';
import { mailerFromConfig, type Mailer } from './lib/mailer.js';
import { LocalStorage, storageFromConfig, type Storage } from './lib/storage.js';
import { ResidenceExporter } from './lib/residence-export/exporter.js';
import { runTrainingJobs } from './lib/training-jobs.js';
import { Notifier, webPushSender, type PushSender } from './lib/notifier.js';
import { residenceTransactions } from './lib/rls.js';
import agendaRoutes from './routes/agenda.js';
import assistanceRoutes from './routes/assistance.js';
import auditRoutes from './routes/audit.js';
import authRoutes from './routes/auth.js';
import categoryRoutes from './routes/categories.js';
import featureRoutes from './routes/features.js';
import followUpRoutes from './routes/follow-ups.js';
import handoverRoutes from './routes/handover.js';
import healthRoutes from './routes/health.js';
import healthRecordRoutes from './routes/health-records.js';
import documentRoutes from './routes/documents.js';
import medicationRoutes from './routes/medications.js';
import incidentRoutes from './routes/incidents.js';
import absenceRoutes from './routes/absences.js';
import replacementRoutes from './routes/replacements.js';
import { runAbsenceJobs } from './lib/replacements.js';
import messageRoutes from './routes/messages.js';
import noteRoutes from './routes/notes.js';
import passwordRoutes from './routes/password.js';
import profileRoutes from './routes/profile.js';
import platformRoutes from './routes/platform.js';
import platformFeatureRoutes from './routes/platform-features.js';
import pushRoutes from './routes/push.js';
import residenceExportRoutes from './routes/residence-exports.js';
import residentRoutes from './routes/residents.js';
import scheduleRoutes from './routes/schedule.js';
import staffRoutes from './routes/staff.js';
import { platformSessionRoutes } from './routes/platform-sessions.js';
import { platformUsageRoutes } from './routes/platform-usage.js';
import { residenceStatsRoutes } from './routes/residence-stats.js';
import statsRoutes from './routes/stats.js';
import { storageLocalRoutes } from './routes/storage-local.js';
import { trainingRoutes } from './routes/trainings.js';
import { platformTrainingRoutes } from './routes/platform-trainings.js';
import supportRoutes from './routes/support.js';
import userRoutes from './routes/users.js';

declare module 'fastify' {
  interface FastifyInstance {
    db: Database;
    config: Config;
    mailer: Mailer;
    notifier: Notifier;
    features: FeatureStore;
    routeKeys: Set<string>;
    storage: Storage;
    exporter: ResidenceExporter;
  }
}

export async function buildApp(
  config: Config,
  db: Database,
  mailer: Mailer = mailerFromConfig(config),
  pushSender: PushSender | null = webPushSender(config),
  storage: Storage = storageFromConfig(config),
) {
  const app = Fastify({
    // Les N proxys les plus proches sont de confiance (même règle que « trust proxy = N »)
    trustProxy: config.TRUST_PROXY > 0 ? (_address: string, hop: number) => hop < config.TRUST_PROXY : false,
    logger: config.NODE_ENV === 'test' ? false : {
      level: 'info',
      redact: ['req.headers.authorization'],
    },
  }).withTypeProvider<TypeBoxTypeProvider>();

  app.decorate('db', db);
  app.decorate('config', config);
  // Échec d'envoi : la route répond 502 ; la cause (fournisseur, clé, adresse) va au journal du serveur
  app.decorate('mailer', {
    async send(mail) {
      try {
        await mailer.send(mail);
      } catch (err) {
        app.log.error({ err, to: mail.to.replace(/^(.).*@/, '$1…@') }, 'envoi de courriel');
        throw err;
      }
    },
  } satisfies Mailer);
  // Fonctionnalités activables par résidence (cache de 30 s)
  const features = new FeatureStore(db);
  app.decorate('features', features);
  app.decorate('notifier', new Notifier(db, pushSender, app.log, features));
  // Fichiers des formations (lib/storage.ts)
  app.decorate('storage', storage);
  // Export complet d'une résidence, préparé en arrière-plan
  const exporter = new ResidenceExporter(app);
  app.decorate('exporter', exporter);
  if (storage.driver === 'local' && config.NODE_ENV === 'production') {
    app.log.warn('STORAGE_DRIVER=local en production : les fichiers des formations passent par l’API et un disque non durable');
  }

  // Rappels d'échéance des suivis (pas pendant les tests : ils l'appellent eux-mêmes)
  let reminders: NodeJS.Timeout | undefined;
  if (pushSender && config.PUSH_REMINDER_INTERVAL_SECONDS > 0 && config.NODE_ENV !== 'test') {
    app.addHook('onReady', async () => {
      reminders = setInterval(() => {
        app.notifier.sendDueReminders().catch((err: unknown) => app.log.error({ err }, 'rappels de suivis'));
      }, config.PUSH_REMINDER_INTERVAL_SECONDS * 1000);
      reminders.unref();
    });
  }
  // Absences : offres expirées, confirmation automatique, rappel « quart non
  // comblé » (pas pendant les tests : ils l'appellent eux-mêmes)
  let absenceJobs: NodeJS.Timeout | undefined;
  if (config.ABSENCE_JOBS_INTERVAL_SECONDS > 0 && config.NODE_ENV !== 'test') {
    app.addHook('onReady', async () => {
      absenceJobs = setInterval(() => {
        runAbsenceJobs(app).catch((err: unknown) => app.log.error({ err }, 'absences : tâches périodiques'));
      }, config.ABSENCE_JOBS_INTERVAL_SECONDS * 1000);
      absenceJobs.unref();
    });
  }
  // Formations : échéance proche, en retard, certification qui expire
  let trainingJobs: NodeJS.Timeout | undefined;
  if (config.TRAINING_JOBS_INTERVAL_SECONDS > 0 && config.NODE_ENV !== 'test') {
    app.addHook('onReady', async () => {
      trainingJobs = setInterval(() => {
        runTrainingJobs(app).catch((err: unknown) => app.log.error({ err }, 'formations : rappels'));
      }, config.TRAINING_JOBS_INTERVAL_SECONDS * 1000);
      trainingJobs.unref();
    });
  }
  // Exports : fichiers expirés supprimés, préparations interrompues déclarées échouées
  let exportJobs: NodeJS.Timeout | undefined;
  if (config.EXPORT_JOBS_INTERVAL_SECONDS > 0 && config.NODE_ENV !== 'test') {
    app.addHook('onReady', async () => {
      exportJobs = setInterval(() => {
        exporter.cleanUp().catch((err: unknown) => app.log.error({ err }, 'exports : nettoyage'));
      }, config.EXPORT_JOBS_INTERVAL_SECONDS * 1000);
      exportJobs.unref();
    });
  }
  app.addHook('onClose', async () => {
    clearInterval(exportJobs);
    await exporter.stop();
    clearInterval(reminders);
    clearInterval(absenceJobs);
    clearInterval(trainingJobs);
    await app.notifier.flush();
    await db.destroy();
  });

  await app.register(jwt, {
    secret: config.JWT_SECRET,
    sign: { algorithm: 'HS256', expiresIn: `${config.ACCESS_TOKEN_TTL_MINUTES}m` },
    verify: { algorithms: ['HS256'] },
  });
  await app.register(cookie);   // jeton de rafraîchissement du navigateur (routes/auth.ts)
  // Pas de limite globale : seulement sur les routes qui la déclarent (login)
  await app.register(rateLimit, { global: false });

  // Erreurs serveur : détail dans les logs, jamais dans la réponse
  // (pas de message SQL ni de nom de table envoyé au client).
  app.setErrorHandler((error: FastifyError, request, reply) => {
    const status = error.statusCode ?? 500;
    // Erreur prévue côté serveur (ex. 502 mail_failed : le fournisseur de
    // courriel refuse) : son code et son message, rédigés pour l'utilisateur
    if (error instanceof HttpError && status >= 500) {
      request.log.warn({ err: error }, error.code);
      return reply.code(status).send({ error: error.code, message: error.message });
    }
    if (status >= 500) {
      request.log.error({ err: error }, 'erreur interne');
      return reply.code(500).send({ error: 'internal_error', message: 'Erreur interne.' });
    }
    if (error.validation) {
      return reply.code(400).send({ error: 'validation', message: error.message });
    }
    // Erreurs du module JWT (FST_JWT_*) : réponse uniforme, en français.
    // « token_expired » indique au client de passer par /auth/refresh.
    if (error.code?.startsWith('FST_JWT_')) {
      return error.code === 'FST_JWT_AUTHORIZATION_TOKEN_EXPIRED'
        ? reply.code(401).send({ error: 'token_expired', message: 'Session expirée : renouveler le jeton.' })
        : reply.code(401).send({ error: 'unauthorized', message: 'Connexion requise.' });
    }
    if (status === 429) {
      return reply.code(429).send({ error: 'too_many_requests', message: 'Trop de tentatives : réessayer dans une minute.' });
    }
    // Fonction masquée ou en consultation : le module concerné, pour l'interface
    const feature = error instanceof FeatureDisabled ? { feature: error.feature } : {};
    return reply.code(status).send({ error: error.code ?? 'error', message: error.message, ...feature });
  });

  // Accès d'assistance (admin plateforme) : lecture seule. Refusé dès la
  // réception, avant même la validation du corps (auth.ts revérifie l'accès).
  app.addHook('onRequest', async (request, reply) => {
    if (request.method === 'GET' || request.method === 'HEAD') return;
    const header = request.headers.authorization;
    if (!header?.startsWith('Bearer ')) return;
    let payload: { asst?: string } | null = null;
    try {
      payload = app.jwt.verify<{ asst?: string }>(header.slice(7));
    } catch {
      return;   // jeton invalide : la route répondra 401
    }
    if (payload.asst) {
      return reply.code(403).send({ error: 'assistance_read_only', message: 'Accès d’assistance : consultation seulement.' });
    }
  });

  // Chaque route d'une résidence s'exécute dans la transaction de cette
  // résidence (RLS) : request.db, réponse envoyée après le COMMIT (lib/rls.ts)
  residenceTransactions(app);

  // Toute route doit être rattachée à un module ou déclarée toujours active
  // (lib/feature-routes.ts) : une route oubliée empêche l'API de démarrer.
  app.decorate('routeKeys', new Set<string>());
  let checkRoutes = true;   // routes de l'API (les tests en ajoutent ensuite pour eux-mêmes)
  app.addHook('onRoute', (route) => {
    if (!checkRoutes) return;
    for (const method of [route.method].flat()) {
      if (method === 'HEAD' || method === 'OPTIONS') continue;
      const key = routeKey(method, route.url);
      if (!ruleFor(method, route.url)) throw new Error(`Route sans module (lib/feature-routes.ts) : ${key}`);
      app.routeKeys.add(key);
    }
  });

  await app.register(healthRoutes);
  await app.register(authRoutes);
  await app.register(categoryRoutes);
  await app.register(noteRoutes);
  await app.register(followUpRoutes);
  await app.register(residentRoutes);
  await app.register(residenceExportRoutes);
  await app.register(handoverRoutes);
  await app.register(staffRoutes);
  await app.register(messageRoutes);
  await app.register(userRoutes);
  await app.register(passwordRoutes);
  await app.register(profileRoutes);
  await app.register(auditRoutes);
  await app.register(agendaRoutes);
  await app.register(scheduleRoutes);
  await app.register(statsRoutes);
  await app.register(residenceStatsRoutes);
  await app.register(assistanceRoutes);
  await app.register(supportRoutes);
  await app.register(platformRoutes);
  await app.register(pushRoutes);
  await app.register(featureRoutes);
  await app.register(platformFeatureRoutes);
  await app.register(platformUsageRoutes);
  await app.register(platformSessionRoutes);
  await app.register(healthRecordRoutes);
  await app.register(medicationRoutes);
  await app.register(documentRoutes);
  await app.register(incidentRoutes);
  await app.register(absenceRoutes);
  await app.register(replacementRoutes);
  await app.register(trainingRoutes(storage));
  await app.register(platformTrainingRoutes(storage));
  if (storage instanceof LocalStorage) await app.register(storageLocalRoutes(storage));
  checkRoutes = false;

  return app;
}

export type App = Awaited<ReturnType<typeof buildApp>>;
