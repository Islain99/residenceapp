-- =====================================================================
-- 0021_pointage_borne.sql — Pointage sur une tablette de la résidence (NIP)
--
-- Chaque résidence choisit ses façons de pointer : depuis le compte de
-- l'employé (account_enabled), sur une tablette commune (kiosk_enabled), ou
-- les deux. Au moins une des deux reste active.
--
--   * timeclock_kiosks : tablettes de la résidence. La responsable obtient un
--     code d'activation (valable 30 minutes, une seule fois) et le saisit sur
--     la tablette, qui reçoit alors son propre jeton (cookie httpOnly). Seuls
--     les hachages du code et du jeton sont gardés. Retirer = revoked_at.
--   * timeclock_pins : NIP à 4 chiffres d'un employé (haché, Argon2id),
--     essais manqués et blocage temporaire.
--   * time_punches.kiosk_id : tablette utilisée ; NULL = depuis le compte
--     (ou saisie de la responsable). Comme le reste d'un pointage, ne se
--     modifie pas (trigger time_punches_immutable).
--   * timeclock_kiosk_by_code(hash) : une tablette pas encore activée ne
--     connaît pas sa résidence, et la RLS ne lui montre donc aucune ligne.
--     SECURITY DEFINER : rend seulement l'identifiant et la résidence du code
--     encore valable.
--
-- Isolation : RLS, même règle que residents (0019). Droits : app_user par
-- défaut (0002, sans DELETE) ; app_readonly : aucun.
-- La version est enregistrée dans schema_migrations par 20-migrate.sh.
-- =====================================================================

BEGIN;

ALTER TABLE timeclock_settings
  ADD COLUMN account_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN kiosk_enabled   boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT timeclock_settings_one_mode CHECK (account_enabled OR kiosk_enabled);

CREATE TABLE timeclock_kiosks (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  residence_id          uuid NOT NULL REFERENCES residences(id),
  name                  text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 60),
  activation_code_hash  text UNIQUE,             -- NULL : code utilisé
  activation_expires_at timestamptz,
  token_hash            text UNIQUE,             -- NULL : pas encore activée
  activated_at          timestamptz,
  last_seen_at          timestamptz,
  created_by            uuid NOT NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  revoked_at            timestamptz,
  revoked_by            uuid,
  CONSTRAINT timeclock_kiosks_residence_id_key UNIQUE (residence_id, id),
  CONSTRAINT timeclock_kiosks_creator_fk FOREIGN KEY (residence_id, created_by) REFERENCES users (residence_id, id),
  CONSTRAINT timeclock_kiosks_revoker_fk FOREIGN KEY (residence_id, revoked_by) REFERENCES users (residence_id, id),
  CONSTRAINT timeclock_kiosks_code    CHECK ((activation_code_hash IS NULL) = (activation_expires_at IS NULL)),
  CONSTRAINT timeclock_kiosks_revoked CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))
);
CREATE INDEX timeclock_kiosks_residence ON timeclock_kiosks (residence_id) WHERE revoked_at IS NULL;

CREATE TABLE timeclock_pins (
  user_id       uuid PRIMARY KEY,
  residence_id  uuid NOT NULL,
  pin_hash      text NOT NULL,
  failed_count  smallint NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
  locked_until  timestamptz,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  updated_by    uuid NOT NULL,
  CONSTRAINT timeclock_pins_user_fk    FOREIGN KEY (residence_id, user_id)    REFERENCES users (residence_id, id),
  CONSTRAINT timeclock_pins_updater_fk FOREIGN KEY (residence_id, updated_by) REFERENCES users (residence_id, id)
);

ALTER TABLE time_punches
  ADD COLUMN kiosk_id uuid,
  ADD CONSTRAINT time_punches_kiosk_fk FOREIGN KEY (residence_id, kiosk_id) REFERENCES timeclock_kiosks (residence_id, id),
  ADD CONSTRAINT time_punches_kiosk_self CHECK (kiosk_id IS NULL OR method = 'self');

-- Même règle qu'en 0020, avec la tablette
CREATE OR REPLACE FUNCTION time_punches_immutable() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.voided_at IS NOT NULL
     OR (NEW.id, NEW.residence_id, NEW.user_id, NEW.kind, NEW.at, NEW.method, NEW.recorded_by, NEW.recorded_at,
         NEW.break_type_id, NEW.shift_id, NEW.geo_status, NEW.geo_distance_m, NEW.geo_accuracy_m, NEW.note,
         NEW.reason, NEW.replaces_id, NEW.kiosk_id)
        IS DISTINCT FROM
        (OLD.id, OLD.residence_id, OLD.user_id, OLD.kind, OLD.at, OLD.method, OLD.recorded_by, OLD.recorded_at,
         OLD.break_type_id, OLD.shift_id, OLD.geo_status, OLD.geo_distance_m, OLD.geo_accuracy_m, OLD.note,
         OLD.reason, OLD.replaces_id, OLD.kiosk_id) THEN
    RAISE EXCEPTION 'time_punches : un pointage ne se modifie pas (annuler puis saisir de nouveau)'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['timeclock_kiosks', 'timeclock_pins'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY %I ON %I
      USING (residence_id = NULLIF(current_setting('app.residence_id', true), '')::uuid)
      WITH CHECK (residence_id = NULLIF(current_setting('app.residence_id', true), '')::uuid)$p$,
      t || '_residence', t);
    EXECUTE format('CREATE POLICY %I ON %I TO app_migrator USING (true) WITH CHECK (true)', t || '_migrator', t);
  END LOOP;
END $$;

CREATE FUNCTION timeclock_kiosk_by_code(code_hash text) RETURNS TABLE (id uuid, residence_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT k.id, k.residence_id FROM timeclock_kiosks k JOIN residences r ON r.id = k.residence_id
    WHERE k.activation_code_hash = code_hash AND k.activation_expires_at > now()
      AND k.revoked_at IS NULL AND r.is_active
  $$;
REVOKE ALL ON FUNCTION timeclock_kiosk_by_code(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION timeclock_kiosk_by_code(text) TO app_user;

COMMIT;
