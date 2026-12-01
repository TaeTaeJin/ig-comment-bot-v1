import { networkError, toApiError } from './errors.ts';

/**
 * Instagram Graph API 클라이언트.
 *
 * NestJS 데코레이터를 쓰지 않는 평범한 클래스입니다. Node 타입 스트리핑으로
 * `node --test` 가 컴파일 없이 이 파일을 돌리는데, 타입 스트리핑은 데코레이터를
 * 변환하지 못해 넣는 순간 깨집니다.
 *
 * fetch 는 생성자로 주입받습니다 — 테스트에서 가짜 함수로 교체하기 위함이고,
 * 전역 fetch 를 몽키패치하지 않기 위함입니다. Node 24 내장 global fetch 를 기본값으로 씁니다.
 */

export type SendMessageResult = {
  recipientId: string;
  messageId: string;
};

export type InstagramApiClientOptions = {
  igUserId: string;
  accessToken: string;
  /** 기본 'v25.0'. 덮어쓸 수 있습니다. */
  apiVersion?: string;
  /** 테스트 주입용. 기본값은 global fetch. */
  fetchImpl?: typeof fetch;
};

export type InstagramMedia = {
  id: string;
  permalink: string;
  caption: string | null;
  mediaType: string;
  /** 동영상은 thumbnail_url, 이미지·캐러셀은 media_url. 없을 수 있습니다. */
  thumbnailUrl: string | null;
  timestamp: string | null;
};

type RawMedia = {
  id?: unknown;
  permalink?: unknown;
  caption?: unknown;
  media_type?: unknown;
  media_url?: unknown;
  thumbnail_url?: unknown;
  timestamp?: unknown;
};

const str = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);

/**
 * 웹이 그대로 `<a href>`·`<img src>` 에 넣는 값입니다. https 가 아니면 버려서
 * `javascript:` 같은 스킴이 저장·렌더링될 여지를 없앱니다. permalink 는 instagram.com 만.
 */
function httpsUrl(value: unknown, hostPattern?: RegExp): string | null {
  const raw = str(value);
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:') return null;
    if (hostPattern && !hostPattern.test(url.hostname)) return null;
    return raw;
  } catch {
    return null;
  }
}

const INSTAGRAM_HOST = /^(www\.)?instagram\.com$/;

/** id·permalink 가 없는 항목은 고를 수도, 저장할 수도 없으니 버립니다. */
function toMedia(raw: RawMedia): InstagramMedia[] {
  const id = str(raw.id);
  const permalink = httpsUrl(raw.permalink, INSTAGRAM_HOST);
  if (!id || !permalink) return [];
  const mediaType = str(raw.media_type) ?? 'UNKNOWN';
  return [{
    id,
    permalink,
    caption: str(raw.caption),
    mediaType,
    thumbnailUrl: httpsUrl(raw.thumbnail_url) ?? (mediaType === 'VIDEO' ? null : httpsUrl(raw.media_url)),
    timestamp: str(raw.timestamp),
  }];
}

const DEFAULT_API_VERSION = 'v25.0';
const BASE_URL = 'https://graph.instagram.com';

