#!/usr/bin/env bash
# 90-pgbackrest-check.sh — vérifie que l'archivage des WAL fonctionne.
# L'image officielle postgres coupe l'archivage pendant l'initialisation
# (docker-library/postgres#1439) : la vérification se fait alors après le
# démarrage définitif, avec la commande affichée ci-dessous.
# La première sauvegarde complète se lance ensuite avec : scripts/backup.sh full
set -Eeuo pipefail
if [ "$(psql -tA --username "${POSTGRES_USER:-postgres}" --dbname postgres -c 'SHOW archive_mode')" = "off" ]; then
  echo "[init] archivage coupé pendant l'initialisation ; à vérifier après le démarrage :"
  echo "[init]   docker compose exec -u postgres pg-primary pgbackrest --stanza=residence check"
  exit 0
fi
pgbackrest --stanza=residence check
echo "[init] archivage des WAL vérifié"
