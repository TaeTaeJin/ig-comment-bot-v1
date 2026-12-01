# 파이프라인은 돌았지만 지인이 혼자 쓸 수 없었습니다 — 배포 준비에서 찾은 세 개의 빈칸

> 2026-11-30 · Phase 2 자동 DM 설정·최근 활동·S3/CloudFront 배포 준비
>
> 댓글 → DM 파이프라인과 Instagram OAuth 가입은 끝난 상태였습니다. "일단 웹으로 배포한다"는 목표로
> 코드를 점검하자, 그대로 배포하면 지인이 할 수 있는 일이 없거나 로그인 자체가 500이 되는 상태였습니다.
> 이 문서는 마지막에 **배포·실계정 테스트 follow-up 체크리스트**를 둡니다.

## P — Problem

목표는 Phase 2 완료 기준인 **"지인 1명이 나 없이 자기 게시글에 자동 DM을 건다"** 였습니다.
코드를 보니 이 기준을 막는 빈칸이 세 개 있었습니다.

| 빈칸 | 상태 | 그대로 배포하면 |
|---|---|---|
| 자동 DM 설정 | 대시보드의 "자동 DM 추가" 버튼에 동작이 없음. Campaign API·`listMedia()` 없음 | 지인은 가입만 하고 할 일이 없음. 운영자가 SQL로 넣어야 함 |
| OAuth 운영 설정 | `INSTAGRAM_APP_ID`·`INSTAGRAM_APP_SECRET`·`PUBLIC_ORIGIN`을 Lambda에 주입하는 곳이 없음 | `/oauth/*`가 설정 누락으로 500. 가입·로그인 불가 |
| 웹 호스팅 | 템플릿에 Lambda·SQS만 있고 ADR-0001의 S3·CloudFront가 없음 | 화면을 올릴 곳이 없음 |

로컬에서는 세 번째를 빼고 전부 동작했습니다. `ops/deploy.env`에 값이 있고 Vite 프록시가 같은 출처를 흉내 내기 때문입니다.
**로컬에서 통과한 것이 배포 환경의 설정 주입까지 증명하지는 않는다**는 점은 2026-09-04에 겪은 일의 반복이었습니다.

## A — Analysis

### 1. `PUBLIC_ORIGIN`은 템플릿 안에서 만들 수 없었습니다

CloudFront 도메인을 Lambda 환경변수로 넣으려면 `!GetAtt WebDistribution.DomainName`이 필요합니다.
그런데 Distribution은 API 오리진으로 Function URL을 참조합니다. Lambda → Distribution → Lambda의 순환입니다.

| 방법 | 문제 |
|---|---|
| 커스텀 도메인을 파라미터로 | 인증서(us-east-1)·DNS가 필요. 지인 배포에는 과함 |
| 요청 Host로 출처 추정 | OAuth redirect URI와 Origin 검사의 기준을 요청자가 정하게 됨 |
| **파라미터 + 2-pass 배포** | 첫 배포 뒤 출력 `WebUrl`과 다르면 그 값으로 한 번 더 배포 |

세 번째를 택했습니다. `deploy.sh`가 두 번째 배포를 자동으로 하고, `ops/deploy.env`에 적을 줄을 출력합니다.
파일을 스크립트가 고치지는 않습니다. 운영자 파일은 사람이 소유한다는 원칙을 유지했습니다.

### 2. 시크릿을 어디에 둘지: env와 Secrets Manager의 비대칭

OAuth 코드는 `process.env.INSTAGRAM_APP_SECRET`을 읽고 있었습니다. 템플릿 환경변수에 그대로 넣으면
`lambda:GetFunctionConfiguration` 권한만으로 앱 시크릿이 보입니다. 같은 이유로 `DATABASE_URL`과 `MASTER_KEY`는 이미
Secrets Manager에 있었습니다.

