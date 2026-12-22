// Accès aux données : une fonction par lecture ou écriture de l'API.
// Après une écriture, les listes concernées sont relues (invalidate).
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/session';
import i18n from '../i18n';
import { api } from './client';
import type {
  SessionPolicy, SessionPolicySettings,
  AdminConversation, AnnouncementAcks, ConsultedMessage, Conversation, Message, MessagePage, MessagingSummary,
  Account, AccountInput, Appointment, AppointmentInput, AppointmentKind, AuditPage, Category, ResidentStats, Shift, ShiftType, StatsPeriod, FollowUp, Handover, ManagedCategory, Note, NoteDetail, NoteInput,
  NotePage, Resident, ResidentInput, ResidentSummary, StaffMember,
  AssistanceGrant, NewResidenceInput, OpenAssistanceGrant, PlatformAccount, PlatformAuditPage, PlatformResidence,
  PlatformResidenceDetail, PlatformSecurity, MfaStatus, PushConfig, PushPreferences,
  ProfileInput, User, FeatureChange, AnomalyDecision, AnomalyDetail, AnomalyList, BreakType, PresenceBoard, TimesheetDetail, TimesheetList, PunchInput, PunchResult, TimeclockHistory, TimeclockMe, TimeclockSettings, FeatureKey, FeatureLevel, FeatureSettings, PlatformFeatures, ResidenceFeatures,
  Administration, AdministrationInput, DocumentCategory, HealthAlerts, HealthFields, HealthProfile, HealthVersion,
  Incident, IncidentDetail, IncidentInput, IncidentSummary, IncidentType, Mar, Medication, MedicationDetail,
  MedicationInput, ResidentDocument,
  Absence, AbsenceDetail, AbsenceInput, AbsencePreview, AbsenceSettings, AbsenceSettingsView, AbsenceStatus, AbsenceType,
  Candidate, IncidentStats, PlatformUsage, ResidenceResidentsStats, ShiftCheck, ShiftOffer, UncoveredShift, VacationAdjustment, VacationBalance, KioskCode, KioskDevice, KioskScreen, EmployeePin, PunchKind,
} from './types';

export interface NoteFilters {
  residentId?: string;
  categoryId?: string;
  q?: string;
  priority?: boolean;
  unread?: boolean;
  status?: 'active' | 'annulee' | 'all';
}

export type FollowUpFilter = { status: 'open' | 'closed' | 'all'; assignedTo?: 'me' | 'team'; residentId?: string };

// ---------------------------------------------------------------------
// Lectures
// ---------------------------------------------------------------------
export const useCategories = () =>
  useQuery({ queryKey: ['categories'], queryFn: () => api<Category[]>('/note-categories'), staleTime: 10 * 60_000 });

// Toutes les catégories, désactivées comprises (responsable)
export const useManagedCategories = () =>
  useQuery({ queryKey: ['categories', 'all'], queryFn: () => api<ManagedCategory[]>('/note-categories', { query: { all: true } }) });

export interface AuditFilters {
  action?: string;
  entity?: string;
  userId?: string;
  from?: string;
  to?: string;
}

export const useAudit = (filters: AuditFilters) =>
  useInfiniteQuery({
    queryKey: ['audit', filters],
    queryFn: ({ pageParam }) => api<AuditPage>('/audit', { query: { ...filters, limit: 50, cursor: pageParam } }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

export const useStaff = (enabled = true) =>
  useQuery({ enabled, queryKey: ['staff'], queryFn: () => api<StaffMember[]>('/staff'), staleTime: 10 * 60_000 });

export const useResidents = (status: 'actif' | 'parti' | 'all' = 'actif', q = '') =>
  useQuery({
    queryKey: ['residents', status, q],
    queryFn: () => api<ResidentSummary[]>('/residents', { query: { status, q } }),
  });

export const useResident = (id: string) =>
  useQuery({ queryKey: ['resident', id], queryFn: () => api<Resident>(`/residents/${id}`) });

export const useNotes = (filters: NoteFilters, limit = 30, enabled = true) =>
  useInfiniteQuery({
    enabled,
    queryKey: ['notes', filters, limit],
    queryFn: ({ pageParam }) => api<NotePage>('/notes', { query: { ...filters, limit, cursor: pageParam } }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

export const useNote = (id: string) =>
  useQuery({ queryKey: ['note', id], queryFn: () => api<NoteDetail>(`/notes/${id}`) });

export const useFollowUps = (filter: FollowUpFilter, enabled = true) =>
  useQuery({ queryKey: ['follow-ups', filter], queryFn: () => api<FollowUp[]>('/follow-ups', { query: filter }), enabled });

export const useHandover = (enabled = true) =>
  useQuery({ queryKey: ['handover'], queryFn: () => api<Handover>('/handover'), refetchInterval: 60_000, enabled });

// Fonctionnalités actives pour la personne connectée (réglées par la
// plateforme). Relues souvent : un changement s'applique sans reconnexion.
export const useFeatures = () => {
  const { assistance, user } = useAuth();
  return useQuery({
    // Administration de la plateforme (hors assistance) : aucune résidence
    enabled: user?.role !== 'admin' || Boolean(assistance),
    queryKey: ['features', assistance?.grantId ?? null],
    queryFn: () => api<{ features: Record<FeatureKey, FeatureLevel>; locked: string[] }>('/features'),
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
};

// Fonctionnalités de la résidence, vues par la responsable (lecture seule)
export const useResidenceFeatures = () =>
  useQuery({ queryKey: ['residence-features'], queryFn: () => api<ResidenceFeatures>('/features/residence') });

// ---------------------------------------------------------------------
// Écritures
// ---------------------------------------------------------------------
function useInvalidate() {
  const client = useQueryClient();
  return (...keys: string[]) => Promise.all(keys.map((key) => client.invalidateQueries({ queryKey: [key] })));
}

const JOURNAL = ['notes', 'note', 'handover', 'follow-ups'];

export function useCreateNote() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: NoteInput) => api<Note>('/notes', { method: 'POST', body: input }),
    onSuccess: () => invalidate(...JOURNAL),
  });
}

export function useUpdateNote(id: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: Partial<NoteInput>) => api<Note>(`/notes/${id}`, { method: 'PATCH', body: input }),
    onSuccess: () => invalidate(...JOURNAL),
  });
}

export function useCancelNote(id: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (reason: string) => api<Note>(`/notes/${id}/cancel`, { method: 'POST', body: { reason } }),
    onSuccess: () => invalidate(...JOURNAL),
  });
}

