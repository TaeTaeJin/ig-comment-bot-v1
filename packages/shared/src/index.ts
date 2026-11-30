import { z } from 'zod';

export const instagramUsernameSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/^@/, ''))
  .pipe(z.string()
    .min(1, 'Instagram 아이디를 입력해주세요')
    .max(30, 'Instagram 아이디는 30자 이하여야 합니다')
    .regex(/^[A-Za-z0-9._]+$/, '영문, 숫자, 마침표, 밑줄만 사용할 수 있어요'));

export const joinRequestSchema = z.object({
  instagramUsername: instagramUsernameSchema,
});

export type JoinRequest = z.infer<typeof joinRequestSchema>;

// Matches /api/auth/me. OAuth credentials never cross this boundary.
export type SessionUser = { id: string; email: string | null; status: 'PENDING' | 'ACTIVE'; createdAt: string };
export type SessionResponse = { user: SessionUser };

export type OnboardingStatus = 'REQUESTED' | 'INVITED' | 'AUTHORIZING' | 'CONNECTED' | 'ERROR';

export type OnboardingRequestView = {
  id: string;
  instagramUsername: string;
  status: OnboardingStatus;
  createdAt: string;
  updatedAt: string;
};

// ── 자동 DM (API 내부 이름 Campaign) ────────────────────────────────
// apps/api/src/campaigns/campaigns.service.ts 의 응답과 같은 모양입니다. API 는 CJS 빌드라
// 이 패키지를 import 하지 않으므로, 한쪽을 바꾸면 다른 쪽도 함께 바꿔야 합니다
// (apps/api/test/campaigns.http.test.ts 가 응답 필드를 고정합니다).

export const AUTO_DM_TEXT_MAX = 1000;
export const AUTO_DM_KEYWORDS_MAX = 20;
export const AUTO_DM_KEYWORD_MAX = 50;

export type AutoDm = {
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

export type AutoDmListResponse = { autoDms: AutoDm[]; defaultPrivateReplyText: string };

export type InstagramPost = {
  id: string;
  permalink: string;
  caption: string | null;
  mediaType: string;
  thumbnailUrl: string | null;
  timestamp: string | null;
  autoDm: { id: string; enabled: boolean } | null;
};

export type PostListResponse = { posts: InstagramPost[] };

export type AutoDmSettings = {
  followUpText: string;
  privateReplyText: string | null;
  triggerKeywords: string[];
};

export type CreateAutoDmRequest = AutoDmSettings & { mediaId: string };
export type UpdateAutoDmRequest = Partial<AutoDmSettings & { enabled: boolean }>;

/** "예약, 신청 ,예약" → ["예약", "신청"]. 쉼표로 구분해 입력받습니다. */
export function parseKeywordInput(input: string): string[] {
  return [...new Set(input.split(/[,\n]/).map(k => k.trim()).filter(Boolean))];
}

export const autoDmFormSchema = z.object({
  followUpText: z.string().trim()
    .min(1, '보낼 DM을 입력해주세요')
    .max(AUTO_DM_TEXT_MAX, `보낼 DM은 ${AUTO_DM_TEXT_MAX}자 이하여야 해요`),
  privateReplyText: z.string().trim()
    .max(AUTO_DM_TEXT_MAX, `첫 확인 메시지는 ${AUTO_DM_TEXT_MAX}자 이하여야 해요`),
  keywords: z.string()
    .refine(value => parseKeywordInput(value).length <= AUTO_DM_KEYWORDS_MAX, `키워드는 ${AUTO_DM_KEYWORDS_MAX}개까지 넣을 수 있어요`)
    .refine(value => parseKeywordInput(value).every(k => k.length <= AUTO_DM_KEYWORD_MAX), `키워드는 ${AUTO_DM_KEYWORD_MAX}자 이하여야 해요`),
});

export type AutoDmForm = z.input<typeof autoDmFormSchema>;

export function toAutoDmSettings(form: AutoDmForm): AutoDmSettings {
  const parsed = autoDmFormSchema.parse(form);
  return {
    followUpText: parsed.followUpText,
    privateReplyText: parsed.privateReplyText || null,
    triggerKeywords: parseKeywordInput(parsed.keywords),
  };
}

// ── 대시보드: 계정 헤더 · 최근 활동 (apps/api/src/dashboard/dashboard.service.ts) ──

export type AccountView = { username: string | null };
export type AccountResponse = { account: AccountView };

export type ActivityEventType = 'PRIVATE_REPLY_SENT' | 'USER_REPLIED' | 'FOLLOW_UP_SENT' | 'FAILED' | 'COMMENT_SKIPPED';
export type ActivitySkipReason = 'NO_KEYWORD_MATCH' | 'DUPLICATE' | 'CAMPAIGN_DISABLED' | 'NO_TEXT' | 'NOT_FOLLOWER';

export type ActivityEvent = {
  id: string;
  type: ActivityEventType;
  skipReason: ActivitySkipReason | null;
  username: string | null;
  createdAt: string;
  post: { caption: string | null; permalink: string } | null;
};

export type EventListResponse = { events: ActivityEvent[]; nextCursor: string | null };

const EVENT_LABELS: Record<ActivityEventType, string> = {
  PRIVATE_REPLY_SENT: '첫 메시지 보냄',
  USER_REPLIED: '답장 받음',
  FOLLOW_UP_SENT: 'DM 보냄',
  FAILED: '보내지 못함',
  COMMENT_SKIPPED: '건너뜀',
};

const SKIP_LABELS: Record<ActivitySkipReason, string> = {
  NO_KEYWORD_MATCH: '키워드 불일치',
  DUPLICATE: '이미 보냄',
  CAMPAIGN_DISABLED: '꺼져 있음',
  NO_TEXT: '글자 없는 댓글',
  NOT_FOLLOWER: '팔로워 아님',
};

/** 화면에 쓰는 "무슨 일". 모르는 값이 와도 깨지지 않고 일반 문구로 떨어집니다. */
export function describeActivity(event: Pick<ActivityEvent, 'type' | 'skipReason'>): string {
  const base = EVENT_LABELS[event.type] ?? '기록됨';
  if (event.type !== 'COMMENT_SKIPPED') return base;
  const reason = event.skipReason ? SKIP_LABELS[event.skipReason] : undefined;
  return reason ? `${base} · ${reason}` : base;
}