`oauthConfig()`를 비동기로 바꾸고 **"env가 있으면 env(로컬), 없으면 Secrets Manager"** 규칙을 `MASTER_KEY`와 똑같이 적용했습니다.
시크릿 JSON에서는 이 값을 **선택값**으로 읽습니다. 필수로 만들면 시크릿을 갱신하기 전에 배포된 worker가 부팅 단계에서 죽기 때문입니다.
OAuth를 쓰는 쪽만 값이 없을 때 실패합니다.

### 3. 계정 스코프: 이미 있던 값을 버리고 있었습니다

세션 JWT에는 처음부터 `igAccountId`가 들어 있었습니다. 그런데 `authenticate()`가 사용자만 돌려주면서 이 값을 버리고 있었습니다.
새 API는 `authenticateSession()`으로 이 값을 요청에 실어 쓰고, 클라이언트는 계정 ID를 보낼 방법 자체가 없습니다.
수정 요청은 `updateMany({ where: { id, igAccountId } })`로 처리해 남의 행이면 0건 갱신 → 404가 됩니다.
"조회 후 소유 확인"을 두 단계로 나누지 않아서 확인과 갱신 사이에 틈이 없습니다.

### 4. URL 붙여넣기를 그리드 고르기로 바꿨습니다 — 문서를 따르지 않은 결정

Phase 2 문서와 `why.md`는 입력 2개를 "게시글 URL + 보낼 DM"으로 정해 두었습니다. 구현은 최근 게시글 50개 그리드로 했습니다.

- URL을 받아도 서버는 `/me/media` 목록에서 permalink로 매칭해야 합니다(`meta-api.md` §5). 매칭에 실패하면 문서도 같은 목록을 보여주라고 합니다.
- 사용자는 자기 글의 URL을 복사하러 Instagram 앱을 오가야 합니다. 같은 목록을 처음부터 보여주면 입력이 탭 한 번입니다.
- 대가: 최근 50개 밖 게시물은 고를 수 없습니다. 지인 테스트에서 이 문제가 나오면 URL 입력을 추가합니다.

문서를 구현에 맞게 고쳤습니다. 원칙("입력 2개, 개념 하나")은 그대로이고 **입력 수단만 바뀌었습니다.**

### 5. 최근 활동에서 무엇을 숨길지

Event 테이블에는 모든 분기가 기록됩니다(불변식 5). 이를 그대로 보여주면 오히려 질문이 늘어납니다.

| 숨긴 것 | 이유 |
|---|---|
| `COMMENT_RECEIVED` | 결과 행(보냄/건너뜀)과 1:1로 겹침 |
| `SELF_COMMENT` | 대부분 우리 대댓글이 만든 행(Phase 1 §남은 것). 보여주면 "내가 뭘 잘못했나"를 고민하게 됨 |
| `ECHO`, `ACCOUNT_MISMATCH` | 기록하지 않는 경로. 방어적으로 제외 |
| `igsid`, `errorCode` | 화면에 쓸 데가 없고, 내보내지 않으면 새지도 않음 |

페이지네이션은 Prisma의 `cursor: { id }` 대신 `"<epoch ms>.<id>"` 키셋 커서로 했습니다. id 커서는 기준 행을 id로 찾기 때문에
다른 계정의 id를 넣으면 그 행이 기준점으로 쓰일 수 있습니다. 키셋 커서는 다른 계정 행을 조회하는 일 자체가 없습니다.

### 6. 테스트가 실패를 삼킨 두 번

- **Jest 교차 realm 배열.** `Response.json()`이 만든 배열에 `flatMap`을 쓰면 Node realm의 배열이 나옵니다.
  내용이 같아도 `deepStrictEqual`이 실패했습니다. 2026-10-05 회고에 적어 둔 그 문제라 테스트 쪽에서 `[...media]`로 펼쳤습니다.