export function useMarkRead() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/notes/${id}/read`, { method: 'POST' }),
    onSuccess: () => invalidate('notes', 'note', 'handover'),
  });
}

export function useAcknowledgeHandover() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (seenUntil: string) => api<{ acknowledgedAt: string }>('/handover/ack', { method: 'POST', body: { seenUntil } }),
    // La relève confirme la lecture des notes ordinaires : les listes changent aussi
    onSuccess: () => invalidate('handover', 'notes', 'note'),
  });
}

export interface FollowUpInput { description: string; assignedTo: string | null; dueAt: string | null }

export function useCreateFollowUp(noteId: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: FollowUpInput) => api<FollowUp>(`/notes/${noteId}/follow-ups`, { method: 'POST', body: input }),
    onSuccess: () => invalidate('note', 'follow-ups', 'handover'),
  });
}

// « Je m'en occupe » : s'assigner un suivi ouvert
export function useTakeFollowUp() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, userId }: { id: string; userId: string }) =>
      api<FollowUp>(`/follow-ups/${id}`, { method: 'PATCH', body: { assignedTo: userId } }),
    onSuccess: () => invalidate('note', 'follow-ups', 'handover'),
  });
}

export function useCloseFollowUp() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, closingNote }: { id: string; closingNote: string | null }) =>
      api<FollowUp>(`/follow-ups/${id}/close`, { method: 'POST', body: { closingNote } }),
    onSuccess: () => invalidate('note', 'follow-ups', 'handover'),
  });
}

export function useSaveResident(id?: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: Partial<ResidentInput> & { status?: 'actif' | 'parti'; leftAt?: string | null }) =>
      id
        ? api<Resident>(`/residents/${id}`, { method: 'PATCH', body: input })
        : api<Resident>('/residents', { method: 'POST', body: input }),
    onSuccess: () => invalidate('residents', 'resident', 'notes'),
  });
}

// ---------------------------------------------------------------------
// Comptes des employés (responsable) et mot de passe
// ---------------------------------------------------------------------
export const useAccounts = () =>
  useQuery({ queryKey: ['accounts'], queryFn: () => api<Account[]>('/users') });

export function useInviteAccount() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: AccountInput) => api<Account>('/users', { method: 'POST', body: input }),
    onSuccess: () => invalidate('accounts', 'staff'),
  });
}

export function useResendInvite() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (id: string) => api<Account>(`/users/${id}/invite`, { method: 'POST', body: {} }),
    onSuccess: () => invalidate('accounts'),
  });
}

export function useUpdateAccount() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, ...input }: { id: string } & Partial<Omit<AccountInput, 'email'>> & { isActive?: boolean }) =>
      api<Account>(`/users/${id}`, { method: 'PATCH', body: input }),
    onSuccess: () => invalidate('accounts', 'staff', 'residence-features'),
  });
}

export function useCreateCategory() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: { label: string }) => api<ManagedCategory>('/note-categories', { method: 'POST', body: input }),
    onSuccess: () => invalidate('categories', 'audit'),
  });
}

export function useUpdateCategory() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, ...input }: { id: string; label?: string; sortOrder?: number; isActive?: boolean }) =>
      api<ManagedCategory>(`/note-categories/${id}`, { method: 'PATCH', body: input }),
    onSuccess: () => invalidate('categories', 'audit'),
  });
}

// Export complet du dossier d'un résident (Loi 25), téléchargé en JSON
export async function downloadResidentExport(resident: { id: string; firstName: string; lastName: string }) {
  const data = await api<unknown>(`/residents/${resident.id}/export`);
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const name = `${i18n.t('residents.detail.exportFile')}-${resident.lastName}-${resident.firstName}-${new Date().toISOString().slice(0, 10)}`
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '-').toLowerCase();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${name}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

export const forgotPassword = (email: string) =>
  api<void>('/auth/password/forgot', { method: 'POST', body: { email } });

export const checkPasswordToken = (token: string) =>
  api<{ purpose: 'invite' | 'reset'; email: string; firstName: string }>('/auth/password/check', { method: 'POST', body: { token } });

export const setPassword = (token: string, password: string) =>
  api<void>('/auth/password/reset', { method: 'POST', body: { token, password } });

// ---------------------------------------------------------------------
// Agenda
// ---------------------------------------------------------------------
export interface AppointmentFilters {
  from: string;
  to: string;
  residentId?: string;
  kind?: AppointmentKind;
  status?: 'prevu' | 'annule' | 'all';
}

export const useAppointments = (filters: AppointmentFilters, enabled = true) =>
  useQuery({ queryKey: ['appointments', filters], queryFn: () => api<Appointment[]>('/appointments', { query: { ...filters } }), enabled });

export function useSaveAppointment(id?: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: Partial<AppointmentInput>) =>
      id
        ? api<Appointment>(`/appointments/${id}`, { method: 'PATCH', body: input })
        : api<Appointment>('/appointments', { method: 'POST', body: input }),
    onSuccess: () => invalidate('appointments', 'handover'),
  });
}

export function useCancelAppointment(id: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (reason: string) => api<Appointment>(`/appointments/${id}/cancel`, { method: 'POST', body: { reason } }),
    onSuccess: () => invalidate('appointments', 'handover'),
  });
}

// ---------------------------------------------------------------------
// Horaires
// ---------------------------------------------------------------------
export const useShiftTypes = (all = false) =>
  useQuery({ queryKey: ['shift-types', all], queryFn: () => api<ShiftType[]>('/shift-types', { query: { all } }), staleTime: 5 * 60_000 });

export function useSaveShiftType(id?: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: Partial<Omit<ShiftType, 'id'>>) =>
      id
        ? api<ShiftType>(`/shift-types/${id}`, { method: 'PATCH', body: input })
        : api<ShiftType>('/shift-types', { method: 'POST', body: input }),
    onSuccess: () => invalidate('shift-types'),
  });
}

export const useShifts = (from: string, to: string, userId?: string, enabled = true) =>
  useQuery({ enabled, queryKey: ['shifts', from, to, userId], queryFn: () => api<Shift[]>('/shifts', { query: { from, to, userId } }) });

export interface ShiftInput {
  confirmAbsent?: boolean;   // placer quand même un quart un jour d'absence
  userId: string;
  workDate: string;
  shiftTypeId: string;
  startTime?: string;
  endTime?: string;
  notes?: string | null;
}

export function useSaveShift(id?: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: Partial<ShiftInput>) =>
      id
        ? api<Shift>(`/shifts/${id}`, { method: 'PATCH', body: input })
        : api<Shift>('/shifts', { method: 'POST', body: input }),
    onSuccess: () => invalidate('shifts', 'uncovered'),
  });
}

export function useCancelShift() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/shifts/${id}/cancel`, { method: 'POST', body: {} }),
    onSuccess: () => invalidate('shifts', 'uncovered', 'absence'),
  });
}

