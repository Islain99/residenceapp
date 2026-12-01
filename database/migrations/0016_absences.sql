-- =====================================================================
-- 0016_absences.sql — Absences du personnel, remplacements et banque de
-- vacances
--
--   * absence_settings : réglages d'une résidence (maladie sans
--     approbation, préavis des vacances, maximum d'absents par rôle,
--     seuil d'heures, rappel « quart non comblé », confirmation
--     automatique, début de l'année de vacances). Sans ligne : valeurs
--     par défaut (lib/absences.ts).
--   * absence_blackouts : périodes bloquées pour les vacances. Retirer =
--     removed_at (aucune suppression).
--   * absences : demandes (vacances, congé personnel, formation, autre) et
--     absences signalées (maladie, imprévu). États : pending, approved,
--     refused, cancelled. Drapeaux calculés à la demande (préavis court,
--     période bloquée, maximum d'absents, solde dépassé) pour la
--     responsable. Le type et le commentaire ne sont lus que par l'employé
--     et la responsable (règle de l'API).
--   * absence_shifts : quarts touchés par une absence approuvée et leur
--     état : uncovered (à combler), offered (offert à l'équipe), covered
--     (comblé), released (plus besoin : absence annulée).
--   * shifts.replaces_shift_id, shifts.auto_confirmed : le quart d'un
--     remplaçant pointe vers le quart remplacé ; confirmé automatiquement
--     1 h avant (aucune décision de la responsable) = couleur à part.
--   * shift_offers + shift_offer_responses : offre d'un quart à combler aux
--     employés du même rôle, et leurs « Je suis disponible ».
--   * vacation_entitlements + vacation_adjustments : droit annuel de
--     vacances (jours) par employé et par année de référence, et
--     ajustements avec motif. Les jours pris = absences de vacances
--     approuvées (absences.vacation_days), sans copie.
--   * notification_preferences.absences : avis push des absences et des
--     remplacements.
--
-- Rien ne se supprime. Isolation par clés étrangères composées
-- (residence_id, id). Droits : app_user par défaut (0002, sans DELETE) ;
-- app_readonly : aucun accès (le motif d'une absence touche la santé).
-- La version est enregistrée dans schema_migrations par 20-migrate.sh.
-- =====================================================================

BEGIN;

CREATE TABLE absence_settings (
  residence_id             uuid PRIMARY KEY REFERENCES residences(id),
  sick_needs_approval      boolean NOT NULL DEFAULT false,
  vacation_notice_days     int  NOT NULL DEFAULT 14 CHECK (vacation_notice_days BETWEEN 0 AND 365),
  max_absent_prepose       int  CHECK (max_absent_prepose >= 1),      -- NULL : aucune limite
  max_absent_infirmiere    int  CHECK (max_absent_infirmiere >= 1),
  weekly_hours_warning     numeric(4,1) NOT NULL DEFAULT 40 CHECK (weekly_hours_warning BETWEEN 1 AND 168),
  uncovered_reminder_hours int  NOT NULL DEFAULT 12 CHECK (uncovered_reminder_hours BETWEEN 1 AND 168),
  auto_confirm_minutes     int  NOT NULL DEFAULT 60 CHECK (auto_confirm_minutes BETWEEN 0 AND 1440),   -- 0 : jamais
  vacation_year_start      text NOT NULL DEFAULT '05-01' CHECK (vacation_year_start ~ '^(0[1-9]|1[0-2])-(0[1-9]|1[0-9]|2[0-8])$'),
  updated_by               uuid REFERENCES users(id),
  updated_at               timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE absence_blackouts (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  residence_id uuid NOT NULL REFERENCES residences(id),
  start_date   date NOT NULL,
  end_date     date NOT NULL,
  label        text NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 100),
  created_by   uuid NOT NULL REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  removed_by   uuid REFERENCES users(id),
  removed_at   timestamptz,
  CONSTRAINT absence_blackouts_dates CHECK (end_date >= start_date),
  CONSTRAINT absence_blackouts_removed CHECK ((removed_at IS NULL) = (removed_by IS NULL))
);
CREATE INDEX absence_blackouts_residence ON absence_blackouts (residence_id, start_date) WHERE removed_at IS NULL;

CREATE TABLE absences (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  residence_id     uuid NOT NULL,
  user_id          uuid NOT NULL,
  type             text NOT NULL CHECK (type IN ('sick', 'unforeseen', 'vacation', 'personal', 'training', 'other')),
  start_date       date NOT NULL,
  end_date         date NOT NULL,
  shift_id         uuid,                               -- un seul quart (absence signalée le jour même)
  comment          text CHECK (length(comment) <= 1000),
  status           text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'refused', 'cancelled')),
  requested_by     uuid NOT NULL,                      -- l'employé, ou la responsable qui l'inscrit
  requested_at     timestamptz NOT NULL DEFAULT now(),
  decided_by       uuid,                               -- NULL avec decided_at : appliquée sans approbation (maladie)
  decided_at       timestamptz,
  decision_comment text CHECK (length(decision_comment) <= 1000),
  vacation_days    numeric(5,1) CHECK (vacation_days >= 0),   -- jours déduits de la banque (vacances approuvées)
  short_notice     boolean NOT NULL DEFAULT false,
  in_blackout      boolean NOT NULL DEFAULT false,
  over_limit       boolean NOT NULL DEFAULT false,
  over_balance     boolean NOT NULL DEFAULT false,
  cancel_requested_at timestamptz,                     -- l'employé demande d'annuler une absence approuvée
  cancelled_by     uuid,
  cancelled_at     timestamptz,
  cancel_reason    text CHECK (length(cancel_reason) <= 500),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT absences_user_fk      FOREIGN KEY (residence_id, user_id)      REFERENCES users (residence_id, id),
  CONSTRAINT absences_requested_fk FOREIGN KEY (residence_id, requested_by) REFERENCES users (residence_id, id),
  CONSTRAINT absences_decided_fk   FOREIGN KEY (residence_id, decided_by)   REFERENCES users (residence_id, id),
  CONSTRAINT absences_cancelled_fk FOREIGN KEY (residence_id, cancelled_by) REFERENCES users (residence_id, id),
  CONSTRAINT absences_shift_fk     FOREIGN KEY (shift_id) REFERENCES shifts (id),
  CONSTRAINT absences_dates CHECK (end_date >= start_date),
  CONSTRAINT absences_decision CHECK ((status IN ('approved', 'refused')) = (decided_at IS NOT NULL) OR status = 'cancelled'),
  CONSTRAINT absences_refused_comment CHECK (status <> 'refused' OR decision_comment IS NOT NULL),
  CONSTRAINT absences_cancel CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL)),
  CONSTRAINT absences_vacation_days CHECK (vacation_days IS NULL OR type = 'vacation'),
  CONSTRAINT absences_residence_id_key UNIQUE (residence_id, id)
);
CREATE INDEX absences_user    ON absences (residence_id, user_id, start_date DESC);
CREATE INDEX absences_period  ON absences (residence_id, start_date, end_date) WHERE status IN ('pending', 'approved');
CREATE INDEX absences_pending ON absences (residence_id) WHERE status = 'pending' OR cancel_requested_at IS NOT NULL;
CREATE TRIGGER absences_updated BEFORE UPDATE ON absences
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Quart d'un remplaçant : le quart remplacé, et la façon dont il a été confirmé
ALTER TABLE shifts ADD COLUMN replaces_shift_id uuid REFERENCES shifts (id);
ALTER TABLE shifts ADD COLUMN auto_confirmed boolean NOT NULL DEFAULT false;
CREATE INDEX shifts_replaces ON shifts (replaces_shift_id) WHERE replaces_shift_id IS NOT NULL;

