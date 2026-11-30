import type { PrismaClient } from '../generated/prisma/client.ts';
import { getMasterKey } from '../config/runtime.ts';
import { decrypt } from '../crypto/cipher.ts';
import { InstagramApiClient } from '../instagram/client.ts';
import type { MediaSource } from './campaigns.service.ts';

/** 계정 토큰을 복호화해 Instagram 에서 최근 게시글을 읽습니다 (worker 의 lambda/sqs.ts 와 같은 방식). */
export function instagramMediaSource(prisma: Pick<PrismaClient, 'igAccount'>): MediaSource {
  return {
    async list(igAccountId) {
      const account = await prisma.igAccount.findUnique({
        where: { id: igAccountId },
        select: { igUserId: true, accessTokenEnc: true },
      });
      if (!account) return [];
      const accessToken = decrypt(account.accessTokenEnc, await getMasterKey());
      return new InstagramApiClient({ igUserId: account.igUserId, accessToken }).listMedia();
    },
  };
}