export function useCopyWeek() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: { fromWeek: string; toWeek: string }) =>
      api<{ created: number; skipped: number }>('/shifts/copy-week', { method: 'POST', body: input }),
    onSuccess: () => invalidate('shifts'),
  });
}

// ---------------------------------------------------------------------
// Statistiques d'un résident (infirmière, responsable)
// ---------------------------------------------------------------------
export const useResidentStats = (id: string, period: StatsPeriod, date?: string) =>
  useQuery({
    queryKey: ['resident-stats', id, period, date],
    queryFn: () => api<ResidentStats>(`/residents/${id}/stats`, { query: { period, date } }),
    placeholderData: (previous) => previous,   // garde le graphique affiché pendant le changement de période
  });

// ---------------------------------------------------------------------
// Messagerie. Quasi en direct : la liste et les non-lus sont relus toutes les
// 15 s, le fil ouvert toutes les 5 s (et au retour sur l'onglet).
// ---------------------------------------------------------------------
const LIST_REFRESH_MS = 15_000;
const THREAD_REFRESH_MS = 5_000;

export const useConversations = () =>
  useQuery({ queryKey: ['conversations'], queryFn: () => api<Conversation[]>('/conversations'), refetchInterval: LIST_REFRESH_MS });

// Pas en accès d'assistance : la messagerie reste privée
export function useMessagingSummary(enabled = true) {
  const { assistance } = useAuth();
  return useQuery({
    queryKey: ['messaging-summary'],
    queryFn: () => api<MessagingSummary>('/messaging/summary'),
    refetchInterval: LIST_REFRESH_MS,
    enabled: enabled && !assistance,
  });
}

export const useConversation = (id: string) =>
  useQuery({ queryKey: ['conversation', id], queryFn: () => api<Conversation>(`/conversations/${id}`) });

export const useMessages = (conversationId: string) =>
  useInfiniteQuery({
    queryKey: ['messages', conversationId],
    queryFn: ({ pageParam }) => api<MessagePage>(`/conversations/${conversationId}/messages`, { query: { limit: 50, before: pageParam } }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: THREAD_REFRESH_MS,
  });

const MESSAGING = ['conversations', 'messaging-summary', 'conversation', 'messages'];

export function useSendMessage(conversationId: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (body: string) => api<Message>(`/conversations/${conversationId}/messages`, { method: 'POST', body: { body } }),
    onSuccess: () => invalidate(...MESSAGING),
  });
}

export function useEditMessage() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: string }) => api<Message>(`/messages/${id}`, { method: 'PATCH', body: { body } }),
    onSuccess: () => invalidate(...MESSAGING),
  });
}

export function useRetractMessage() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (id: string) => api<Message>(`/messages/${id}/retract`, { method: 'POST' }),
    onSuccess: () => invalidate(...MESSAGING),
  });
}

export function useMarkConversationRead() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/conversations/${id}/read`, { method: 'POST' }),
    onSuccess: () => invalidate('conversations', 'messaging-summary'),
  });
}

export function useAckAnnouncement() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/messages/${id}/ack`, { method: 'POST' }),
    onSuccess: () => invalidate(...MESSAGING, 'acks'),
  });
}

export const useAnnouncementAcks = (messageId: string | null) =>
  useQuery({
    queryKey: ['acks', messageId],
    queryFn: () => api<AnnouncementAcks>(`/messages/${messageId}/acks`),
    enabled: messageId !== null,
  });

export type NewConversation =
  | { kind: 'direct'; userId: string }
  | { kind: 'group'; title: string; memberIds: string[] };

export function useCreateConversation() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: NewConversation) => api<Conversation>('/conversations', { method: 'POST', body: input }),
    onSuccess: () => invalidate('conversations'),
  });
}

export function useAddMembers(conversationId: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (userIds: string[]) => api<Conversation>(`/conversations/${conversationId}/members`, { method: 'POST', body: { userIds } }),
    onSuccess: () => invalidate('conversations', 'conversation'),
  });
}

export function useRenameGroup(conversationId: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (title: string) => api<Conversation>(`/conversations/${conversationId}`, { method: 'PATCH', body: { title } }),
    onSuccess: () => invalidate('conversations', 'conversation'),
  });
}

