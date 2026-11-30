import { afterEach, beforeEach, describe, expect, test } from '@jest/globals';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AUTH_PRISMA, AuthService, type AuthPrisma } from '../src/auth/auth.service.ts';
import { CampaignsModule } from '../src/campaigns/campaigns.module.ts';
import { CAMPAIGNS_PRISMA, MEDIA_SOURCE, type MediaSource } from '../src/campaigns/campaigns.service.ts';
import { DEFAULT_PRIVATE_REPLY_TEXT } from '../src/processing/templates.ts';
import type { Campaign } from '../src/generated/prisma/client.ts';
import type { InstagramMedia } from '../src/instagram/client.ts';
import { InstagramApiError } from '../src/instagram/errors.ts';

const ORIGIN = 'https://example.test';
const accounts = [
  { userId: 'user-1', igAccountId: 'account-1' },
  { userId: 'user-2', igAccountId: 'account-2' },
];
const post = (id: string): InstagramMedia => ({
  id, permalink: `https://www.instagram.com/p/${id}/`, caption: `caption ${id}`, mediaType: 'IMAGE', thumbnailUrl: `https://cdn/${id}.jpg`, timestamp: null,
});
const mediaByAccount: Record<string, InstagramMedia[]> = {
  'account-1': [post('m1'), post('m2')],
  'account-2': [post('m9')],
};

let app: INestApplication;
let auth: AuthService;
let campaigns: Campaign[];
let mediaFailure: Error | null;
let seq: number;

type Where = { id?: string; igAccountId?: string };
const matches = (row: Campaign, where: Where) =>
  (where.id === undefined || row.id === where.id) && (where.igAccountId === undefined || row.igAccountId === where.igAccountId);

beforeEach(async () => {
  campaigns = [];
  mediaFailure = null;
  seq = 0;
  const authPrisma = {
    user: { findUnique: async ({ where }: { where: { id: string } }) =>
      accounts.some(a => a.userId === where.id) ? { id: where.id, email: null, passwordHash: null, status: 'ACTIVE', createdAt: new Date(0), updatedAt: new Date(0) } : null },
    igAccount: { findFirst: async ({ where }: { where: { id: string; userId: string } }) =>
      accounts.find(a => a.igAccountId === where.id && a.userId === where.userId) ? { id: where.id } : null },
  } as unknown as AuthPrisma;
  const campaignsPrisma = {
    igAccount: { findUnique: async () => ({ defaultPrivateReplyText: null }) },
    campaign: {
      findMany: async ({ where }: { where: Where }) => campaigns.filter(row => matches(row, where)),
      findFirst: async ({ where }: { where: Where }) => campaigns.find(row => matches(row, where)) ?? null,
      create: async ({ data }: { data: Omit<Campaign, 'id' | 'label' | 'createdAt' | 'updatedAt'> }) => {
        if (campaigns.some(row => row.igAccountId === data.igAccountId && row.mediaId === data.mediaId)) {
          throw Object.assign(new Error('unique'), { code: 'P2002' });
        }
        const row: Campaign = { ...data, id: `c${++seq}`, label: null, createdAt: new Date(0), updatedAt: new Date(0) };
        campaigns.push(row);
        return row;
      },
      updateMany: async ({ where, data }: { where: Where; data: Partial<Campaign> }) => {
        const rows = campaigns.filter(row => matches(row, where));
        rows.forEach(row => Object.assign(row, data));
        return { count: rows.length };
      },
    },
  };
  const media: MediaSource = { list: async id => { if (mediaFailure) throw mediaFailure; return mediaByAccount[id] ?? []; } };
  const jwt = new JwtService({ secret: 'test-only-jwt-secret-at-least-32-bytes', signOptions: { expiresIn: '7d' } });
  const module = await Test.createTestingModule({ imports: [CampaignsModule] })
    .overrideProvider(AUTH_PRISMA).useValue(authPrisma)
    .overrideProvider(CAMPAIGNS_PRISMA).useValue(campaignsPrisma)
    .overrideProvider(MEDIA_SOURCE).useValue(media)
    .overrideProvider(JwtService).useValue(jwt)
    .compile();
  auth = module.get(AuthService);
  app = module.createNestApplication();
  await app.init();
});
afterEach(async () => { await app?.close(); });

async function cookieFor(index: number) {
  const account = accounts[index]!;
  return `ig_session=${await auth.issueInstagramSession(account.userId, account.igAccountId)}`;
}
const http = () => request(app.getHttpServer());
const create = async (cookie: string, body: object) =>
  http().post('/api/automations').set('Cookie', cookie).set('Origin', ORIGIN).send(body);

