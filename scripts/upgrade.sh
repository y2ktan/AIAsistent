#!/usr/bin/env bash
set -Eeuo pipefail

if [[ ${1:-} != "--remote" ]]; then
  root_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
  script_path=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)/$(basename -- "${BASH_SOURCE[0]}")

  for command_name in ssh scp; do
    if ! command -v "$command_name" >/dev/null 2>&1; then
      printf 'Required command is missing: %s\n' "$command_name" >&2
      exit 1
    fi
  done

  if [[ ! -f "$root_dir/docker-compose.yml" ]]; then
    echo "Run this script from a repository checkout containing docker-compose.yml." >&2
    exit 1
  fi

  target=${VPS_SSH_TARGET:-}
  if [[ -z $target ]]; then
    if ! read -r -p "VPS SSH target (for example deploy@203.0.113.10): " target; then
      echo "Could not read the VPS SSH target." >&2
      exit 2
    fi
  fi
  if [[ -z $target ]]; then
    echo "VPS SSH target is required." >&2
    exit 2
  fi

  ssh "$target" 'mkdir -p "$HOME/aegis-deploy" && chmod 700 "$HOME/aegis-deploy"'
  scp "$root_dir/docker-compose.yml" "$target:~/aegis-deploy/canary-compose.yml"
  scp "$script_path" "$target:~/aegis-deploy/upgrade.sh"
  ssh -t "$target" 'chmod 700 "$HOME/aegis-deploy/upgrade.sh" && bash "$HOME/aegis-deploy/upgrade.sh" --remote'
  exit $?
fi