export function useLeaveGroup() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (conversationId: string) => api<void>(`/conversations/${conversationId}/leave`, { method: 'POST' }),
    onSuccess: () => invalidate('conversations', 'messaging-summary'),
  });
}

// Responsable : conversations privées et de groupe (sans contenu), consultation tracée
export const useAdminConversations = () =>
  useQuery({ queryKey: ['admin-conversations'], queryFn: () => api<AdminConversation[]>('/admin/conversations') });

export function useConsultConversation() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      api<{ messages: ConsultedMessage[] }>(`/admin/conversations/${id}/consult`, { method: 'POST', body: { reason } }),
    onSuccess: () => invalidate('audit'),
  });
}

// ---------------------------------------------------------------------
// Accès d'assistance (responsable)
// ---------------------------------------------------------------------
export const useAssistanceGrants = () =>
  useQuery({ queryKey: ['assistance'], queryFn: () => api<AssistanceGrant[]>('/assistance'), refetchInterval: 30_000 });

export function useGrantAssistance() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: { hours: number; reason?: string }) => api<AssistanceGrant>('/assistance', { method: 'POST', body: input }),
    onSuccess: () => invalidate('assistance', 'audit'),
  });
}

export function useRevokeAssistance() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (id: string) => api<AssistanceGrant>(`/assistance/${id}/revoke`, { method: 'POST' }),
    onSuccess: () => invalidate('assistance', 'audit'),
  });
}

// ---------------------------------------------------------------------
// Administration de la plateforme (admin)
// ---------------------------------------------------------------------
export const usePlatformResidences = () =>
  useQuery({ queryKey: ['platform', 'residences'], queryFn: () => api<PlatformResidence[]>('/platform/residences') });

export const usePlatformResidence = (id: string) =>
  useQuery({ queryKey: ['platform', 'residence', id], queryFn: () => api<PlatformResidenceDetail>(`/platform/residences/${id}`) });

export const usePlatformFeatures = (id: string) =>
  useQuery({ queryKey: ['platform', 'features', id], queryFn: () => api<PlatformFeatures>(`/platform/residences/${id}/features`) });

export const useSaveFeatures = () =>
  usePlatformMutation(({ id, ...body }: { id: string; settings: FeatureSettings; acceptCascade: boolean }) =>
    api<PlatformFeatures & { changes: FeatureChange[]; notified: number }>(`/platform/residences/${id}/features`, { method: 'PUT', body }));

export const useSetException = () =>
  usePlatformMutation(({ residenceId, userId, ...body }: { residenceId: string; userId: string; feature: FeatureKey; level: FeatureLevel; reason: string | null }) =>
    api<PlatformFeatures & { notified: number }>(`/platform/residences/${residenceId}/features/users/${userId}`, { method: 'PUT', body }));

export const useRevokeException = () =>
  usePlatformMutation(({ residenceId, id }: { residenceId: string; id: string }) =>
    api<PlatformFeatures & { notified: number }>(`/platform/residences/${residenceId}/features/exceptions/${id}/revoke`, { method: 'POST' }));

export const useOpenAssistance = () =>
  useQuery({ queryKey: ['platform', 'assistance'], queryFn: () => api<OpenAssistanceGrant[]>('/platform/assistance'), refetchInterval: 30_000 });

export const usePlatformSecurity = () =>
  useQuery({ queryKey: ['platform', 'security'], queryFn: () => api<PlatformSecurity>('/platform/security'), refetchInterval: 60_000 });

export const usePlatformAdmins = () =>
  useQuery({ queryKey: ['platform', 'admins'], queryFn: () => api<PlatformAccount[]>('/platform/admins') });

export const usePlatformAudit = (filters: { residenceId?: string; action?: string }) =>
  useInfiniteQuery({
    queryKey: ['platform', 'audit', filters],
    queryFn: ({ pageParam }) => api<PlatformAuditPage>('/platform/audit', { query: { ...filters, limit: 50, cursor: pageParam } }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

// Toute écriture de la plateforme relit ses écrans
function usePlatformMutation<I, O>(fn: (input: I) => Promise<O>) {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: fn, onSuccess: () => invalidate('platform') });
}

export const useCreateResidence = () =>
  usePlatformMutation((input: NewResidenceInput) => api<PlatformResidence>('/platform/residences', { method: 'POST', body: input }));

export const useUpdateResidence = () =>
  usePlatformMutation(({ id, ...body }: { id: string; name?: string; type?: 'RPA' | 'RI'; timezone?: string; isActive?: boolean; reason?: string }) =>
    api<PlatformResidence>(`/platform/residences/${id}`, { method: 'PATCH', body }));

export const useAddResponsable = () =>
  usePlatformMutation(({ residenceId, ...body }: { residenceId: string } & ({ userId: string } | { email: string; firstName: string; lastName: string; locale?: 'fr' | 'en' })) =>
    api<PlatformAccount>(`/platform/residences/${residenceId}/responsables`, { method: 'POST', body }));

export type PlatformAccountAction = 'invite' | 'reset-password' | 'unlock' | 'revoke-sessions' | 'reset-mfa';

export const usePlatformAccountAction = () =>
  usePlatformMutation(({ id, action }: { id: string; action: PlatformAccountAction }) =>
    api<unknown>(`/platform/users/${id}/${action}`, { method: 'POST' }));

export const useSetPlatformAccountActive = () =>
  usePlatformMutation(({ id, isActive }: { id: string; isActive: boolean }) =>
    api<PlatformAccount>(`/platform/users/${id}`, { method: 'PATCH', body: { isActive } }));

export const useInviteAdmin = () =>
  usePlatformMutation((input: { email: string; firstName: string; lastName: string; locale?: 'fr' | 'en' }) =>
    api<PlatformAccount>('/platform/admins', { method: 'POST', body: input }));

export const useEndAssistance = () =>
  usePlatformMutation((id: string) => api<void>(`/platform/assistance/${id}/end`, { method: 'POST' }));

// ---------------------------------------------------------------------
// Mon compte : double authentification, notifications
// ---------------------------------------------------------------------
export const useMfaStatus = () =>
  useQuery({ queryKey: ['mfa'], queryFn: () => api<MfaStatus>('/auth/mfa') });

export function useRegenerateBackupCodes() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (code: string) => api<{ backupCodes: string[] }>('/auth/mfa/backup-codes', { method: 'POST', body: { code } }),
    onSuccess: () => invalidate('mfa'),
  });
}

