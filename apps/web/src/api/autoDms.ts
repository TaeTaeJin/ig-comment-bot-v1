import type { AutoDm, AutoDmListResponse, CreateAutoDmRequest, PostListResponse, UpdateAutoDmRequest } from '@ig/shared';
import { queryOptions, type QueryClient } from '@tanstack/react-query';
import { apiFetch } from './client.ts';

export const autoDmsOptions = queryOptions({
  queryKey: ['automations'],
  queryFn: ({ signal }) => apiFetch<AutoDmListResponse>('/api/automations', { signal }),
});

export const instagramPostsOptions = queryOptions({
  queryKey: ['instagram-posts'],
  queryFn: ({ signal }) => apiFetch<PostListResponse>('/api/posts', { signal }),
  // 매번 Instagram Graph 호출이 나가는 목록이라 오래 둡니다. 저장하면 rememberAutoDm 이 무효화합니다.
  staleTime: 5 * 60_000,
});

export function createAutoDm(input: CreateAutoDmRequest) {
  return apiFetch<{ autoDm: AutoDm }>('/api/automations', { method: 'POST', body: JSON.stringify(input) });
}

export function updateAutoDm(id: string, input: UpdateAutoDmRequest) {
  return apiFetch<{ autoDm: AutoDm }>(`/api/automations/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(input) });
}

/**
 * 저장 응답(서버가 확정한 행)을 목록 캐시에 그대로 반영합니다 — 다시 받지 않습니다.
 * 게시글 목록의 "자동 DM 있음" 표시만 다음에 열 때 다시 받게 합니다.
 */
export function rememberAutoDm(client: QueryClient, autoDm: AutoDm) {
  client.setQueryData(autoDmsOptions.queryKey, current => current && {
    ...current,
    autoDms: current.autoDms.some(item => item.id === autoDm.id)
      ? current.autoDms.map(item => (item.id === autoDm.id ? autoDm : item))
      : [autoDm, ...current.autoDms],
  });
  void client.invalidateQueries({ queryKey: instagramPostsOptions.queryKey });
}
