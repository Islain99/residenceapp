// Configuration lue dans l'environnement (et dans .env s'il existe),
// validée au démarrage : une valeur manquante arrête l'API tout de suite.
import { Type, type Static } from 'typebox';
import { Value } from 'typebox/value';

const ConfigSchema = Type.Object({
  NODE_ENV: Type.Union(
    [Type.Literal('development'), Type.Literal('test'), Type.Literal('production')],
    { default: 'development' },
  ),
  HOST: Type.String({ default: '127.0.0.1' }),   // :: sur un hébergeur (IPv6 + IPv4 ; Railway l'exige)
  // Nombre de proxys de confiance devant l'API, pour lire la vraie adresse IP
  // du client (X-Forwarded-For) : limites de connexion et journal d'audit.
  // 0 en local ; Vercel → Railway : 2. Trop élevé, un client pourrait falsifier son adresse.
  TRUST_PROXY: Type.Integer({ minimum: 0, maximum: 5, default: 0 }),
  PORT: Type.Integer({ minimum: 1, maximum: 65535, default: 3000 }),
  DATABASE_URL: Type.String({ minLength: 1 }),
  // Secret de signature des jetons d'accès (HS256) : 32 caractères minimum
  JWT_SECRET: Type.String({ minLength: 32 }),
  ACCESS_TOKEN_TTL_MINUTES: Type.Integer({ minimum: 1, maximum: 60, default: 15 }),
  // Requêtes de connexion par minute et par adresse IP. Large : tout le
  // personnel d'une résidence partage souvent la même adresse (Wi-Fi).
  LOGIN_RATE_LIMIT_MAX: Type.Integer({ minimum: 1, default: 30 }),
  // Blocage par compte : après LOGIN_MAX_ATTEMPTS mauvais mots de passe
  // d'affilée, le compte est bloqué LOGIN_LOCK_MINUTES, quelle que soit l'adresse IP.
  LOGIN_MAX_ATTEMPTS: Type.Integer({ minimum: 1, default: 5 }),
  LOGIN_LOCK_MINUTES: Type.Integer({ minimum: 1, default: 15 }),
  // Adresse de l'interface web : liens des courriels (invitation, mot de passe oublié)
  APP_URL: Type.String({ default: 'http://localhost:5173' }),
  // Serveur d'envoi des courriels. Développement : Mailpit (database/docker-compose.yml)
  SMTP_URL: Type.String({ default: 'smtp://127.0.0.1:1025' }),
  MAIL_FROM: Type.String({ default: 'Havria <no-reply@residence.local>' }),
  // Envoi par API HTTPS (prioritaire sur SMTP_URL) : une seule des deux.
  // Railway bloque le SMTP sortant, sauf sur le plan Pro.
  RESEND_API_KEY: Type.Optional(Type.String({ minLength: 10 })),
  BREVO_API_KEY: Type.Optional(Type.String({ minLength: 10 })),
  // Double authentification : clé de chiffrement des secrets TOTP (32 caractères
  // minimum). Absente : dérivée de JWT_SECRET — changer JWT_SECRET obligerait
  // alors chaque responsable à reconfigurer son application. À définir en production.
  MFA_ENCRYPTION_KEY: Type.Optional(Type.String({ minLength: 32 })),
  MFA_ISSUER: Type.String({ default: 'Havria' }),   // nom affiché dans l'application d'authentification
  // Notifications push (Web Push). Clés : npx web-push generate-vapid-keys.
  // Absentes : notifications désactivées (l'interface ne propose pas de les activer).
  VAPID_PUBLIC_KEY: Type.Optional(Type.String({ minLength: 20 })),
  VAPID_PRIVATE_KEY: Type.Optional(Type.String({ minLength: 20 })),
  VAPID_SUBJECT: Type.String({ default: 'mailto:no-reply@residence.local' }),
  // Rappels d'échéance des suivis : vérification toutes les N secondes (0 : jamais)
  PUSH_REMINDER_INTERVAL_SECONDS: Type.Integer({ minimum: 0, default: 300 }),
  // Documents joints au dossier d'un résident (PDF, JPEG, PNG) : taille maximale
  // d'un fichier, en Mo. Hébergement derrière Vercel : la requête relayée vers
  // l'API est aussi limitée par Vercel (vérifier la limite du plan).
  DOCUMENT_MAX_MB: Type.Integer({ minimum: 1, maximum: 50, default: 10 }),
  // Absences : offres expirées, confirmation automatique d'un remplaçant,
  // rappel « quart non comblé » ; vérification toutes les N secondes (0 : jamais)
  ABSENCE_JOBS_INTERVAL_SECONDS: Type.Integer({ minimum: 0, default: 60 }),
  // Fichiers des formations (documents, audios, vidéos) et exports d'une
  // résidence : stockage objet.
  //   s3    : bucket compatible S3 (AWS, Cloudflare R2, Railway Buckets,
  //           MinIO…). Le navigateur envoie et lit les fichiers directement
  //           dans le bucket (adresses signées) : rien ne passe par Vercel.
  //           Le bucket doit accepter PUT et GET depuis l'adresse du site (CORS).
  //   local : dossier STORAGE_LOCAL_DIR, servi par l'API (développement, tests).
  STORAGE_DRIVER: Type.Union([Type.Literal('local'), Type.Literal('s3')], { default: 'local' }),
  STORAGE_LOCAL_DIR: Type.String({ default: './storage' }),
  S3_ENDPOINT: Type.Optional(Type.String()),          // vide : AWS
  S3_REGION: Type.String({ default: 'auto' }),
  S3_BUCKET: Type.Optional(Type.String()),
  S3_ACCESS_KEY_ID: Type.Optional(Type.String()),
  S3_SECRET_ACCESS_KEY: Type.Optional(Type.String()),
  S3_FORCE_PATH_STYLE: Type.Boolean({ default: false }),   // MinIO et certains fournisseurs
  // Taille maximale d'un fichier de formation, en Mo
  TRAINING_FILE_MAX_MB: Type.Integer({ minimum: 1, maximum: 5000, default: 300 }),
  // Rappels des formations (échéance proche, en retard, certification qui
  // expire) : vérification toutes les N secondes (0 : jamais)
  TRAINING_JOBS_INTERVAL_SECONDS: Type.Integer({ minimum: 0, default: 3600 }),
  // Export complet d'une résidence : jours avant la suppression automatique du
  // fichier, et vérification toutes les N secondes (0 : jamais)
  EXPORT_KEEP_DAYS: Type.Integer({ minimum: 1, maximum: 30, default: 7 }),
  EXPORT_JOBS_INTERVAL_SECONDS: Type.Integer({ minimum: 0, default: 900 }),
});

export type Config = Static<typeof ConfigSchema>;

export function loadConfig(overrides: Partial<Record<keyof Config, unknown>> = {}): Config {
  try {
    process.loadEnvFile();   // .env du dossier courant ; n'écrase pas les variables déjà définies
  } catch {
    // pas de .env : on utilise seulement l'environnement
  }
  let value: unknown = Value.Default(ConfigSchema, { ...process.env, ...overrides });
  value = Value.Clean(ConfigSchema, Value.Convert(ConfigSchema, value));
  if (!Value.Check(ConfigSchema, value)) {
    const errors = [...Value.Errors(ConfigSchema, value)]
      .map((e) => `  ${e.instancePath.slice(1) || '(racine)'} : ${e.message}`);
    throw new Error(`Configuration invalide :\n${[...new Set(errors)].join('\n')}`);
  }
  if (value.STORAGE_DRIVER === 's3') {
    const missing = (['S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'] as const).filter((k) => !value[k]);
    if (missing.length) throw new Error(`Configuration invalide :\n  STORAGE_DRIVER=s3 exige ${missing.join(', ')}`);
  }
  return value;
}
