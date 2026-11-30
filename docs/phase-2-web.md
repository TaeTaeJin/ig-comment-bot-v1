# Phase 2 — 웹 (지인이 실제로 쓸 수 있는 최소)

> **상태**: 🟡 **진행 중 — 코드 완성, 배포·실계정 검증 대기**   |   **선행**: Phase 1 ✅ (배포·Meta 연결·실계정 E2E 완료)
>
> **완료 기준**: **지인 1명이 나 없이 자기 게시글에 자동 DM을 건다.**
>
> Phase 1 에서 **모델 B 가 성립함을 실계정으로 확인**했다 — 앱에 역할이 없는 제3 계정에도
> DM 이 나간다. App Review 없이 서비스가 성립한다는 전제가 검증됐다.

## 목표

Phase 1로 파이프라인은 돌지만 SQL을 직접 써야 한다. 여기서 사람이 쓸 수 있게 만든다.

완료 기준이 "화면이 다 있다"가 아니라 **"지인이 혼자 해낸다"** 인 이유는,
그게 [`why.md`](./why.md) 원칙 1("개념을 늘리지 않는다")의 유일한 진짜 검증이기 때문이다.
옆에서 설명해줘야 했다면 실패다 — 무엇을 설명해야 했는지 `진행 기록`에 적고 그걸 없앤다.

> 단, 최초 연결(토큰·시크릿 입력)은 App Review를 안 가는 한 어쩔 수 없이 어렵다.
> **그 구간은 내가 대신 해주고, 그 이후부터 "쉬움"을 보장한다.**

## 할 일

### 1. API
- [x] `auth/` — 가입(상태 `pending`) · 로그인 · JWT · argon2. JWT 서명키는 Secrets Manager
- [x] ~~`accounts/` 연결 마법사 3단계~~ → **Instagram OAuth 연결로 대체** ([ADR-0003](./adr/0003-instagram-oauth-onboarding.md),
      코드는 `onboarding/`). 사용자는 토큰·시크릿을 입력하지 않는다
  - [x] 자격증명 암호화 저장 + `slug`·`verifyToken` 생성. 재로그인 시 `verifyToken` 유지 (`onboarding/connect.ts`, `login.ts`)
  - [x] `GET /me` 계정 확인 + **`POST /me/subscribed_apps` 후 `getSubscribedFields()` 로 되읽어 확인** ([`meta-api.md`](./meta-api.md) §1.1)
  - [x] 실패 시 사람이 읽는 오류 — 초대 미수락 / 권한 거절 / 계정 불일치 / **필드 미구독** / 토큰 교환 실패
        (`ConnectionResultPage`, `LoginPage`, [`onboarding.md`](./onboarding.md) §오류 문구)
  - [ ] **안내에 넣을 것**: 연동할 본인 계정도 Instagram 테스터여야 하고, 앱이 라이브 모드여야
        실제 이벤트가 온다 (§4.1). 초대 대기 화면에 테스터 안내는 있고, 라이브 모드는 운영자 체크리스트로 관리한다
- [ ] 설정 화면에 **대댓글 문구**(`defaultCommentReplyText`)와 **팔로워 게이트**(`nonFollowerText`) — 둘 다 비우면
      동작하지 않는 opt-in. 게이트를 노출하기 전에 Phase 1 §남은 것의 `GATE_SENT` 를 먼저 고쳐야 한다. **배포 후로 미룸**
- [x] `campaigns/` — 자동 DM 생성·조회·수정(켜기/끄기 포함). 경로 `/api/automations`, `/api/posts`.
      삭제는 만들지 않고 끄기로 대신한다
  - [x] **게시글은 URL 붙여넣기 대신 최근 게시글 50개 그리드에서 고른다** (2026-11-30 결정, 아래 진행 기록).
        `/me/media` permalink 매칭([`meta-api.md`](./meta-api.md) §5)은 URL 입력을 다시 넣을 때 쓴다
  - [x] `instagram/client.ts` 에 `listMedia()` 추가. 저장할 때 서버가 이 목록으로 소유를 다시 확인한다.
        https가 아닌 URL과 instagram.com 밖의 permalink는 버린다
  - [x] 보관(archive)된 게시물은 `/me/media` 에서 빠진다. 그래서 `permalink`·`caption`·`thumbnailUrl` 을
        비정규화해 두고, 목록에서 사라져도 대시보드는 유지된다
