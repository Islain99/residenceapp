// Demandes aux administrateurs (routes/support.ts de l'API). Deux côtés :
// l'auteur dans sa résidence, et l'administration de la plateforme.
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/session';
import { api } from './client';
import type { SupportKind, SupportPage, SupportRequest, SupportStatus } from './types';

export type SupportSide = 'residence' | 'platform';
export interface SupportFilters { status?: 'active' | 'closed' | 'all'; kind?: SupportKind; residenceId?: string }

const BASE: Record<SupportSide, string> = { residence: '/support-requests', platform: '/platform/support-requests' };
const REFRESH_MS = 60_000;
const THREAD_REFRESH_MS = 15_000;

export const useSupportRequests = (side: SupportSide, filters: SupportFilters = {}) =>
  useInfiniteQuery({
    queryKey: ['support', side, 'list', filters],
    queryFn: ({ pageParam }) => api<SupportPage>(BASE[side], { query: { ...filters, offset: pageParam } }),
    initialPageParam: 0,
    getNextPageParam: (last) => last.nextOffset ?? undefined,
    refetchInterval: REFRESH_MS,
  });

export const useSupportRequest = (side: SupportSide, id: string) =>
  useQuery({
    queryKey: ['support', side, 'request', id],
    queryFn: () => api<SupportRequest>(`${BASE[side]}/${id}`),
    refetchInterval: THREAD_REFRESH_MS,
  });

// Pas en accès d'assistance : les demandes restent privées
export function useSupportUnread(side: SupportSide): number {
  const { assistance } = useAuth();
  const summary = useQuery({
    queryKey: ['support', side, 'summary'],
    queryFn: () => api<{ unread: number }>(`${BASE[side]}/summary`),
    refetchInterval: REFRESH_MS,
    enabled: !assistance,
  });
  return summary.data?.unread ?? 0;
}

function useSupportMutation<I, O>(fn: (input: I) => Promise<O>) {
  const client = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => client.invalidateQueries({ queryKey: ['support'] }) });
}

export const useCreateSupportRequest = () =>
  useSupportMutation((body: { kind: SupportKind; subject: string; body: string }) =>
    api<SupportRequest>(BASE.residence, { method: 'POST', body }));

export const useSendSupportMessage = (side: SupportSide, id: string) =>
  useSupportMutation((body: string) => api<SupportRequest>(`${BASE[side]}/${id}/messages`, { method: 'POST', body: { body } }));

export const useMarkSupportRead = (side: SupportSide) =>
  useSupportMutation((id: string) => api<void>(`${BASE[side]}/${id}/read`, { method: 'POST' }));

export const useSetSupportStatus = (id: string) =>
  useSupportMutation((status: SupportStatus) => api<SupportRequest>(`${BASE.platform}/${id}`, { method: 'PATCH', body: { status } }));
