// Formations : requêtes et mutations (résidence et catalogue de la plateforme).
//
// Envoi d'un fichier en trois temps : l'API réserve la place et signe une
// adresse ; le navigateur envoie le fichier directement au stockage (XHR,
// pour suivre la progression) ; l'API vérifie le fichier reçu.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from './client';
import type {
  MyTraining, PlatformTrainingItem, TrainingAssignment, TrainingAttemptResult, TrainingCatalogItem, TrainingEdit,
  TrainingFile, TrainingInput, TrainingPerson, TrainingQuestionInput, TrainingState, TrainingTracking, TrainingView,
  UploadTarget, MyTraining as PersonTraining,
} from './types';
import i18n from '../i18n';

export type TrainingScope = 'residence' | 'platform';
const BASE: Record<TrainingScope, { trainings: string; files: string }> = {
  residence: { trainings: '/trainings', files: '/training-files' },
  platform: { trainings: '/platform/trainings', files: '/platform/training-files' },
};

function useRefresh() {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: ['trainings'] });
}

// --- Personnel ---------------------------------------------------------
export const useMyTrainings = (enabled = true) =>
  useQuery({ enabled, queryKey: ['trainings', 'mine'], queryFn: () => api<MyTraining[]>('/trainings/mine') });

export const useTraining = (id: string) =>
  useQuery({ queryKey: ['trainings', 'view', id], queryFn: () => api<TrainingView>(`/trainings/${id}`) });

export async function trainingFileUrl(scope: TrainingScope, fileId: string) {
  return api<{ url: string; expiresAt: string }>(`${BASE[scope].files}/${fileId}/url`);
}

export function useMarkViewed() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (fileId: string) =>
      api<{ state: TrainingState; completionId: string | null }>(`/training-files/${fileId}/view`, { method: 'POST' }),
    onSuccess: () => refresh(),
  });
}

export function useSubmitAttempt(trainingId: string) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (answers: number[]) =>
      api<TrainingAttemptResult>(`/trainings/${trainingId}/attempts`, { method: 'POST', body: { answers } }),
    onSuccess: () => refresh(),
  });
}

