#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
export HTTPS_ONLY=0
mkdir -p artifacts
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
for format in json_object json_schema
do
  result=$(check_compose run --rm -T --no-deps -e VALIDATION=yes -e OUTPUT_FORMAT="$format" -e MODE=live -e MODEL_KEY= -e MODEL=qwen2.5:1.5b -e MODEL_URL=http://host.docker.internal:11434/v1 api python - <scripts/compare.py)
  case "$format" in
    json_object) first=$result ;;
    json_schema) second=$result ;;
  esac
done
printf '%s\n' "$first" >artifacts/json_object.json
printf '%s\n' "$second" >artifacts/json_schema.json
python3 scripts/report.py