// ---------------------------------------------------------------------
// Mon profil
// ---------------------------------------------------------------------
export function useUpdateProfile() {
  const { updateUser } = useAuth();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: ProfileInput) => api<User>('/auth/me', { method: 'PATCH', body: input }),
    onSuccess: (user) => {
      updateUser(user);
      void invalidate('accounts', 'staff');   // nom et couleur dans l'équipe
    },
  });
}

export const useChangePassword = () =>
  useMutation({
    mutationFn: (input: { currentPassword: string; newPassword: string; signOutOthers: boolean }) =>
      api<{ otherSessionsClosed: number }>('/auth/password/change', { method: 'POST', body: input }),
  });

export const usePushConfig = () =>
  useQuery({ queryKey: ['push', 'config'], queryFn: () => api<PushConfig>('/push/config'), staleTime: Infinity });

export const usePushPreferences = () =>
  useQuery({ queryKey: ['push', 'preferences'], queryFn: () => api<PushPreferences>('/push/preferences') });

export function useUpdatePushPreferences() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (changes: Partial<Omit<PushPreferences, 'devices'>>) =>
      api<PushPreferences>('/push/preferences', { method: 'PATCH', body: changes }),
    onSuccess: () => invalidate('push'),
  });
}

export const useSendTestPush = () =>
  useMutation({ mutationFn: () => api<{ sent: number }>('/push/test', { method: 'POST' }) });

// Envoi des courriels (admin plateforme)
export const usePlatformEmail = () =>
  useQuery({ queryKey: ['platform', 'email'], queryFn: () => api<{ provider: string; from: string }>('/platform/email') });

export const usePlatformSessionPolicy = () =>
  useQuery({ queryKey: ['platform', 'session-policy'], queryFn: () => api<SessionPolicySettings>('/platform/session-policy') });

export function useSaveSessionPolicy() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (policy: SessionPolicy) => api<SessionPolicySettings>('/platform/session-policy', { method: 'PUT', body: policy }),
    onSuccess: (data) => queryClient.setQueryData(['platform', 'session-policy'], data),
  });
}

export const useSendTestEmail = () =>
  useMutation({
    mutationFn: (to?: string) => api<{ to: string; provider: string }>('/platform/email/test', { method: 'POST', body: to ? { to } : {} }),
  });

// ---------------------------------------------------------------------
// Dossier de santé : profil, alertes, médicaments, administration, documents
// ---------------------------------------------------------------------
export const useHealthProfile = (residentId: string, enabled = true) =>
  useQuery({ enabled, queryKey: ['health', residentId], queryFn: () => api<HealthProfile>(`/residents/${residentId}/health`) });

export const useHealthHistory = (residentId: string, enabled = true) =>
  useQuery({ enabled, queryKey: ['health-history', residentId], queryFn: () => api<HealthVersion[]>(`/residents/${residentId}/health/history`) });

export function useSaveHealthProfile(residentId: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: HealthFields & { version: number }) =>
      api<HealthProfile>(`/residents/${residentId}/health`, { method: 'PUT', body: input }),
    onSuccess: () => invalidate('health', 'health-history', 'health-alerts'),
  });
}

// Alertes d'un résident, ou de tous les résidents actuels
export const useHealthAlerts = (residentId?: string, enabled = true) =>
  useQuery({
    enabled,
    queryKey: ['health-alerts', residentId ?? 'all'],
    queryFn: () => api<HealthAlerts[]>('/health-alerts', { query: { residentId } }),
    staleTime: 60_000,
  });

export const useMedications = (residentId: string, status: 'active' | 'stopped' | 'all' = 'active', enabled = true) =>
  useQuery({
    enabled,
    queryKey: ['medications', residentId, status],
    queryFn: () => api<Medication[]>(`/residents/${residentId}/medications`, { query: { status } }),
  });

export const useMedication = (id: string, enabled = true) =>
  useQuery({ enabled, queryKey: ['medication', id], queryFn: () => api<MedicationDetail>(`/medications/${id}`) });

const MEDICATIONS = ['medications', 'medication', 'mar'];

export function useSaveMedication(residentId: string, id?: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: MedicationInput) => id
      ? api<Medication>(`/medications/${id}`, { method: 'PATCH', body: input })
      : api<Medication>(`/residents/${residentId}/medications`, { method: 'POST', body: input }),
    onSuccess: () => invalidate(...MEDICATIONS),
  });
}

export function useStopMedication() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      api<Medication>(`/medications/${id}/stop`, { method: 'POST', body: { reason } }),
    onSuccess: () => invalidate(...MEDICATIONS),
  });
}

// Feuille d'administration d'une journée (AAAA-MM-JJ ; absent : aujourd'hui).
// Relue chaque minute : l'état des doses (à donner, en retard) change avec l'heure.
export const useMar = (date?: string, residentId?: string, enabled = true) =>
  useQuery({
    enabled,
    queryKey: ['mar', date ?? 'today', residentId ?? 'all'],
    queryFn: () => api<Mar>('/mar', { query: { date, residentId } }),
    refetchInterval: 60_000,
  });