if [[ $# -ne 1 ]]; then
  echo "Remote mode does not accept additional arguments." >&2
  exit 2
fi

DEPLOY_DIR="$HOME/aegis-deploy"
PROD_COMPOSE_FILE="$DEPLOY_DIR/docker-compose.yml"
CANARY_COMPOSE_FILE="$DEPLOY_DIR/canary-compose.yml"
PROD_ENV="$DEPLOY_DIR/.env"
BACKUP_DIR="$DEPLOY_DIR/backups"

if [[ ! -f $PROD_COMPOSE_FILE || ! -f $CANARY_COMPOSE_FILE || ! -f $PROD_ENV ]]; then
  echo "Expected production docker-compose.yml, canary-compose.yml, and .env in $DEPLOY_DIR; production was not changed." >&2
  exit 1
fi

DOCKER_USE_SUDO=0
if docker info >/dev/null 2>&1; then
  :
elif command -v sudo >/dev/null 2>&1 && sudo docker info >/dev/null 2>&1; then
  DOCKER_USE_SUDO=1
else
  echo "Docker is unavailable to this SSH user; grant Docker access or sudo permission." >&2
  exit 1
fi

docker_run() {
  if [[ -n ${DOCKER_CONFIG_DIR:-} ]]; then
    if (( DOCKER_USE_SUDO )); then
      sudo env DOCKER_CONFIG="$DOCKER_CONFIG_DIR" docker "$@"
    else
      DOCKER_CONFIG="$DOCKER_CONFIG_DIR" docker "$@"
    fi
  elif (( DOCKER_USE_SUDO )); then
    sudo docker "$@"
  else
    docker "$@"
  fi
}

read_env_value() {
  local key=$1
  local fallback=$2
  local value
  value=$(awk -F= -v key="$key" '$1 == key {sub(/^[^=]*=/, ""); print; count++} END {if (count > 1) exit 2}' "$PROD_ENV") || {
    echo "The production .env has duplicate $key entries." >&2
    return 1
  }
  printf '%s' "${value:-$fallback}"
}

prompt_port() {
  local label=$1
  local default=$2
  local value
  if ! read -r -p "$label [$default]: " value; then
    echo "Could not read the canary port." >&2
    return 1
  fi
  value=${value:-$default}
  if [[ ! $value =~ ^[0-9]+$ ]]; then
    echo "Choose a port between 1024 and 65535." >&2
    return 1
  fi
  value=$((10#$value))
  if (( value < 1024 || value > 65535 )); then
    echo "Choose a port between 1024 and 65535." >&2
    return 1
  fi
  printf '%s' "$value"
}

normalize_production_port() {
  local value=$1
  if [[ ! $value =~ ^[0-9]+$ ]]; then
    echo "Production HTTP and ICE port values in .env must be numeric." >&2
    return 1
  fi
  value=$((10#$value))
  if (( value < 1 || value > 65535 )); then
    echo "Production HTTP and ICE ports must be between 1 and 65535." >&2
    return 1
  fi
  printf '%s' "$value"
}

set_env_value() {
  local file=$1
  local key=$2
  local value=$3
  local temp_file
  temp_file=$(mktemp "$CANARY_DIR/.env.XXXXXX")
  if ! awk -v key="$key" -v value="$value" '
    BEGIN { count = 0 }
    index($0, key "=") == 1 { print key "=" value; count++; next }
    { print }
    END {
      if (count > 1) exit 2
      if (count == 0) print key "=" value
    }
  ' "$file" > "$temp_file"; then
    rm -- "$temp_file"
    echo "Could not safely update $key in the canary environment." >&2
    return 1
  fi
  chmod 600 "$temp_file"
  mv -- "$temp_file" "$file"
}

if ! read -r -p "Canary image version tag (for example v1.2.3): " IMAGE_TAG; then
  echo "Could not read the canary image version." >&2
  exit 2
fi
if [[ ! $IMAGE_TAG =~ ^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]]; then
  echo "Use a version tag like v1.2.3 or v1.2.3-rc.1." >&2
  exit 2
fi

PROD_SERVER_PORT=$(read_env_value SERVER_HOST_PORT 8080)
PROD_WEB_PORT=$(read_env_value WEB_HOST_PORT 3000)
PROD_ICE_PORT=$(read_env_value ICE_UDP_MUX_PORT 8443)
PROD_SERVER_PORT=$(normalize_production_port "$PROD_SERVER_PORT")
PROD_WEB_PORT=$(normalize_production_port "$PROD_WEB_PORT")
PROD_ICE_PORT=$(normalize_production_port "$PROD_ICE_PORT")

SERVER_HOST_PORT=$(prompt_port "Canary API loopback port" 18080)
WEB_HOST_PORT=$(prompt_port "Canary web loopback port" 13000)
ICE_UDP_MUX_PORT=$(prompt_port "Canary ICE TCP/UDP port" 18443)
if [[ $SERVER_HOST_PORT == "$PROD_SERVER_PORT" || $SERVER_HOST_PORT == "$PROD_WEB_PORT" || $SERVER_HOST_PORT == "$PROD_ICE_PORT" ||
      $WEB_HOST_PORT == "$PROD_SERVER_PORT" || $WEB_HOST_PORT == "$PROD_WEB_PORT" || $WEB_HOST_PORT == "$PROD_ICE_PORT" ||
      $ICE_UDP_MUX_PORT == "$PROD_SERVER_PORT" || $ICE_UDP_MUX_PORT == "$PROD_WEB_PORT" || $ICE_UDP_MUX_PORT == "$PROD_ICE_PORT" ]]; then
  echo "Each canary port must differ from all production HTTP and ICE ports." >&2
  exit 2
fi
if [[ $SERVER_HOST_PORT == "$WEB_HOST_PORT" || $SERVER_HOST_PORT == "$ICE_UDP_MUX_PORT" || $WEB_HOST_PORT == "$ICE_UDP_MUX_PORT" ]]; then
  echo "Choose a different port for each canary service." >&2
  exit 2
fi

if ! read -r -p "Optional canary subdomain (leave blank to test by port/SSH tunnel): " CANARY_DOMAIN; then
  echo "Could not read the optional canary subdomain." >&2
  exit 2
fi
if [[ -n $CANARY_DOMAIN && ! $CANARY_DOMAIN =~ ^([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$ ]]; then
  echo "Enter a hostname such as canary.example.com, without a scheme or path." >&2
  exit 2
fi

if ! read -r -p "Create a protected PostgreSQL backup and proceed with the canary? [y/N] " answer; then
  echo "Could not read backup confirmation; production was not changed." >&2
  exit 2
fi
if [[ $answer != "y" && $answer != "Y" ]]; then
  echo "Canary cancelled; production was not changed."
  exit 0
fi

timestamp=$(date -u +%Y%m%dt%H%M%Sz)
CANARY_ID="aegis-canary-${timestamp}-$$"
CANARY_PROJECT=$CANARY_ID
CANARY_DIR="$DEPLOY_DIR/$CANARY_ID"
BACKUP_FILE=""
BACKUP_COMPLETE=0

on_error() {
  local status=$?
  trap - ERR
  printf 'Canary upgrade failed (exit %s); production was not changed.\n' "$status" >&2
  if [[ -n $BACKUP_FILE ]]; then
    if (( BACKUP_COMPLETE )); then
      printf 'Protected database backup retained at: %s\n' "$BACKUP_FILE" >&2
    else
      printf 'Backup attempt file (may be incomplete) retained at: %s\n' "$BACKUP_FILE" >&2
    fi
  fi
  if [[ -d ${CANARY_DIR:-} ]]; then
    printf 'Canary files and any created canary volume were retained at: %s\n' "$CANARY_DIR" >&2
    printf 'Canary Compose project: %s\n' "$CANARY_PROJECT" >&2
  fi
  exit "$status"
}
trap on_error ERR

umask 077
install -d -m 700 "$BACKUP_DIR"
BACKUP_FILE=$(mktemp "$BACKUP_DIR/production-${timestamp}.XXXXXX")
chmod 600 "$BACKUP_FILE"

echo "Creating protected production database backup..."
docker_run compose --env-file "$PROD_ENV" -f "$PROD_COMPOSE_FILE" \
  exec -T postgres sh -c 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' > "$BACKUP_FILE"
test -s "$BACKUP_FILE"
docker_run compose --env-file "$PROD_ENV" -f "$PROD_COMPOSE_FILE" \
  exec -T postgres pg_restore --list < "$BACKUP_FILE" >/dev/null
BACKUP_COMPLETE=1
printf 'Backup saved: %s\n' "$BACKUP_FILE"

install -d -m 700 "$CANARY_DIR"
cp -- "$PROD_ENV" "$CANARY_DIR/.env"
chmod 600 "$CANARY_DIR/.env"
CANARY_DB="aegis_canary_${timestamp//[^0-9]/}"
CANARY_ORIGIN="http://localhost:${WEB_HOST_PORT}"
if [[ -n $CANARY_DOMAIN ]]; then
  CANARY_ORIGIN="https://${CANARY_DOMAIN}"
fi

set_env_value "$CANARY_DIR/.env" IMAGE_TAG "$IMAGE_TAG"
set_env_value "$CANARY_DIR/.env" POSTGRES_DB "$CANARY_DB"
set_env_value "$CANARY_DIR/.env" SERVER_HOST_PORT "$SERVER_HOST_PORT"
set_env_value "$CANARY_DIR/.env" WEB_HOST_PORT "$WEB_HOST_PORT"
set_env_value "$CANARY_DIR/.env" ICE_UDP_MUX_PORT "$ICE_UDP_MUX_PORT"
set_env_value "$CANARY_DIR/.env" ICE_BIND_IP 0.0.0.0
set_env_value "$CANARY_DIR/.env" WEB_ORIGIN "$CANARY_ORIGIN"
if [[ -n $CANARY_DOMAIN ]]; then
  set_env_value "$CANARY_DIR/.env" COOKIE_SECURE true
  set_env_value "$CANARY_DIR/.env" HOSTED_MCP_PROXY_BASE_URL "https://${CANARY_DOMAIN}"
else
  set_env_value "$CANARY_DIR/.env" COOKIE_SECURE false
  set_env_value "$CANARY_DIR/.env" HOSTED_MCP_PROXY_BASE_URL ""
fi

DOCKER_CONFIG_DIR=$(mktemp -d)
chmod 700 "$DOCKER_CONFIG_DIR"
cleanup_docker_config() {
  if [[ -f "$DOCKER_CONFIG_DIR/config.json" ]]; then
    rm -- "$DOCKER_CONFIG_DIR/config.json"
  fi
  rmdir -- "$DOCKER_CONFIG_DIR"
}
trap cleanup_docker_config EXIT

if ! read -r -p "GitHub username with read access to both private packages: " ghcr_username; then
  echo "Could not read the GitHub username." >&2
  false
fi
if ! read -r -s -p "GitHub token with read:packages access: " ghcr_token; then
  printf '\n' >&2
  echo "Could not read the GitHub token." >&2
  false
fi
printf '\n'
if [[ -z $ghcr_username || -z $ghcr_token ]]; then
  echo "GitHub username and read-only package token are required." >&2
  false
fi
printf '%s' "$ghcr_token" |
  docker_run login ghcr.io --username "$ghcr_username" --password-stdin
unset ghcr_token

echo "Pulling canary images..."
docker_run compose --env-file "$CANARY_DIR/.env" -p "$CANARY_PROJECT" -f "$CANARY_COMPOSE_FILE" pull server web
docker_run logout ghcr.io
cleanup_docker_config
trap - EXIT

echo "Starting isolated canary database..."
docker_run compose --env-file "$CANARY_DIR/.env" -p "$CANARY_PROJECT" -f "$CANARY_COMPOSE_FILE" up -d --wait --wait-timeout 120 postgres
echo "Restoring the protected production snapshot into the isolated canary database..."
docker_run compose --env-file "$CANARY_DIR/.env" -p "$CANARY_PROJECT" -f "$CANARY_COMPOSE_FILE" \
  exec -T postgres sh -c 'pg_restore --no-owner --no-acl -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < "$BACKUP_FILE"
echo "Starting canary application containers and waiting for health checks..."
docker_run compose --env-file "$CANARY_DIR/.env" -p "$CANARY_PROJECT" -f "$CANARY_COMPOSE_FILE" \
  up -d --wait --wait-timeout 180 server web

echo "Canary is healthy; production remains running and unchanged."
printf 'Version: %s\n' "$IMAGE_TAG"
printf 'Web: http://127.0.0.1:%s\n' "$WEB_HOST_PORT"
printf 'API: http://127.0.0.1:%s\n' "$SERVER_HOST_PORT"
printf 'ICE: %s/tcp and %s/udp\n' "$ICE_UDP_MUX_PORT" "$ICE_UDP_MUX_PORT"
printf 'Backup: %s\n' "$BACKUP_FILE"
printf 'Canary deployment files: %s\n' "$CANARY_DIR"
printf 'Canary Compose project: %s\n' "$CANARY_PROJECT"
if [[ -n $CANARY_DOMAIN ]]; then
  printf 'Configure DNS and your TLS proxy manually for %s.\n' "$CANARY_DOMAIN"
  printf 'Proxy web traffic to 127.0.0.1:%s and API traffic to 127.0.0.1:%s.\n' "$WEB_HOST_PORT" "$SERVER_HOST_PORT"
fi
echo "Canary cleanup is intentionally not automatic; do not remove its database volume until it is no longer needed."
