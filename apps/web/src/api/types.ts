// Formes des réponses de l'API (apps/api/src/routes, apps/api/src/lib).

export type Role = 'prepose' | 'infirmiere' | 'responsable' | 'admin';

export interface User {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: Role;
  residenceId: string | null;
  phone: string | null;
  avatar: string | null;         // avatar illustré « style:nom » (lib/avatar.ts) ; null : initiales
  avatarColor: string | null;    // null : couleur tirée de l'id (lib/avatar.ts)
  locale: 'fr' | 'en';           // langue du compte : interface, courriels, notifications
}

// Mon profil (PATCH /auth/me)
export interface ProfileInput {
  firstName?: string;
  lastName?: string;
  phone?: string | null;
  avatar?: string | null;
  avatarColor?: string | null;
  locale?: 'fr' | 'en';
}

export interface Person {
  id: string;
  firstName: string;
  lastName: string;
}

export interface Category {
  id: string;
  label: string;
}

// Gestion des catégories (responsable)
export interface ManagedCategory extends Category {
  sortOrder: number;
  isActive: boolean;
}

// Journal d'audit (responsable)
export interface AuditEntry {
  id: string;
  at: string;
  action: string;
  entity: string;
  entityId: string | null;
  user: Person | null;          // qui a agi
  target: Person | null;        // compte visé (élément « compte »)
  details: Record<string, unknown> | null;
  ip: string | null;
}

export interface AuditPage {
  items: AuditEntry[];
  nextCursor: string | null;
}

export interface ResidentRef {
  id: string;
  firstName: string;
  lastName: string;
  room: string | null;
}

