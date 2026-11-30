import { afterEach, beforeEach, describe, expect, test } from '@jest/globals';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AUTH_PRISMA, AuthService, type AuthPrisma } from '../src/auth/auth.service.ts';
import { DashboardModule } from '../src/dashboard/dashboard.module.ts';
import { DASHBOARD_PRISMA, EVENTS_PAGE_SIZE } from '../src/dashboard/dashboard.service.ts';

const SECRET = 'test-only-jwt-secret-at-least-32-bytes';
const accounts = [
  { userId: 'user-1', igAccountId: 'account-1', username: 'shop_one' },
  { userId: 'user-2', igAccountId: 'account-2', username: 'shop_two' },
];

type Row = {
  id: string; igAccountId: string; type: string; skipReason: string | null; username: string | null;
  igsid: string; errorCode: string | null; createdAt: Date; campaign: { caption: string | null; permalink: string } | null;
};
type FindArgs = {
  where: { igAccountId: string; AND?: { OR: [{ createdAt: { lt: Date } }, { createdAt: Date; id: { lt: string } }] }[] };
  take: number;
  select: Record<string, unknown>;
};

let app: INestApplication;
let auth: AuthService;
let rows: Row[];
let calls: FindArgs[];

const row = (n: number, over: Partial<Row> = {}): Row => ({
  id: `e${String(n).padStart(3, '0')}`, igAccountId: 'account-1', type: 'FOLLOW_UP_SENT', skipReason: null, username: `fan${n}`,
  igsid: `igsid-${n}`, errorCode: null, createdAt: new Date(Date.UTC(2026, 10, 1, 0, n)), campaign: { caption: '9월 사전예약', permalink: 'https://www.instagram.com/p/A/' },
  ...over,
});

beforeEach(async () => {
  rows = [];
  calls = [];
  const authPrisma = {
    user: { findUnique: async ({ where }: { where: { id: string } }) =>
      accounts.some(a => a.userId === where.id) ? { id: where.id, email: null, passwordHash: null, status: 'ACTIVE', createdAt: new Date(0), updatedAt: new Date(0) } : null },
    igAccount: { findFirst: async ({ where }: { where: { id: string; userId: string } }) =>
      accounts.find(a => a.igAccountId === where.id && a.userId === where.userId) ? { id: where.id } : null },
  } as unknown as AuthPrisma;
  // The fake applies only account scoping, the keyset cursor and paging; the feed filter
  // itself is asserted on the recorded query so the test doesn't re-implement Prisma.
  const dashboardPrisma = {
    igAccount: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        const account = accounts.find(a => a.igAccountId === where.id);
        return account ? { username: account.username, subscribedAt: new Date('2026-10-01T00:00:00Z'), createdAt: new Date(0) } : null;
      },
    },
    event: {
      findMany: async (args: FindArgs) => {
        calls.push(args);
        const cursor = args.where.AND?.[0]?.OR;
        return rows
          .filter(r => r.igAccountId === args.where.igAccountId)
          .filter(r => !cursor || r.createdAt < cursor[0].createdAt.lt || (r.createdAt.getTime() === cursor[1].createdAt.getTime() && r.id < cursor[1].id.lt))
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))
          .slice(0, args.take)
          .map(({ id, type, skipReason, username, createdAt, campaign }) => ({ id, type, skipReason, username, createdAt, campaign }));
      },
    },
  };
  const jwt = new JwtService({ secret: SECRET, signOptions: { expiresIn: '7d' } });
  const module = await Test.createTestingModule({ imports: [DashboardModule] })
    .overrideProvider(AUTH_PRISMA).useValue(authPrisma)
    .overrideProvider(DASHBOARD_PRISMA).useValue(dashboardPrisma)
    .overrideProvider(JwtService).useValue(jwt)
    .compile();
  auth = module.get(AuthService);
  app = module.createNestApplication();
  await app.init();
});
afterEach(async () => { await app?.close(); });

const cookieFor = async (index: number) =>
  `ig_session=${await auth.issueInstagramSession(accounts[index]!.userId, accounts[index]!.igAccountId)}`;
const http = () => request(app.getHttpServer());

describe('dashboard API', () => {
  test('requires an Instagram session', async () => {
    await http().get('/api/account').expect(401);
    await http().get('/api/events').expect(401);
    const bearer = await new JwtService({ secret: SECRET }).signAsync({ sub: 'user-1' });
    await http().get('/api/events').set('Authorization', `Bearer ${bearer}`).expect(403);
  });

  test('account header shows only the session account', async () => {
    const result = await http().get('/api/account').set('Cookie', await cookieFor(1)).expect(200).expect('Cache-Control', 'no-store');
    expect(result.body).toEqual({ account: { username: 'shop_two', connectedSince: '2026-10-01T00:00:00.000Z' } });
  });

  test('feed is scoped to the session account, hides noise and never returns igsid or error codes', async () => {
    rows = [
      row(1, { type: 'COMMENT_SKIPPED', skipReason: 'NO_KEYWORD_MATCH', campaign: null }),
      row(2, { type: 'FAILED', errorCode: '190' }),
      row(3, { igAccountId: 'account-2', username: 'someone_else' }),
    ];
    const result = await http().get('/api/events').set('Cookie', await cookieFor(0)).expect(200);
    expect(calls[0]!.where).toEqual({
      igAccountId: 'account-1',
      OR: [
        { type: { in: ['PRIVATE_REPLY_SENT', 'USER_REPLIED', 'FOLLOW_UP_SENT', 'FAILED'] } },
        { type: 'COMMENT_SKIPPED', skipReason: { notIn: ['SELF_COMMENT', 'ECHO', 'ACCOUNT_MISMATCH'] } },
      ],
    });
    expect(Object.keys(calls[0]!.select)).not.toEqual(expect.arrayContaining(['igsid']));
    expect(result.body).toEqual({
      events: [
        { id: 'e002', type: 'FAILED', skipReason: null, username: 'fan2', createdAt: '2026-11-01T00:02:00.000Z', post: { caption: '9월 사전예약', permalink: 'https://www.instagram.com/p/A/' } },
        { id: 'e001', type: 'COMMENT_SKIPPED', skipReason: 'NO_KEYWORD_MATCH', username: 'fan1', createdAt: '2026-11-01T00:01:00.000Z', post: null },
      ],
      nextCursor: null,
    });
    expect(JSON.stringify(result.body)).not.toMatch(/igsid|someone_else|190/);
  });

  test('pages with an opaque keyset cursor', async () => {
    rows = Array.from({ length: EVENTS_PAGE_SIZE + 5 }, (_, i) => row(i + 1));
    const cookie = await cookieFor(0);
    const first = await http().get('/api/events').set('Cookie', cookie).expect(200);
    expect(first.body.events).toHaveLength(EVENTS_PAGE_SIZE);
    expect(first.body.events[0].id).toBe('e025');
    expect(first.body.nextCursor).toBe(`${Date.UTC(2026, 10, 1, 0, 6)}.e006`);
    const second = await http().get('/api/events').query({ cursor: first.body.nextCursor }).set('Cookie', cookie).expect(200);
    expect(second.body.events.map((e: { id: string }) => e.id)).toEqual(['e005', 'e004', 'e003', 'e002', 'e001']);
    expect(second.body.nextCursor).toBeNull();
    for (const bad of ['nope', '1.a b', `${'9'.repeat(16)}.e1`]) {
      await http().get('/api/events').query({ cursor: bad }).set('Cookie', cookie).expect(400);
    }
  });
});
