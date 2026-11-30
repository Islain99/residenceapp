-- =====================================================================
-- 0016_pointage.sql — Pointage, présences et feuilles de temps
--
-- Les employés (préposés, infirmières) pointent le début et la fin de leur
-- quart et de leurs pauses ; la responsable supervise, corrige, valide les
-- feuilles de temps. Les calculs d'heures sont faits dans l'API, à un seul
-- endroit (apps/api/src/lib/time-calc.ts), à partir des événements.
--
--   * timeclock_settings : réglages d'une résidence. Sans ligne : valeurs par
--     défaut (40 h par semaine, périodes de paie de deux semaines…).
--     Zone géographique : centre et rayon de la RÉSIDENCE ; la position de
--     l'employé n'est jamais enregistrée (Loi 25), seulement le résultat de
--     la vérification (dans la zone ou non, distance, précision).
--   * break_types : pauses de la résidence (payée ou non, durée prévue,
--     durée maximale). Libellés saisis par la résidence : non traduits.
--   * time_punches : événements de pointage. Jamais modifiés ni supprimés :
--     une correction annule l'événement (voided_*, motif) et en ajoute un
--     autre (method = 'manual', replaces_id). Un trigger refuse toute autre
--     modification, et toute écriture dans une période verrouillée.
--   * timesheets : feuille de temps d'un employé pour une période de paie.
--     Sans ligne : « à vérifier ». À l'approbation, les totaux calculés sont
--     figés : un export d'une période validée donne toujours ces chiffres.
--   * timesheet_events : historique des décisions (approuvée, refusée…).
--   * time_anomalies / time_anomaly_events : incohérences détectées et
--     historique de leur traitement. Pas de texte stocké : un type et des
--     paramètres (details), affichés en français ou en anglais.
--
-- Isolation : RLS sur toutes les tables (même règle que residents, 0015).
-- Droits : app_user par défaut (0002, sans DELETE) ; app_readonly : aucun
-- (heures de travail et position : renseignements personnels).
-- La version est enregistrée dans schema_migrations par 20-migrate.sh.
-- =====================================================================

BEGIN;

-- ---------------------------------------------------------------------
-- Réglages de la résidence
-- ---------------------------------------------------------------------
CREATE TABLE timeclock_settings (
  residence_id          uuid PRIMARY KEY REFERENCES residences(id),
  -- Zone géographique (facultative)
  geofence_enabled      boolean NOT NULL DEFAULT false,
  geofence_lat          numeric(9,6) CHECK (geofence_lat BETWEEN -90 AND 90),
  geofence_lng          numeric(9,6) CHECK (geofence_lng BETWEEN -180 AND 180),
  geofence_radius_m     integer NOT NULL DEFAULT 150 CHECK (geofence_radius_m BETWEEN 25 AND 5000),
  -- Heures supplémentaires : au-delà de 40 h par semaine (Loi sur les normes
  -- du travail) ; seuil quotidien facultatif en plus
  weekly_overtime_hours numeric(4,1) NOT NULL DEFAULT 40 CHECK (weekly_overtime_hours BETWEEN 1 AND 80),
  daily_overtime_hours  numeric(4,1) CHECK (daily_overtime_hours BETWEEN 1 AND 24),
  -- Semaine et période de paie : 0 = dimanche … 6 = samedi ; une période
  -- commence à pay_period_anchor + n × pay_period_weeks semaines
  week_starts_on        smallint NOT NULL DEFAULT 0 CHECK (week_starts_on BETWEEN 0 AND 6),
  pay_period_weeks      smallint NOT NULL DEFAULT 2 CHECK (pay_period_weeks IN (1, 2)),
  pay_period_anchor     date NOT NULL DEFAULT DATE '2026-01-04',
  -- Tolérances
  late_grace_minutes    smallint NOT NULL DEFAULT 5 CHECK (late_grace_minutes BETWEEN 0 AND 60),
  early_start_minutes   smallint NOT NULL DEFAULT 30 CHECK (early_start_minutes BETWEEN 0 AND 180),
  max_shift_hours       smallint NOT NULL DEFAULT 16 CHECK (max_shift_hours BETWEEN 4 AND 24),
  updated_by            uuid REFERENCES users(id),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT timeclock_geofence_center CHECK (
    NOT geofence_enabled OR (geofence_lat IS NOT NULL AND geofence_lng IS NOT NULL)),
  CONSTRAINT timeclock_anchor_weekday CHECK (EXTRACT(DOW FROM pay_period_anchor) = week_starts_on)
);
CREATE TRIGGER timeclock_settings_updated BEFORE UPDATE ON timeclock_settings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------
-- Types de pauses
-- ---------------------------------------------------------------------
CREATE TABLE break_types (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  residence_id     uuid NOT NULL REFERENCES residences(id),
  label            text NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 60),
  paid             boolean NOT NULL,
  expected_minutes smallint NOT NULL CHECK (expected_minutes BETWEEN 1 AND 240),
  -- Au-delà : le surplus n'est pas payé et une anomalie est signalée
  max_minutes      smallint CHECK (max_minutes BETWEEN 1 AND 480),
  sort_order       int NOT NULL DEFAULT 0,
  is_active        boolean NOT NULL DEFAULT true,
  CONSTRAINT break_types_label_key UNIQUE (residence_id, label),
  CONSTRAINT break_types_residence_id_key UNIQUE (residence_id, id),
  CONSTRAINT break_types_max CHECK (max_minutes IS NULL OR max_minutes >= expected_minutes)
);

