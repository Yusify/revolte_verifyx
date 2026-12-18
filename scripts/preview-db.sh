#!/usr/bin/env bash
set -euo pipefail

pg=/usr/lib/postgresql/14/bin
base=/var/lib/postgresql/verifyx-preview
socket=$base/socket

run_pg() { runuser -u postgres -- "$@"; }

case "${1:-}" in
  ready)
    "$pg/psql" -X -Atq -h "$socket" -U verifyx -d verifyx_preview -c 'SELECT 1' >/dev/null 2>&1
    ;;
  start)
    install -d -m 0700 -o postgres -g postgres "$base" "$socket"
    if [[ ! -f "$base/data/PG_VERSION" ]]; then
      run_pg "$pg/initdb" -D "$base/data" -U verifyx -A trust --no-instructions --locale=C.UTF-8 >/dev/null
    fi
    if ! run_pg "$pg/pg_ctl" -D "$base/data" status >/dev/null; then
      run_pg "$pg/pg_ctl" -D "$base/data" -l "$base/server.log" -o "-h '' -k $socket" -w -t 30 start
    fi
    if ! "$pg/psql" -X -Atq -h "$socket" -U verifyx -d postgres -c "SELECT 1 FROM pg_database WHERE datname='verifyx_preview'" | tr -d '\n' | cmp -s - <(printf '1'); then
      "$pg/createdb" -h "$socket" -U verifyx verifyx_preview
    fi
    ;;
  *) exit 2 ;;
esac