- **react-query 기본 재시도.** 앱 QueryClient는 401이 아니면 1회 재시도합니다. 테스트의 가짜 fetch가 실패를 "한 번만" 주면
  재시도가 성공해서 오류 화면이 뜨지 않았습니다. 실패를 테스트가 풀 때까지 유지하도록 바꾸고, 재시도 지연(1초)만큼 대기 시간을 늘렸습니다.
  재시도를 끄지 않은 것은 실제 앱 동작을 그대로 시험하기 위해서입니다.
- 기존 세션 테스트는 `mockImplementationOnce`로 "다음 요청"을 가로챘습니다. 대시보드가 목록·계정·활동을 함께 불러오면서
  그 "다음"이 늦게 도착한 목록 요청이 될 수 있었습니다. 헬퍼가 세 요청이 모두 끝날 때까지 기다리게 했습니다.

### 7. 공개 저장소 보안 점검

커밋 전에 변경분 전체를 자격증명·식별자 패턴(AWS 키, IG 토큰, 12자리 계정 ID, CloudFront/Function URL 도메인, 이메일)으로
검사했고 해당 없음이었습니다. 코드 점검에서 두 가지를 고쳤습니다.

| 발견 | 위험 | 조치 |
|---|---|---|
| Instagram이 준 `permalink`를 검증 없이 저장하고 `<a href>`로 렌더링 | 비정상 응답이 `javascript:` URL을 넣으면 클릭 시 실행 | https만, permalink는 instagram.com 호스트만 허용 |
| CloudFront 응답에 보안 헤더 없음 | 클릭재킹·MIME 스니핑 방어 없음 | 모든 동작에 관리형 `SecurityHeadersPolicy` |

구현하지 않고 `SECURITY.md`에 남긴 것: 비인증 가입 요청의 빈도 제한, Function URL 직접 호출(webhook 때문에 유지), CSP.

## A — Action

1. API: `campaigns/`(자동 DM 생성·조회·수정, 내 게시글 목록), `dashboard/`(계정 헤더, 최근 활동), `auth/session-account.ts`.
   경로는 `docs/frontend.md`에 맞춰 `/api/automations`·`/api/posts`·`/api/account`·`/api/events`로 했습니다.
2. 웹: `/automations/new`(그리드 → 보낼 DM, 고급 설정 접힘), `/automations/:id`(수정), 대시보드 목록·켜기/끄기·
   `@계정 연결됨`·최근 활동·더 보기. 옛 `/posts/select`는 리다이렉트합니다.
3. `packages/shared`: 응답 타입, 폼 스키마, 활동 문구 `describeActivity()`.
4. 설정: Instagram 앱 시크릿을 Secrets Manager로 옮겼습니다(`create-secret.sh`). 앱 ID·`PublicOrigin`은 템플릿 파라미터입니다.
5. 인프라: 비공개 S3 + OAC + CloudFront, 화면 경로만 rewrite하는 CloudFront Function, API 동작은 캐시 없이 Host만 빼고 전달,
   보안 헤더. `deploy.sh`는 2-pass 배포 → 웹 빌드·업로드(해시 자산 immutable, `index.html` no-cache) → 무효화 → 스모크 5종 순서입니다.
6. 문서: Phase 2 체크리스트를 실제와 맞췄습니다(accounts/ → OAuth 대체 표시, 그리드 결정, 활동 숨김 규칙).
   README·why·meta-api §5·frontend·onboarding·architecture 코드 구조와 `SECURITY.md`도 갱신했습니다.

## R — Result

| 항목 | 결과 |
|---|---|
| `pnpm verify` | 통과 — API 302 · 웹 35 · shared 5 테스트 |
| 커버리지(구문) | API 89.35% · 웹 81.5% · shared 100% |
| `pnpm verify:public` | 166개 추적 파일 통과 |
| Lambda 번들 부팅 스모크 | `/health` 200, 계정 API 4종 401, 잘못된 Origin의 POST 403 |
| 실제 AWS 배포 · 실계정 E2E | **아직 안 함** — 아래 체크리스트 |

## 안 만든 것과 이유

