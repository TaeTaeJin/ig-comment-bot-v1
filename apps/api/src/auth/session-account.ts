import { ForbiddenException } from '@nestjs/common';
import type { AuthenticatedRequest } from './auth.guard.ts';

/**
 * 계정 스코프 API 의 유일한 계정 출처. 세션 JWT 에 묶인 igAccountId 만 쓰고
 * 클라이언트가 보낸 계정 ID 는 받지 않습니다 (AGENTS.md 불변식 3).
 * 운영자 Bearer 토큰은 계정에 묶여 있지 않으므로 거절합니다.
 */
export function sessionAccountId(request: AuthenticatedRequest): string {
  if (!request.igAccountId) throw new ForbiddenException('Instagram 계정으로 로그인해주세요');
  return request.igAccountId;
}
