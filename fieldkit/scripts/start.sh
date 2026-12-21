#!/bin/sh
# Local deployment only. Do not source .env or echo its values.
set -eu
cd -P "$(dirname "$0")/.."

usage() {
    printf '%s\n' '用法  sh scripts/start.sh [--build-ui]' \
      '首次启动自动生成本机离线配置。已有 .env 会沿用。' \
      '默认使用 ui/dist。缺少前端构建产物或指定 --build-ui 时，使用 npm 重建。'
}
case "$#:${1:-}" in
    0:) build_ui=no ;;
    1:--build-ui) build_ui=yes ;;
    1:--help|1:-h) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
esac

require_command() {
    command -v "$1" >/dev/null 2>&1 || { printf '缺少命令 %s\n' "$1" >&2; exit 1; }
}
require_command python3
require_command docker
docker compose version >/dev/null
docker info >/dev/null
if [ "$build_ui" = yes ] || [ ! -s ui/dist/index.html ]; then
    require_command npm
    (cd ui && npm ci && npm run build)
fi
if [ ! -f .env ]; then
    python3 scripts/setup.py
fi
docker compose config --quiet
docker compose up --build --detach --wait
binding=$(docker compose port web 80)
python3 - "$binding" <<'PY'
import http.client
import json
import sys
import time

host, sep, port = sys.argv[1].rpartition(":")
if host != "127.0.0.1" or not sep or not port.isdecimal():
    sys.exit("网页端口未按预期绑定到本机。请检查 compose.yaml 的 web 配置。")
port = int(port)
deadline = time.monotonic() + 20
while True:
    try:
        for path in ("/", "/api/health"):
            conn = http.client.HTTPConnection(host, port, timeout=3)
            try:
                conn.request("GET", path)
                result = conn.getresponse()
                body = result.read()
                if result.status != 200:
                    raise RuntimeError()
                if path == "/" and b'id="root"' not in body:
                    raise RuntimeError()
                if path == "/api/health" and json.loads(body) != {"ok": True}:
                    raise RuntimeError()
            finally:
                conn.close()
        break
    except (OSError, http.client.HTTPException, ValueError, RuntimeError):
        if time.monotonic() >= deadline:
            sys.exit(f"{path} 启动检查未通过。请执行 docker compose ps 并查阅 docs/operations.md。")
        time.sleep(1)
print(f"FieldKit 已通过本机页面和数据库连接检查。打开 http://{host}:{port}/")
print("请在本机 .env 文件中查看账号对应的密码。")
PY