| 안 만든 것 | 이유 |
|---|---|
| 자동 DM 삭제 | 끄기로 충분합니다. 삭제하면 Event의 `campaignId`가 끊겨 Phase 3 통계에서 게시글 이름이 사라집니다 |
| 헤더의 "오늘 N건 · 이번 달 N건" | 무엇을 "발송"으로 셀지가 Phase 3 이중 집계 문제와 엮여 있습니다(Phase 1 §남은 것). 틀린 숫자보다 없는 게 낫습니다 |
| 팔로워 게이트·대댓글 설정 UI | `GATE_SENT` 재발송 루프를 먼저 고쳐야 합니다 |
| 게시글 URL 입력 | 위 Analysis 4 |
| 빈도 제한 · WAF · CSP | 지인 대상 기간에는 운영자가 가입 요청을 직접 봅니다. 공개 확대 전에 처리합니다 |
| 커스텀 도메인 | CloudFront 기본 도메인으로 충분합니다. 바꾸면 Meta redirect URI만 다시 등록합니다 |
| API에서 `@ig/shared` import | API는 CJS 빌드입니다. 대신 HTTP 테스트가 응답 모양을 고정합니다 |

## Follow-up 체크리스트

식별 정보(계정 ID, 도메인, 프로필명)는 여기 적지 않습니다. 실제 값은 `ops/` 안에만 둡니다.

### 마일스톤 2 — AWS 배포 (기존 dev 스택 갱신)

1. `ops/deploy.env`
   - [x] `INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET` 입력 (Meta 앱 → Instagram → API setup with Instagram business login).
     **앱 설정 > 기본의 Meta 앱 ID·시크릿이 아닙니다** — 처음에 그 값을 넣어 "Invalid platform app"이 났습니다.
     같은 페이지 "Instagram 비즈니스 로그인 설정"의 퍼가기 URL `client_id`와 같아야 합니다
   - [x] `META_PARENT_APP_SECRET`은 필요한 구성일 때만 (이번엔 불필요)
   - [x] `PUBLIC_ORIGIN`은 비워 둠, `WEB_BUCKET`·`CLOUDFRONT_DISTRIBUTION_ID` 줄은 삭제 (스택 출력에서 읽음)
   - [x] 배포 전용 IAM 유저에 이미 `ig-comment-bot-*` S3·CloudFront 권한이 있었음. 관리자 프로필 불필요
2. [ ] AWS Budgets 월 알림 설정(콘솔). 빈도 제한이 없는 동안의 비용 안전장치
3. [x] 큐와 DLQ 비우기 — 둘 다 0건이었음
4. [x] `prisma migrate status` → `prisma migrate deploy`. **dev DB가 4개 뒤처져 있었습니다**
   (onboarding_requests, oauth_state, instagram_users, oauth_login). 전부 테이블 추가·NOT NULL 완화라 구버전 코드와 호환
5. [x] `scripts/create-secret.sh` — `DATABASE_URL, MASTER_KEY, INSTAGRAM_APP_SECRET`
6. [x] `scripts/deploy.sh` — 2-pass 후 `PUBLIC_ORIGIN=`을 `ops/deploy.env`에 추가
7. [x] Meta 앱: redirect URI는 **"API setup with Instagram business login" → Instagram 비즈니스 로그인 설정**에 넣습니다.
   "Facebook 로그인" 쪽 구성 화면(시스템 사용자 토큰·`instagram_basic` 권한)이나 고급 설정의
   "리디렉션 공유 허용 리스트"가 아닙니다. 개인정보처리방침·데이터 삭제 URL은 앱 설정 > 기본.
   **webhook callback URL은 기존 Function URL 그대로**
8. [x] 스모크 5종 통과. 실패하면 `aws logs tail /aws/lambda/ig-comment-bot-dev-Api --since 5m`

롤백: 이전 커밋에서 `scripts/deploy.sh`를 다시 실행합니다. 위 마이그레이션은 되돌리지 않아도 구버전이 동작합니다.