export interface Note {
  id: string;
  occurredAt: string;
  description: string;
  intervention: string | null;
  isPriority: boolean;
  isPositive: boolean;
  status: 'active' | 'annulee';
  cancelReason: string | null;
  cancelledAt: string | null;
  cancelledBy: Person | null;
  author: Person;
  category: Category;
  resident: ResidentRef | null;
  versionCount: number;
  // Lecture confirmée. Consigne prioritaire corrigée depuis ma lecture : false (à relire)
  readByMe: boolean;
  modifiedSinceRead: boolean;   // note ordinaire corrigée après ma lecture
  contentEditedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NoteVersion {
  editedAt: string;
  editedBy: Person;
  previous: {
    description: string;
    intervention: string | null;
    categoryId: string;
    residentId: string | null;
    occurredAt: string;
    isPriority: boolean;
    isPositive: boolean;
  };
}

export interface FollowUp {
  id: string;
  description: string;
  dueAt: string | null;
  isOverdue: boolean;
  assignedTo: Person | null;
  createdBy: Person | null;
  createdAt: string;
  closedAt: string | null;
  closedBy: Person | null;
  closingNote: string | null;
  note: { id: string; occurredAt: string; excerpt: string };
  resident: ResidentRef | null;
}

export interface NoteDetail extends Note {
  versions: NoteVersion[];
  followUps: FollowUp[];
  reads: { user: Person; readAt: string }[];
  unreadBy: Person[];           // consigne prioritaire : qui ne l'a pas encore lue
}

export interface NotePage {
  items: Note[];
  nextCursor: string | null;
}

export interface NoteInput {
  occurredAt: string;
  categoryId: string;
  residentId: string | null;
  description: string;
  intervention: string | null;
  isPriority: boolean;
  isPositive: boolean;
}

export interface ResidentSummary extends ResidentRef {
  status: 'actif' | 'parti';
  specialInstructions: string | null;
}

export interface Resident extends ResidentSummary {
  birthDate: string | null;
  emergencyContact: string | null;
  admittedAt: string | null;
  leftAt: string | null;
  restrictedNotes?: string | null;   // présent seulement pour infirmière / responsable
  createdAt: string;
  updatedAt: string;
}

export interface ResidentInput {
  firstName: string;
  lastName: string;
  room: string | null;
  birthDate: string | null;
  emergencyContact: string | null;
  specialInstructions: string | null;
  restrictedNotes?: string | null;
  admittedAt: string | null;
}

export interface StaffMember extends Person {
  role: Role;
}

export interface Account extends StaffMember {
  email: string;
  isActive: boolean;
  status: 'invited' | 'active' | 'inactive';
  lastLoginAt: string | null;
  invitationExpiresAt: string | null;
  phone: string | null;
  avatar: string | null;
  avatarColor: string | null;
}

export interface AccountInput {
  email: string;
  firstName: string;
  lastName: string;
  role: Exclude<Role, 'admin'>;
  locale?: 'fr' | 'en';    // langue des courriels et des notifications (français par défaut)
}

export interface Handover {
  generatedAt: string;
  since: string;
  lastHandoverAt: string | null;
  notes: Note[];
  truncated: boolean;
  counts: { notes: number; priority: number; unread: number };
  followUps: FollowUp[];
  appointments: Appointment[];   // prochaines 24 h
}

export type AppointmentKind = 'medical' | 'transport' | 'visite' | 'activite' | 'reunion' | 'autre';

export interface Appointment {
  id: string;
  kind: AppointmentKind;
  title: string;
  location: string | null;
  startsAt: string;
  endsAt: string | null;
  details: string | null;
  status: 'prevu' | 'annule';
  cancelReason: string | null;
  cancelledAt: string | null;
  cancelledBy: Person | null;
  resident: ResidentRef | null;
  createdBy: Person;
  createdAt: string;
  updatedAt: string;
}

export interface AppointmentInput {
  kind: AppointmentKind;
  title: string;
  residentId: string | null;
  location: string | null;
  startsAt: string;
  endsAt: string | null;
  details: string | null;
}

export interface ShiftType {
  id: string;
  label: string;
  startTime: string;   // HH:MM, heure locale
  endTime: string;     // ≤ startTime : finit le lendemain
  sortOrder: number;
  isActive: boolean;
}

export interface Shift {
  id: string;
  workDate: string;    // AAAA-MM-JJ, jour où le quart commence
  startTime: string;
  endTime: string;
  overnight: boolean;
  adjusted: boolean;   // heures différentes du quart type
  notes: string | null;
  shiftType: { id: string; label: string };
  user: Person & { role: Role };
  // Absences (jamais le motif) : quart d'un employé absent, et quart d'un remplaçant
  absent: boolean;
  coverage: 'uncovered' | 'offered' | 'covered' | null;
  replacedBy: Person | null;
  replaces: { shiftId: string; user: Person } | null;
  autoConfirmed: boolean;
}

export type StatsPeriod = 'month' | 'year';

export interface ResidentStats {
  resident: Person;
  period: { unit: StatsPeriod; start: string; end: string; previousStart: string };
  totals: {
    notes: number; positive: number; priority: number;
    previousNotes: number; previousPositive: number; previousPriority: number;
  };
  categories: { id: string; label: string; count: number; previousCount: number }[];
  timeline: { bucket: string; total: number; byCategory: Record<string, number> }[];   // jour (mois) ou mois (année)
  timeOfDay: { slot: 'nuit' | 'matin' | 'apres_midi' | 'soir'; count: number }[];
  followUps: { opened: number; closed: number; openNow: number };
  appointments: number;
  // Santé (null : module masqué pour la personne)
  doses: { given: number; refused: number; held: number; missed: number; previousGiven: number; previousNotGiven: number } | null;
  incidents: {
    total: number; falls: number; previousTotal: number; previousFalls: number;
    items: { id: string; year: number; number: number; type: IncidentType; severity: Severity; occurredAt: string }[];
  } | null;
}

// Statistiques de la résidence (routes/residence-stats.ts)
export type WatchFlag = 'repeatedFalls' | 'priorityUp' | 'notesUp' | 'dosesNotGiven';
export interface ResidenceResidentsStats {
  period: { unit: StatsPeriod; start: string; end: string; previousStart: string };
  totals: { residents: number; notes: number; priority: number; positive: number; previousNotes: number; previousPriority: number; previousPositive: number };
  categories: { id: string; label: string; count: number; previousCount: number }[];
  timeline: { bucket: string; total: number; previous: number }[];
  residents: {
    id: string; firstName: string; lastName: string; room: string | null; status: string;
    notes: number; previousNotes: number; priority: number; previousPriority: number;
    falls: number | null; incidents: number | null; dosesNotGiven: number | null; flags: WatchFlag[];
  }[];
  occupation: {
    active: number; admissions: number; previousAdmissions: number; departures: number; previousDepartures: number;
    averageStayDays: number | null; averageAge: number | null;
    ageBands: { band: '<75' | '75-84' | '85-94' | '95+' | 'unknown'; count: number }[];
    monthly: { month: string; active: number }[];
  };
}

export interface IncidentStats {
  year: number;
  totals: { total: number; previousTotal: number; accidents: number; previousAccidents: number; falls: number; previousFalls: number; open: number };
  byMonth: { month: number; count: number; previous: number }[];
  bySeverity: { severity: Severity; count: number }[];
  byType: { type: IncidentType; count: number; previous: number }[];
  byLocation: { location: string | null; count: number }[];
  otherLocations: number;
  byTimeOfDay: { slot: 'nuit' | 'matin' | 'apres_midi' | 'soir'; count: number }[];
  byWeekday: { weekday: number; count: number }[];
  atRisk: { id: string; firstName: string; lastName: string; room: string | null; falls: number; incidents: number; lastFallAt: string }[];
  delays: {
    closed: number; averageDaysToClose: number | null; medianDaysToClose: number | null; averageDaysToReview: number | null;
    open: number; openOverLimit: number;
    oldestOpen: { id: string; year: number; number: number; type: IncidentType; status: string; declaredAt: string; days: number }[];
  };
}

// Utilisation de la plateforme (routes/platform-usage.ts)
export type UsageModule = 'notes' | 'handovers' | 'followUps' | 'messages' | 'announcements' | 'appointments'
  | 'shifts' | 'absences' | 'doses' | 'incidents' | 'documents';
export interface PlatformUsage {
  days: 30 | 90;
  from: string;
  to: string;
  timezone: string;
  activity: { date: string; activeUsers: number; notes: number; logins: number }[];
  totals: { activeUsers: number; notes: number; logins: number; previousActiveUsers: number; previousNotes: number; previousLogins: number };
  modules: { residenceId: string; name: string; staffActive: number; counts: Record<UsageModule, number>; previous: Record<UsageModule, number>; hidden: UsageModule[] }[];
  adoption: { role: 'prepose' | 'infirmiere' | 'responsable'; total: number; active7: number; active30: number; never: number }[];
}

// ---------------------------------------------------------------------
// Messagerie
// ---------------------------------------------------------------------
export type ConversationKind = 'direct' | 'group' | 'team' | 'announcements';

export interface ConversationMember extends Person {
  isActive: boolean;
}

export interface Conversation {
  id: string;
  kind: ConversationKind;
  title: string;
  members: ConversationMember[];     // privée et groupe ; vide pour Équipe et Annonces
  memberCount: number;
  createdBy: string | null;
  lastMessage: { id: string; excerpt: string | null; author: Person; createdAt: string } | null;
  lastMessageAt: string | null;
  unreadCount: number;
  pendingAcks: number;               // annonces à confirmer
  canPost: boolean;
}

export interface Message {
  id: string;
  conversationId: string;
  author: Person;
  body: string | null;               // null : message retiré
  createdAt: string;
  editedAt: string | null;
  retractedAt: string | null;
  mine: boolean;
  editableUntil: string | null;      // mon message, modifiable jusqu'à cette heure
  ack: { ackedByMe: boolean; count: number } | null;   // annonces seulement
}

export interface MessagePage {
  items: Message[];
  nextCursor: string | null;
}

export interface MessagingSummary {
  unread: number;
  announcements: Message[];          // annonces que je n'ai pas encore confirmées
}

export interface AnnouncementAcks {
  acked: { user: Person; ackedAt: string }[];
  pending: Person[];
}

export interface AdminConversation {
  id: string;
  kind: 'direct' | 'group';
  title: string | null;
  members: Person[];
  messageCount: number;
  lastMessageAt: string | null;
}

export interface ConsultedMessage {
  id: string;
  author: Person;
  body: string;
  createdAt: string;
  editedAt: string | null;
  retractedAt: string | null;
  versions: { body: string; replacedAt: string }[];
}

// ---------------------------------------------------------------------
// Administration de la plateforme et accès d'assistance
// ---------------------------------------------------------------------
export interface ResidenceRef {
  id: string;
  name: string;
}

export interface PlatformResidence {
  id: string;
  name: string;
  type: 'RPA' | 'RI';
  timezone: string;
  isActive: boolean;
  createdAt: string;
  staffActive: number;
  responsablesActive: number;
  residentsActive: number;
  notesLast30Days: number;
  lastLoginAt: string | null;
  lockedAccounts: number;
  failedLogins24h: number;
  assistanceUntil: string | null;
  formula: FeatureFormula;
  hiddenModules: FeatureKey[];   // masqués pour tous les rôles
}

// Fonctionnalités activables (API : lib/features.ts)
export type FeatureKey = 'handover' | 'journal' | 'priority' | 'followUps' | 'messaging' | 'announcements'
  | 'agenda' | 'schedule' | 'residents' | 'stats' | 'dictation'
  | 'health' | 'medications' | 'mar' | 'documents' | 'incidents' | 'absences' | 'timeclock' | 'trainings';
export type FeatureLevel = 'off' | 'read' | 'full';
export type FeatureRole = 'prepose' | 'infirmiere' | 'responsable';
export type FeatureFormula = 'complete' | 'essential' | 'nurseJournal' | 'custom';
export type FeatureSettings = Partial<Record<FeatureKey, Partial<Record<FeatureRole, FeatureLevel>>>>;
export type FeatureGrid = Record<FeatureRole, Record<FeatureKey, FeatureLevel>>;

export interface FeatureNeed { feature: FeatureKey; min: FeatureLevel }

export interface FeatureDef {
  key: FeatureKey;
  levels: FeatureLevel[];
  ceiling: Record<FeatureRole, FeatureLevel>;
  requires: FeatureNeed[];
  requiresAny: FeatureNeed[];
}

export interface PlatformFeatures {
  residence: { id: string; name: string };
  formula: FeatureFormula;
  settings: FeatureSettings;
  effective: FeatureGrid;
  catalogue: FeatureDef[];
  formulas: Record<Exclude<FeatureFormula, 'custom'>, FeatureSettings>;
  updatedAt: string | null;
  updatedBy: Person | null;
  exceptions: FeatureException[];
  staff: (Person & { role: FeatureRole })[];
}

// Exception pour une personne : remplace le niveau de son rôle pour un module
export interface FeatureException {
  id: string;
  user: Person & { role: FeatureRole };
  feature: FeatureKey;
  level: FeatureLevel;
  roleLevel: FeatureLevel;
  effective: FeatureLevel;
  reason: string | null;
  createdAt: string;
  createdBy: Person | null;
}

// Réglages de sa résidence, vus par la responsable (GET /features/residence)
export interface ResidenceFeatures {
  formula: FeatureFormula;
  effective: FeatureGrid;
  catalogue: FeatureDef[];
  exceptions: Omit<FeatureException, 'createdBy'>[];
}

export interface FeatureChange { role: FeatureRole; feature: FeatureKey; from: FeatureLevel; to: FeatureLevel }

export interface PlatformAccount {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: Role;
  status: 'invited' | 'active' | 'inactive';
  lastLoginAt: string | null;
  lockedUntil: string | null;
  invitationExpiresAt: string | null;
  mfaEnabled: boolean;
}

export interface AssistanceGrant {
  id: string;
  residenceId: string;
  status: 'active' | 'expired' | 'revoked';
  reason: string | null;
  grantedAt: string;
  expiresAt: string;
  revokedAt: string | null;
  grantedBy: Person;
  revokedBy: Person | null;
  views: number;
}

export interface OpenAssistanceGrant extends AssistanceGrant {
  residence: ResidenceRef;
}

export interface PlatformResidenceDetail {
  residence: PlatformResidence;
  responsables: PlatformAccount[];
  staff: (Person & { role: Role })[];
  assistance: AssistanceGrant[];
}

export interface NewResidenceInput {
  name: string;
  type: 'RPA' | 'RI';
  timezone: string;
  responsable: { email: string; firstName: string; lastName: string; locale?: 'fr' | 'en' };
}

export interface PlatformSecurity {
  locked: (Person & { email: string; role: Role; residence: ResidenceRef | null; lockedUntil: string })[];
  failedLogins24h: { residence: ResidenceRef | null; count: number }[];
  events: { id: string; at: string; action: string; user: Person | null; residence: ResidenceRef | null; ip: string | null }[];
}

export interface PlatformAuditEntry extends AuditEntry {
  residence: ResidenceRef | null;
}

export interface PlatformAuditPage {
  items: PlatformAuditEntry[];
  nextCursor: string | null;
}

export interface AssistanceSession {
  accessToken: string;
  expiresAt: string;
  residence: ResidenceRef & { type: string };
}

// ---------------------------------------------------------------------
// Double authentification et notifications
// ---------------------------------------------------------------------
export interface LoginSession {
  accessToken: string;
  expiresIn: number;
  sharedDevice: boolean;
  // Durée de la session : inactivité permise et fin au plus tard
  session: { idleMinutes: number; maxEndsAt: string };
  user: User;
}

export interface MfaChallenge {
  mfa: 'required' | 'setup';
  mfaToken: string;
  expiresIn: number;
}

export interface MfaSetup {
  secret: string;
  otpauthUrl: string;
  qrSvg: string;
}

export interface MfaStatus {
  required: boolean;
  enabled: boolean;
  enabledAt: string | null;
  backupCodesRemaining: number;
}

export interface PushConfig {
  enabled: boolean;
  publicKey: string | null;
}

export interface PushPreferences {
  messages: boolean;
  announcements: boolean;
  priorityNotes: boolean;
  followUps: boolean;
  incidents: boolean;
  absences: boolean;
  trainings: boolean;
  devices: number;
}

// ---------------------------------------------------------------------
// Dossier de santé (routes/health-records.ts, medications.ts, documents.ts)
// ---------------------------------------------------------------------
export interface ResidentRef { id: string; firstName: string; lastName: string; room: string | null }

export type CareLevel = 'A' | 'B' | 'C' | 'D';
export type Mobility = 'autonomous' | 'aid' | 'assisted' | 'wheelchair' | 'bedridden';

export interface HealthFields {
  allergies: string | null;
  diagnoses: string | null;
  physician: string | null;
  pharmacy: string | null;
  careLevel: CareLevel | null;
  cpr: boolean | null;              // réanimation : oui, non, inconnu
  careLevelDate: string | null;     // AAAA-MM-JJ
  mobility: Mobility | null;
  diet: string | null;
  fallRisk: boolean;
  wanderingRisk: boolean;
  swallowingRisk: boolean;
  otherAlerts: string | null;
}

export interface HealthProfile extends HealthFields {
  residentId: string;
  version: number;                  // 0 : aucun profil encore
  updatedAt: string | null;
  updatedBy: Person | null;
  versionCount: number;
}

export interface HealthVersion {
  version: number;
  editedAt: string;
  editedBy: Person;
  previous: Partial<HealthFields>;
}

// Alertes visibles par toute l'équipe
export interface HealthAlerts {
  resident: ResidentRef;
  allergies: string | null;
  careLevel: CareLevel | null;
  cpr: boolean | null;
  mobility: Mobility | null;
  diet: string | null;
  fallRisk: boolean;
  wanderingRisk: boolean;
  swallowingRisk: boolean;
  otherAlerts: string | null;
}

export type MedicationRoute = 'oral' | 'sublingual' | 'topical' | 'inhaled' | 'ophthalmic' | 'otic' | 'nasal'
  | 'rectal' | 'transdermal' | 'injection' | 'other';

export interface MedicationInput {
  name: string;
  dose: string;
  route: MedicationRoute;
  times: string[];                  // HH:MM, heure de la résidence
  asNeeded: boolean;
  instructions: string | null;
  prescriber: string | null;
  startDate: string;
  endDate: string | null;
}

export interface Medication extends MedicationInput {
  id: string;
  resident: ResidentRef;
  status: 'active' | 'stopped';
  stoppedAt: string | null;
  stoppedBy: Person | null;
  stopReason: string | null;
  createdBy: Person;
  createdAt: string;
  updatedAt: string;
  versionCount: number;
}

export interface MedicationDetail extends Medication {
  versions: { editedAt: string; editedBy: Person; previous: Partial<MedicationInput> }[];
}

export type DoseOutcome = 'given' | 'refused' | 'held' | 'missed';

export interface Administration {
  id: string;
  medicationId: string;
  residentId: string;
  scheduledFor: string | null;      // null : dose au besoin
  givenAt: string;
  recordedAt: string;
  outcome: DoseOutcome;
  reason: string | null;
  comment: string | null;
  recordedBy: Person;
  status: 'active' | 'cancelled';
  cancelReason: string | null;
  cancelledAt: string | null;
  cancelledBy: Person | null;
}

export type DoseState = 'done' | 'due' | 'late' | 'upcoming';

export interface MarDose {
  scheduledFor: string;
  time: string;
  state: DoseState;
  medication: Medication;
  administration: Administration | null;
}

export interface Mar {
  date: string;
  timezone: string;
  doses: MarDose[];
  other: (Administration & { medication: Medication })[];
  asNeeded: Medication[];
  residents: ResidentRef[];
}

export interface AdministrationInput {
  medicationId: string;
  scheduledFor?: string;
  outcome: DoseOutcome;
  givenAt?: string;
  reason?: string | null;
  comment?: string | null;
}

export type DocumentCategory = 'prescription' | 'result' | 'letter' | 'consent' | 'care_level' | 'other';

export interface ResidentDocument {
  id: string;
  residentId: string;
  title: string;
  category: DocumentCategory;
  documentDate: string | null;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: string;
  uploadedBy: Person;
  archivedAt: string | null;
  archivedBy: Person | null;
  archiveReason: string | null;
}

// ---------------------------------------------------------------------
// Registre des incidents et accidents (routes/incidents.ts)
// ---------------------------------------------------------------------
export type IncidentType = 'fall' | 'medication' | 'behaviour' | 'wandering' | 'injury' | 'choking' | 'equipment' | 'care' | 'other';
export type Severity = 'A' | 'B' | 'C' | 'D' | 'E1' | 'E2' | 'F' | 'G' | 'H' | 'I';
export type IncidentStatus = 'declared' | 'reviewing' | 'closed' | 'cancelled';

export interface IncidentInput {
  residentId: string | null;
  occurredAt: string;
  location: string | null;
  type: IncidentType;
  severity: Severity;
  description: string;
  immediateActions: string | null;
  consequences: string | null;
  witnesses: string | null;
  familyNotifiedAt: string | null;
  familyNotifiedWhom: string | null;
  physicianNotifiedAt: string | null;
  medicationAdministrationId?: string | null;
}

export interface Incident extends IncidentInput {
  id: string;
  reference: string;                // 2026-007
  year: number;
  number: number;
  kind: 'incident' | 'accident';
  resident: ResidentRef | null;
  medicationAdministrationId: string | null;
  declaredBy: Person;
  declaredAt: string;
  status: IncidentStatus;
  analysis: string | null;
  preventiveMeasures: string | null;
  reviewedBy: Person | null;
  closedBy: Person | null;
  closedAt: string | null;
  cancelReason: string | null;
  cancelledBy: Person | null;
  cancelledAt: string | null;
  version: number;
  updatedAt: string;
  canEdit: boolean;
  canReview: boolean;
}

export interface IncidentDetail extends Incident {
  versions: { version: number; editedAt: string; editedBy: Person; previous: Record<string, unknown> }[];
}

export interface IncidentSummary {
  year: number;
  total: number;
  incidents: number;
  accidents: number;
  open: number;
  byMonth: number[];
  byType: Record<IncidentType, number>;
  bySeverity: Record<Severity, number>;
  falls: number;
}

// ---------------------------------------------------------------------
// Absences, remplacements, banque de vacances (routes/absences.ts, replacements.ts)
// ---------------------------------------------------------------------
export type AbsenceType = 'sick' | 'unforeseen' | 'vacation' | 'personal' | 'training' | 'other';
export type AbsenceStatus = 'pending' | 'approved' | 'refused' | 'cancelled';
export interface Employee extends Person { role: Role }

export interface AbsenceFlags { shortNotice: boolean; inBlackout: boolean; overLimit: boolean; overBalance: boolean }

export interface Absence {
  id: string;
  user: Employee;
  type: AbsenceType | null;          // null : caché (accès d'assistance)
  startDate: string;
  endDate: string;
  shiftId: string | null;
  comment: string | null;
  status: AbsenceStatus;
  autoApplied: boolean;
  requestedBy: Person;
  requestedAt: string;
  decidedBy: Person | null;
  decidedAt: string | null;
  decisionComment: string | null;
  vacationDays: number | null;
  flags: AbsenceFlags;
  cancelRequestedAt: string | null;
  cancelledBy: Person | null;
  cancelledAt: string | null;
  cancelReason: string | null;
}

export interface AbsenceShift {
  shiftId: string;
  workDate: string;
  startTime: string;
  endTime: string;
  shiftType: string;
  status: 'uncovered' | 'offered' | 'covered' | 'released';
  replacement: { shiftId: string; user: Person; autoConfirmed: boolean } | null;
}

export interface AbsenceDetail extends Absence { shifts: AbsenceShift[] }

export interface AbsenceInput {
  type: AbsenceType;
  startDate?: string;
  endDate?: string;
  shiftId?: string;
  comment?: string | null;
  userId?: string;
}

export interface AbsencePreview {
  shifts: { shiftId: string; workDate: string; startTime: string; endTime: string; shiftType: string }[];
  flags: AbsenceFlags;
  vacationDays: number | null;
  balance: { yearStart: string; yearEnd: string; entitlement: number | null; remaining: number | null; pending: number } | null;
  appliesImmediately: boolean;
  othersAbsent: { user: Employee; startDate: string; endDate: string; status: AbsenceStatus }[];
}

export interface AbsenceSettings {
  sickNeedsApproval: boolean;
  vacationNoticeDays: number;
  maxAbsentPrepose: number | null;
  maxAbsentInfirmiere: number | null;
  weeklyHoursWarning: number;
  uncoveredReminderHours: number;
  autoConfirmMinutes: number;
  vacationYearStart: string;          // MM-JJ
}

export interface Blackout { id: string; startDate: string; endDate: string; label: string; createdAt: string }
export interface AbsenceSettingsView { settings: AbsenceSettings; blackouts: Blackout[] }

export interface VacationBalance {
  user: Employee;
  yearStart: string;
  yearEnd: string;
  entitlement: number | null;
  adjustments: number;
  taken: number;
  pending: number;
  remaining: number | null;
}

export interface VacationAdjustment { id: string; days: number; reason: string; createdAt: string; createdBy: Person }

export interface UncoveredShift {
  shiftId: string;
  workDate: string;
  startTime: string;
  endTime: string;
  startsAt: string;
  shiftType: string;
  role: Role;
  absentUser: Person;
  status: 'uncovered' | 'offered';
  offer: { id: string; offeredAt: string; available: number } | null;
}

export interface Candidate {
  id: string;
  firstName: string;
  lastName: string;
  role: Role;
  eligible: boolean;
  reason: 'busy' | 'absent' | null;
  available: boolean;
  respondedAt: string | null;
  weeklyHours: number;
  weeklyHoursWith: number;
  overThreshold: boolean;
}

export interface ShiftOffer {
  id: string;
  shiftId: string;
  workDate: string;
  startTime: string;
  endTime: string;
  startsAt: string;
  shiftType: string;
  role: Role;
  message: string | null;
  offeredAt: string;
  myResponse: boolean | null;
  responses: { user: Person; available: boolean; respondedAt: string }[];
  absentUser: Person | null;
}

export interface ShiftCheck { absent: boolean; weeklyHours: number; weeklyHoursWith: number; threshold: number; overThreshold: boolean }

// Durée des sessions, commune à toute la plateforme (GET /platform/session-policy)
export interface SessionPolicy {
  idleMinutes: number;
  maxHours: number;
  sharedIdleMinutes: number;
}
type Limit = { min: number; max: number };
export interface SessionPolicySettings {
  policy: SessionPolicy;
  defaults: SessionPolicy;
  limits: Record<keyof SessionPolicy, Limit>;
  updatedAt: string | null;
  updatedBy: { id: string; firstName: string; lastName: string } | null;
}

// ---------------------------------------------------------------------
// Pointage (API : routes/timeclock.ts)
// ---------------------------------------------------------------------
export type PunchKind = 'shift_start' | 'shift_end' | 'break_start' | 'break_end';
export type ClockStatus = 'off' | 'working' | 'on_break';

export interface BreakType {
  id: string;
  label: string;
  paid: boolean;
  expectedMinutes: number;
  maxMinutes: number | null;
  sortOrder: number;
  isActive: boolean;
}

export interface WorkTotals {
  workedMinutes: number;
  paidBreakMinutes: number;
  unpaidBreakMinutes: number;
}

export interface TimeclockMe {
  status: ClockStatus;
  sessionStart: string | null;
  currentBreak: { breakTypeId: string; label: string; paid: boolean; start: string; expectedMinutes: number; maxMinutes: number | null } | null;
  today: WorkTotals & { date: string };
  week: { start: string; workedMinutes: number; overtimeMinutes: number };
  plannedShift: PlannedShiftRef | null;
  breakTypes: BreakType[];
  geofence: { enabled: boolean; radiusM: number };
  canPunch: boolean;                              // depuis son compte
  modes: { account: boolean; kiosk: boolean };    // façons de pointer de la résidence
  hasPin: boolean;
  serverTime: string;
}

export interface PunchResult extends TimeclockMe {
  geo: { status: 'inside' | 'outside' | 'unavailable' | 'denied'; distanceM: number | null } | null;
}

export interface PunchInput {
  kind: PunchKind;
  breakTypeId?: string;
  location?: { lat: number; lng: number; accuracy: number };
  locationError?: 'denied' | 'unavailable';
}

export interface WorkSession extends WorkTotals {
  start: string;
  end: string | null;
  abandoned: boolean;
  manual: boolean;
  outsideZone: boolean;
  breaks: { breakTypeId: string; label: string; paid: boolean; start: string; end: string | null }[];
}

export interface TimeclockHistory {
  from: string;
  to: string;
  days: (WorkTotals & { date: string; regularMinutes: number; overtimeMinutes: number; sessions: WorkSession[] })[];
  totals: WorkTotals & { regularMinutes: number; overtimeMinutes: number };
}

// Tablettes de pointage et NIP (API : routes/kiosk.ts)
export interface KioskDevice {
  id: string; name: string; createdAt: string; activatedAt: string | null; lastSeenAt: string | null; codeExpiresAt: string | null;
}
export interface KioskCode { id: string; code: string; expiresAt: string }
export interface EmployeePin { user: { id: string; firstName: string; lastName: string }; hasPin: boolean; locked: boolean }
export interface KioskEmployee { id: string; firstName: string; lastName: string; avatar: string | null; avatarColor: string | null }
export interface KioskScreen { name: string; residence: string; serverTime: string; timeZone: string; employees: KioskEmployee[] }

export interface TimeclockSettings {
  accountEnabled: boolean;
  kioskEnabled: boolean;
  geofence: { enabled: boolean; lat: number | null; lng: number | null; radiusM: number };
  weeklyOvertimeHours: number;
  dailyOvertimeHours: number | null;
  weekStartsOn: number;
  payPeriodWeeks: number;
  payPeriodAnchor: string;
  lateGraceMinutes: number;
  earlyStartMinutes: number;
  maxShiftHours: number;
}
// Quart prévu ; absence : type de l'absence approuvée qui le couvre (module Absences)
export interface PlannedShiftRef { id: string; label: string; workDate: string; start: string; end: string; absence: AbsenceType | null }

export type PresenceStatus = 'incomplete' | 'late' | 'absent' | 'on_break' | 'working' | 'done' | 'upcoming' | 'away' | 'off';

export interface PresenceRow {
  user: { id: string; firstName: string; lastName: string; role: Role; avatar: string | null; avatarColor: string | null };
  status: PresenceStatus;
  since: string | null;
  plannedShift: PlannedShiftRef | null;
  workedTodayMinutes: number;
  lateMinutes: number | null;
  currentBreak: { label: string; start: string; overMax: boolean } | null;
  outsideZone: boolean;
}

export interface PresenceBoard {
  date: string;
  generatedAt: string;
  counts: Record<PresenceStatus, number>;
  employees: PresenceRow[];
}
// Feuilles de temps (API : routes/timesheets.ts)
export type TimesheetStatus = 'pending' | 'approved' | 'rejected' | 'correction_requested';

export interface TimesheetTotals {
  plannedMinutes: number;
  workedMinutes: number;
  regularMinutes: number;
  overtimeMinutes: number;
  paidBreakMinutes: number;
  unpaidBreakMinutes: number;
  absenceMinutes: number;
}

export interface PayPeriod { start: string; end: string; previous: string; next: string; current: boolean }

export interface TimesheetRow {
  user: { id: string; firstName: string; lastName: string; role: Role; isActive: boolean; avatar: string | null; avatarColor: string | null };
  status: TimesheetStatus;
  frozen: boolean;
  locked: boolean;
  totals: TimesheetTotals;
  daysWorked: number;
  openSessions: number;
  manualPunches: number;
  outsideZonePunches: number;
  openAnomalies: number;
}

export interface TimesheetList { period: PayPeriod; rows: TimesheetRow[]; totals: TimesheetTotals }

export interface TimesheetDetail extends TimesheetRow {
  period: PayPeriod;
  reviewedAt: string | null;
  reviewedBy: string | null;
  reviewReason: string | null;
  days: (TimesheetTotals & {
    date: string;
    shifts: (PlannedShiftRef & { missed: boolean })[];
    sessions: WorkSession[];
  })[];
  events: { action: string; reason: string | null; actor: string; at: string }[];
}

// Anomalies du pointage (API : routes/anomalies.ts, lib/anomalies.ts)
export type AnomalyKind = 'double_punch' | 'missing_end' | 'open_break' | 'over_scheduled' | 'overtime' | 'overlap'
  | 'break_outside_shift' | 'manual_edit' | 'unexplained_absence' | 'rule_violation';
export type AnomalyRule = 'late' | 'left_early' | 'outside_zone' | 'break_too_long' | 'shift_too_long';
export type AnomalySeverity = 'low' | 'medium' | 'high';
export type AnomalyStatus = 'open' | 'resolved' | 'dismissed';

export interface Anomaly {
  id: string;
  user: { id: string; firstName: string; lastName: string };
  kind: AnomalyKind;
  severity: AnomalySeverity;
  workDate: string;
  // Paramètres de la description (instants ISO, minutes, type de pointage…)
  details: {
    at?: string; punch?: PunchKind; rule?: AnomalyRule; minutes?: number; maxMinutes?: number;
    label?: string; start?: string; end?: string; absence?: AbsenceType;
    plannedMinutes?: number; workedMinutes?: number; overtimeMinutes?: number;
  };
  status: AnomalyStatus;
  resolution: 'justified' | 'accepted' | 'corrected' | null;
  resolutionNote: string | null;
  resolvedBy: string | null;
  resolvedAt: string | null;
  detectedAt: string;
}

export interface AnomalyDetail extends Anomaly {
  events: { action: 'detected' | 'resolved' | 'dismissed' | 'reopened' | 'note'; note: string | null; actor: string | null; at: string }[];
}

export interface AnomalyList {
  period: PayPeriod;
  counts: { open: number; high: number; closed: number };
  anomalies: Anomaly[];
}

export type AnomalyDecision =
  | { action: 'resolve'; resolution: 'justified' | 'accepted'; note?: string }
  | { action: 'dismiss' | 'reopen'; note?: string };

// Formations (routes/trainings.ts, training-editor.ts, platform-trainings.ts)
export type TrainingCategory = 'safety' | 'care' | 'health' | 'regulation' | 'hygiene' | 'onboarding' | 'other';
export type TrainingStatus = 'done' | 'expiring' | 'expired' | 'overdue' | 'in_progress' | 'todo' | 'available';
export type TrainingFileKind = 'document' | 'audio' | 'video';

export interface TrainingSummary {
  id: string;
  scope: 'residence' | 'platform';
  title: string;
  description: string;
  category: TrainingCategory;
  status: 'draft' | 'published' | 'archived';
  validityMonths: number | null;
  passingScore: number;
  estimatedMinutes: number | null;
  fileCount: number;
  questionCount: number;
  kinds: TrainingFileKind[];
  updatedAt: string;
  publishedAt: string | null;
}

export interface TrainingFile {
  id: string;
  position: number;
  title: string;
  kind: TrainingFileKind;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  inline: boolean;
}

export interface TrainingQuestion {
  id: string;
  prompt: string;
  options: string[];
  correctOption?: number;
  explanation?: string;
}

export interface TrainingState {
  status: TrainingStatus;
  assigned: boolean;
  dueAt: string | null;
  completion: { id: string; completedAt: string; expiresAt: string | null; score: number | null; source: 'app' | 'external' } | null;
  viewed: number;
  files: number;
  hasQuiz: boolean;
  passed: boolean;
  lastActivityAt: string | null;
}

export interface MyTraining extends TrainingSummary { state: TrainingState }

export interface TrainingView extends TrainingSummary {
  files: (TrainingFile & { viewed: boolean })[];
  questions: TrainingQuestion[];
  state: TrainingState;
  lastAttempt: { score: number; passed: boolean; submittedAt: string } | null;
  canManage: boolean;
}

export interface TrainingEdit extends TrainingSummary {
  files: TrainingFile[];
  questions: TrainingQuestion[];
  createdBy: Person;
  updatedBy: Person;
}

export interface TrainingInput {
  title: string;
  description?: string;
  category?: TrainingCategory;
  validityMonths?: number | null;
  passingScore?: number;
  estimatedMinutes?: number | null;
}

export interface TrainingQuestionInput {
  prompt: string;
  options: string[];
  correctOption: number;
  explanation?: string;
}

export interface TrainingCounts {
  assigned: number; done: number; inProgress: number; todo: number; overdue: number; expiring: number; expired: number;
}

export interface TrainingCatalogItem extends TrainingSummary { counts: TrainingCounts }
export interface PlatformTrainingItem extends TrainingSummary { usage: { residences: number; completions: number } }

export interface TrainingPerson { id: string; firstName: string; lastName: string; role: Role }

export interface TrainingTracking {
  trainings: { id: string; title: string; validityMonths: number | null; scope: 'residence' | 'platform' }[];
  people: {
    person: TrainingPerson;
    items: { trainingId: string; status: TrainingStatus; dueAt: string | null; expiresAt: string | null; completedAt: string | null }[];
  }[];
  totals: TrainingCounts;
}

export interface TrainingAssignment {
  id: string;
  user: TrainingPerson | null;
  role: 'prepose' | 'infirmiere' | 'responsable' | null;
  dueDays: number | null;
  createdAt: string;
  createdBy: Person;
}

export interface TrainingAttemptResult {
  score: number;
  passed: boolean;
  passingScore: number;
  results: { questionId: string; correct: boolean; correctOption?: number; explanation?: string }[];
  completionId: string | null;
  state: TrainingState;
}

export interface UploadTarget {
  fileId: string;
  upload: { method: 'PUT'; url: string; headers: Record<string, string>; expiresAt: string };
}
