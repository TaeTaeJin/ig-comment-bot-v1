import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { loadSecrets } from '../config/secrets.ts';
import { metaParentAppSecret, oauthConfig } from './oauth.ts';

jest.mock('../config/secrets.ts', () => ({ loadSecrets: jest.fn() }));

const keys = ['INSTAGRAM_APP_ID', 'INSTAGRAM_APP_SECRET', 'META_PARENT_APP_SECRET', 'PUBLIC_ORIGIN', 'APP_SECRET_ID'] as const;
let saved: Partial<Record<(typeof keys)[number], string | undefined>>;

beforeEach(() => {
  saved = Object.fromEntries(keys.map(k => [k, process.env[k]]));
  for (const k of keys) delete process.env[k];
  process.env.INSTAGRAM_APP_ID = 'app-id';
  process.env.PUBLIC_ORIGIN = 'https://example.test';
  jest.mocked(loadSecrets).mockReset();
});
afterEach(() => {
  for (const k of keys) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

test('local env wins and never touches Secrets Manager', async () => {
  process.env.INSTAGRAM_APP_SECRET = 'env-secret';
  process.env.META_PARENT_APP_SECRET = 'env-parent';
  expect(await oauthConfig()).toEqual({ appId: 'app-id', appSecret: 'env-secret', origin: 'https://example.test', redirectUri: 'https://example.test/oauth/instagram/callback' });
  expect(await metaParentAppSecret()).toBe('env-parent');
  expect(loadSecrets).not.toHaveBeenCalled();
});

test('Lambda reads the app secret and optional parent secret from Secrets Manager', async () => {
  process.env.APP_SECRET_ID = 'ig-comment-bot/dev/app';
  jest.mocked(loadSecrets).mockResolvedValue({ databaseUrl: 'x', masterKey: Buffer.alloc(32), instagramAppSecret: 'sm-secret' });
  expect((await oauthConfig()).appSecret).toBe('sm-secret');
  expect(await metaParentAppSecret()).toBeUndefined();
});

test('missing secret, missing app ID and non-HTTPS origins fail without leaking values', async () => {
  await expect(oauthConfig()).rejects.toThrow('INSTAGRAM_APP_SECRET 가 필요합니다');
  process.env.APP_SECRET_ID = 'ig-comment-bot/dev/app';
  jest.mocked(loadSecrets).mockResolvedValue({ databaseUrl: 'x', masterKey: Buffer.alloc(32) });
  await expect(oauthConfig()).rejects.toThrow('INSTAGRAM_APP_SECRET 가 필요합니다');
  process.env.INSTAGRAM_APP_SECRET = 'env-secret';
  process.env.PUBLIC_ORIGIN = 'http://example.test';
  await expect(oauthConfig()).rejects.toThrow('PUBLIC_ORIGIN');
  process.env.PUBLIC_ORIGIN = 'https://example.test';
  delete process.env.INSTAGRAM_APP_ID;
  await expect(oauthConfig()).rejects.toThrow('INSTAGRAM_APP_ID');
});
