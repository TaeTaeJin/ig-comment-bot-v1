# 공개본 검증과 운영 과제

2026-10-02 공개 준비 기준이다. 실제 운영 환경에 배포하거나 운영 DB를 변경하지 않았다.

## 적용한 공개 경계

- 설계 문서는 공개하며 운영 사례의 계정·식별자·시각·대화는 가상 예시로 치환했다.
- 운영 설정, 원본 참고 이미지, 과거 private Git 이력은 포함하지 않는다.
- 수신 댓글·DM 본문은 메모리에서만 처리한다. 큐 계약 v1에는 메타데이터와 댓글 키워드 판정 결과만 포함한다.
- 각 webhook entry는 대상 계정의 허용 키로 요청 서명을 확인한 뒤 처리한다.
- 개인정보 문의 주소는 운영 설정으로 주입한다. 미설정 시 안내 경로는 503을 반환한다.

## 검증

`pnpm verify`는 타입 검사, 테스트, 빌드를 실행한다. API 테스트 252개를 실제 실행해 모두 통과했다. API 테스트는 Node의 프로세스 격리를 끄고 실행해 개별 테스트 결과를 직접 검증한다. Lambda 번들은 별도로
`pnpm -F @ig/api build:lambda`로 확인한다. `pnpm verify:public`은 추적 파일의
제외 경계와 기본 secret 패턴을 검사하며, 일반 개인정보나 모든 비밀값을 판별하는 도구는 아니다.

공개 준비 시 알려진 실제 운영 값과의 로컬 비교 및 문서 링크 검사도 수행했다.
`pnpm audit` 결과는 모든 등급에서 경고 0건이었다. 감사 결과는 이후 바뀔 수 있다.

Nest 11 및 Prisma 7 안에서 업데이트했다. Prisma 도구의 남은 경고는
`@prisma/config>deepmerge-ts` 8.0.0과 `prisma>mysql2` 3.23.1 override로 해결했다.
Prisma 클라이언트 생성과 스키마 검증으로 호환성을 확인한다. 운영 DB는 PostgreSQL을 사용한다.

## 웹 배포 구성의 경계 (2026-11-30)

- Instagram 앱 시크릿은 Lambda 환경변수가 아니라 Secrets Manager에 둔다. 공개값인 앱 ID와 서비스 출처만 환경변수로 들어간다.
- 계정 스코프 API(`/api/automations`, `/api/posts`, `/api/account`, `/api/events`)는 세션 JWT에 묶인 계정만 사용한다.
  클라이언트가 계정 ID를 보낼 수 없다. 다른 계정의 자동 DM ID는 404로 응답한다.
- 쿠키 세션의 변경 요청은 `PUBLIC_ORIGIN`과 일치하는 `Origin`만 허용한다. 계정 API 응답은 `Cache-Control: no-store`이고
  CloudFront의 API 동작은 캐시하지 않는다.
- Instagram이 준 게시글 URL은 https만, permalink는 instagram.com 호스트만 저장·표시한다.
- 최근 활동은 시각·username·결과·게시글만 내보낸다. 댓글·DM 본문, IGSID, 오류 코드는 응답에 없다.
- 웹 버킷은 비공개이고 CloudFront OAC로만 읽는다. 모든 CloudFront 동작에 관리형 보안 헤더 정책
  (HSTS, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`)을 붙였다. CSP는 아직 없다.

## 운영 전에 이어서 처리할 사항

- 가입·로그인·온보딩 요청의 빈도 제한 및 비용·실행 동시성 관리. **웹 공개 후에는 비인증 `POST /api/onboarding/requests`가
  인터넷에 노출된다.** 지인 대상 기간에는 운영자가 요청 목록을 직접 확인하고, 이후 WAF 또는 Lambda 동시성 상한을 검토한다.
- Lambda Function URL은 Meta webhook 때문에 `AuthType: NONE`으로 직접 호출할 수 있다. CloudFront를 우회해도 인증·HMAC
  검증은 같지만 CloudFront 보안 헤더는 붙지 않는다.
- Content-Security-Policy 도입.
- 연결 요청, OAuth 상태, 계정·이벤트 데이터의 자동 정리와 삭제 요청 처리 절차.
- 배포 환경의 큐·로그·백업 보관 설정 확인. 소스 템플릿 기준 큐/DLQ는 최대 4일, 로그는 7일이다.
- 큐 계약 변경 배포 시 기존 메시지를 처리·정리하고 receiver와 worker를 함께 갱신.

공개 저장소에는 실제 토큰, 운영 로그 또는 개인정보를 포함한 이슈를 등록하지 않는다.
서비스 데이터 삭제 요청은 배포된 개인정보 안내의 운영자 연락처로 보낸다.
