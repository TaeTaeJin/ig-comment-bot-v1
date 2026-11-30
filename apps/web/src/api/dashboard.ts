import type { AccountResponse, EventListResponse } from '@ig/shared';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { apiFetch } from './client.ts';

export const accountOptions = queryOptions({
  queryKey: ['account'] as const,
  queryFn: ({ signal }) => apiFetch<AccountResponse>('/api/account', { signal }),
});

/** 최근 활동. 서버가 주는 불투명 커서로 20건씩 이어 받습니다. */
export const eventsOptions = infiniteQueryOptions({
  queryKey: ['events'] as const,
  initialPageParam: null as string | null,
  queryFn: ({ pageParam, signal }) =>
    apiFetch<EventListResponse>(pageParam ? `/api/events?cursor=${encodeURIComponent(pageParam)}` : '/api/events', { signal }),
  getNextPageParam: last => last.nextCursor,
});