export const useResidentAdministrations = (residentId: string, from: string, to: string, enabled = true) =>
  useQuery({
    enabled,
    queryKey: ['mar', 'resident', residentId, from, to],
    queryFn: () => api<(Administration & { medication: Medication })[]>(`/residents/${residentId}/medication-administrations`, { query: { from, to } }),
  });

export function useRecordDose() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: AdministrationInput) => api<Administration>('/medication-administrations', { method: 'POST', body: input }),
    onSuccess: () => invalidate('mar'),
  });
}

export function useCancelDose() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      api<Administration>(`/medication-administrations/${id}/cancel`, { method: 'POST', body: { reason } }),
    onSuccess: () => invalidate('mar'),
  });
}

export const useDocuments = (residentId: string, archived: 'false' | 'true' | 'all' = 'false', enabled = true) =>
  useQuery({
    enabled,
    queryKey: ['documents', residentId, archived],
    queryFn: () => api<ResidentDocument[]>(`/residents/${residentId}/documents`, { query: { archived } }),
  });

export function useUploadDocument(residentId: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ file, title, category, documentDate }: { file: File; title: string; category: DocumentCategory; documentDate?: string }) =>
      api<ResidentDocument>(`/residents/${residentId}/documents`, {
        method: 'POST', file, query: { title, category, documentDate, fileName: file.name },
      }),
    onSuccess: () => invalidate('documents'),
  });
}

export function useArchiveDocument() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      api<ResidentDocument>(`/documents/${id}/archive`, { method: 'POST', body: { reason } }),
    onSuccess: () => invalidate('documents'),
  });
}

// Téléchargement d'un fichier reçu de l'API (document joint, registre CSV)
function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadDocument(doc: Pick<ResidentDocument, 'id' | 'fileName'>) {
  saveBlob(await api<Blob>(`/documents/${doc.id}/file`, { asBlob: true }), doc.fileName);
}

// ---------------------------------------------------------------------
// Registre des incidents et accidents
// ---------------------------------------------------------------------
export interface IncidentFilters {
  year?: number;
  status?: 'open' | 'closed' | 'cancelled' | 'all';
  residentId?: string;
  type?: IncidentType;
}

export const useIncidents = (filters: IncidentFilters, enabled = true) =>
  useQuery({ enabled, queryKey: ['incidents', filters], queryFn: () => api<Incident[]>('/incidents', { query: { ...filters } }) });

export const useIncident = (id: string) =>
  useQuery({ queryKey: ['incident', id], queryFn: () => api<IncidentDetail>(`/incidents/${id}`) });

export const useIncidentSummary = (year: number, enabled = true) =>
  useQuery({ enabled, queryKey: ['incidents', 'summary', year], queryFn: () => api<IncidentSummary>('/incidents/summary', { query: { year } }) });

const INCIDENTS = ['incidents', 'incident'];

export function useDeclareIncident() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: IncidentInput) => api<Incident>('/incidents', { method: 'POST', body: input }),
    onSuccess: () => invalidate(...INCIDENTS),
  });
}

export function useUpdateIncident(id: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: Partial<IncidentInput> & { analysis?: string | null; preventiveMeasures?: string | null; version: number }) =>
      api<Incident>(`/incidents/${id}`, { method: 'PATCH', body: input }),
    onSuccess: () => invalidate(...INCIDENTS),
  });
}

export function useIncidentAction(id: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ action, reason }: { action: 'close' | 'reopen' | 'cancel'; reason?: string }) =>
      api<Incident>(`/incidents/${id}/${action}`, { method: 'POST', ...(reason !== undefined ? { body: { reason } } : {}) }),
    onSuccess: () => invalidate(...INCIDENTS),
  });
}

export async function downloadIncidentRegister(year: number) {
  const name = `${i18n.t('health.incidents.registerFile')}-${year}.csv`;
  saveBlob(await api<Blob>('/incidents/export', { query: { year }, asBlob: true }), name);
}

// ---------------------------------------------------------------------
// Absences, remplacements, banque de vacances
// ---------------------------------------------------------------------
const ABSENCES = ['absences', 'absence', 'shifts', 'uncovered', 'shift-offers', 'vacation'];

export interface AbsenceFilters { status?: AbsenceStatus | 'open'; userId?: string; from?: string; to?: string }

export const useAbsences = (filters: AbsenceFilters = {}, enabled = true) =>
  useQuery({ enabled, queryKey: ['absences', filters], queryFn: () => api<Absence[]>('/absences', { query: { ...filters } }) });

export const useAbsence = (id: string | null) =>
  useQuery({ enabled: Boolean(id), queryKey: ['absence', id], queryFn: () => api<AbsenceDetail>(`/absences/${id}`) });

export interface PreviewInput { type: AbsenceType; startDate: string; endDate: string; shiftId?: string; userId?: string }

export const useAbsencePreview = (input: PreviewInput | null) =>
  useQuery({
    enabled: Boolean(input && input.startDate && input.endDate && input.endDate >= input.startDate),
    queryKey: ['absences', 'preview', input],
    queryFn: () => api<AbsencePreview>('/absences/preview', { query: { ...input! } }),
  });

export function useCreateAbsence() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: AbsenceInput) => api<Absence>('/absences', { method: 'POST', body: input }),
    onSuccess: () => invalidate(...ABSENCES),
  });
}

export function useAbsenceAction() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, action, body }: { id: string; action: 'approve' | 'refuse' | 'cancel' | 'keep'; body: object }) =>
      api<Absence>(`/absences/${id}/${action}`, { method: 'POST', body }),
    onSuccess: () => invalidate(...ABSENCES),
  });
}

// Réglages : ceux de ma résidence, ou ceux d'une résidence (administration de la plateforme)
const settingsPath = (residenceId?: string) => residenceId ? `/platform/residences/${residenceId}/absence-settings` : '/absence-settings';

