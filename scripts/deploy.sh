#!/usr/bin/env bash
# Deploys infra/template.yaml. No SAM CLI — CloudFormation handles the SAM
# transform server-side via CAPABILITY_AUTO_EXPAND.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

ENV_FILE="ops/deploy.env"
if [[ ! -f "$ENV_FILE" ]]; then
  echo "error: $ENV_FILE not found." >&2
  echo "Copy ops.example/deploy.env.example to $ENV_FILE and fill in your values." >&2
  exit 1
fi
# shellcheck disable=SC1090
source "$ENV_FILE"

for var in AWS_PROFILE AWS_REGION STACK_NAME ARTIFACT_BUCKET PRIVACY_CONTACT_EMAIL INSTAGRAM_APP_ID; do
  if [[ -z "${!var:-}" ]]; then
    echo "error: $var is not set in $ENV_FILE" >&2
    exit 1
  fi
done

# Defaults to dev. Set ENVIRONMENT=prod in ops/deploy.env for a prod stack —
# this must track STACK_NAME, or the deploy silently points a "prod" stack
# at dev's Secrets Manager entry (APP_SECRET_ID uses ${Environment}).
ENVIRONMENT="${ENVIRONMENT:-dev}"
if [[ "$ENVIRONMENT" != "dev" && "$ENVIRONMENT" != "prod" ]]; then
  echo "error: ENVIRONMENT must be 'dev' or 'prod', got '$ENVIRONMENT'" >&2
  exit 1
fi

AWS=(aws --profile "$AWS_PROFILE" --region "$AWS_REGION")

# CloudFront only rejects a wrong managed policy ID after ~10 minutes of stack
# update and a rollback. Resolve every ID in the template's Mappings first.
echo "==> Checking CloudFront policy IDs"
while read -r kind id; do
  case "$kind" in
    CachePolicyId:) sub=get-cache-policy ;;
    OriginRequestPolicyId:) sub=get-origin-request-policy ;;
    ResponseHeadersPolicyId:) sub=get-response-headers-policy ;;
  esac
  # Keep the CLI's message: expired credentials or a missing permission fail
  # here too, and must not read as a wrong ID.
  if ! err=$("${AWS[@]}" cloudfront "$sub" --id "$id" 2>&1 >/dev/null); then
    echo "error: could not resolve infra/template.yaml $kind $id:" >&2
    echo "$err" >&2
    exit 1
  fi
done < <(grep -oE '(Cache|OriginRequest|ResponseHeaders)PolicyId: [0-9a-f-]{36}' infra/template.yaml | sort -u)

echo "==> Bundling Lambda functions (esbuild, environment: $ENVIRONMENT)"
pnpm -F @ig/api build:lambda

echo "==> Packaging (uploading Lambda code to s3://$ARTIFACT_BUCKET)"
"${AWS[@]}" cloudformation package \
  --template-file infra/template.yaml \
  --s3-bucket "$ARTIFACT_BUCKET" \
  --output-template-file packaged.yaml

output() {
  "${AWS[@]}" cloudformation describe-stacks \
    --stack-name "$STACK_NAME" \
    --query "Stacks[0].Outputs[?OutputKey==\`$1\`].OutputValue" \
    --output text
}

deploy_stack() {
  echo "==> Deploying stack $STACK_NAME (PublicOrigin=${1:-<empty>})"
  "${AWS[@]}" cloudformation deploy \
    --template-file packaged.yaml \
    --stack-name "$STACK_NAME" \
    --capabilities CAPABILITY_IAM CAPABILITY_AUTO_EXPAND \
    --no-fail-on-empty-changeset \
    --parameter-overrides "Environment=${ENVIRONMENT}" "PrivacyContactEmail=${PRIVACY_CONTACT_EMAIL}" \
      "InstagramAppId=${INSTAGRAM_APP_ID}" "PublicOrigin=${1}"
}