### 배포에서 실제로 막힌 것 (2026-12-01)

| 증상 | 원인 | 고친 것 |
|---|---|---|
| 스택 업데이트 10분 뒤 롤백: "The specified cache policy does not exist" | 템플릿의 Managed-CachingDisabled ID 오타(6곳에 복사) | ID를 `Mappings` 한 곳으로 모음. `deploy.sh`가 배포 전에 모든 정책 ID를 AWS에 조회(실패 시 CLI 메시지 그대로 출력) |
| 로그인: "Invalid platform app" | `INSTAGRAM_APP_ID`에 Instagram 앱 ID가 아닌 값 | 퍼가기 URL의 `client_id`로 교체, 시크릿도 Instagram 앱 시크릿으로 교체 |
| 로그인 후 `subscription_missing` | `subscribed_apps` 응답의 `id`가 Instagram 앱 ID가 아님(별도 17자리). ID 필터에 아무것도 안 걸림 | 맞는 항목이 없으면 **항목이 하나일 때만** 우리 앱으로 간주(`docs/meta-api.md` §1.2). 실패 경로에 진단 로그 |
| (발견) 기존 계정 토큰 만료 — 댓글→DM이 멈춰 있었음 | Meta 세션 무효화 | 재로그인으로 새 토큰 저장 |

원인을 추측으로 고치지 않고, 실패 경로에만 필드명·앱 ID 로그 한 줄을 넣어 배포 → 재현 → 로그로 확정했습니다.
진단용 일회성 스크립트는 저장소에 넣지 않았습니다.

### 마일스톤 3 — 실계정 테스트

- [ ] 기존 연결 계정에 댓글 → DM 도착 (배포 회귀 없음)
- [ ] `<WebUrl>/login` → Instagram 로그인 → 새로고침 → `/dashboard`, `/automations/new` 직접 접근
- [ ] 게시글 A·B에 서로 다른 DM 문구 → 각각 다른 계정으로 댓글 → 문구가 맞게 도착
- [ ] 끄기 → 댓글 → DM 없음, 최근 활동에 "건너뜀 · 꺼져 있음"
- [ ] 수정 → 새 댓글에 바뀐 문구
- [ ] 두 번째 본인 계정으로 `/join` → `pnpm onboarding invite` → 테스터 수락 → 연결 → 자동 DM → DM 도착
- [ ] 계정 A 쿠키로 계정 B의 자동 DM ID에 PATCH → 404
- [ ] 지인 1명: 링크만 전달. 멈춘 곳·질문·걸린 시간을 `docs/phase-2-web.md` 진행 기록에 기록
- [ ] 일주일간 DLQ 0건, Lambda 오류율, 비용 확인

### 그 다음 (고도화 후보, 순서 제안)

지인 테스트에서 막힌 지점 → 빈도 제한 → `GATE_SENT` 수정 후 팔로워 게이트·대댓글 설정 → Phase 3 퍼널·발송 건수 → CSP → 커스텀 도메인.

## 면접용 30초 요약

> 댓글 자동 DM 서비스의 파이프라인은 실계정으로 검증됐지만, 배포 직전 점검에서 그대로 올리면 로그인이 500이 되고
> 사용자가 할 일이 없는 상태라는 걸 찾았습니다. 로컬에서는 설정 파일과 개발 프록시가 그 빈칸을 가리고 있었습니다.
> 앱 시크릿은 Secrets Manager로 옮기고, CloudFront 주소가 Lambda와 순환 참조되는 문제는 2-pass 배포로 풀었습니다.
> 자동 DM 설정은 세션에 묶인 계정 ID로만 조회·수정하게 해서 다른 계정의 데이터에 닿을 경로를 없앴습니다.
> 게시글 URL 입력은 문서와 달리 목록 선택으로 바꿨는데, 서버가 어차피 그 목록으로 매칭해야 해서 사용자 입력을 한 단계 줄일 수 있었기 때문입니다.
