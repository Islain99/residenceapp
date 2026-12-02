#!/usr/bin/env bash
# 30-seed.sh — charge les données fictives seulement si SEED=true :
# seed.sql, puis les compléments des migrations suivantes (seed/additions/,
# dans l'ordre ; chacun ne fait rien s'il est déjà chargé)
set -Eeuo pipefail
if [ "${SEED:-false}" = "true" ]; then
  SEED_FILE="${SEED_FILE:-/seed/seed.sql}"
  { echo "SET ROLE app_migrator;"; cat "$SEED_FILE"; } | \
    psql -v ON_ERROR_STOP=1 --username "${POSTGRES_USER:-postgres}" --dbname "${POSTGRES_DB:-residence}"
  for f in "$(dirname "$SEED_FILE")"/additions/*.sql; do
    [ -e "$f" ] || continue
    { echo "SET ROLE app_migrator;"; cat "$f"; } | \
      psql -v ON_ERROR_STOP=1 --username "${POSTGRES_USER:-postgres}" --dbname "${POSTGRES_DB:-residence}"
  done
else
  echo "[seed] ignoré (SEED != true)"
fi
