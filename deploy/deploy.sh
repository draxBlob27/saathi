#!/usr/bin/env bash
# No API calls or Docker operations unless --apply is explicit.
set -euo pipefail
cd "$(dirname "$0")/.."
export AWS_REGION=${AWS_REGION:-ap-south-1}
export AWS_DEFAULT_REGION=$AWS_REGION AWS_PAGER=""
stack=${SAATHI_STACK:-saathi}
registry="$stack-images"
model=${SAATHI_BEDROCK_MODEL_ID:-}
care=${SAATHI_SNS_CARE_ID:-}

fail() { printf '%s\n' "$*" >&2; exit 1; }
[[ $stack =~ ^[a-z][a-z0-9-]{0,39}$ ]] || fail 'Invalid SAATHI_STACK'
[[ $AWS_REGION =~ ^[a-z]{2}-[a-z]+-[1-9][0-9]*$ ]] || fail 'Invalid AWS_REGION'
[[ $model =~ ^[a-zA-Z0-9._:-]{0,128}$ ]] || fail 'Expected a regional foundation model ID'
[[ $care =~ ^[a-zA-Z0-9_-]{0,128}$ ]] || fail 'Invalid care ID'
[[ $# -eq 1 && ($1 == --dry-run || $1 == --apply) ]] || fail 'Usage: deploy/deploy.sh --dry-run | --apply'
for file in Dockerfile .dockerignore deploy/{registry,app}.yaml; do
  [[ -s $file ]] || fail "Missing $file"
done

echo "Region $AWS_REGION. Stacks $registry and $stack."
echo 'Build linux/amd64, push to ECR, deploy Cognito + single EC2 host + HTTPS API, check release.'
[[ -z $model ]] || echo "Bedrock enabled for $model"
[[ -z $care ]] || echo 'Dedicated SNS topic enabled. No subscriber created.'
if [[ $1 == --dry-run ]]; then
  echo 'Plan only. No build, AWS requests or changes.'
  exit 0
fi

for tool in aws docker curl openssl; do command -v "$tool" >/dev/null || fail "Missing $tool"; done
account=$(aws sts get-caller-identity --query Account --output text)
echo "Deploying to AWS account $account"
deploy_stack() {
  aws cloudformation deploy --no-fail-on-empty-changeset --stack-name "$1" --template-file "$2" "${@:3}"
}
stack_output() {
  aws cloudformation describe-stacks --stack-name "$1" \
    --query "Stacks[0].Outputs[?OutputKey=='$2'].OutputValue | [0]" --output text
}

# Keep the original AMI across ordinary releases to avoid replacing a host with an attached disk.
if settings=$(aws cloudformation describe-stacks --stack-name "$stack" --output text \
    --query "Stacks[0].Parameters[?ParameterKey=='HostAmi' || ParameterKey=='SnsCareId'].[ParameterKey,ParameterValue]" 2>&1); then
  ami=$(awk '$1=="HostAmi"{print $2}' <<<"$settings")
  previous=$(awk '$1=="SnsCareId"{print $2}' <<<"$settings")
  [[ -z $previous || $previous == "$care" ]] || fail 'Refusing to change or remove an existing SNS care ID. See docs/deploy.md.'
elif [[ $settings == *'does not exist'* ]]; then
  ami=$(aws ssm get-parameter --name /aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64 \
    --query Parameter.Value --output text)
else
  fail "$settings"
fi
[[ $ami =~ ^ami-[a-f0-9]+$ ]] || fail 'Missing host AMI'

tag=$(openssl rand -hex 12)
docker_args=(--platform linux/amd64 --tag "saathi:$tag")
if [[ -n ${SAATHI_BUILD_CA:-} ]]; then
  docker_args+=(--secret "id=build_ca,src=$SAATHI_BUILD_CA")
fi
docker build "${docker_args[@]}" .
deploy_stack "$registry" deploy/registry.yaml
repo=$(stack_output "$registry" RepositoryName)
uri=$(stack_output "$registry" RepositoryUri)
[[ $uri == "$account.dkr.ecr.$AWS_REGION.amazonaws.com/$repo" ]] || fail 'Unexpected registry'
credentials=$(mktemp -d)
trap 'rm -rf "$credentials"' EXIT
aws ecr get-login-password | docker --config "$credentials" login --username AWS --password-stdin "${uri%%/*}"
docker tag "saathi:$tag" "$uri:$tag"
docker --config "$credentials" push "$uri:$tag"
digest=$(aws ecr describe-images --repository-name "$repo" --image-ids "imageTag=$tag" \
  --query 'imageDetails[0].imageDigest' --output text)
[[ $digest =~ ^sha256:[0-9a-f]{64}$ ]] || fail 'Missing ECR digest'

deploy_stack "$stack" deploy/app.yaml --capabilities CAPABILITY_IAM --parameter-overrides \
  "RepositoryName=$repo" "ImageDigest=$digest" "HostAmi=$ami" "ReleaseTag=$tag" \
  "ModelId=$model" "SnsCareId=$care"

url=$(stack_output "$stack" Url)
echo "Waiting for release $tag at $url"
for _ in {1..60}; do
  if status=$(curl -fs --max-time 8 -D "$credentials/headers" -o /dev/null -w '%{http_code}' "$url/api/health") \
      && [[ $status == 200 ]] && tr -d '\r' <"$credentials/headers" | grep -ix "x-saathi-release: $tag" >/dev/null; then
    code=$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' "$url/api/journey")
    [[ $code == 401 ]] || fail "Expected anonymous journey to return 401, received $code"
    status=$(curl -fsS --max-time 10 -D "$credentials/headers" -o /dev/null -w '%{http_code}' "$url/api/auth/login")
    [[ $status == 303 ]] || fail 'Expected a login redirect'
    grep -iq "^location: https://saathi-$account-.*\.auth\.$AWS_REGION\.amazoncognito\.com/oauth2/authorize?" "$credentials/headers" \
      || fail 'Missing login redirect. Verify Cognito and gateway forwarding.'
    grep -iq '^set-cookie: __Host-saathi-login=.*Secure' "$credentials/headers" \
      || fail 'Missing secure login cookie. Verify gateway forwarding.'
    echo "Health, login cookie and anonymous access checks passed at $url"
    echo "Cognito user pool $(stack_output "$stack" PoolId)"
    if [[ -n $care ]]; then echo "SNS topic $(stack_output "$stack" TopicArn)"; fi
    exit 0
  fi
  sleep 10
done
fail 'Release check timed out. Resources may still be running and billable. See docs/deploy.md.'
