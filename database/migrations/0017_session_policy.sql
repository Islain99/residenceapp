-- =====================================================================
-- 0017_session_policy.sql — Durée des sessions réglable par la plateforme
--
-- Avant : chaque renouvellement repartait pour 12 h ; une session utilisée
-- (ou un onglet resté ouvert, qui interroge l'API chaque minute) ne se
-- terminait jamais.
--
--   * platform_settings : une seule ligne, réglée par l'administration de
--     la plateforme (Plateforme › Sécurité) :
--       session_idle_minutes   inactivité avant la fin de la session (3 h)
--       session_max_hours      durée maximale depuis la connexion (12 h)
--       shared_idle_minutes    inactivité sur un appareil partagé (15 min)
--   * refresh_tokens.session_started_at : heure de la connexion, reportée
--     d'un jeton au suivant ; refresh_tokens.last_activity_at : dernière
--     action de la personne (clic, clavier…), envoyée par l'interface à
--     chaque renouvellement. Les interrogations automatiques ne comptent pas.
--
-- Droits : app_user par défaut (0002, sans DELETE) ; app_readonly : aucun.
-- =====================================================================

BEGIN;

CREATE TABLE platform_settings (
  id                    boolean PRIMARY KEY DEFAULT true CHECK (id),   -- une seule ligne
  session_idle_minutes  integer NOT NULL DEFAULT 180 CHECK (session_idle_minutes BETWEEN 15 AND 1440),
  session_max_hours     integer NOT NULL DEFAULT 12 CHECK (session_max_hours BETWEEN 1 AND 168),
  shared_idle_minutes   integer NOT NULL DEFAULT 15 CHECK (shared_idle_minutes BETWEEN 5 AND 240),
  updated_by            uuid REFERENCES users(id),
  updated_at            timestamptz NOT NULL DEFAULT now()
);
INSERT INTO platform_settings DEFAULT VALUES;

ALTER TABLE refresh_tokens
  ADD COLUMN session_started_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN last_activity_at   timestamptz NOT NULL DEFAULT now();

-- Sessions en cours : on part de maintenant (personne n'est déconnecté par la migration)
UPDATE refresh_tokens SET session_started_at = now(), last_activity_at = now()
WHERE revoked_at IS NULL AND expires_at > now();

REVOKE ALL ON platform_settings FROM app_readonly;

COMMIT;