- [x] `dashboard/` — 계정 헤더 `GET /api/account`, 최근 활동 `GET /api/events?cursor=` (20건 키셋 페이지네이션).
      `COMMENT_RECEIVED`(결과 행과 중복)와 `SELF_COMMENT`·`ECHO`·`ACCOUNT_MISMATCH`(사용자가 할 수 있는 게 없는 노이즈)는 숨긴다.
      `igsid`·`errorCode`·본문은 내보내지 않는다
- [x] 모든 쿼리는 `igAccountId`(세션 JWT) 스코프. 남의 계정 데이터가 새지 않는지 테스트
      (`apps/api/test/campaigns.http.test.ts`, `dashboard.http.test.ts`)

### 2. Web (React + Vite + TS + Emotion)
- [x] `packages/shared`에 DTO 타입. **웹만 import한다** — API는 CJS 빌드라 ESM인 shared를 가져오지 않고,
      응답 모양은 API HTTP 테스트가 고정한다
- [x] **가입 요청** — Instagram username만 입력. 운영자가 테스터 초대
- [x] **인스타 연결** — 초대 수락 안내 + Instagram OAuth. 토큰·시크릿 직접 입력 없음
- [x] **대시보드** — `@계정 연결됨`, 자동 DM 목록(켜기/끄기·수정), 최근 활동(건너뜀 이유 포함).
      헤더의 발송 건수와 행별 퍼널 숫자는 Phase 3
- [x] **자동 DM 추가** `/automations/new` → 게시글 고르기 → "보낼 DM". 수정 `/automations/:id`. 옛 `/posts/select`는 리다이렉트
- [x] 정적 빌드 → S3 + CloudFront (템플릿에 S3·CloudFront·보안 헤더 추가). **실제 배포는 아직**

### 3. 대시보드 구조

```
┌──────────────────────────────────────────────────────────┐
│ @myaccount 연결됨          오늘 12건 · 이번 달 340건 발송 │
├──────────────────────────────────────────────────────────┤
│  [ + 자동 DM 추가 ]                                       │
│                                                          │
│  ┌────┐ 9월 사전예약                              [ON ●] │
│  │썸네│ 댓글 84 → DM 79 → 답장 41 → 양식 38             │
│  │일  │                                          [수정] │
│  └────┘                                                  │
├──────────────────────────────────────────────────────────┤
│  최근 활동                                                │
│  14:22  @user_a   양식 보냄        9월 사전예약           │
│  13:58  @user_c   건너뜀 · 키워드 불일치   9월 사전예약    │
└──────────────────────────────────────────────────────────┘
```

퍼널 숫자와 전환율·CSV는 Phase 3에서 채운다. 여기서는 **자리와 목록·활동 피드까지**.

**[+ 자동 DM 추가]** 화면 — 입력은 **2개뿐**:
```
게시글       [ 최근 게시글 그리드에서 탭 ]      ← 이미 자동 DM이 있는 글은 "수정"으로 연결
보낼 DM      [ 여러 줄 텍스트            ]
▸ 고급 설정 (접힘)  — 이 단어가 들어간 댓글에만 보내기 / 첫 메시지
```

### 4. 지켜야 할 것 ([`why.md`](./why.md) 원칙 1)
- [x] 화면에 "캠페인 / 트리거 / 시퀀스" 같은 도메인 용어가 없다 → "자동 DM", "게시글"
- [x] 필수 입력은 2개를 넘지 않는다 (게시글 · 보낼 DM)
- [x] 활동 피드에 **댓글·DM 본문을 표시하지 않는다.** 시각 · username · 무슨 일 · 어느 게시글까지만
- [x] `건너뜀` 행에는 사람이 읽는 이유를 붙인다 ("키워드 불일치" / "이미 보냄" / "꺼져 있음" / "글자 없는 댓글" / "팔로워 아님").
      라벨은 `packages/shared`의 `describeActivity()`. **"본인 댓글"은 피드에서 숨긴다** — 대부분 우리 대댓글이 만든 행이라
      보여주면 사용자가 "내가 뭘 잘못했나"를 고민하게 된다 (Phase 1 §남은 것)

## 검증

