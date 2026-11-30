-- =====================================================================
-- 0015_dossier_sante.sql — Dossier de santé des résidents et registre
-- des incidents et accidents
--
--   * health_profiles : profil de santé d'un résident (une ligne par
--     résident). Allergies, diagnostics, médecin, pharmacie, niveau de
--     soins, risques. Chaque modification garde l'état précédent
--     (health_profile_versions).
--   * medications : médicaments d'un résident (posologie, heures, au
--     besoin). Corriger une erreur de saisie garde l'état précédent
--     (medication_versions) ; un changement de traitement = cesser le
--     médicament (motif) et en saisir un nouveau. Rien n'est supprimé.
--   * medication_administrations : feuille d'administration des
--     médicaments (FADM). Une dose prévue n'est inscrite qu'une fois ;
--     une erreur de saisie s'annule avec un motif, elle reste visible.
--   * resident_documents + resident_document_files : documents joints
--     (ordonnances, résultats, lettres). Le contenu est dans une table à
--     part (les listes ne le lisent jamais). Un document retiré est
--     archivé, jamais effacé.
--   * incidents + incident_versions : registre des incidents et accidents.
--     Déclaration, analyse et fermeture par l'infirmière ou la responsable.
--     Numéro suivi par résidence et par année. Une déclaration faite par
--     erreur s'annule avec un motif.
--   * notification_preferences.incidents : avis push des déclarations.
--
-- Isolation : clés étrangères composées (residence_id, id), comme 0001.
-- Droits : app_user par défaut (0002 : SELECT, INSERT, UPDATE, jamais
-- DELETE) ; app_readonly : AUCUN accès (renseignements de santé).
-- La version est enregistrée dans schema_migrations par 20-migrate.sh.
-- =====================================================================

BEGIN;

-- ---------------------------------------------------------------------
-- Profil de santé
-- ---------------------------------------------------------------------
CREATE TABLE health_profiles (
  residence_id        uuid NOT NULL,
  resident_id         uuid NOT NULL,
  allergies           text CHECK (length(allergies) <= 2000),
  diagnoses           text CHECK (length(diagnoses) <= 5000),       -- diagnostics et antécédents
  physician           text CHECK (length(physician) <= 200),        -- médecin traitant et coordonnées
  pharmacy            text CHECK (length(pharmacy) <= 200),
  care_level          text CHECK (care_level IN ('A', 'B', 'C', 'D')),   -- niveau d'intervention médicale
  cpr                 boolean,                                       -- réanimation : oui, non, NULL = inconnu
  care_level_date     date,                                          -- date du formulaire signé
  mobility            text CHECK (mobility IN ('autonomous', 'aid', 'assisted', 'wheelchair', 'bedridden')),
  diet                text CHECK (length(diet) <= 500),              -- régime, texture, liquides
  fall_risk           boolean NOT NULL DEFAULT false,
  wandering_risk      boolean NOT NULL DEFAULT false,                -- risque de fugue / errance
  swallowing_risk     boolean NOT NULL DEFAULT false,                -- dysphagie
  other_alerts        text CHECK (length(other_alerts) <= 1000),     -- autres alertes visibles par l'équipe
  version             int  NOT NULL DEFAULT 1,
  updated_by          uuid NOT NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (residence_id, resident_id),
  CONSTRAINT health_profiles_resident_fk FOREIGN KEY (residence_id, resident_id) REFERENCES residents (residence_id, id),
  CONSTRAINT health_profiles_user_fk     FOREIGN KEY (residence_id, updated_by)  REFERENCES users (residence_id, id)
);
CREATE TRIGGER health_profiles_updated BEFORE UPDATE ON health_profiles
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE health_profile_versions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  residence_id uuid NOT NULL,
  resident_id  uuid NOT NULL,
  version      int  NOT NULL,                        -- version remplacée
  previous     jsonb NOT NULL,                       -- profil avant la modification
  edited_by    uuid NOT NULL,
  edited_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT health_profile_versions_profile_fk FOREIGN KEY (residence_id, resident_id) REFERENCES health_profiles (residence_id, resident_id),
  CONSTRAINT health_profile_versions_user_fk    FOREIGN KEY (residence_id, edited_by)   REFERENCES users (residence_id, id)
);
CREATE INDEX health_profile_versions_resident ON health_profile_versions (residence_id, resident_id, edited_at);

