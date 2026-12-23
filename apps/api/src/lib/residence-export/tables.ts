// Export complet : ce que devient chaque table de la base.
//
// Chaque table est soit exportée (REGISTRIES, MESSAGING), soit écartée avec une raison
// (NOT_EXPORTED). Une nouvelle migration qui crée une table sans la ranger ici
// fait échouer test/residence-export.test.ts : rien n'est oublié en silence.
import { sql, type RawBuilder } from 'kysely';

export type ExportFolder = 'registres' | 'messagerie';

export interface ExportedTable {
  table: string;
  file: string;                                       // nom du fichier, sans extension
  folder: ExportFolder;
  where: (residenceId: string) => RawBuilder<unknown>;  // t : la table
  omit?: string[];                                    // colonnes jamais exportées
}

const ofResidence = (id: string) => sql`t.residence_id = ${id}`;

// Formations de la résidence, et celles du catalogue commun que son personnel a suivies
const usedTrainings = (id: string) => sql`(t.residence_id = ${id} OR t.id IN (
  SELECT training_id FROM training_assignments WHERE residence_id = ${id}
  UNION SELECT training_id FROM training_completions WHERE residence_id = ${id}
  UNION SELECT training_id FROM training_attempts WHERE residence_id = ${id}))`;
const ownTraining = (id: string) => sql`t.training_id IN (SELECT id FROM trainings WHERE residence_id = ${id})`;

const registry = (table: string, file: string, extra: Partial<ExportedTable> = {}): ExportedTable =>
  ({ table, file, folder: 'registres', where: ofResidence, ...extra });

// Messagerie : les annonces de la direction toujours, les échanges entre
// employés seulement si la responsable le demande (messages privés)
const ANNOUNCEMENTS = sql`SELECT id FROM conversations WHERE kind = 'announcements'`;
const messaging = (table: string, file: string, conversation: RawBuilder<unknown>) => (all: boolean): ExportedTable => ({
  table, file, folder: 'messagerie',
  where: (id) => all ? ofResidence(id) : sql`t.residence_id = ${id} AND ${conversation}`,
});
const byConversation = sql`t.conversation_id IN (${ANNOUNCEMENTS})`;
const byMessage = sql`t.message_id IN (SELECT id FROM messages WHERE conversation_id IN (${ANNOUNCEMENTS}))`;

const REGISTRIES: ExportedTable[] = [
  registry('residences', 'residence', { where: (id) => sql`t.id = ${id}` }),
  registry('users', 'employes', {
    omit: ['password_hash', 'mfa_secret', 'mfa_last_step', 'failed_login_count', 'locked_until', 'avatar', 'avatar_color'],
  }),
  registry('residents', 'residents'),
  registry('resident_intervenants', 'residents-intervenants'),
  registry('note_categories', 'notes-categories'),
  registry('notes', 'notes', { omit: ['search'] }),
  registry('note_versions', 'notes-corrections'),
  registry('note_reads', 'notes-lectures'),
  registry('follow_ups', 'suivis'),
  registry('handovers', 'releves'),
  registry('appointments', 'rendez-vous'),
  registry('health_profiles', 'sante-profils'),
  registry('health_profile_versions', 'sante-profils-versions'),
  registry('medications', 'medicaments'),
  registry('medication_versions', 'medicaments-corrections'),
  registry('medication_administrations', 'medicaments-administration'),
  registry('resident_documents', 'documents'),
  registry('incidents', 'incidents'),
  registry('incident_versions', 'incidents-corrections'),
  registry('shift_types', 'horaires-quarts-types'),
  registry('shifts', 'horaires-quarts'),
  registry('absence_settings', 'absences-reglages'),
  registry('absence_blackouts', 'absences-periodes-bloquees'),
  registry('absences', 'absences'),
  registry('absence_shifts', 'absences-quarts'),
  registry('shift_offers', 'remplacements-offres'),
  registry('shift_offer_responses', 'remplacements-reponses'),
  registry('vacation_entitlements', 'vacances-droits'),
  registry('vacation_adjustments', 'vacances-ajustements'),
  registry('trainings', 'formations', { where: usedTrainings }),
  registry('training_files', 'formations-fichiers', { where: ownTraining, omit: ['storage_key'] }),
  registry('training_questions', 'formations-questions', { where: ownTraining }),
  registry('training_assignments', 'formations-assignations'),
  registry('training_progress', 'formations-progression'),
  registry('training_attempts', 'formations-questionnaires'),
  registry('training_completions', 'formations-reussites'),
  registry('residence_features', 'fonctionnalites'),
  registry('user_features', 'fonctionnalites-exceptions'),
  registry('assistance_grants', 'acces-assistance'),
  registry('residence_exports', 'exports', { omit: ['storage_key', 'heartbeat_at'] }),
  registry('audit_log', 'journal-audit'),
];

const MESSAGING = [
  messaging('conversations', 'conversations', sql`t.kind = 'announcements'`),
  messaging('conversation_members', 'conversations-membres', byConversation),
  messaging('conversation_reads', 'conversations-lectures', byConversation),
  messaging('messages', 'messages', byConversation),
  messaging('message_versions', 'messages-corrections', byMessage),
  messaging('message_acks', 'annonces-confirmations', byMessage),
];

export const exportedTables = (includeMessaging: boolean): ExportedTable[] =>
  [...REGISTRIES, ...MESSAGING.map((t) => t(includeMessaging))];

export const NOT_EXPORTED: Record<string, string> = {
  account_tokens: 'secret de connexion',
  mfa_backup_codes: 'secret de connexion',
  refresh_tokens: 'secret de connexion',
  push_subscriptions: 'secret d’appareil',
  notification_preferences: 'réglage personnel d’un employé',
  training_reminders: 'suivi technique des avis envoyés',
  support_requests: 'privé : entre son auteur et la plateforme',
  support_messages: 'privé : entre son auteur et la plateforme',
  resident_document_files: 'exportés comme fichiers, dans le dossier du résident',
  platform_settings: 'réglage de la plateforme',
  schema_migrations: 'technique',
  ops_heartbeat: 'technique',
};
