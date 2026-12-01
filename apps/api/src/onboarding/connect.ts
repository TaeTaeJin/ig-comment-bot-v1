import { randomBytes } from 'node:crypto';
import type { PrismaClient } from '../generated/prisma/client.ts';
import { getMasterKey } from '../config/runtime.ts';
import { encrypt } from '../crypto/cipher.ts';
import { InstagramApiClient } from '../instagram/client.ts';
import { metaParentAppSecret, oauthConfig } from './oauth.ts';

export type ConnectionOptions = { masterKey?: Buffer; appId?: string; appSecret?: string; parentAppSecret?: string; client?: Pick<InstagramApiClient, 'getMe' | 'subscribeApp' | 'getSubscribedFields'> };

export type ConnectError = 'account_mismatch' | 'subscription_missing' | 'connection_failed';

export async function connectInstagram(
  db: PrismaClient,
  requestId: string,
  token: { accessToken: string; expiresAt: Date },
  options: ConnectionOptions = {},
): Promise<{ userId: string; igAccountId: string }> {
  const request = await db.onboardingRequest.findUnique({ where: { id: requestId } });
  if (!request || request.status !== 'INVITED') throw new Error('connection_failed');
  const client = options.client ?? new InstagramApiClient({ igUserId: 'me', accessToken: token.accessToken });
  const me = await client.getMe();
  if (!me.username || me.username.toLowerCase() !== request.instagramUsername.toLowerCase()) throw new Error('account_mismatch');
  const credentials = await verifiedCredentials(client, me.username, token, options);

  return db.$transaction(async tx => {
    const existing = await tx.igAccount.findUnique({ where: { igUserId: me.userId } });
    if (existing) {
      const account = await tx.igAccount.update({ where: { id: existing.id }, data: credentials });
      await tx.user.update({ where: { id: existing.userId }, data: { status: 'ACTIVE' } });
      await tx.onboardingRequest.update({ where: { id: requestId }, data: { status: 'CONNECTED', errorCode: null } });
      return { userId: account.userId, igAccountId: account.id };
    }
    const user = await tx.user.create({ data: { status: 'ACTIVE' } });
    const account = await tx.igAccount.create({ data: {
      userId: user.id, igUserId: me.userId,
      slug: `ig-${randomBytes(12).toString('hex')}`,
      verifyToken: randomBytes(24).toString('base64url'),
      ...credentials,
    } });
    await tx.onboardingRequest.update({ where: { id: requestId }, data: { status: 'CONNECTED', errorCode: null } });
    return { userId: user.id, igAccountId: account.id };
  });
}

export async function verifiedCredentials(
  client: NonNullable<ConnectionOptions['client']>,
  username: string,
  token: { accessToken: string; expiresAt: Date },
  options: ConnectionOptions,
) {
  const { appId, appSecret } = options.appId && options.appSecret
    ? { appId: options.appId, appSecret: options.appSecret }
    : await oauthConfig();
  await client.subscribeApp();
  const fields = await client.getSubscribedFields(appId);
  if (!['comments', 'messages'].every(field => fields.includes(field))) {
    // 필드 이름과 앱 ID 만 남깁니다(토큰·본문 없음). 필터 없이 다시 읽어서 "앱 레벨 구독 누락"과
    // "subscribed_apps 가 돌려준 앱 ID 가 우리 설정과 다름"을 로그만으로 구분할 수 있게 합니다.
    // 진단용 재조회가 실패해도 사용자에게는 원래 오류(subscription_missing)를 돌려줍니다.
    const unfiltered = await client.getSubscribedFields().catch(() => null);
    console.warn('subscription_missing', { appId, matched: fields, unfiltered });
    throw new Error('subscription_missing');
  }

  const key = options.masterKey ?? await getMasterKey();
  const parentAppSecret = options.parentAppSecret ?? await metaParentAppSecret();
  return {
    accessTokenEnc: encrypt(token.accessToken, key),
    appSecretEnc: encrypt(appSecret, key),
    ...(parentAppSecret ? { parentAppSecretEnc: encrypt(parentAppSecret, key) } : {}),
    username,
    tokenExpiresAt: token.expiresAt,
    subscribedAt: new Date(),
    status: 'CONNECTED' as const,
  };
}