export class InstagramApiClient {
  private readonly igUserId: string;
  private readonly accessToken: string;
  private readonly apiVersion: string;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: InstagramApiClientOptions) {
    this.igUserId = opts.igUserId;
    this.accessToken = opts.accessToken;
    this.apiVersion = opts.apiVersion ?? DEFAULT_API_VERSION;
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  /**
   * 댓글에 대한 Private Reply. 댓글당 1회만, 게시 후 7일 이내만 성공합니다
   * (docs/meta-api.md §1-9). 창이 지나면 400 이 오고 재시도해도 성공하지 않습니다.
   */
  async sendPrivateReply(commentId: string, text: string): Promise<SendMessageResult> {
    return this.postMessage({ recipient: { comment_id: commentId }, message: { text } }, 'sendPrivateReply');
  }

  /**
   * 사용자가 답장한 뒤의 후속 메시지. 응답 후 24시간 이내만 성공합니다 (docs/meta-api.md §1-10).
   */
  async sendMessage(igsid: string, text: string): Promise<SendMessageResult> {
    return this.postMessage({ recipient: { id: igsid }, message: { text } }, 'sendMessage');
  }

  /**
   * 댓글에 공개 대댓글을 답니다 (docs/meta-api.md §3).
   *
   * Private Reply 는 상대의 **"요청(Requests)" 탭**으로 들어가서 받은 줄 모르는 경우가
   * 많습니다. 댓글에 공개로 한 줄 달아주면 "확인해보세요" 신호가 됩니다.
   *
   * 권한은 `instagram_business_manage_comments` 로 Private Reply 와 같습니다.
   * 우리가 단 대댓글은 셀프 댓글이라 `normalize.ts` 가 `SELF_COMMENT` 으로 걸러
   * 무한루프가 되지 않습니다.
   */
  async replyToComment(commentId: string, message: string): Promise<{ id: string }> {
    const url = `${BASE_URL}/${this.apiVersion}/${commentId}/replies`;
    const res = await this.request(
      url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message }),
      },
      'replyToComment',
    );
    if (!res.ok) throw await toApiError(res, 'replyToComment');
    const body = (await res.json()) as { id?: string };
    return { id: body.id ?? '' };
  }

  /**
   * 내 게시글 최근 50개 (docs/meta-api.md §5).
   *
   * URL shortcode → media ID 역산은 신뢰할 수 없어서 쓰지 않습니다. 화면은 이 목록에서
   * 고르게 하고, 저장할 때도 서버가 이 목록으로 소유를 확인합니다.
   * 보관(archive)된 게시물은 여기서 빠지므로 Campaign 쪽에 permalink·caption·thumbnail 을
   * 비정규화해 둡니다.
   */
  async listMedia(): Promise<InstagramMedia[]> {
    const fields = 'id,caption,media_type,media_url,thumbnail_url,permalink,timestamp';
    const url = `${BASE_URL}/${this.apiVersion}/me/media?fields=${fields}&limit=50`;
    const res = await this.request(url, { method: 'GET' }, 'listMedia');
    if (!res.ok) throw await toApiError(res, 'listMedia');
    const body = (await res.json()) as { data?: RawMedia[] };
    return (body.data ?? []).flatMap(toMedia);
  }

  /** 토큰 유효성 확인용. */
  async getMe(): Promise<{ userId: string; username: string }> {
    const url = `${BASE_URL}/${this.apiVersion}/me?fields=user_id,username`;
    const res = await this.request(url, { method: 'GET' }, 'getMe');
    if (!res.ok) throw await toApiError(res, 'getMe');
    const body = (await res.json()) as { user_id?: string; username?: string };
    // 토큰 검증과 계정 동일성 확인에 쓰이는 값입니다. 빈 문자열로 넘기면
    // "검증 성공인데 계정을 모른다"는 상태가 되어 연결 마법사가 잘못된 계정을
    // connected 로 저장할 수 있습니다. 없으면 실패로 취급합니다.
    if (!body.user_id) throw new Error('getMe 응답에 user_id 가 없습니다');
    return { userId: body.user_id, username: body.username ?? '' };
  }

  /**
   * 이 사람이 우리 계정을 팔로우하는지 (docs/meta-api.md §1-13, §7).
   *
   * **대화가 성립한 뒤에만 조회됩니다** — 댓글 단계에서는 쓸 수 없습니다. 그래서 답장을
   * 받은 시점에 한 번 찍어 Conversation 에 캐시해 두고, 다음 댓글 때는 그 값을 씁니다.
   *
   * 값을 못 얻으면(권한·창 만료·필드 없음) `null` 을 돌려줍니다. 여기서 던지면 양식 발송
   * 흐름이 깨지는데, 팔로워 여부는 발송의 전제조건이 아니라 부가 정보입니다.
   */
  async isUserFollowBusiness(igsid: string): Promise<boolean | null> {
    const url = `${BASE_URL}/${this.apiVersion}/${igsid}?fields=is_user_follow_business`;
    const res = await this.request(url, { method: 'GET' }, 'isUserFollowBusiness');
    if (!res.ok) return null;
    const body = (await res.json()) as { is_user_follow_business?: unknown };
    return typeof body.is_user_follow_business === 'boolean' ? body.is_user_follow_business : null;
  }

  /**
   * 계정 연결 절차의 필수 단계. App Dashboard 에서 필드를 구독하는 것만으로는 부족하고,
   * 계정마다 이 호출이 있어야 합니다. 빠뜨리면 webhook 이 한 건도 오지 않습니다 —
   * 가장 흔한 실패 지점입니다 (docs/meta-api.md §1-6, §4).
   */
  async subscribeApp(): Promise<void> {
    const url = `${BASE_URL}/${this.apiVersion}/me/subscribed_apps?subscribed_fields=comments,messages`;
    const res = await this.request(url, { method: 'POST' }, 'subscribeApp');
    if (!res.ok) throw await toApiError(res, 'subscribeApp');
  }

  /**
   * 계정에 **실제로** 걸린 구독 필드를 읽습니다.
   *
   * `subscribeApp()` 의 응답만 믿으면 안 됩니다. 앱 레벨에서 구독하지 않은 필드는
   * Meta 가 조용히 버리면서도 `{"success":true}` 를 돌려줍니다 — 실제로 `comments` 가
   * 빠진 채 "성공" 을 받고 웹훅이 한 건도 안 오는 일을 겪었습니다. 호출 뒤 이걸로
   * 되읽어서 확인해야 합니다 (docs/meta-api.md §1-6).
   *
   * `appId` 와 `id` 가 맞는 항목이 있으면 그 항목만 봅니다. Instagram 비즈니스 로그인 앱은 이
   * 응답에 Instagram 앱 ID 가 아닌 값을 싣는 것을 실서비스에서 확인했습니다 (docs/meta-api.md §1.2).
   * 맞는 항목이 없을 때는 **항목이 하나뿐일 때만** 그것을 우리 앱으로 봅니다 — 방금 우리 토큰으로
   * 구독했으니 우리 앱은 반드시 목록에 있습니다. 여럿이면 남의 앱 구독을 우리 것으로 착각할 수
   * 있어 빈 배열을 돌려줍니다(호출자가 subscription_missing 으로 멈춤).
   */
  async getSubscribedFields(appId?: string): Promise<string[]> {
    const url = `${BASE_URL}/${this.apiVersion}/me/subscribed_apps`;
    const res = await this.request(url, { method: 'GET' }, 'getSubscribedFields');
    if (!res.ok) throw await toApiError(res, 'getSubscribedFields');
    const body = (await res.json()) as { data?: { id?: string; subscribed_fields?: string[] }[] };
    const apps = body.data ?? [];
    const ours = appId ? apps.filter(d => d.id === appId) : [];
    const matched = ours.length > 0 ? ours : apps.length === 1 ? apps : [];
    return matched.flatMap(d => d.subscribed_fields ?? []);
  }

  private async postMessage(body: unknown, context: string): Promise<SendMessageResult> {
    const url = `${BASE_URL}/${this.apiVersion}/${this.igUserId}/messages`;
    const res = await this.request(
      url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
      context,
    );
    if (!res.ok) throw await toApiError(res, context);
    const parsed = (await res.json()) as { recipient_id?: string; message_id?: string };
    return { recipientId: parsed.recipient_id ?? '', messageId: parsed.message_id ?? '' };
  }

  /** 인증 헤더 부착 + fetch 자체 오류를 InstagramApiError 로 감싸는 공통 경로. */
  private async request(url: string, init: RequestInit, context: string): Promise<Response> {
    try {
      return await this.fetchImpl(url, {
        ...init,
        headers: { ...init.headers, Authorization: `Bearer ${this.accessToken}` },
      });
    } catch (cause) {
      throw networkError(cause, context);
    }
  }
}
