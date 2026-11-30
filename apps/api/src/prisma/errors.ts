/**
 * Prisma 오류 코드를 구조적으로 판별합니다. 생성된 Prisma 코드를 값으로 import 하지 않아서
 * 핸들러 테스트가 가짜 객체만으로 돌 수 있습니다.
 */
function hasCode(cause: unknown, code: string): boolean {
  return typeof cause === 'object' && cause !== null && (cause as { code?: unknown }).code === code;
}

/** unique 제약 위반 (P2002). */
export const isUniqueViolation = (cause: unknown): boolean => hasCode(cause, 'P2002');

/** update/delete 대상 행 없음 (P2025). */
export const isRecordNotFound = (cause: unknown): boolean => hasCode(cause, 'P2025');