# PUBLIC_ORIGIN is the CloudFront URL, which only exists after the first deploy and
# can't be referenced from the Lambda env inside the template (cycle). So: deploy with
# what deploy.env has, and if the stack's WebUrl differs, deploy once more with it.
PUBLIC_ORIGIN="${PUBLIC_ORIGIN:-}"
deploy_stack "$PUBLIC_ORIGIN"
WEB_URL=$(output WebUrl)
if [[ "$WEB_URL" != "$PUBLIC_ORIGIN" ]]; then
  echo "==> PUBLIC_ORIGIN ('${PUBLIC_ORIGIN}') != stack WebUrl ('${WEB_URL}'); redeploying with it"
  PUBLIC_ORIGIN="$WEB_URL"
  deploy_stack "$PUBLIC_ORIGIN"
  echo
  echo "!!  Add this line to $ENV_FILE so the next deploy is a single pass:"
  echo "!!    PUBLIC_ORIGIN=$WEB_URL"
  echo "!!  and register this redirect URI in the Meta app (Instagram Business Login):"
  echo "!!    $WEB_URL/oauth/instagram/callback"
  echo
fi

echo "==> Outputs"
"${AWS[@]}" cloudformation describe-stacks \
  --stack-name "$STACK_NAME" \
  --query 'Stacks[0].Outputs' \
  --output table

echo "==> Building web"
pnpm -F @ig/web build
WEB_BUCKET=$(output WebBucketName)
DISTRIBUTION_ID=$(output WebDistributionId)

echo "==> Uploading web to s3://$WEB_BUCKET"
# Hashed assets are immutable; index.html must be revalidated so a deploy shows up.
# Upload assets first so a browser never gets an index.html pointing at missing files.
"${AWS[@]}" s3 sync apps/web/dist "s3://$WEB_BUCKET" --exclude index.html \
  --cache-control 'public,max-age=31536000,immutable'
"${AWS[@]}" s3 cp apps/web/dist/index.html "s3://$WEB_BUCKET/index.html" \
  --cache-control 'no-cache' --content-type 'text/html; charset=utf-8'
# Old hashed assets are left in place on purpose: tabs opened before this deploy still
# reference them. They are a few hundred KB each.
"${AWS[@]}" cloudfront create-invalidation --distribution-id "$DISTRIBUTION_ID" \
  --paths /index.html / --query 'Invalidation.Id' --output text

# A green CloudFormation deploy says nothing about whether the function can boot.
# The first deploy came up CREATE_COMPLETE and returned 502 on every request
# (Runtime.CallbackHandlerDeprecated — a handler arity the bundler can't catch).
# One curl closes that gap for every init-time failure, not just that one.
# The CloudFront checks catch routing mistakes: an API path served by S3 (HTML),
# or an SPA rewrite swallowing API errors.
echo "==> Smoke test"
FUNCTION_URL=$(output ApiFunctionUrl)
failed=0
check() { # url expected-status expected-content-type-prefix
  local result status type
  result=$(curl -s -o /dev/null -w '%{http_code} %{content_type}' "$1")
  status="${result%% *}"; type="${result#* }"
  if [[ "$status" != "$2" || "$type" != "$3"* ]]; then
    echo "FAIL $1 -> $status $type (expected $2 $3*)" >&2
    failed=1
  else
    echo "ok   $1 -> $status $type"
  fi
}
check "${FUNCTION_URL%/}/health" 200 application/json
check "$WEB_URL/health" 200 application/json
check "$WEB_URL/" 200 text/html
check "$WEB_URL/dashboard" 200 text/html
check "$WEB_URL/api/auth/me" 401 application/json
if [[ "$failed" != 0 ]]; then
  echo "error: smoke test failed. CloudFront can take a few minutes after the first create." >&2
  echo "       ${AWS[*]} logs tail /aws/lambda/ig-comment-bot-${ENVIRONMENT}-Api --since 5m" >&2
  exit 1
fi