export const useAbsenceSettings = (residenceId?: string, enabled = true) =>
  useQuery({ enabled, queryKey: ['absence-settings', residenceId ?? 'mine'], queryFn: () => api<AbsenceSettingsView>(settingsPath(residenceId)) });

export function useSaveAbsenceSettings(residenceId?: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: AbsenceSettings) => api<AbsenceSettingsView>(settingsPath(residenceId), { method: 'PUT', body: input }),
    onSuccess: () => invalidate('absence-settings'),
  });
}

export function useBlackoutAction(residenceId?: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: { add: { startDate: string; endDate: string; label: string } } | { remove: string }) => 'add' in input
      ? api<AbsenceSettingsView>(residenceId ? `/platform/residences/${residenceId}/absence-blackouts` : '/absence-blackouts', { method: 'POST', body: input.add })
      : api<AbsenceSettingsView>(residenceId ? `/platform/absence-blackouts/${input.remove}/remove` : `/absence-blackouts/${input.remove}/remove`, { method: 'POST', body: {} }),
    onSuccess: () => invalidate('absence-settings'),
  });
}

export const useVacationBalance = (userId?: string, date?: string, enabled = true) =>
  useQuery({ enabled, queryKey: ['vacation', 'balance', userId ?? 'me', date], queryFn: () => api<VacationBalance>('/vacation/balance', { query: { userId, date } }) });

export const useVacationBalances = (date?: string, enabled = true) =>
  useQuery({ enabled, queryKey: ['vacation', 'balances', date], queryFn: () => api<VacationBalance[]>('/vacation/balances', { query: { date } }) });

export const useVacationAdjustments = (userId: string, yearStart: string, enabled = true) =>
  useQuery({ enabled, queryKey: ['vacation', 'adjustments', userId, yearStart], queryFn: () => api<VacationAdjustment[]>('/vacation/adjustments', { query: { userId, yearStart } }) });

export function useVacationAction() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: { entitlement: { userId: string; yearStart: string; days: number } } | { adjustment: { userId: string; yearStart: string; days: number; reason: string } }) =>
      'entitlement' in input
        ? api<VacationBalance>('/vacation/entitlements', { method: 'PUT', body: input.entitlement })
        : api<VacationBalance>('/vacation/adjustments', { method: 'POST', body: input.adjustment }),
    onSuccess: () => invalidate('vacation'),
  });
}

export const useUncoveredShifts = (enabled = true) =>
  useQuery({ enabled, queryKey: ['uncovered'], queryFn: () => api<UncoveredShift[]>('/shifts/uncovered'), refetchInterval: 60_000 });

export const useCandidates = (shiftId: string | null) =>
  useQuery({ enabled: Boolean(shiftId), queryKey: ['uncovered', 'candidates', shiftId], queryFn: () => api<{ threshold: number; candidates: Candidate[] }>(`/shifts/${shiftId}/candidates`) });

export const useShiftCheck = (input: { userId: string; workDate: string; shiftTypeId: string; startTime?: string; endTime?: string } | null) =>
  useQuery({
    enabled: Boolean(input?.shiftTypeId),
    queryKey: ['shifts', 'check', input],
    queryFn: () => api<ShiftCheck>('/shifts/check', { query: { ...input! } }),
  });

export const useShiftOffers = (enabled = true) =>
  useQuery({ enabled, queryKey: ['shift-offers'], queryFn: () => api<ShiftOffer[]>('/shift-offers'), refetchInterval: 60_000 });

export function useReplacementAction() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input:
      | { offer: string; message: string | null }
      | { assign: string; userId: string }
      | { confirm: string; userId: string }
      | { withdraw: string }
      | { respond: string; available: boolean }) => {
      if ('offer' in input) return api<unknown>(`/shifts/${input.offer}/offers`, { method: 'POST', body: { message: input.message } });
      if ('assign' in input) return api<unknown>(`/shifts/${input.assign}/assign`, { method: 'POST', body: { userId: input.userId } });
      if ('confirm' in input) return api<unknown>(`/shift-offers/${input.confirm}/confirm`, { method: 'POST', body: { userId: input.userId } });
      if ('withdraw' in input) return api<unknown>(`/shift-offers/${input.withdraw}/withdraw`, { method: 'POST', body: {} });
      return api<unknown>(`/shift-offers/${input.respond}/respond`, { method: 'POST', body: { available: input.available } });
    },
    onSuccess: () => invalidate(...ABSENCES),
  });
}

// ---------------------------------------------------------------------
// Statistiques de la résidence ; utilisation de la plateforme
// ---------------------------------------------------------------------
export const useResidenceStats = (period: StatsPeriod, date?: string) =>
  useQuery({
    queryKey: ['residence-stats', period, date],
    queryFn: () => api<ResidenceResidentsStats>('/stats/residents', { query: { period, date } }),
    placeholderData: (previous) => previous,
  });

export const useIncidentStats = (year: number, enabled = true) =>
  useQuery({
    enabled, queryKey: ['incidents', 'stats', year],
    queryFn: () => api<IncidentStats>('/stats/incidents', { query: { year } }),
    placeholderData: (previous) => previous,
  });

export const usePlatformUsage = (days: 30 | 90, residenceId?: string) =>
  useQuery({
    queryKey: ['platform', 'usage', days, residenceId ?? 'all'],
    queryFn: () => api<PlatformUsage>('/platform/usage', { query: { days, residenceId } }),
    placeholderData: (previous) => previous,
  });

// ---------------------------------------------------------------------
// Pointage. L'état est relu chaque minute (et au retour sur l'onglet) :
// un pointage fait sur un autre appareil apparaît vite.
// ---------------------------------------------------------------------
export const useTimeclockMe = (enabled = true) =>
  useQuery({ queryKey: ['timeclock', 'me'], queryFn: () => api<TimeclockMe>('/timeclock/me'), refetchInterval: 60_000, enabled });

