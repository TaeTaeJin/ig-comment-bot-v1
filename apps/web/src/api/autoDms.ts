import type { AutoDm, AutoDmListResponse, CreateAutoDmRequest, PostListResponse, UpdateAutoDmRequest } from '@ig/shared';
import { queryOptions, type QueryClient } from '@tanstack/react-query';
import { apiFetch } from './client.ts';

export const AUTO_DMS_KEY = ['automations'] as const;
export const INSTAGRAM_POSTS_KEY = ['instagram-posts'] as const;

export const autoDmsOptions = queryOptions({
  queryKey: AUTO_DMS_KEY,
  queryFn: ({ signal }) => apiFetch<AutoDmListResponse>('/api/automations', { signal }),
});

export const instagramPostsOptions = queryOptions({
  queryKey: INSTAGRAM_POSTS_KEY,
  queryFn: ({ signal }) => apiFetch<PostListResponse>('/api/posts', { signal }),
});

export function createAutoDm(input: CreateAutoDmRequest) {
  return apiFetch<{ autoDm: AutoDm }>('/api/automations', { method: 'POST', body: JSON.stringify(input) });
}

export function updateAutoDm(id: string, input: UpdateAutoDmRequest) {
  return apiFetch<{ autoDm: AutoDm }>(`/api/automations/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(input) });
}

/** 저장 뒤 목록에 바로 반영하고, 게시글 목록의 "자동 DM 있음" 표시는 다시 받게 합니다. */
export function rememberAutoDm(client: QueryClient, autoDm: AutoDm) {
  client.setQueryData<AutoDmListResponse>(AUTO_DMS_KEY, current => current && {
    ...current,
    autoDms: current.autoDms.some(item => item.id === autoDm.id)
      ? current.autoDms.map(item => (item.id === autoDm.id ? autoDm : item))
      : [autoDm, ...current.autoDms],
  });
  void client.invalidateQueries({ queryKey: AUTO_DMS_KEY });
  void client.invalidateQueries({ queryKey: INSTAGRAM_POSTS_KEY });
}