-- Pauses par défaut des résidences existantes (mêmes valeurs que
-- apps/api/src/lib/residence-defaults.ts pour une nouvelle résidence)
INSERT INTO break_types (residence_id, label, paid, expected_minutes, max_minutes, sort_order)
SELECT r.id, t.label, t.paid, t.expected, t.max, t.sort_order
FROM residences r
CROSS JOIN (VALUES ('Pause', true, 15, 20, 1),
                   ('Repas', false, 30, 60, 2)) AS t(label, paid, expected, max, sort_order);

-- ---------------------------------------------------------------------
-- Événements de pointage
-- ---------------------------------------------------------------------
CREATE TABLE time_punches (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  residence_id   uuid NOT NULL REFERENCES residences(id),
  user_id        uuid NOT NULL,
  kind           text NOT NULL CHECK (kind IN ('shift_start', 'shift_end', 'break_start', 'break_end')),
  at             timestamptz NOT NULL,          -- heure du serveur (self) ou saisie (manual)
  method         text NOT NULL CHECK (method IN ('self', 'manual')),
  recorded_by    uuid NOT NULL,                 -- qui a fait l'action
  recorded_at    timestamptz NOT NULL DEFAULT now(),
  break_type_id  uuid,
  shift_id       uuid,                          -- quart prévu à l'horaire, s'il y en a un
  -- Vérification de la zone (jamais la position elle-même)
  geo_status     text CHECK (geo_status IN ('inside', 'outside', 'unavailable', 'denied')),
  geo_distance_m integer CHECK (geo_distance_m >= 0),
  geo_accuracy_m integer CHECK (geo_accuracy_m >= 0),
  note           text CHECK (length(note) <= 500),           -- commentaire de l'employé
  reason         text CHECK (length(btrim(reason)) BETWEEN 1 AND 500),  -- motif d'une saisie manuelle
  replaces_id    uuid REFERENCES time_punches(id),
  voided_at      timestamptz,
  voided_by      uuid,
  void_reason    text CHECK (length(btrim(void_reason)) BETWEEN 1 AND 500),
  CONSTRAINT time_punches_user_fk       FOREIGN KEY (residence_id, user_id)       REFERENCES users (residence_id, id),
  CONSTRAINT time_punches_recorder_fk   FOREIGN KEY (residence_id, recorded_by)   REFERENCES users (residence_id, id),
  CONSTRAINT time_punches_voider_fk     FOREIGN KEY (residence_id, voided_by)     REFERENCES users (residence_id, id),
  CONSTRAINT time_punches_break_fk      FOREIGN KEY (residence_id, break_type_id) REFERENCES break_types (residence_id, id),
  CONSTRAINT time_punches_shift_fk      FOREIGN KEY (shift_id) REFERENCES shifts (id),
  CONSTRAINT time_punches_break_type    CHECK ((kind = 'break_start') = (break_type_id IS NOT NULL)),
  CONSTRAINT time_punches_manual_reason CHECK (method <> 'manual' OR reason IS NOT NULL),
  CONSTRAINT time_punches_self          CHECK (method <> 'self' OR recorded_by = user_id),
  CONSTRAINT time_punches_void          CHECK ((voided_at IS NULL) = (voided_by IS NULL)
                                               AND (voided_at IS NULL) = (void_reason IS NULL))
);
-- Pas deux fois le même événement au même instant pour une personne (fin de
-- pause et fin de quart peuvent partager le même instant)
CREATE UNIQUE INDEX time_punches_user_kind_at ON time_punches (user_id, kind, at) WHERE voided_at IS NULL;
CREATE INDEX time_punches_residence_at ON time_punches (residence_id, at) WHERE voided_at IS NULL;

