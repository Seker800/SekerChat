#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ -z "${SEKERCHAT_DOCKER_BIN:-}" ]; then
  if [ -x /usr/local/bin/docker ]; then
    SEKERCHAT_DOCKER_BIN=/usr/local/bin/docker
  elif command -v docker >/dev/null 2>&1; then
    SEKERCHAT_DOCKER_BIN="$(command -v docker)"
  else
    printf 'ERROR: docker not found; set SEKERCHAT_DOCKER_BIN.\n' >&2
    exit 1
  fi
fi
DOCKER_BIN="$SEKERCHAT_DOCKER_BIN"
COMPOSE_BIN="${SEKERCHAT_COMPOSE_BIN:-}"
COMPOSE_FILE="${SEKERCHAT_COMPOSE_FILE:-$SCRIPT_DIR/docker-compose.yml}"
ENV_FILE="${SEKERCHAT_ENV_FILE:-$SCRIPT_DIR/.env}"

# 生产是双主机：应用在 2080（~/sekerchat），数据面在群晖。
# 如果在数据主机上跑应用发布，会起一套指向本地数据库的旧拓扑，而公网仍指向 2080。
data_container_status="$("$DOCKER_BIN" inspect --type container --format '{{.State.Status}}' sekerchat-postgres 2>/dev/null || true)"
if [ -n "$data_container_status" ] && [ "${SEKERCHAT_ALLOW_APP_ON_DATA_HOST:-0}" != '1' ]; then
  cat >&2 <<'EOF'
ERROR: 本机运行着数据面容器 sekerchat-postgres，这里是数据主机。
应用发布必须在 2080 应用主机执行（ssh 2080nas，目录 ~/sekerchat）。
只有灾备回切才允许 SEKERCHAT_ALLOW_APP_ON_DATA_HOST=1 显式覆盖。
EOF
  exit 1
fi

if [ -n "$COMPOSE_BIN" ]; then
  services="$("$COMPOSE_BIN" --env-file "$ENV_FILE" -f "$COMPOSE_FILE" --profile migration config --services)"
else
  services="$($DOCKER_BIN compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" --profile migration config --services)"
fi
for forbidden in postgres minio minio-init; do
  if grep -Fxq "$forbidden" <<<"$services"; then
    printf 'ERROR: production app compose unexpectedly contains %s\n' "$forbidden" >&2
    exit 1
  fi
done

for required in frontend backend migrate; do
  if ! grep -Fxq "$required" <<<"$services"; then
    printf 'ERROR: production app compose is missing %s\n' "$required" >&2
    exit 1
  fi
done

printf 'App-only compose verified: %s\n' "$(tr '\n' ' ' <<<"$services")"
