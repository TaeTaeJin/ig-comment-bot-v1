import { BadRequestException, BadGatewayException, ConflictException, NotFoundException } from '@nestjs/common';
import type { Campaign, PrismaClient } from '../generated/prisma/client.ts';
import type { InstagramMedia } from '../instagram/client.ts';
import { InstagramApiError } from '../instagram/errors.ts';
import { resolveTemplates } from '../processing/templates.ts';

/**
 * "자동 DM" (내부 이름 Campaign) 설정 API.
 *
 * **모든 쿼리는 세션에서 꺼낸 `igAccountId` 로 스코프합니다** (AGENTS.md 불변식 3).
 * 클라이언트가 보낸 계정 ID 는 받지도 않습니다. 남의 자동 DM id 는 "없음"(404)으로
 * 응답해 존재 여부도 드러내지 않습니다.
 *
 * DM 문구는 사용자 설정값이라 저장하지만 **로그에는 남기지 않습니다.**
 */

export const CAMPAIGNS_PRISMA = Symbol('CAMPAIGNS_PRISMA');
export const MEDIA_SOURCE = Symbol('MEDIA_SOURCE');

export type CampaignsPrisma = Pick<PrismaClient, 'campaign' | 'igAccount'>;

/** 계정의 최근 게시글 목록. 기본 구현은 media-source.ts, 테스트는 가짜를 주입합니다. */
export type MediaSource = { list(igAccountId: string): Promise<InstagramMedia[]> };

export const FOLLOW_UP_MAX = 1000; // Instagram 텍스트 메시지 상한
export const PRIVATE_REPLY_MAX = 1000;
export const KEYWORDS_MAX = 20;
export const KEYWORD_MAX = 50;

export type AutoDmView = {
  id: string;
  mediaId: string;
  permalink: string;
  caption: string | null;
  thumbnailUrl: string | null;
  followUpText: string;
  privateReplyText: string | null;
  triggerKeywords: string[];
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
};

export type PostView = InstagramMedia & { autoDm: { id: string; enabled: boolean } | null };

type Body = Record<string, unknown> | null | undefined;
type Settings = { followUpText?: string; privateReplyText?: string | null; triggerKeywords?: string[]; enabled?: boolean };

function view(row: Campaign): AutoDmView {
  return {
    id: row.id,
    mediaId: row.mediaId,
    permalink: row.permalink,
    caption: row.caption,
    thumbnailUrl: row.thumbnailUrl,
    followUpText: row.followUpText,
    privateReplyText: row.privateReplyText,
    triggerKeywords: row.triggerKeywords,
    enabled: row.enabled,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function isUniqueViolation(cause: unknown): boolean {
  return typeof cause === 'object' && cause !== null && (cause as { code?: unknown }).code === 'P2002';
}

function parseFollowUp(value: unknown): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) throw new BadRequestException('보낼 DM을 입력해주세요');
  if (text.length > FOLLOW_UP_MAX) throw new BadRequestException(`보낼 DM은 ${FOLLOW_UP_MAX}자 이하여야 해요`);
  return text;
}

/** 비우면 null — 계정 기본값 → 시스템 기본값으로 폴백합니다 (processing/templates.ts). */
function parsePrivateReply(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== 'string') throw new BadRequestException('첫 확인 메시지 형식이 올바르지 않아요');
  const text = value.trim();
  if (text.length > PRIVATE_REPLY_MAX) throw new BadRequestException(`첫 확인 메시지는 ${PRIVATE_REPLY_MAX}자 이하여야 해요`);
  return text || null;
}

function parseKeywords(value: unknown): string[] {
  if (!Array.isArray(value) || value.some(k => typeof k !== 'string')) {
    throw new BadRequestException('키워드 형식이 올바르지 않아요');
  }
  const keywords = [...new Set((value as string[]).map(k => k.trim()).filter(Boolean))];
  if (keywords.length > KEYWORDS_MAX) throw new BadRequestException(`키워드는 ${KEYWORDS_MAX}개까지 넣을 수 있어요`);
  if (keywords.some(k => k.length > KEYWORD_MAX)) throw new BadRequestException(`키워드는 ${KEYWORD_MAX}자 이하여야 해요`);
  return keywords;
}

function parseSettings(body: Body, partial: boolean): Settings {
  const input = body ?? {};
  const settings: Settings = {};
  if (!partial || input.followUpText !== undefined) settings.followUpText = parseFollowUp(input.followUpText);
  if (input.privateReplyText !== undefined) settings.privateReplyText = parsePrivateReply(input.privateReplyText);
  if (input.triggerKeywords !== undefined) settings.triggerKeywords = parseKeywords(input.triggerKeywords);
  if (input.enabled !== undefined) {
    if (typeof input.enabled !== 'boolean') throw new BadRequestException('켜기/끄기 값이 올바르지 않아요');
    settings.enabled = input.enabled;
  }
  return settings;
}