-- Un événement ne se modifie pas : seule l'annulation (une fois) est permise
CREATE FUNCTION time_punches_immutable() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.voided_at IS NOT NULL
     OR (NEW.id, NEW.residence_id, NEW.user_id, NEW.kind, NEW.at, NEW.method, NEW.recorded_by, NEW.recorded_at,
         NEW.break_type_id, NEW.shift_id, NEW.geo_status, NEW.geo_distance_m, NEW.geo_accuracy_m, NEW.note,
         NEW.reason, NEW.replaces_id)
        IS DISTINCT FROM
        (OLD.id, OLD.residence_id, OLD.user_id, OLD.kind, OLD.at, OLD.method, OLD.recorded_by, OLD.recorded_at,
         OLD.break_type_id, OLD.shift_id, OLD.geo_status, OLD.geo_distance_m, OLD.geo_accuracy_m, OLD.note,
         OLD.reason, OLD.replaces_id) THEN
    RAISE EXCEPTION 'time_punches : un pointage ne se modifie pas (annuler puis saisir de nouveau)'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER time_punches_immutable BEFORE UPDATE ON time_punches
  FOR EACH ROW EXECUTE FUNCTION time_punches_immutable();

-- ---------------------------------------------------------------------
-- Feuilles de temps
-- ---------------------------------------------------------------------
CREATE TABLE timesheets (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  residence_id         uuid NOT NULL REFERENCES residences(id),
  user_id              uuid NOT NULL,
  period_start         date NOT NULL,
  period_end           date NOT NULL,            -- inclus
  status               text NOT NULL DEFAULT 'pending'
                         CHECK (status IN ('pending', 'approved', 'rejected', 'correction_requested')),
  -- Totaux figés à l'approbation (minutes)
  worked_minutes       integer CHECK (worked_minutes >= 0),
  regular_minutes      integer CHECK (regular_minutes >= 0),
  overtime_minutes     integer CHECK (overtime_minutes >= 0),
  paid_break_minutes   integer CHECK (paid_break_minutes >= 0),
  unpaid_break_minutes integer CHECK (unpaid_break_minutes >= 0),
  absence_minutes      integer CHECK (absence_minutes >= 0),
  reviewed_by          uuid,
  reviewed_at          timestamptz,
  review_reason        text CHECK (length(btrim(review_reason)) BETWEEN 1 AND 1000),
  locked_at            timestamptz,
  locked_by            uuid,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT timesheets_user_fk     FOREIGN KEY (residence_id, user_id)     REFERENCES users (residence_id, id),
  CONSTRAINT timesheets_reviewer_fk FOREIGN KEY (residence_id, reviewed_by) REFERENCES users (residence_id, id),
  CONSTRAINT timesheets_locker_fk   FOREIGN KEY (residence_id, locked_by)   REFERENCES users (residence_id, id),
  CONSTRAINT timesheets_period_key  UNIQUE (user_id, period_start),
  CONSTRAINT timesheets_residence_id_key UNIQUE (residence_id, id),
  CONSTRAINT timesheets_period      CHECK (period_end >= period_start AND period_end - period_start < 14),
  CONSTRAINT timesheets_totals      CHECK (status <> 'approved' OR (worked_minutes IS NOT NULL
                                      AND regular_minutes IS NOT NULL AND overtime_minutes IS NOT NULL
                                      AND paid_break_minutes IS NOT NULL AND unpaid_break_minutes IS NOT NULL
                                      AND absence_minutes IS NOT NULL)),
  CONSTRAINT timesheets_reason      CHECK (status NOT IN ('rejected', 'correction_requested') OR review_reason IS NOT NULL),
  CONSTRAINT timesheets_lock        CHECK ((locked_at IS NULL) = (locked_by IS NULL)
                                      AND (locked_at IS NULL OR status = 'approved'))
);
CREATE INDEX timesheets_residence_period ON timesheets (residence_id, period_start);
CREATE TRIGGER timesheets_updated BEFORE UPDATE ON timesheets
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE timesheet_events (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  residence_id uuid NOT NULL,
  timesheet_id uuid NOT NULL,
  action       text NOT NULL CHECK (action IN ('approved', 'rejected', 'correction_requested', 'reopened',
                                               'locked', 'unlocked')),
  reason       text CHECK (length(btrim(reason)) BETWEEN 1 AND 1000),
  actor_id     uuid NOT NULL,
  at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT timesheet_events_sheet_fk FOREIGN KEY (residence_id, timesheet_id) REFERENCES timesheets (residence_id, id),
  CONSTRAINT timesheet_events_actor_fk FOREIGN KEY (residence_id, actor_id)     REFERENCES users (residence_id, id)
);
CREATE INDEX timesheet_events_sheet ON timesheet_events (timesheet_id, at);

