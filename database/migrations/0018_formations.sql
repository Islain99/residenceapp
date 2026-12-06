-- =====================================================================
-- 0018_formations.sql — Formations du personnel
--
--   * trainings : formations. residence_id NULL = catalogue de la
--     plateforme (publié pour toutes les résidences, géré par
--     l'administration de la plateforme) ; sinon formation propre à une
--     résidence. États : draft (brouillon, invisible des employés),
--     published, archived (retirée : plus assignable, l'historique reste).
--     validity_months : certification à renouveler (RCR, PDSB…) ; NULL =
--     valable sans limite. passing_score : note de passage du quiz (%) ;
--     sans question, pas de quiz.
--   * training_files : contenu (documents, audios, vidéos) dans l'ordre.
--     Le fichier lui-même est dans le stockage objet (S3) sous storage_key,
--     jamais dans la base. Envoyé directement par le navigateur (adresse
--     signée), puis vérifié par l'API (taille, type réel) : pending → ready.
--     Retirer = removed_at (le fichier reste dans le stockage).
--   * training_questions : quiz à choix unique. La bonne réponse n'est
--     jamais envoyée aux employés (correction par l'API).
--   * training_assignments : une formation assignée à une personne OU à
--     un rôle de la résidence (y compris les personnes ajoutées plus tard).
--     Échéance : due_days après l'assignation (ou l'arrivée de la personne
--     si elle est postérieure). Retirer = removed_at.
--   * training_progress : fichiers consultés par une personne.
--   * training_attempts : essais du quiz (réponses, note, réussite).
--   * training_completions : formations réussies, dans l'application
--     (source app) ou ailleurs et inscrites par la responsable (external :
--     cours de RCR donné par un organisme, par ex.). expires_at calculé à
--     l'inscription d'après validity_months. Annuler = revoked_at.
--   * training_reminders : avis déjà envoyés (pas deux fois le même).
--   * notification_preferences.trainings : avis push des formations.
--
-- Isolation par clés étrangères composées (residence_id, id) pour tout ce
-- qui appartient à une résidence. Une formation de la plateforme se relie
-- par son id seul (residence_id NULL). Droits : app_user par défaut (0002,
-- sans DELETE) ; app_readonly : aucun accès (résultats individuels).
-- =====================================================================

BEGIN;

CREATE TABLE trainings (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  residence_id      uuid REFERENCES residences(id),             -- NULL : catalogue de la plateforme
  title             text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  description       text NOT NULL DEFAULT '' CHECK (length(description) <= 5000),
  category          text NOT NULL DEFAULT 'other'
                    CHECK (category IN ('safety','care','health','regulation','hygiene','onboarding','other')),
  status            text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  validity_months   int CHECK (validity_months BETWEEN 1 AND 120),
  passing_score     int NOT NULL DEFAULT 80 CHECK (passing_score BETWEEN 1 AND 100),
  estimated_minutes int CHECK (estimated_minutes BETWEEN 1 AND 1440),
  created_by        uuid NOT NULL REFERENCES users(id),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_by        uuid NOT NULL REFERENCES users(id),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  published_at      timestamptz,
  archived_at       timestamptz
);
CREATE INDEX trainings_residence ON trainings (residence_id, status);

CREATE TABLE training_files (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  training_id  uuid NOT NULL REFERENCES trainings(id),
  position     int  NOT NULL DEFAULT 0,
  title        text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  kind         text NOT NULL CHECK (kind IN ('document','audio','video')),
  storage_key  text NOT NULL UNIQUE,
  file_name    text NOT NULL,
  mime_type    text NOT NULL,
  size_bytes   bigint NOT NULL CHECK (size_bytes > 0),
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','ready')),
  uploaded_by  uuid NOT NULL REFERENCES users(id),
  uploaded_at  timestamptz NOT NULL DEFAULT now(),
  ready_at     timestamptz,
  removed_at   timestamptz,
  removed_by   uuid REFERENCES users(id)
);
CREATE INDEX training_files_training ON training_files (training_id, position);

CREATE TABLE training_questions (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  training_id    uuid NOT NULL REFERENCES trainings(id),
  position       int  NOT NULL DEFAULT 0,
  prompt         text NOT NULL CHECK (length(btrim(prompt)) BETWEEN 1 AND 1000),
  options        jsonb NOT NULL CHECK (jsonb_typeof(options) = 'array' AND jsonb_array_length(options) BETWEEN 2 AND 6),
  correct_option int  NOT NULL CHECK (correct_option >= 0),
  explanation    text NOT NULL DEFAULT '' CHECK (length(explanation) <= 1000),
  removed_at     timestamptz
);
CREATE INDEX training_questions_training ON training_questions (training_id, position);

CREATE TABLE training_assignments (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  residence_id uuid NOT NULL REFERENCES residences(id),
  training_id  uuid NOT NULL REFERENCES trainings(id),
  user_id      uuid,
  role         text CHECK (role IN ('prepose','infirmiere','responsable')),
  due_days     int CHECK (due_days BETWEEN 0 AND 730),               -- NULL : sans échéance
  created_by   uuid NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  removed_at   timestamptz,
  removed_by   uuid,
  CONSTRAINT training_assignments_target CHECK ((user_id IS NULL) <> (role IS NULL)),
  CONSTRAINT training_assignments_user_fk    FOREIGN KEY (residence_id, user_id)    REFERENCES users (residence_id, id),
  CONSTRAINT training_assignments_creator_fk FOREIGN KEY (residence_id, created_by) REFERENCES users (residence_id, id),
  CONSTRAINT training_assignments_remover_fk FOREIGN KEY (residence_id, removed_by) REFERENCES users (residence_id, id)
);
-- Une seule assignation active par cible
CREATE UNIQUE INDEX training_assignments_user ON training_assignments (residence_id, training_id, user_id)
  WHERE removed_at IS NULL AND user_id IS NOT NULL;
CREATE UNIQUE INDEX training_assignments_role ON training_assignments (residence_id, training_id, role)
  WHERE removed_at IS NULL AND role IS NOT NULL;

CREATE TABLE training_progress (
  residence_id uuid NOT NULL REFERENCES residences(id),
  user_id      uuid NOT NULL,
  file_id      uuid NOT NULL REFERENCES training_files(id),
  viewed_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, file_id, viewed_at),
  CONSTRAINT training_progress_user_fk FOREIGN KEY (residence_id, user_id) REFERENCES users (residence_id, id)
);
CREATE INDEX training_progress_user ON training_progress (residence_id, user_id, viewed_at DESC);

CREATE TABLE training_attempts (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  residence_id uuid NOT NULL REFERENCES residences(id),
  user_id      uuid NOT NULL,
  training_id  uuid NOT NULL REFERENCES trainings(id),
  answers      jsonb NOT NULL,
  score        int  NOT NULL CHECK (score BETWEEN 0 AND 100),
  passed       boolean NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT training_attempts_user_fk FOREIGN KEY (residence_id, user_id) REFERENCES users (residence_id, id)
);
CREATE INDEX training_attempts_user ON training_attempts (residence_id, user_id, training_id, submitted_at DESC);

CREATE TABLE training_completions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  residence_id  uuid NOT NULL REFERENCES residences(id),
  user_id       uuid NOT NULL,
  training_id   uuid NOT NULL REFERENCES trainings(id),
  source        text NOT NULL CHECK (source IN ('app','external')),
  completed_at  timestamptz NOT NULL,
  expires_at    timestamptz,
  score         int CHECK (score BETWEEN 0 AND 100),
  attempt_id    uuid REFERENCES training_attempts(id),
  note          text NOT NULL DEFAULT '' CHECK (length(note) <= 500),
  certificate_code text NOT NULL UNIQUE,                    -- vérification d'une attestation
  recorded_by   uuid NOT NULL,
  recorded_at   timestamptz NOT NULL DEFAULT now(),
  revoked_at    timestamptz,
  revoked_by    uuid,
  revoke_reason text,
  CONSTRAINT training_completions_user_fk     FOREIGN KEY (residence_id, user_id)     REFERENCES users (residence_id, id),
  CONSTRAINT training_completions_recorder_fk FOREIGN KEY (residence_id, recorded_by) REFERENCES users (residence_id, id),
  CONSTRAINT training_completions_revoker_fk  FOREIGN KEY (residence_id, revoked_by)  REFERENCES users (residence_id, id),
  CONSTRAINT training_completions_expiry CHECK (expires_at IS NULL OR expires_at > completed_at)
);
CREATE INDEX training_completions_user ON training_completions (residence_id, user_id, training_id, completed_at DESC);

CREATE TABLE training_reminders (
  residence_id uuid NOT NULL REFERENCES residences(id),
  user_id      uuid NOT NULL,
  training_id  uuid NOT NULL REFERENCES trainings(id),
  kind         text NOT NULL CHECK (kind IN ('assigned','due_soon','overdue','expiring')),
  cycle        text NOT NULL,                     -- échéance concernée : un avis par échéance
  sent_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, training_id, kind, cycle),
  CONSTRAINT training_reminders_user_fk FOREIGN KEY (residence_id, user_id) REFERENCES users (residence_id, id)
);

ALTER TABLE notification_preferences ADD COLUMN trainings boolean NOT NULL DEFAULT true;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_readonly') THEN
    REVOKE ALL ON trainings, training_files, training_questions, training_assignments, training_progress,
      training_attempts, training_completions, training_reminders
      FROM app_readonly;
  END IF;
END $$;

COMMIT;