-- ---------------------------------------------------------------------
-- Médicaments
-- ---------------------------------------------------------------------
CREATE TABLE medications (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  residence_id  uuid NOT NULL,
  resident_id   uuid NOT NULL,
  name          text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),   -- nom et concentration
  dose          text NOT NULL CHECK (length(btrim(dose)) BETWEEN 1 AND 100),   -- ex. « 1 comprimé », « 5 ml »
  route         text NOT NULL DEFAULT 'oral'
                CHECK (route IN ('oral', 'sublingual', 'topical', 'inhaled', 'ophthalmic', 'otic', 'nasal', 'rectal', 'transdermal', 'injection', 'other')),
  times         text[] NOT NULL DEFAULT '{}',        -- heures prévues HH:MM (heure de la résidence) ; vide si au besoin
  as_needed     boolean NOT NULL DEFAULT false,      -- au besoin (PRN)
  instructions  text CHECK (length(instructions) <= 1000),   -- indication, consignes (ex. « avec nourriture »)
  prescriber    text CHECK (length(prescriber) <= 200),
  start_date    date NOT NULL,
  end_date      date,                                -- fin prévue (antibiotique 7 jours…)
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'stopped')),
  stopped_at    timestamptz,
  stopped_by    uuid,
  stop_reason   text CHECK (length(stop_reason) <= 500),
  created_by    uuid NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT medications_resident_fk FOREIGN KEY (residence_id, resident_id) REFERENCES residents (residence_id, id),
  CONSTRAINT medications_created_fk  FOREIGN KEY (residence_id, created_by)  REFERENCES users (residence_id, id),
  CONSTRAINT medications_stopped_fk  FOREIGN KEY (residence_id, stopped_by)  REFERENCES users (residence_id, id),
  CONSTRAINT medications_times_format CHECK (array_to_string(times, ',') ~ '^(([01][0-9]|2[0-3]):[0-5][0-9](,|$))*$'),
  CONSTRAINT medications_schedule CHECK (as_needed OR cardinality(times) > 0),
  CONSTRAINT medications_dates CHECK (end_date IS NULL OR end_date >= start_date),
  CONSTRAINT medications_stop_consistency CHECK (
    (status = 'active'  AND stopped_at IS NULL AND stopped_by IS NULL AND stop_reason IS NULL) OR
    (status = 'stopped' AND stopped_at IS NOT NULL AND stopped_by IS NOT NULL AND stop_reason IS NOT NULL)
  ),
  CONSTRAINT medications_residence_id_key UNIQUE (residence_id, id)
);
CREATE INDEX medications_resident ON medications (residence_id, resident_id, status);
CREATE INDEX medications_active   ON medications (residence_id) WHERE status = 'active';
CREATE TRIGGER medications_updated BEFORE UPDATE ON medications
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE medication_versions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  residence_id  uuid NOT NULL,
  medication_id uuid NOT NULL,
  previous      jsonb NOT NULL,
  edited_by     uuid NOT NULL,
  edited_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT medication_versions_med_fk  FOREIGN KEY (residence_id, medication_id) REFERENCES medications (residence_id, id),
  CONSTRAINT medication_versions_user_fk FOREIGN KEY (residence_id, edited_by)     REFERENCES users (residence_id, id)
);
CREATE INDEX medication_versions_med ON medication_versions (medication_id, edited_at);

-- ---------------------------------------------------------------------
-- Feuille d'administration des médicaments (FADM)
-- ---------------------------------------------------------------------
CREATE TABLE medication_administrations (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  residence_id   uuid NOT NULL,
  medication_id  uuid NOT NULL,
  resident_id    uuid NOT NULL,                      -- recopié du médicament (requêtes par résident)
  scheduled_for  timestamptz,                        -- dose prévue ; NULL : dose au besoin
  recorded_at    timestamptz NOT NULL DEFAULT now(), -- moment de l'inscription
  given_at       timestamptz NOT NULL,               -- moment de la prise (ou du refus)
  outcome        text NOT NULL CHECK (outcome IN ('given', 'refused', 'held', 'missed')),
                 -- donné ; refusé par le résident ; retenu (consigne, signes vitaux, absence) ; omis
  reason         text CHECK (length(reason) <= 500), -- obligatoire si non donné, et pour une dose au besoin
  comment        text CHECK (length(comment) <= 1000),
  recorded_by    uuid NOT NULL,
  status         text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled')),
  cancel_reason  text CHECK (length(cancel_reason) <= 500),
  cancelled_by   uuid,
  cancelled_at   timestamptz,
  CONSTRAINT medadm_med_fk       FOREIGN KEY (residence_id, medication_id) REFERENCES medications (residence_id, id),
  CONSTRAINT medadm_resident_fk  FOREIGN KEY (residence_id, resident_id)   REFERENCES residents (residence_id, id),
  CONSTRAINT medadm_recorded_fk  FOREIGN KEY (residence_id, recorded_by)   REFERENCES users (residence_id, id),
  CONSTRAINT medadm_cancelled_fk FOREIGN KEY (residence_id, cancelled_by)  REFERENCES users (residence_id, id),
  CONSTRAINT medadm_reason CHECK (
    (outcome = 'given' AND scheduled_for IS NOT NULL) OR (reason IS NOT NULL AND length(btrim(reason)) > 0)
  ),
  CONSTRAINT medadm_cancel_consistency CHECK (
    (status = 'active'    AND cancel_reason IS NULL AND cancelled_at IS NULL AND cancelled_by IS NULL) OR
    (status = 'cancelled' AND cancel_reason IS NOT NULL AND cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL)
  ),
  CONSTRAINT medadm_residence_id_key UNIQUE (residence_id, id)
);
-- Une dose prévue n'est inscrite qu'une fois (les inscriptions annulées ne comptent pas)
CREATE UNIQUE INDEX medadm_one_per_dose ON medication_administrations (medication_id, scheduled_for)
  WHERE scheduled_for IS NOT NULL AND status = 'active';
