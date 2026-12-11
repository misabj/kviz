#!/usr/bin/env bash
# Packs the app for the cPanel host into deploy/:
#   app.tar.gz   code + built frontend (run `npm run build` first)
#   db.sqlite    consistent snapshot of the live database (safe while the server runs)
#   media.tar    extracted media (only with --media; large)
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p deploy

tar -czf deploy/app.tar.gz package.json package-lock.json passenger.cjs tsconfig.json server shared dist
echo "app.tar.gz  $(du -h deploy/app.tar.gz | cut -f1)"

rm -f deploy/db.sqlite
node -e '
const { DatabaseSync } = require("node:sqlite");
const db = new DatabaseSync(process.argv[1], { readOnly: true });
db.exec("VACUUM INTO " + JSON.stringify(process.argv[2]).replace(/"/g, "\x27"));
' "${DATA_DIR:-data}/kviz.sqlite" "deploy/db.sqlite" 2>/dev/null
echo "db.sqlite   $(du -h deploy/db.sqlite | cut -f1)"

if [[ "${1:-}" == "--media" ]]; then
  tar -cf deploy/media.tar -C "${DATA_DIR:-data}" media
  echo "media.tar   $(du -h deploy/media.tar | cut -f1)"
fi
