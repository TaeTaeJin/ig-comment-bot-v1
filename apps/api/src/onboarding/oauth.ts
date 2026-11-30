import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { PrismaClient } from '../generated/prisma/client.ts';
import { loadSecrets, type AppSecrets } from '../config/secrets.ts';

export const OAUTH_COOKIE = 'ig_oauth_browser';
export const OAUTH_TTL_MS = 10 * 60 * 1000;
export const OAUTH_SCOPES = ['instagram_business_basic', 'instagram_business_manage_comments', 'instagram_business_manage_messages'];
export type OAuthDb = Pick<PrismaClient, 'onboardingRequest' | 'oAuthState'>;
export type OAuthError = 'invalid_request' | 'not_invited' | 'state_invalid' | 'access_denied' | 'permission_denied' | 'token_exchange_failed';

export type OAuthConfig = { appId: string; appSecret: string; origin: string; redirectUri: string };

/**
 * MASTER_KEY·DATABASE_URL 과 같은 규칙: 로컬은 env(ops/deploy.env), Lambda 는 Secrets Manager.
 * 앱 ID 와 공개 출처는 비밀이 아니라서 Lambda 환경변수로 주입됩니다 (infra/template.yaml).
 */
export async function oauthConfig(): Promise<OAuthConfig> {
  const appId = process.env.INSTAGRAM_APP_ID;
  const origin = process.env.PUBLIC_ORIGIN;
  if (!appId || !origin || !/^https:\/\/[^/]+$/.test(origin)) throw new Error('INSTAGRAM_APP_ID, PUBLIC_ORIGIN(HTTPS)가 필요합니다');
  const appSecret = await envOrSecret('INSTAGRAM_APP_SECRET', s => s.instagramAppSecret);
  if (!appSecret) throw new Error('INSTAGRAM_APP_SECRET 가 필요합니다 (ops/deploy.env 또는 Secrets Manager)');
  return { appId, appSecret, origin, redirectUri: `${origin}/oauth/instagram/callback` };
}

/** 대부분의 구성에서는 없습니다(undefined). 있으면 계정별로 암호화 저장되어 webhook 서명 검증에 쓰입니다. */
export function metaParentAppSecret(): Promise<string | undefined> {
  return envOrSecret('META_PARENT_APP_SECRET', s => s.metaParentAppSecret);
}

/** 로컬은 env, Lambda(APP_SECRET_ID 가 있음)는 Secrets Manager. 둘 다 없으면 undefined. */
async function envOrSecret(name: string, pick: (secrets: AppSecrets) => string | undefined): Promise<string | undefined> {
  if (process.env[name]) return process.env[name];
  return process.env.APP_SECRET_ID ? pick(await loadSecrets()) : undefined;
}

function hash(value: string) { return createHash('sha256').update(value).digest('hex'); }
export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a); const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export type OAuthIntent = { purpose: 'CONNECT'; requestId: string } | { purpose: 'LOGIN'; requestId: null };

export async function startOAuth(db: OAuthDb, requestId: string, config?: OAuthConfig) {
  const request = await db.onboardingRequest.findUnique({ where: { id: requestId } });
  if (request?.status !== 'INVITED') return { error: 'not_invited' as OAuthError };
  return createOAuthState(db, { purpose: 'CONNECT', requestId }, config ?? await oauthConfig());
}

export async function startLoginOAuth(db: OAuthDb, config?: OAuthConfig) {
  return createOAuthState(db, { purpose: 'LOGIN', requestId: null }, config ?? await oauthConfig());
}

async function createOAuthState(db: OAuthDb, intent: OAuthIntent, config: OAuthConfig) {
  const state = randomBytes(32).toString('base64url');
  const browser = randomBytes(32).toString('base64url');
  await db.oAuthState.create({ data: { id: state, ...intent, browserHash: hash(browser), expiresAt: new Date(Date.now() + OAUTH_TTL_MS) } });
  const url = new URL('https://www.instagram.com/oauth/authorize');
  url.search = new URLSearchParams({ client_id: config.appId, redirect_uri: config.redirectUri, response_type: 'code', scope: OAUTH_SCOPES.join(','), state }).toString();
  return { url: url.toString(), browser };
}

export async function consumeOAuthState(db: OAuthDb, state: string | undefined, browser: string | undefined): Promise<OAuthIntent | null> {
  if (!state || !browser || !/^[A-Za-z0-9_-]{43}$/.test(state)) return null;
  const row = await db.oAuthState.findUnique({ where: { id: state } });
  if (!row || row.expiresAt <= new Date() || row.consumedAt || !safeEqual(row.browserHash, hash(browser))) return null;
  if (row.purpose === 'CONNECT' ? !row.requestId : row.purpose !== 'LOGIN' || row.requestId !== null) return null;
  const updated = await db.oAuthState.updateMany({ where: { id: state, consumedAt: null, expiresAt: { gt: new Date() } }, data: { consumedAt: new Date() } });
  if (updated.count !== 1) return null;
  return row.purpose === 'CONNECT'
    ? { purpose: 'CONNECT', requestId: row.requestId! }
    : { purpose: 'LOGIN', requestId: null };
}

export async function exchangeCode(code: string, configOverride?: OAuthConfig, fetchImpl: typeof fetch = fetch) {
  const config = configOverride ?? await oauthConfig();
  const form = new URLSearchParams({ client_id: config.appId, client_secret: config.appSecret, grant_type: 'authorization_code', redirect_uri: config.redirectUri, code });
  const shortResponse = await fetchImpl('https://api.instagram.com/oauth/access_token', { method: 'POST', body: form });
  if (!shortResponse.ok) throw new Error('token_exchange_failed');
  const short = await shortResponse.json() as { access_token?: string; permissions?: string[] };
  if (!short.access_token) throw new Error('token_exchange_failed');
  if (short.permissions && !OAUTH_SCOPES.every(scope => short.permissions?.includes(scope))) throw new Error('permission_denied');
  const url = new URL('https://graph.instagram.com/access_token');
  url.search = new URLSearchParams({ grant_type: 'ig_exchange_token', client_secret: config.appSecret, access_token: short.access_token }).toString();
  const longResponse = await fetchImpl(url);
  if (!longResponse.ok) throw new Error('token_exchange_failed');
  const long = await longResponse.json() as { access_token?: string; expires_in?: number };
  if (!long.access_token || !Number.isFinite(long.expires_in) || (long.expires_in ?? 0) <= 0) throw new Error('token_exchange_failed');
  return { accessToken: long.access_token, expiresAt: new Date(Date.now() + long.expires_in! * 1000) };
}
