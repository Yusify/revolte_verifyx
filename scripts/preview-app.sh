#!/usr/bin/env bash
set -euo pipefail

export DATABASE_URL='postgresql:///verifyx_preview?user=verifyx&host=%2Fvar%2Flib%2Fpostgresql%2Fverifyx-preview%2Fsocket'
export VERIFYX_BUILD_DIR=.next-preview

case "${1:-}" in
  prepare)
    if ! bash scripts/preview-db.sh ready; then exit 1; fi
    umask 077
    credentials=.revolte/verifyx-private
    mkdir -p "$credentials"
    if [[ ! -f "$credentials/password" ]]; then
      (set -o noclobber; openssl rand -hex 24 > "$credentials/password")
    fi
    export BOOTSTRAP_EMAIL='preview-admin@example.test'
    export BOOTSTRAP_PASSWORD="$(< "$credentials/password")"
    export DEMO_PASSWORD="$BOOTSTRAP_PASSWORD"
    export NODE_ENV=development
    npm run db:migrate
    npm run db:bootstrap
    npm run db:demo
    ;;
  build) exec npm run build ;;
  start)
    export APP_ORIGIN="https://4173-${REVOLTE_PREVIEW_DOMAIN:?Preview domain not set}"
    export VERIFYX_PREVIEW=1
    exec npm run start
    ;;
  *) exit 2 ;;
esac