-- Période verrouillée : aucun pointage ajouté ni annulé dans ses dates
-- (dates locales de la résidence)
CREATE FUNCTION time_punches_locked_period() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM timesheets t JOIN residences r ON r.id = t.residence_id
    WHERE t.user_id = NEW.user_id AND t.locked_at IS NOT NULL
      AND (NEW.at AT TIME ZONE r.timezone)::date BETWEEN t.period_start AND t.period_end
  ) THEN
    RAISE EXCEPTION 'time_punches : période verrouillée' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER time_punches_locked_period BEFORE INSERT OR UPDATE ON time_punches
  FOR EACH ROW EXECUTE FUNCTION time_punches_locked_period();

-- ---------------------------------------------------------------------
-- Anomalies
-- ---------------------------------------------------------------------
CREATE TABLE time_anomalies (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  residence_id    uuid NOT NULL REFERENCES residences(id),
  user_id         uuid NOT NULL,
  kind            text NOT NULL CHECK (kind IN (
                    'double_punch',          -- 1. double pointage
                    'missing_end',           -- 2. arrivée sans départ
                    'open_break',            -- 3. pause non terminée
                    'over_scheduled',        -- 4. dépassement des heures prévues
                    'overtime',              -- 5. heures supplémentaires
                    'overlap',               -- 6. chevauchement de deux périodes
                    'break_outside_shift',   -- 7. pause hors d'une période de travail
                    'manual_edit',           -- 8. modification manuelle
                    'unexplained_absence',   -- 9. absence non justifiée
                    'rule_violation')),      -- 10. hors des règles (zone, pause trop longue…)
  severity        text NOT NULL CHECK (severity IN ('low', 'medium', 'high')),
  work_date       date NOT NULL,                 -- date locale concernée
  punch_id        uuid REFERENCES time_punches(id),
  shift_id        uuid REFERENCES shifts(id),
  details         jsonb NOT NULL DEFAULT '{}',   -- paramètres de la description
  -- Une même anomalie n'est signalée qu'une fois (détection relancée)
  dedupe_key      text NOT NULL,
  status          text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  resolution      text CHECK (resolution IN ('corrected', 'justified', 'accepted')),
  resolution_note text CHECK (length(btrim(resolution_note)) BETWEEN 1 AND 1000),
  resolved_by     uuid,
  resolved_at     timestamptz,
  detected_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT time_anomalies_user_fk     FOREIGN KEY (residence_id, user_id)     REFERENCES users (residence_id, id),
  CONSTRAINT time_anomalies_resolver_fk FOREIGN KEY (residence_id, resolved_by) REFERENCES users (residence_id, id),
  CONSTRAINT time_anomalies_dedupe_key  UNIQUE (residence_id, dedupe_key),
  CONSTRAINT time_anomalies_residence_id_key UNIQUE (residence_id, id),
  CONSTRAINT time_anomalies_resolved    CHECK ((status = 'open') = (resolved_at IS NULL)
                                          AND (resolved_at IS NULL) = (resolved_by IS NULL)
                                          AND (status = 'resolved') = (resolution IS NOT NULL))
);
CREATE INDEX time_anomalies_open ON time_anomalies (residence_id, work_date) WHERE status = 'open';
CREATE INDEX time_anomalies_user ON time_anomalies (user_id, work_date);

CREATE TABLE time_anomaly_events (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  residence_id uuid NOT NULL,
  anomaly_id   uuid NOT NULL,
  action       text NOT NULL CHECK (action IN ('detected', 'resolved', 'dismissed', 'reopened', 'note')),
  note         text CHECK (length(btrim(note)) BETWEEN 1 AND 1000),
  actor_id     uuid,                             -- NULL : détection automatique
  at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT time_anomaly_events_anomaly_fk FOREIGN KEY (residence_id, anomaly_id) REFERENCES time_anomalies (residence_id, id),
  CONSTRAINT time_anomaly_events_actor_fk   FOREIGN KEY (residence_id, actor_id)   REFERENCES users (residence_id, id)
);
CREATE INDEX time_anomaly_events_anomaly ON time_anomaly_events (anomaly_id, at);

-- ---------------------------------------------------------------------
-- Isolation des résidences (RLS, comme residents dans 0015)
-- ---------------------------------------------------------------------
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['timeclock_settings', 'break_types', 'time_punches', 'timesheets',
                           'timesheet_events', 'time_anomalies', 'time_anomaly_events'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY %I ON %I
      USING (residence_id = NULLIF(current_setting('app.residence_id', true), '')::uuid)
      WITH CHECK (residence_id = NULLIF(current_setting('app.residence_id', true), '')::uuid)$p$,
      t || '_residence', t);
    EXECUTE format('CREATE POLICY %I ON %I TO app_migrator USING (true) WITH CHECK (true)', t || '_migrator', t);
  END LOOP;
END $$;

COMMIT;
