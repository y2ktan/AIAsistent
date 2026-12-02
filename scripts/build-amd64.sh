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
root_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)

docker buildx build \
  --platform linux/amd64 \
  --load \
  --tag "ghcr.io/y2ktan/aiasistent-server:${tag}" \
  --file "$root_dir/server/Dockerfile" \
  "$root_dir"

docker buildx build \
  --platform linux/amd64 \
  --load \
  --tag "ghcr.io/y2ktan/aiasistent-web:${tag}" \
  --file "$root_dir/web/Dockerfile" \
  "$root_dir/web"

printf 'Built linux/amd64 images for %s:\n' "$tag"
printf '  ghcr.io/y2ktan/aiasistent-server:%s\n' "$tag"
printf '  ghcr.io/y2ktan/aiasistent-web:%s\n' "$tag"