export async function downloadCertificate(completionId: string, title: string) {
  const blob = await api<Blob>(`/training-completions/${completionId}/certificate`, { asBlob: true });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${i18n.t('trainings.certificate.fileName')}-${title}.pdf`.replace(/[\\/:*?"<>|]+/g, '-');
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// --- Responsable ---------------------------------------------------------
export const useTrainingCatalog = (enabled = true) =>
  useQuery({ enabled, queryKey: ['trainings', 'catalog'], queryFn: () => api<TrainingCatalogItem[]>('/trainings') });

export const useTrainingTracking = (enabled = true) =>
  useQuery({ enabled, queryKey: ['trainings', 'tracking'], queryFn: () => api<TrainingTracking>('/trainings/tracking') });

export const useTrainingPeople = (id: string) =>
  useQuery({
    queryKey: ['trainings', 'people', id],
    queryFn: () => api<{ person: TrainingPerson; state: TrainingState; attempts: number }[]>(`/trainings/${id}/people`),
  });

export const useTrainingAssignments = (id: string) =>
  useQuery({ queryKey: ['trainings', 'assignments', id], queryFn: () => api<TrainingAssignment[]>(`/trainings/${id}/assignments`) });

export const usePersonTrainings = (userId: string, enabled = true) =>
  useQuery({
    enabled,
    queryKey: ['trainings', 'person', userId],
    queryFn: () => api<{ person: TrainingPerson; trainings: PersonTraining[] }>(`/users/${userId}/trainings`),
  });

export function useAssign(trainingId: string) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (body: { userIds?: string[]; roles?: string[]; dueDays?: number | null }) =>
      api<TrainingAssignment[]>(`/trainings/${trainingId}/assignments`, { method: 'POST', body }),
    onSuccess: () => refresh(),
  });
}

export function useUnassign() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (assignmentId: string) => api<void>(`/training-assignments/${assignmentId}/remove`, { method: 'POST' }),
    onSuccess: () => refresh(),
  });
}

export function useRecordCompletion(trainingId: string) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (body: { userId: string; completedAt: string; note?: string }) =>
      api<{ id: string; state: TrainingState }>(`/trainings/${trainingId}/completions`, { method: 'POST', body }),
    onSuccess: () => refresh(),
  });
}

export function useRevokeCompletion() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      api<void>(`/training-completions/${id}/revoke`, { method: 'POST', body: { reason } }),
    onSuccess: () => refresh(),
  });
}

// --- Édition (résidence ou plateforme) -------------------------------------
export const usePlatformTrainings = () =>
  useQuery({ queryKey: ['trainings', 'platform'], queryFn: () => api<PlatformTrainingItem[]>('/platform/trainings') });

export const useTrainingEdit = (scope: TrainingScope, id: string) =>
  useQuery({ queryKey: ['trainings', 'edit', scope, id], queryFn: () => api<TrainingEdit>(`${BASE[scope].trainings}/${id}/edit`) });

export function useTrainingMutations(scope: TrainingScope, id?: string) {
  const client = useQueryClient();
  const base = BASE[scope];
  const set = (data: TrainingEdit) => {
    client.setQueryData(['trainings', 'edit', scope, data.id], data);
    void client.invalidateQueries({ queryKey: ['trainings'], predicate: (q) => q.queryKey[1] !== 'edit' });
  };
  const refetch = () => client.invalidateQueries({ queryKey: ['trainings'] });
  return {
    create: useMutation({
      mutationFn: (input: TrainingInput) => api<TrainingEdit>(base.trainings, { method: 'POST', body: input }),
      onSuccess: set,
    }),
    update: useMutation({
      mutationFn: (input: Partial<TrainingInput>) => api<TrainingEdit>(`${base.trainings}/${id}`, { method: 'PATCH', body: input }),
      onSuccess: set,
    }),
    publish: useMutation({
      mutationFn: () => api<TrainingEdit>(`${base.trainings}/${id}/publish`, { method: 'POST' }),
      onSuccess: set,
    }),
    archive: useMutation({
      mutationFn: () => api<TrainingEdit>(`${base.trainings}/${id}/archive`, { method: 'POST' }),
      onSuccess: set,
    }),
    questions: useMutation({
      mutationFn: (questions: TrainingQuestionInput[]) =>
        api<TrainingEdit>(`${base.trainings}/${id}/questions`, { method: 'PUT', body: { questions } }),
      onSuccess: set,
    }),
    order: useMutation({
      mutationFn: (ids: string[]) => api<TrainingFile[]>(`${base.trainings}/${id}/files/order`, { method: 'PUT', body: { ids } }),
      onSuccess: refetch,
    }),
    renameFile: useMutation({
      mutationFn: ({ fileId, title }: { fileId: string; title: string }) =>
        api<TrainingFile>(`${base.files}/${fileId}`, { method: 'PATCH', body: { title } }),
      onSuccess: refetch,
    }),
    removeFile: useMutation({
      mutationFn: (fileId: string) => api<void>(`${base.files}/${fileId}/remove`, { method: 'POST' }),
      onSuccess: refetch,
    }),
  };
}

// Envoi d'un fichier : réservation, PUT direct au stockage, vérification.
// onProgress : fraction envoyée (0 à 1). signal : annuler l'envoi.
export async function uploadTrainingFile(
  scope: TrainingScope, trainingId: string, file: File, mimeType: string,
  onProgress: (fraction: number) => void, signal?: AbortSignal,
): Promise<TrainingFile> {
  const base = BASE[scope];
  const target = await api<UploadTarget>(`${base.trainings}/${trainingId}/files`, {
    method: 'POST', body: { fileName: file.name, size: file.size, mimeType },
  });
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', target.upload.url);
    for (const [name, value] of Object.entries(target.upload.headers)) xhr.setRequestHeader(name, value);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300
      ? resolve()
      : reject(new ApiError(xhr.status, 'upload_failed', i18n.t('trainings.files.uploadFailed'))));
    xhr.onerror = () => reject(new ApiError(0, 'network', i18n.t('trainings.files.uploadFailed')));
    xhr.onabort = () => reject(new ApiError(0, 'aborted', i18n.t('trainings.files.uploadCancelled')));
    signal?.addEventListener('abort', () => xhr.abort());
    xhr.send(file);
  });
  onProgress(1);
  return api<TrainingFile>(`${base.files}/${target.fileId}/complete`, { method: 'POST' });
}
