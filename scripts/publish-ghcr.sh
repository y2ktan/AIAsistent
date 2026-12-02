#!/usr/bin/env bash
set -euo pipefail

usage() {
  echo "Usage: $0 vMAJOR.MINOR.PATCH[-PRERELEASE]" >&2
}

if [[ $# -ne 1 || ! $1 =~ ^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]]; then
  usage
  exit 2
fi

tag=$1
images=(
  "ghcr.io/y2ktan/aiasistent-server:${tag}"
  "ghcr.io/y2ktan/aiasistent-web:${tag}"
)

for image in "${images[@]}"; do
  if ! docker image inspect "$image" >/dev/null 2>&1; then
    printf 'Required local image is missing: %s\nRun scripts/build-amd64.sh %s first.\n' "$image" "$tag" >&2
    exit 1
  fi
  architecture=$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$image")
  if [[ $architecture != "linux/amd64" ]]; then
    printf 'Refusing to publish %s: expected linux/amd64, found %s.\n' "$image" "$architecture" >&2
    exit 1
  fi
done

if ! read -r -p "GitHub username with write access to both GHCR packages: " username; then
  echo "Could not read the GitHub username." >&2
  exit 2
fi
if [[ -z $username ]]; then
  echo "GitHub username is required." >&2
  exit 2
fi

if ! read -r -s -p "GitHub token with packages:write access: " token; then
  printf '\n' >&2
  echo "Could not read the GitHub token." >&2
  exit 2
fi
printf '\n'
if [[ -z $token ]]; then
  echo "GitHub token is required." >&2
  exit 2
fi

docker_config=$(mktemp -d)
chmod 700 "$docker_config"
push_log="$docker_config/push.log"
cleanup() {
  unset token
  if [[ -f "$docker_config/config.json" ]]; then
    rm -- "$docker_config/config.json"
  fi
  if [[ -f "$push_log" ]]; then
    rm -- "$push_log"
  fi
  rmdir -- "$docker_config"
}
trap cleanup EXIT

printf '%s' "$token" |
  DOCKER_CONFIG="$docker_config" docker login ghcr.io \
    --username "$username" \
    --password-stdin
unset token

for image in "${images[@]}"; do
  for attempt in 1 2 3; do
    if DOCKER_CONFIG="$docker_config" docker push "$image" 2>&1 | tee "$push_log"; then
      break
    else
      status=$?
    fi

    if ! grep -Eiq 'EOF|TLS handshake timeout|i/o timeout|connection reset by peer|connection timed out|temporarily unavailable|temporary failure|context deadline exceeded|net/http: request canceled' "$push_log"; then
      printf 'Not retrying non-transient push failure for %s.\n' "$image" >&2
      exit "$status"
    fi
    if (( attempt == 3 )); then
      printf 'Push failed after %s attempts for %s.\n' "$attempt" "$image" >&2
      exit "$status"
    fi

    delay=$((attempt * 2))
    printf 'Transient registry/network error pushing %s; retrying in %ss (attempt %s/3).\n' \
      "$image" "$delay" "$((attempt + 1))" >&2
    sleep "$delay"
  done
done

printf 'Published both private GHCR images with tag %s.\n' "$tag"