CREATE TABLE absence_shifts (
  residence_id          uuid NOT NULL,
  absence_id            uuid NOT NULL,
  shift_id              uuid NOT NULL REFERENCES shifts (id),
  status                text NOT NULL DEFAULT 'uncovered' CHECK (status IN ('uncovered', 'offered', 'covered', 'released')),
  replacement_shift_id  uuid REFERENCES shifts (id),
  covered_by            uuid,                          -- la responsable ; NULL : confirmation automatique
  covered_at            timestamptz,
  reminded_at           timestamptz,                   -- rappel « quart non comblé » envoyé
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (absence_id, shift_id),
  CONSTRAINT absence_shifts_absence_fk FOREIGN KEY (residence_id, absence_id) REFERENCES absences (residence_id, id),
  CONSTRAINT absence_shifts_covered_fk FOREIGN KEY (residence_id, covered_by) REFERENCES users (residence_id, id),
  CONSTRAINT absence_shifts_covered CHECK ((status = 'covered') = (replacement_shift_id IS NOT NULL AND covered_at IS NOT NULL))
);
-- Un quart n'est touché que par une absence à la fois
CREATE UNIQUE INDEX absence_shifts_one_active ON absence_shifts (shift_id) WHERE status <> 'released';
CREATE INDEX absence_shifts_open ON absence_shifts (residence_id) WHERE status IN ('uncovered', 'offered');
CREATE TRIGGER absence_shifts_updated BEFORE UPDATE ON absence_shifts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE shift_offers (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  residence_id  uuid NOT NULL,
  shift_id      uuid NOT NULL REFERENCES shifts (id),  -- le quart à combler
  role          text NOT NULL CHECK (role IN ('prepose', 'infirmiere', 'responsable')),
  message       text CHECK (length(message) <= 500),
  offered_by    uuid NOT NULL,
  offered_at    timestamptz NOT NULL DEFAULT now(),
  closed_at     timestamptz,
  closed_reason text CHECK (closed_reason IN ('filled', 'withdrawn', 'expired', 'released')),
  CONSTRAINT shift_offers_offered_fk FOREIGN KEY (residence_id, offered_by) REFERENCES users (residence_id, id),
  CONSTRAINT shift_offers_closed CHECK ((closed_at IS NULL) = (closed_reason IS NULL)),
  CONSTRAINT shift_offers_residence_id_key UNIQUE (residence_id, id)
);
CREATE UNIQUE INDEX shift_offers_one_open ON shift_offers (shift_id) WHERE closed_at IS NULL;
CREATE INDEX shift_offers_open ON shift_offers (residence_id) WHERE closed_at IS NULL;

