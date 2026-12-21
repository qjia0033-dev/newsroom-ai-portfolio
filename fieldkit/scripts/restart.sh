#!/bin/sh
# One dedicated Postgres volume. Never bring down the running application.
set -eu
cd "$(dirname "$0")/.."
export MODE=fixture MODEL_KEY='' HTTPS_ONLY=0
compose_restart() {
    docker compose --env-file .env -f compose.yaml -p qj-desk-restart "$@"
}
existing=$(compose_restart ps --status running --quiet)
if [ -n "$existing" ]; then
    echo "qj-desk-restart 已有服务运行，未做更改。" >&2
    exit 1
fi
# Local images only. Refuse to reuse a stale API image or to pull a remote one.
docker image inspect qj-desk-api:local qj-desk-search:local postgres:16-alpine >/dev/null
LOCAL_API_HASH=$(python3 -c 'import hashlib,pathlib; print(hashlib.sha256(b"".join(pathlib.Path("api", n).read_bytes() for n in ["main.py","core.py","provider.py"])).hexdigest())')
export LOCAL_API_HASH
cleanup_restart() {
    compose_restart stop store retrieval >&2
}
trap cleanup_restart EXIT
compose_restart up --no-build --pull never -d --wait store retrieval
# The first process exits before the second is created. No shared Python objects.
RESTART_PROOF=$(compose_restart run --rm -T --no-deps --pull never \
    -e MODE=fixture -e VALIDATION=yes -e MODEL_KEY= -e LOCAL_API_HASH \
    api python - pause <scripts/restart.py)
export RESTART_PROOF
# A second retrieval over HTTP cannot possibly work while this service is stopped.
compose_restart stop retrieval
active_search=$(compose_restart ps --status running -q retrieval)
test -z "$active_search"
report=$(compose_restart run --rm -T --no-deps --pull never \
    -e MODE=fixture -e VALIDATION=yes -e MODEL_KEY= -e LOCAL_API_HASH -e RESTART_PROOF \
    api python - resume <scripts/restart.py)
printf '%s\n' "$report" >docs/restart.md
printf '%s\n' "$report"