export class CampaignsService {
  private readonly prisma: CampaignsPrisma;
  private readonly media: MediaSource;

  constructor(prisma: CampaignsPrisma, media: MediaSource) {
    this.prisma = prisma;
    this.media = media;
  }

  async list(igAccountId: string): Promise<{ autoDms: AutoDmView[]; defaultPrivateReplyText: string }> {
    const [rows, account] = await Promise.all([
      this.prisma.campaign.findMany({ where: { igAccountId }, orderBy: { createdAt: 'desc' } }),
      this.prisma.igAccount.findUnique({ where: { id: igAccountId }, select: { defaultPrivateReplyText: true } }),
    ]);
    return {
      autoDms: rows.map(view),
      // 화면이 "비우면 이 문구가 나가요"를 정확히 보여주도록 실제 폴백 결과를 돌려줍니다.
      defaultPrivateReplyText: resolveTemplates(account, null).privateReply,
    };
  }

  async posts(igAccountId: string): Promise<{ posts: PostView[] }> {
    const [media, rows] = await Promise.all([
      this.fetchMedia(igAccountId),
      this.prisma.campaign.findMany({ where: { igAccountId }, select: { id: true, mediaId: true, enabled: true } }),
    ]);
    const byMedia = new Map(rows.map(row => [row.mediaId, { id: row.id, enabled: row.enabled }]));
    return { posts: media.map(item => ({ ...item, autoDm: byMedia.get(item.id) ?? null })) };
  }

  async create(igAccountId: string, body: Body): Promise<{ autoDm: AutoDmView }> {
    const mediaId = typeof body?.mediaId === 'string' ? body.mediaId.trim() : '';
    if (!mediaId || mediaId.length > 64) throw new BadRequestException('게시글을 골라주세요');
    const settings = parseSettings(body, false);

    // 서버가 직접 받은 내 게시글 목록에 있어야만 저장합니다. 남의 게시글 ID 를 넣어도
    // 웹훅은 오지 않지만, 화면에 남의 썸네일·캡션이 저장되는 일 자체를 막습니다.
    const media = (await this.fetchMedia(igAccountId)).find(item => item.id === mediaId);
    if (!media) throw new BadRequestException('내 최근 게시글에서 찾을 수 없어요. 목록을 새로고침해주세요');

    try {
      const row = await this.prisma.campaign.create({
        data: {
          igAccountId,
          mediaId,
          permalink: media.permalink,
          caption: media.caption,
          thumbnailUrl: media.thumbnailUrl,
          followUpText: settings.followUpText!,
          privateReplyText: settings.privateReplyText ?? null,
          triggerKeywords: settings.triggerKeywords ?? [],
          enabled: settings.enabled ?? true,
        },
      });
      return { autoDm: view(row) };
    } catch (cause) {
      if (isUniqueViolation(cause)) throw new ConflictException('이 게시글에는 이미 자동 DM이 있어요');
      throw cause;
    }
  }

  async update(igAccountId: string, id: string, body: Body): Promise<{ autoDm: AutoDmView }> {
    const settings = parseSettings(body, true);
    if (Object.keys(settings).length === 0) throw new BadRequestException('바꿀 내용이 없어요');
    // where 에 igAccountId 를 함께 걸어 남의 행은 0건 갱신 → 404.
    const updated = await this.prisma.campaign.updateMany({ where: { id, igAccountId }, data: settings });
    if (updated.count !== 1) throw new NotFoundException('자동 DM을 찾을 수 없어요');
    const row = await this.prisma.campaign.findFirst({ where: { id, igAccountId } });
    if (!row) throw new NotFoundException('자동 DM을 찾을 수 없어요');
    return { autoDm: view(row) };
  }

  private async fetchMedia(igAccountId: string): Promise<InstagramMedia[]> {
    try {
      return await this.media.list(igAccountId);
    } catch (cause) {
      if (cause instanceof InstagramApiError) {
        // 메시지에는 Meta 응답 요약만 있고 토큰·본문은 없습니다 (instagram/errors.ts).
        console.warn('게시글 목록 조회 실패', { igAccountId, status: cause.status, code: cause.code });
        throw new BadGatewayException('Instagram 게시글을 불러오지 못했어요. 잠시 후 다시 시도하거나 다시 로그인해주세요');
      }
      throw cause;
    }
  }
}