CREATE INDEX medadm_day      ON medication_administrations (residence_id, scheduled_for);
CREATE INDEX medadm_resident ON medication_administrations (residence_id, resident_id, given_at DESC);

-- ---------------------------------------------------------------------
-- Documents joints
-- ---------------------------------------------------------------------
CREATE TABLE resident_documents (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  residence_id  uuid NOT NULL,
  resident_id   uuid NOT NULL,
  title         text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  category      text NOT NULL CHECK (category IN ('prescription', 'result', 'letter', 'consent', 'care_level', 'other')),
  document_date date,                                -- date du document (pas de l'envoi)
  file_name     text NOT NULL CHECK (length(file_name) BETWEEN 1 AND 255),
  mime_type     text NOT NULL CHECK (mime_type IN ('application/pdf', 'image/jpeg', 'image/png')),
  size_bytes    int  NOT NULL CHECK (size_bytes > 0),
  sha256        text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  uploaded_by   uuid NOT NULL,
  uploaded_at   timestamptz NOT NULL DEFAULT now(),
  archived_at   timestamptz,
  archived_by   uuid,
  archive_reason text CHECK (length(archive_reason) <= 500),
  CONSTRAINT resident_documents_resident_fk FOREIGN KEY (residence_id, resident_id) REFERENCES residents (residence_id, id),
  CONSTRAINT resident_documents_upload_fk   FOREIGN KEY (residence_id, uploaded_by) REFERENCES users (residence_id, id),
  CONSTRAINT resident_documents_archive_fk  FOREIGN KEY (residence_id, archived_by) REFERENCES users (residence_id, id),
  CONSTRAINT resident_documents_archive_consistency CHECK (
    (archived_at IS NULL AND archived_by IS NULL AND archive_reason IS NULL) OR
    (archived_at IS NOT NULL AND archived_by IS NOT NULL AND archive_reason IS NOT NULL)
  ),
  CONSTRAINT resident_documents_residence_id_key UNIQUE (residence_id, id)
);
CREATE INDEX resident_documents_resident ON resident_documents (residence_id, resident_id, uploaded_at DESC);

-- Contenu des fichiers : jamais lu par les listes
CREATE TABLE resident_document_files (
  document_id   uuid PRIMARY KEY,
  residence_id  uuid NOT NULL,
  content       bytea NOT NULL,
  CONSTRAINT resident_document_files_doc_fk FOREIGN KEY (residence_id, document_id) REFERENCES resident_documents (residence_id, id)
);
ALTER TABLE resident_document_files ALTER COLUMN content SET STORAGE EXTERNAL;   -- déjà compressés (PDF, JPEG, PNG)

-- ---------------------------------------------------------------------
-- Registre des incidents et accidents
-- ---------------------------------------------------------------------
CREATE TABLE incidents (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  residence_id       uuid NOT NULL,
  year               int  NOT NULL,                  -- année de l'événement (numérotation)
  number             int  NOT NULL,                  -- numéro dans l'année, pour la résidence
  resident_id        uuid,                           -- NULL : aucun résident en cause (lieux, matériel)
  occurred_at        timestamptz NOT NULL,
  location           text CHECK (length(location) <= 200),
  type               text NOT NULL CHECK (type IN ('fall', 'medication', 'behaviour', 'wandering', 'injury',
                                                   'choking', 'equipment', 'care', 'other')),
  severity           text NOT NULL CHECK (severity IN ('A', 'B', 'C', 'D', 'E1', 'E2', 'F', 'G', 'H', 'I')),
                     -- A–B : incident (n'a pas touché le résident) ; C à I : accident
  description        text NOT NULL CHECK (length(btrim(description)) BETWEEN 1 AND 5000),   -- les faits
  immediate_actions  text CHECK (length(immediate_actions) <= 3000),   -- mesures prises tout de suite
  consequences       text CHECK (length(consequences) <= 3000),        -- conséquences observées
  witnesses          text CHECK (length(witnesses) <= 500),
  family_notified_at timestamptz,                    -- divulgation à la famille ou au représentant
  family_notified_whom text CHECK (length(family_notified_whom) <= 200),
  physician_notified_at timestamptz,
  medication_administration_id uuid,                 -- erreur de médicament : la dose concernée
  declared_by        uuid NOT NULL,
  declared_at        timestamptz NOT NULL DEFAULT now(),
  status             text NOT NULL DEFAULT 'declared' CHECK (status IN ('declared', 'reviewing', 'closed', 'cancelled')),
  analysis           text CHECK (length(analysis) <= 5000),             -- causes, facteurs contributifs
  preventive_measures text CHECK (length(preventive_measures) <= 5000), -- pour éviter que ça se reproduise
  reviewed_by        uuid,                           -- dernière personne à avoir travaillé l'analyse
  closed_by          uuid,
  closed_at          timestamptz,
  cancel_reason      text CHECK (length(cancel_reason) <= 500),
  cancelled_by       uuid,
  cancelled_at       timestamptz,
  version            int  NOT NULL DEFAULT 1,
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT incidents_number_key   UNIQUE (residence_id, year, number),
  CONSTRAINT incidents_resident_fk  FOREIGN KEY (residence_id, resident_id)  REFERENCES residents (residence_id, id),
  CONSTRAINT incidents_declared_fk  FOREIGN KEY (residence_id, declared_by)  REFERENCES users (residence_id, id),
  CONSTRAINT incidents_reviewed_fk  FOREIGN KEY (residence_id, reviewed_by)  REFERENCES users (residence_id, id),
  CONSTRAINT incidents_closed_fk    FOREIGN KEY (residence_id, closed_by)    REFERENCES users (residence_id, id),
  CONSTRAINT incidents_cancelled_fk FOREIGN KEY (residence_id, cancelled_by) REFERENCES users (residence_id, id),
  CONSTRAINT incidents_medadm_fk    FOREIGN KEY (residence_id, medication_administration_id)
                                    REFERENCES medication_administrations (residence_id, id),
  CONSTRAINT incidents_closed_consistency CHECK ((status = 'closed') = (closed_at IS NOT NULL AND closed_by IS NOT NULL)),
  CONSTRAINT incidents_closed_analysis CHECK (status <> 'closed' OR (analysis IS NOT NULL AND preventive_measures IS NOT NULL)),
  CONSTRAINT incidents_cancel_consistency CHECK (
    (status = 'cancelled') = (cancel_reason IS NOT NULL AND cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL)
  ),
  CONSTRAINT incidents_residence_id_key UNIQUE (residence_id, id)
);
CREATE INDEX incidents_list     ON incidents (residence_id, occurred_at DESC);
CREATE INDEX incidents_open     ON incidents (residence_id, status) WHERE status IN ('declared', 'reviewing');
CREATE INDEX incidents_resident ON incidents (residence_id, resident_id, occurred_at DESC) WHERE resident_id IS NOT NULL;
CREATE TRIGGER incidents_updated BEFORE UPDATE ON incidents
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE incident_versions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  residence_id uuid NOT NULL,
  incident_id  uuid NOT NULL,
  version      int  NOT NULL,
  previous     jsonb NOT NULL,
  edited_by    uuid NOT NULL,
  edited_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT incident_versions_incident_fk FOREIGN KEY (residence_id, incident_id) REFERENCES incidents (residence_id, id),
  CONSTRAINT incident_versions_user_fk     FOREIGN KEY (residence_id, edited_by)   REFERENCES users (residence_id, id)
);
CREATE INDEX incident_versions_incident ON incident_versions (incident_id, edited_at);

-- Avis push d'un nouvel incident ou accident (infirmière, responsable)
ALTER TABLE notification_preferences ADD COLUMN incidents boolean NOT NULL DEFAULT true;

-- ---------------------------------------------------------------------
-- Droits : app_user reçoit SELECT/INSERT/UPDATE par défaut (0002).
-- Rien pour app_readonly (renseignements de santé). Garde-fou : si un
-- droit par défaut lui avait été ajouté à la main, il est retiré ici.
-- ---------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_readonly') THEN
    REVOKE ALL ON health_profiles, health_profile_versions, medications, medication_versions,
                  medication_administrations, resident_documents, resident_document_files,
                  incidents, incident_versions
      FROM app_readonly;
  END IF;
END $$;

COMMIT;