- [ ] 새 계정으로 가입 → 연결 → 자동 DM 추가 → 실제 댓글 → DM 도착까지 **내가 처음부터 끝까지**
- [ ] 게시글 A·B에 **서로 다른 DM 문구** → 각각 맞는 문구가 도착하는지
- [ ] 끄기 → 댓글 → DM 없음 + 최근 활동에 "건너뜀 · 꺼져 있음"
- [ ] **지인 1명에게 링크만 주고 시켜본다.** 어디서 멈추는지, 뭘 물어보는지 전부 기록
- [x] 다른 계정 데이터 접근 시도 → 차단 (HTTP 테스트. 배포 후 실제 쿠키로 한 번 더)
- [ ] 최근 50개 밖 게시물 → 고를 수 없음. 지인이 여기서 막히면 URL 입력을 다시 검토

## 참고

[`why.md`](./why.md) (원칙 1) · [`meta-api.md`](./meta-api.md) §4 연결 · §5 URL 해석 · [`architecture.md`](./architecture.md)

디자인은 [`design-reference.md`](./design-reference.md)의 모바일 앱형 레퍼런스를 반영한다.
구현 결정은 [`adr/`](./adr/), 화면 구조는 [`frontend.md`](./frontend.md), 연결 흐름은
[`onboarding.md`](./onboarding.md)를 따른다.

## 진행 기록

<!-- 특히: 지인이 어디서 멈췄는가, 무엇을 설명해줘야 했는가 -->

### 2026-09-20 — 인증 API

`POST /auth/signup`, `POST /auth/login`, `GET /auth/me`를 추가했다. 가입자는 `PENDING`으로
생성되고 운영자가 `ACTIVE`로 승인한 뒤에만 로그인할 수 있다. 비밀번호는 Argon2id로 해시하며
JWT는 Bearer 토큰으로 7일간 유효하다. JWT 서명키는 Secrets Manager의 마스터 키에서 HKDF로
용도 분리해 파생하므로 새 평문 시크릿을 만들지 않는다.

네이티브 Argon2 패키지는 arm64 Lambda 단일 번들에 별도 바이너리를 싣는 문제가 있어 쓰지
않았다. WASM이 base64로 번들되는 `hash-wasm`을 사용했고, OWASP 최소 권장값인 m=19MiB,
t=2, p=1을 적용했다. 전체 테스트와 실제 Lambda 형식 스모크 요청(`/health` 200,
인증 없음 401, 잘못된 가입 입력 400)을 통과했다.

### 2026-11-30 — 자동 DM 설정 화면·최근 활동과 웹 배포 준비

지인 대상 1차 배포 범위를 "인스타 연동 가입 + 게시글별로 다른 DM 걸기 + 왜 안 갔는지 보기"로 정했다.
퍼널 숫자·발송 건수·팔로워 게이트 UI는 배포 후로 미룬다.

- **게시글 선택을 URL 붙여넣기에서 그리드 고르기로 바꿨다.** 사용자는 자기 글의 URL을 복사하러 Instagram 앱을
  오가야 하고, 어차피 서버는 `/me/media` 목록에서 매칭해야 한다. 같은 목록을 처음부터 보여주면 입력이 "탭 한 번"이 된다.
  대가는 최근 50개 밖 게시물을 고를 수 없다는 점이다. 지인 테스트에서 문제가 되면 URL 입력을 추가한다.
- API: `GET /api/posts`, `GET·POST /api/automations`, `PATCH /api/automations/:id`, `GET /api/account`, `GET /api/events`.
  계정은 세션 JWT의 `igAccountId`로만 정한다. 운영자 Bearer 토큰은 계정에 묶여 있지 않아 403이다.
  저장 시 서버가 `/me/media`를 다시 읽어 그 게시글이 내 것인지 확인한다.
- 운영 설정: Instagram 앱 시크릿(`INSTAGRAM_APP_SECRET`, 선택 `META_PARENT_APP_SECRET`)을 Secrets Manager로 옮겼다.
  로컬은 기존처럼 env가 우선이다. 앱 ID와 `PUBLIC_ORIGIN`은 템플릿 파라미터다.
- 인프라: 비공개 S3 + OAC + CloudFront. `/api/* /oauth/* /webhook/* /privacy /data-deletion /health`는 Function URL로,
  나머지는 S3로 보낸다. SPA rewrite는 S3 동작에만 붙어서 API 오류가 HTML 200으로 바뀌지 않는다.
  `PublicOrigin`은 순환 참조 때문에 `deploy.sh`가 2-pass로 채운다. 모든 동작에 관리형 보안 헤더 정책을 붙였다.
- 회고와 배포 follow-up 체크리스트: [`../study/2026-11-30-deploy-readiness-and-auto-dm.md`](../study/2026-11-30-deploy-readiness-and-auto-dm.md)
