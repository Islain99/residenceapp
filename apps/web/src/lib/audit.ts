// Phrases du journal d'audit (journal de la résidence et journal de la
// plateforme), dans la langue de l'interface (i18n, admin.audit).
import type { AuditEntry } from '../api/types';
import i18n from '../i18n';
import type adminFr from '../i18n/fr/admin';
import { formatDays } from './absences';
import { fullName } from './format';

type Audit = typeof adminFr.audit;
const t = i18n.t.bind(i18n);
// Libellé connu, sinon le code brut (action ou élément ajouté plus tard)
const action = (code: string) => (i18n.exists(`admin.audit.actions.${code}`)
  ? t(`admin.audit.actions.${code as keyof Audit['actions']}`) : code);
const entity = (code: string) => (i18n.exists(`admin.audit.entities.${code}`)
  ? t(`admin.audit.entities.${code as keyof Audit['entities']}`) : code);
const reason = (code: string) => (i18n.exists(`admin.audit.reasons.${code}`)
  ? t(`admin.audit.reasons.${code as keyof Audit['reasons']}`) : undefined);

// Fonctionnalités activables : nom du module et du niveau (platform.features)
const moduleName = (code: unknown) => (typeof code === 'string' && i18n.exists(`platform.features.modules.${code}`)
  ? i18n.t(`platform.features.modules.${code}` as 'platform.features.modules.journal') : String(code));
const levelName = (code: unknown) => (typeof code === 'string' && i18n.exists(`platform.features.levels.${code}`)
  ? i18n.t(`platform.features.levels.${code}` as 'platform.features.levels.full') : String(code));

// Pages consultées pendant un accès d'assistance (route de l'API → page)
const ROUTES: Record<string, keyof Audit['routes']> = {
  '/handover': 'handover',
  '/notes': 'notes',
  '/notes/:id': 'note',
  '/follow-ups': 'followUps',
  '/follow-ups/:id': 'followUp',
  '/residents': 'residents',
  '/residents/:id': 'resident',
  '/residents/:id/stats': 'stats',
  '/appointments': 'appointments',
  '/appointments/:id': 'appointment',
  '/shifts': 'shifts',
  '/shift-types': 'shiftTypes',
  '/users': 'users',
  '/users/:id/residents': 'users',
  '/staff': 'staff',
  '/note-categories': 'categories',
  '/audit': 'audit',
  '/assistance': 'assistance',
  '/residents/:id/health': 'health',
  '/residents/:id/health/history': 'healthHistory',
  '/health-alerts': 'healthAlerts',
  '/residents/:id/medications': 'medications',
  '/medications/:id': 'medication',
  '/mar': 'mar',
  '/residents/:id/medication-administrations': 'administrations',
  '/residents/:id/documents': 'documents',
  '/documents/:id/file': 'documentFile',
  '/incidents': 'incidents',
  '/incidents/summary': 'incidentSummary',
  '/incidents/:id': 'incident',
  '/absences': 'absences',
  '/absences/preview': 'absences',
  '/absences/:id': 'absence',
  '/absence-settings': 'absenceSettings',
  '/vacation/balance': 'vacation',
  '/vacation/balances': 'vacation',
  '/vacation/adjustments': 'vacation',
  '/shifts/uncovered': 'uncovered',
  '/shifts/:id/candidates': 'candidates',
  '/shifts/check': 'shifts',
  '/shift-offers': 'shiftOffers',
  '/trainings': 'trainings',
  '/trainings/mine': 'trainings',
  '/trainings/tracking': 'trainings',
  '/trainings/:id': 'trainings',
  '/trainings/:id/people': 'trainings',
};

// Actions que la personne fait sur son propre compte (pas de « compte de X »)
const SELF_ACTIONS = ['login', 'logout', 'login_failed', 'refresh_reuse', 'session_idle', 'session_max', 'account_activated', 'password_reset',
  'password_reset_requested', 'handover', 'mfa_enabled', 'mfa_backup_codes', 'password_change',
  'password_change_failed', 'export_password_failed', 'profile_update'];

