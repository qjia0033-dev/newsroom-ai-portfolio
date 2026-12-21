#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
export HTTPS_ONLY=0
check_compose() {
    docker compose -p qj-desk-check "$@"
}
running=$(check_compose ps --status running --quiet)
if [ -n "$running" ]; then
    echo "qj-desk-check 已有检查在运行，未做更改。" >&2
    exit 1
fi
cleanup_check() {
    check_compose stop store retrieval >&2
}
trap cleanup_check EXIT
check_compose up -d --build --wait store retrieval
check_compose build api
check_compose run --rm --no-deps -e MODE=fixture -e VALIDATION=yes -e MODEL_KEY= api python -m pytest -p no:cacheprovider -q tests
