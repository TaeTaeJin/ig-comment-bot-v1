import { JwtService } from '@nestjs/jwt';
import { SESSION_COOKIE } from '../src/auth/auth.guard.ts';
import type { AuthPrisma, AuthService } from '../src/auth/auth.service.ts';

/** Shared by the account-scoped HTTP suites so their auth fakes can't drift from the real check. */
export const TEST_JWT_SECRET = 'test-only-jwt-secret-at-least-32-bytes';

export type TestAccount = { userId: string; igAccountId: string; connected?: boolean };

export const testJwt = () => new JwtService({ secret: TEST_JWT_SECRET, signOptions: { expiresIn: '7d' } });

/** Same rule as AuthService: the session's account must belong to the user and still be CONNECTED. */
export function fakeAuthPrisma(accounts: TestAccount[]): AuthPrisma {
  return {
    user: { findUnique: async ({ where }: { where: { id: string } }) =>
      accounts.some(a => a.userId === where.id)
        ? { id: where.id, email: null, passwordHash: null, status: 'ACTIVE', createdAt: new Date(0), updatedAt: new Date(0) }
        : null },
    igAccount: { findFirst: async ({ where }: { where: { id: string; userId: string; status: string } }) =>
      accounts.find(a => a.igAccountId === where.id && a.userId === where.userId && where.status === 'CONNECTED' && a.connected !== false)
        ? { id: where.id }
        : null },
  } as unknown as AuthPrisma;
}

export async function sessionCookie(auth: AuthService, account: TestAccount): Promise<string> {
  return `${SESSION_COOKIE}=${await auth.issueInstagramSession(account.userId, account.igAccountId)}`;
}

/** Operator tokens carry no account and must be refused by account-scoped APIs. */
export const operatorBearer = (userId: string) => testJwt().signAsync({ sub: userId });
