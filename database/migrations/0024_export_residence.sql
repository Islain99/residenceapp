-- =====================================================================
-- 0024_export_residence.sql — Export complet d'une résidence
--
--   * residence_exports : chaque export demandé par une responsable (toutes
--     les données de la résidence, dans un fichier ZIP chiffré). Le fichier
--     est dans le stockage objet sous storage_key, jamais dans la base ; son
--     mot de passe n'est enregistré nulle part.
--   * États : running (en préparation), ready (à télécharger), failed,
--     expired (fichier supprimé après son délai), deleted (supprimé par la
--     responsable). La ligne reste : qui a exporté, quand, quelle portée.
--   * heartbeat_at : signe de vie de la préparation. Trop ancien, l'export
--     est déclaré échoué (serveur redémarré).
--   * file_deleted_at : fichier retiré du stockage.
--   * Un seul export en préparation à la fois par résidence.
--
-- 0020 et 0021 sont réservées au pointage (branches en cours).
-- Droits : app_user par défaut (0002, sans DELETE) ; app_readonly : aucun.
-- La version est enregistrée dans schema_migrations par 20-migrate.sh.
-- =====================================================================

BEGIN;

CREATE TABLE residence_exports (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  residence_id           uuid NOT NULL REFERENCES residences(id),
  requested_by           uuid NOT NULL,
  requested_at           timestamptz NOT NULL DEFAULT now(),
  include_messaging      boolean NOT NULL DEFAULT false,
  include_training_files boolean NOT NULL DEFAULT true,
  status                 text NOT NULL DEFAULT 'running'
                         CHECK (status IN ('running', 'ready', 'failed', 'expired', 'deleted')),
  error                  text CHECK (error IN ('internal', 'interrupted', 'too_large')),
  heartbeat_at           timestamptz NOT NULL DEFAULT now(),
  storage_key            text NOT NULL UNIQUE,
  file_name              text NOT NULL,
  size_bytes             bigint,
  sha256                 text CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  resident_count         int,
  file_count             int,
  missing_file_count     int,   -- fichiers de formation introuvables dans le stockage
  ready_at               timestamptz,
  expires_at             timestamptz,
  file_deleted_at        timestamptz,
  CONSTRAINT residence_exports_user_fk
    FOREIGN KEY (residence_id, requested_by) REFERENCES users (residence_id, id),
  CONSTRAINT residence_exports_failed CHECK ((status = 'failed') = (error IS NOT NULL)),
  CONSTRAINT residence_exports_ready CHECK (status NOT IN ('ready', 'expired', 'deleted')
    OR (size_bytes IS NOT NULL AND sha256 IS NOT NULL AND ready_at IS NOT NULL AND expires_at IS NOT NULL))
);
CREATE UNIQUE INDEX residence_exports_running ON residence_exports (residence_id) WHERE status = 'running';
CREATE INDEX residence_exports_recent ON residence_exports (residence_id, requested_at DESC);
CREATE INDEX residence_exports_files ON residence_exports (id) WHERE file_deleted_at IS NULL;

COMMIT;