describe('auto DM API', () => {
  test('requires an Instagram session; operator Bearer tokens are not tied to an account', async () => {
    await http().get('/api/automations').expect(401);
    const bearer = await new JwtService({ secret: 'test-only-jwt-secret-at-least-32-bytes' }).signAsync({ sub: 'user-1' });
    await http().get('/api/automations').set('Authorization', `Bearer ${bearer}`).expect(403);
  });

  test('lists my posts with which ones already have an auto DM', async () => {
    const cookie = await cookieFor(0);
    await create(cookie, { mediaId: 'm1', followUpText: '양식' }).then(r => expect(r.status).toBe(201));
    const result = await http().get('/api/posts').set('Cookie', cookie).expect(200).expect('Cache-Control', 'no-store');
    expect(result.body.posts.map((p: { id: string; autoDm: unknown }) => [p.id, p.autoDm])).toEqual([
      ['m1', { id: 'c1', enabled: true }],
      ['m2', null],
    ]);
  });

  test('creates per-post messages from the server-fetched post and lists them', async () => {
    const cookie = await cookieFor(0);
    const first = await create(cookie, { mediaId: 'm1', followUpText: '  A 양식  ', triggerKeywords: [' 예약 ', '예약', ''], privateReplyText: '' });
    expect(first.status).toBe(201);
    expect(first.body.autoDm).toMatchObject({
      mediaId: 'm1', permalink: 'https://www.instagram.com/p/m1/', caption: 'caption m1', thumbnailUrl: 'https://cdn/m1.jpg',
      followUpText: 'A 양식', triggerKeywords: ['예약'], privateReplyText: null, enabled: true,
    });
    await create(cookie, { mediaId: 'm2', followUpText: 'B 양식' }).then(r => expect(r.status).toBe(201));
    const list = await http().get('/api/automations').set('Cookie', cookie).expect(200);
    expect(list.body.autoDms.map((a: { mediaId: string; followUpText: string }) => [a.mediaId, a.followUpText])).toEqual([['m1', 'A 양식'], ['m2', 'B 양식']]);
    expect(list.body.defaultPrivateReplyText).toBe(DEFAULT_PRIVATE_REPLY_TEXT);
  });

  test('rejects posts outside my recent list, duplicates and invalid input', async () => {
    const cookie = await cookieFor(0);
    expect((await create(cookie, { mediaId: 'm9', followUpText: 'x' })).status).toBe(400); // account-2's post
    expect((await create(cookie, { mediaId: 'm1', followUpText: '   ' })).status).toBe(400);
    expect((await create(cookie, { mediaId: 'm1', followUpText: 'x'.repeat(1001) })).status).toBe(400);
    expect((await create(cookie, { mediaId: 'm1', followUpText: 'x', triggerKeywords: 'nope' })).status).toBe(400);
    expect((await create(cookie, { followUpText: 'x' })).status).toBe(400);
    expect((await create(cookie, { mediaId: 'm1', followUpText: 'x' })).status).toBe(201);
    const duplicate = await create(cookie, { mediaId: 'm1', followUpText: 'y' });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.message).toBe('이 게시글에는 이미 자동 DM이 있어요');
    expect(campaigns).toHaveLength(1);
  });

  test('cookie writes require the public origin', async () => {
    const cookie = await cookieFor(0);
    await http().post('/api/automations').set('Cookie', cookie).send({ mediaId: 'm1', followUpText: 'x' }).expect(403);
    await http().post('/api/automations').set('Cookie', cookie).set('Origin', 'https://evil.test').send({ mediaId: 'm1', followUpText: 'x' }).expect(403);
    expect(campaigns).toHaveLength(0);
  });

  test('updates message and on/off for my own auto DM', async () => {
    const cookie = await cookieFor(0);
    await create(cookie, { mediaId: 'm1', followUpText: 'old' });
    const result = await http().patch('/api/automations/c1').set('Cookie', cookie).set('Origin', ORIGIN)
      .send({ followUpText: 'new', enabled: false }).expect(200);
    expect(result.body.autoDm).toMatchObject({ followUpText: 'new', enabled: false });
    await http().patch('/api/automations/c1').set('Cookie', cookie).set('Origin', ORIGIN).send({}).expect(400);
    await http().patch('/api/automations/c1').set('Cookie', cookie).set('Origin', ORIGIN).send({ enabled: 'no' }).expect(400);
  });

  test("another account's session cannot see or change my auto DM", async () => {
    const mine = await cookieFor(0);
    const theirs = await cookieFor(1);
    await create(mine, { mediaId: 'm1', followUpText: 'mine' });
    const list = await http().get('/api/automations').set('Cookie', theirs).expect(200);
    expect(list.body.autoDms).toEqual([]);
    await http().patch('/api/automations/c1').set('Cookie', theirs).set('Origin', ORIGIN).send({ followUpText: 'hijack', enabled: false }).expect(404);
    expect(campaigns[0]).toMatchObject({ igAccountId: 'account-1', followUpText: 'mine', enabled: true });
  });

  test('Instagram failures become a readable 502', async () => {
    const cookie = await cookieFor(0);
    mediaFailure = new InstagramApiError('Instagram API 요청 실패: listMedia status=401', { status: 401, code: 190, retryable: false });
    const result = await http().get('/api/posts').set('Cookie', cookie).expect(502);
    expect(result.body.message).toMatch(/게시글을 불러오지 못했어요/);
  });
});