export const useTimeclockHistory = (from: string, to: string) =>
  useQuery({
    queryKey: ['timeclock', 'history', from, to],
    queryFn: () => api<TimeclockHistory>('/timeclock/me/history', { query: { from, to } }),
    placeholderData: (previous) => previous,
  });

export function usePunch() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: PunchInput) => api<PunchResult>('/timeclock/punch', { method: 'POST', body: input }),
    onSuccess: (result) => {
      client.setQueryData(['timeclock', 'me'], result);
      void client.invalidateQueries({ queryKey: ['timeclock', 'history'] });
    },
  });
}

export const useTimeclockSettings = () =>
  useQuery({ queryKey: ['timeclock', 'settings'], queryFn: () => api<TimeclockSettings>('/timeclock/settings') });

export function useSaveTimeclockSettings() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: Partial<Omit<TimeclockSettings, 'geofence'>> & { geofence?: Partial<TimeclockSettings['geofence']> }) =>
      api<TimeclockSettings>('/timeclock/settings', { method: 'PATCH', body: input }),
    onSuccess: () => invalidate('timeclock'),
  });
}

export const useBreakTypes = (all = false) =>
  useQuery({ queryKey: ['timeclock', 'break-types', all], queryFn: () => api<BreakType[]>('/timeclock/break-types', { query: { all } }) });

export function useSaveBreakType(id?: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: Partial<Omit<BreakType, 'id'>>) =>
      id
        ? api<BreakType>(`/timeclock/break-types/${id}`, { method: 'PATCH', body: input })
        : api<BreakType>('/timeclock/break-types', { method: 'POST', body: input }),
    onSuccess: () => invalidate('timeclock'),
  });
}
// Tablettes et NIP (responsable), NIP de l'employé
export const useKioskDevices = () =>
  useQuery({ queryKey: ['timeclock', 'kiosks'], queryFn: () => api<KioskDevice[]>('/timeclock/kiosks'), refetchInterval: 15_000 });

export function useCreateKioskCode() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: { name: string } | { id: string }) => ('id' in input
      ? api<KioskCode>(`/timeclock/kiosks/${input.id}/code`, { method: 'POST' })
      : api<KioskCode>('/timeclock/kiosks', { method: 'POST', body: input })),
    onSuccess: () => invalidate('timeclock'),
  });
}

export function useRevokeKiosk() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/timeclock/kiosks/${id}/revoke`, { method: 'POST' }),
    onSuccess: () => invalidate('timeclock'),
  });
}

export const useEmployeePins = () =>
  useQuery({ queryKey: ['timeclock', 'pins'], queryFn: () => api<EmployeePin[]>('/timeclock/pins') });

export function useResetPin() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (userId: string) => api<{ pin: string }>(`/timeclock/pins/${userId}/reset`, { method: 'POST' }),
    onSuccess: () => invalidate('timeclock'),
  });
}

export function useSaveMyPin() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (pin: string) => api<void>('/timeclock/me/pin', { method: 'PUT', body: { pin } }),
    onSuccess: () => invalidate('timeclock'),
  });
}

// Écran de la tablette (pages/KioskPage.tsx) : sans compte, cookie de la tablette
export const useKioskScreen = () =>
  useQuery({ queryKey: ['kiosk'], queryFn: () => api<KioskScreen>('/kiosk'), refetchInterval: 5 * 60_000 });
export const activateKiosk = (code: string) => api<{ name: string }>('/kiosk/activate', { method: 'POST', body: { code } });
export const kioskIdentify = (userId: string, pin: string) =>
  api<TimeclockMe>('/kiosk/identify', { method: 'POST', body: { userId, pin } });
export const kioskPunch = (input: { userId: string; pin: string; kind: PunchKind; breakTypeId?: string }) =>
  api<TimeclockMe>('/kiosk/punch', { method: 'POST', body: input });

// Présences (responsable) : relues toutes les 30 s
export const usePresence = () =>
  useQuery({ queryKey: ['timeclock', 'presence'], queryFn: () => api<PresenceBoard>('/timeclock/presence'), refetchInterval: 30_000 });
// Feuilles de temps (responsable)
export const useTimesheets = (period?: string) =>
  useQuery({
    queryKey: ['timeclock', 'timesheets', period],
    queryFn: () => api<TimesheetList>('/timesheets', { query: { period } }),
    placeholderData: (previous) => previous,
  });

export const useTimesheet = (userId: string, period?: string) =>
  useQuery({
    queryKey: ['timeclock', 'timesheet', userId, period],
    queryFn: () => api<TimesheetDetail>(`/timesheets/${userId}`, { query: { period } }),
  });

// Anomalies (responsable) : détectées par l'API à chaque lecture
export const useAnomalies = (period: string | undefined, status: 'open' | 'closed' | 'all', userId?: string) =>
  useQuery({
    queryKey: ['timeclock', 'anomalies', period, status, userId],
    queryFn: () => api<AnomalyList>('/timeclock/anomalies', { query: { period, status, userId } }),
    placeholderData: (previous) => previous,
  });

export const useAnomaly = (id: string | null) =>
  useQuery({
    queryKey: ['timeclock', 'anomaly', id],
    queryFn: () => api<AnomalyDetail>(`/timeclock/anomalies/${id}`),
    enabled: Boolean(id),
  });

export function useDecideAnomaly() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: AnomalyDecision }) => {
      const { action, ...body } = decision;
      return api<AnomalyDetail>(`/timeclock/anomalies/${id}/${action}`, { method: 'POST', body });
    },
    onSuccess: (result) => {
      client.setQueryData(['timeclock', 'anomaly', result.id], result);
      void client.invalidateQueries({ queryKey: ['timeclock', 'anomalies'] });
      void client.invalidateQueries({ queryKey: ['timeclock', 'timesheets'] });
      void client.invalidateQueries({ queryKey: ['timeclock', 'timesheet'] });
    },
  });
}