CREATE TABLE shift_offer_responses (
  residence_id  uuid NOT NULL,
  offer_id      uuid NOT NULL,
  user_id       uuid NOT NULL,
  available     boolean NOT NULL,
  responded_at  timestamptz NOT NULL DEFAULT now(),   -- dernier changement (ordre d'arrivée des disponibles)
  confirmed_at  timestamptz,                          -- choisi comme remplaçant
  PRIMARY KEY (offer_id, user_id),
  CONSTRAINT shift_offer_responses_offer_fk FOREIGN KEY (residence_id, offer_id) REFERENCES shift_offers (residence_id, id),
  CONSTRAINT shift_offer_responses_user_fk  FOREIGN KEY (residence_id, user_id)  REFERENCES users (residence_id, id)
);

CREATE TABLE vacation_entitlements (
  residence_id  uuid NOT NULL,
  user_id       uuid NOT NULL,
  year_start    date NOT NULL,                        -- début de l'année de référence
  days          numeric(5,1) NOT NULL CHECK (days BETWEEN 0 AND 366),
  set_by        uuid NOT NULL,
  set_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, year_start),
  CONSTRAINT vacation_entitlements_user_fk FOREIGN KEY (residence_id, user_id) REFERENCES users (residence_id, id),
  CONSTRAINT vacation_entitlements_set_fk  FOREIGN KEY (residence_id, set_by)  REFERENCES users (residence_id, id)
);

CREATE TABLE vacation_adjustments (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  residence_id  uuid NOT NULL,
  user_id       uuid NOT NULL,
  year_start    date NOT NULL,
  days          numeric(5,1) NOT NULL CHECK (days <> 0 AND days BETWEEN -366 AND 366),
  reason        text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
  created_by    uuid NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT vacation_adjustments_user_fk FOREIGN KEY (residence_id, user_id)    REFERENCES users (residence_id, id),
  CONSTRAINT vacation_adjustments_by_fk   FOREIGN KEY (residence_id, created_by) REFERENCES users (residence_id, id)
);
CREATE INDEX vacation_adjustments_user ON vacation_adjustments (user_id, year_start);

ALTER TABLE notification_preferences ADD COLUMN absences boolean NOT NULL DEFAULT true;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_readonly') THEN
    REVOKE ALL ON absence_settings, absence_blackouts, absences, absence_shifts, shift_offers,
                  shift_offer_responses, vacation_entitlements, vacation_adjustments
      FROM app_readonly;
  END IF;
END $$;

COMMIT;
