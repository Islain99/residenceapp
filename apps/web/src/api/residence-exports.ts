// Export complet de la résidence (routes/residence-exports.ts de l'API).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './client';
import type { Person } from './types';

export interface ResidenceExport {
  id: string;
  status: 'running' | 'ready' | 'failed' | 'expired' | 'deleted';
  error: 'internal' | 'interrupted' | 'too_large' | null;
  requestedAt: string;
  requestedBy: Person;
  includeMessaging: boolean;
  includeTrainingFiles: boolean;
  sizeBytes: number | null;
  sha256: string | null;
  residentCount: number | null;
  missingFiles: number | null;
  readyAt: string | null;
  expiresAt: string | null;
}

export interface ExportRequest {
  password: string;
  includeMessaging: boolean;
  messagingReason?: string;
  includeTrainingFiles: boolean;
}

const KEY = ['residence-exports'];
const RUNNING_REFRESH_MS = 3000;

export const useResidenceExports = () =>
  useQuery({
    queryKey: KEY,
    queryFn: () => api<ResidenceExport[]>('/residence-exports'),
    refetchInterval: (query) => query.state.data?.some((e) => e.status === 'running') ? RUNNING_REFRESH_MS : false,
  });

export function useCreateResidenceExport() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: ExportRequest) =>
      api<{ export: ResidenceExport; archivePassword: string }>('/residence-exports', { method: 'POST', body }),
    // Le mot de passe du fichier ne reste pas dans le cache une fois la page quittée
    gcTime: 0,
    onSuccess: () => client.invalidateQueries({ queryKey: KEY }),
  });
}

export function useDownloadResidenceExport() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { url } = await api<{ url: string }>(`/residence-exports/${id}/url`);
      window.location.assign(url);   // pièce jointe : la page reste ouverte
    },
    onError: () => client.invalidateQueries({ queryKey: KEY }),
  });
}

export function useDeleteResidenceExport() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<ResidenceExport>(`/residence-exports/${id}/delete`, { method: 'POST' }),
    onSettled: () => client.invalidateQueries({ queryKey: KEY }),
  });
}
