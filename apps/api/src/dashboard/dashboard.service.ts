import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { PrismaClient } from '../generated/prisma/client.ts';
import type { EventType, SkipReason } from '../generated/prisma/enums.ts';

/**
 * 대시보드의 계정 헤더와 "최근 활동".
 *
 * 활동은 Event 테이블(AGENTS.md 불변식 5)을 그대로 읽습니다. 본문은 애초에 저장하지 않고,
 * 여기서는 igsid·errorCode 도 내보내지 않습니다 — 화면은 시각·username·무슨 일·게시글까지만.
 */

export const DASHBOARD_PRISMA = Symbol('DASHBOARD_PRISMA');
export type DashboardPrisma = Pick<PrismaClient, 'igAccount' | 'event'>;

export const EVENTS_PAGE_SIZE = 20;

/** 결과가 보이는 행. COMMENT_RECEIVED 는 결과 행(보냄/건너뜀)과 겹치므로 뺍니다. */
export const FEED_TYPES = ['PRIVATE_REPLY_SENT', 'USER_REPLIED', 'FOLLOW_UP_SENT', 'FAILED'] as const satisfies readonly EventType[];
/**
 * 사용자가 할 수 있는 게 없는 건너뜀은 뺍니다. SELF_COMMENT 는 대부분 우리 대댓글이 만든
 * 노이즈이고(phase-1 §남은 것), ECHO·ACCOUNT_MISMATCH 는 기록조차 하지 않는 경로입니다.
 */
export const HIDDEN_SKIPS = ['SELF_COMMENT', 'ECHO', 'ACCOUNT_MISMATCH'] as const satisfies readonly SkipReason[];

export type AccountView = { username: string | null };
export type ActivityEventView = {
  id: string;
  type: EventType;
  skipReason: SkipReason | null;
  username: string | null;
  createdAt: string;
  post: { caption: string | null; permalink: string } | null;
};

type Cursor = { at: Date; id: string };

/** 불투명 커서 "<epoch ms>.<id>". 키셋 페이지네이션 — 다른 계정 행을 기준점으로 쓰지 않도록 id 조회를 하지 않습니다. */
export function encodeCursor(row: { createdAt: Date; id: string }): string {
  return `${row.createdAt.getTime()}.${row.id}`;
}

export function decodeCursor(raw: unknown): Cursor | null {
  if (raw === undefined || raw === '') return null;
  const match = typeof raw === 'string' ? /^(\d{1,15})\.([A-Za-z0-9_-]{1,64})$/.exec(raw) : null;
  if (!match) throw new BadRequestException('목록 위치가 올바르지 않아요');
  return { at: new Date(Number(match[1])), id: match[2]! };
}

export class DashboardService {
  private readonly prisma: DashboardPrisma;

  constructor(prisma: DashboardPrisma) {
    this.prisma = prisma;
  }

  async account(igAccountId: string): Promise<{ account: AccountView }> {
    const row = await this.prisma.igAccount.findUnique({
      where: { id: igAccountId },
      select: { username: true },
    });
    if (!row) throw new NotFoundException('연결된 Instagram 계정을 찾을 수 없어요');
    return { account: { username: row.username } };
  }

  async events(igAccountId: string, rawCursor: unknown): Promise<{ events: ActivityEventView[]; nextCursor: string | null }> {
    const cursor = decodeCursor(rawCursor);
    const rows = await this.prisma.event.findMany({
      where: {
        igAccountId,
        OR: [
          { type: { in: [...FEED_TYPES] } },
          // SQL `NOT IN` never matches NULL. Every skip write sets a reason today, but a
          // future one that doesn't must still show up (as a plain "건너뜀"), not vanish.
          { type: 'COMMENT_SKIPPED', OR: [{ skipReason: null }, { skipReason: { notIn: [...HIDDEN_SKIPS] } }] },
        ],
        ...(cursor ? { AND: [{ OR: [{ createdAt: { lt: cursor.at } }, { createdAt: cursor.at, id: { lt: cursor.id } }] }] } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: EVENTS_PAGE_SIZE + 1,
      select: {
        id: true,
        type: true,
        skipReason: true,
        username: true,
        createdAt: true,
        campaign: { select: { caption: true, permalink: true } },
      },
    });
    const page = rows.slice(0, EVENTS_PAGE_SIZE);
    const last = page.at(-1);
    return {
      events: page.map(row => ({
        id: row.id,
        type: row.type,
        skipReason: row.skipReason,
        username: row.username,
        createdAt: row.createdAt.toISOString(),
        post: row.campaign ? { caption: row.campaign.caption, permalink: row.campaign.permalink } : null,
      })),
      nextCursor: rows.length > EVENTS_PAGE_SIZE && last ? encodeCursor(last) : null,
    };
  }
}