export function describeAudit(entry: AuditEntry): string {
  const d = entry.details ?? {};
  switch (entry.action) {
    case 'assistance_view':
      return t('admin.audit.assistanceView', { page: t(`admin.audit.routes.${ROUTES[String(d.route)] ?? 'page'}`) });
    case 'assistance_grant':
      return t('admin.audit.assistanceGrant', { hours: d.hours });
    case 'assistance_revoke':
      return t('admin.audit.assistanceRevoke');
    case 'assistance_start':
      return t('admin.audit.assistanceStart');
    case 'assistance_end':
      return t('admin.audit.assistanceEnd');
    case 'feature_exception':
      return t('admin.audit.featureException', {
        name: entry.target ? fullName(entry.target) : '', module: moduleName(d.feature), level: levelName(d.to),
      });
    case 'feature_exception_revoke':
      return d.reason === 'role_changed'
        ? t('admin.audit.featureExceptionRoleChanged', { name: entry.target ? fullName(entry.target) : '' })
        : t('admin.audit.featureExceptionRevoke', { name: entry.target ? fullName(entry.target) : '', module: moduleName(d.feature) });
    case 'feature_update':
      return t('admin.audit.featureUpdate', { count: Array.isArray(d.changes) ? d.changes.length : 0 });
  }
  const special = describeModules(entry);
  if (special) return special;
  const what = action(entry.action);
  if (entry.entity === 'user' && SELF_ACTIONS.includes(entry.action)) {
    const why = typeof d.reason === 'string' ? reason(d.reason) : undefined;
    const locked = d.locked ? t('admin.audit.locked') : '';
    return why ? t('admin.audit.withReason', { action: what, reason: why }) + locked : what + locked;
  }
  if (entry.entity === 'user' && entry.target) {
    const direct = ['revoke_sessions', 'reset_link', 'mfa_reset'].includes(entry.action);
    return t(direct ? 'admin.audit.actionOn' : 'admin.audit.accountOf', { action: what, name: fullName(entry.target) });
  }
  const residenceReason = entry.entity === 'residence' && typeof d.reason === 'string'
    ? t('admin.audit.residenceReason', { reason: d.reason }) : '';
  return t('admin.audit.entityAction', { action: what, entity: entity(entry.entity) }) + residenceReason;
}

// Auteur de la ligne : la personne qui a agi, sinon le compte visé
export function auditActor(entry: AuditEntry): string {
  return entry.user ? fullName(entry.user) : entry.target ? fullName(entry.target) : t('admin.audit.unknownEmail');
}

// Santé, incidents, horaires et absences : phrases propres à l'élément. La
// personne visée (target) est l'employé d'une absence ou d'une banque de
// vacances, ou le remplaçant ; jamais un résident.
function describeModules(entry: AuditEntry): string | null {
  const d = entry.details ?? {};
  const name = entry.target ? fullName(entry.target) : '';
  const other = entry.target && entry.target.id !== entry.user?.id;
  const days = (n: unknown) => (typeof n === 'number' ? `${n > 0 ? '+' : n < 0 ? '−' : ''}${formatDays(Math.abs(n))}` : String(n));
  switch (`${entry.entity}:${entry.action}`) {
    case 'absence:create_approved':
      return other ? t('admin.audit.absenceRecorded', { name }) : t('admin.audit.absenceReported');
    case 'absence:cancel_request':
      return t('admin.audit.absenceCancelRequest');
    case 'absence:cancel_refused':
      return withTarget(t('admin.audit.absenceCancelRefused'), entry);
    case 'shift_offer:available':
      return t('admin.audit.offerAvailable');
    case 'shift_offer:unavailable':
      return t('admin.audit.offerUnavailable');
    case 'shift:cover':
      return t('admin.audit.shiftCover', { name });
    case 'shift:cover_auto':
      return t('admin.audit.shiftCoverAuto', { name });
    case 'absence_blackout:create':
      return t('admin.audit.blackoutAdded');
    case 'absence_settings:update':
      return t('admin.audit.settingsUpdated');
    case 'shift:copy_week':
      return action('copy_week');
    case 'vacation:set_entitlement':
      return t('admin.audit.vacationEntitlement', { name, days: typeof d.days === 'number' ? formatDays(d.days) : String(d.days) });
    case 'vacation:adjust':
      return t('admin.audit.vacationAdjust', { name, days: days(d.days) });
    case 'medication_administration:create':
      return d.outcome && d.outcome !== 'given'
        ? t('admin.audit.doseNotGiven', { outcome: t(`admin.audit.outcomes.${String(d.outcome) as 'refused'}`) })
        : t('admin.audit.doseGiven');
    case 'medication_administration:cancel':
      return t('admin.audit.doseCancel');
    case 'health_profile:view':
      return d.history ? t('admin.audit.healthHistoryView') : null;
    case 'incident_register:export':
      return t('admin.audit.registerExport', { year: d.year });
    case 'residence_export:create':
      return d.messaging ? t('admin.audit.residenceExportMessaging', { reason: d.reason }) : t('admin.audit.residenceExport');
    case 'residence_export:download':
      return t('admin.audit.residenceExportDownload');
    case 'residence_export:delete':
      return t('admin.audit.residenceExportDelete');
  }
  if (entry.entity === 'absence') {
    return withTarget(t('admin.audit.entityAction', { action: action(entry.action), entity: entity(entry.entity) }), entry);
  }
  return null;
}

// « a approuvé une absence » + « de Marc Tremblay », sauf pour soi-même
function withTarget(text: string, entry: AuditEntry): string {
  return entry.target && entry.target.id !== entry.user?.id
    ? t('admin.audit.withTarget', { text, name: fullName(entry.target) }) : text;
}
