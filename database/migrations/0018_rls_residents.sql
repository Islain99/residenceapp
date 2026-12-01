-- =====================================================================
-- 0018_rls_residents.sql — Isolation des résidences par la base (RLS),
-- première table : residents
--
--   * ENABLE + FORCE ROW LEVEL SECURITY : la règle s'applique à tous les
--     rôles, y compris au propriétaire (app_migrator). Seul un
--     superutilisateur y échappe (scripts d'exploitation, restore-test.sh).
--   * residents_residence : une ligne n'est visible, modifiable ou
--     insérable que si sa résidence est celle du réglage
--     « app.residence_id », inscrit par l'API au début de chaque
--     transaction (apps/api/src/lib/rls.ts). Sans réglage : aucune ligne.
--     NULLIF : après un set_config local, la valeur redevient '' (et non
--     NULL) sur la connexion ; ''::uuid serait une erreur.
--   * residents_migrator : app_migrator (migrations, données fictives) voit
--     tout. L'API ne se connecte jamais avec ce rôle.
--   * residents_active_count(r) : nombre de résidents actifs d'une
--     résidence, pour le tableau de bord de la plateforme. SECURITY DEFINER
--     (droits de app_migrator) : un total seulement, jamais une ligne.
-- La version est enregistrée dans schema_migrations par 20-migrate.sh.
-- =====================================================================

BEGIN;

ALTER TABLE residents ENABLE ROW LEVEL SECURITY;
ALTER TABLE residents FORCE ROW LEVEL SECURITY;

CREATE POLICY residents_residence ON residents
  USING (residence_id = NULLIF(current_setting('app.residence_id', true), '')::uuid)
  WITH CHECK (residence_id = NULLIF(current_setting('app.residence_id', true), '')::uuid);

CREATE POLICY residents_migrator ON residents TO app_migrator
  USING (true) WITH CHECK (true);

CREATE FUNCTION residents_active_count(residence uuid) RETURNS bigint
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$ SELECT count(*) FROM residents WHERE residence_id = residence AND status = 'actif' $$;

REVOKE ALL ON FUNCTION residents_active_count(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION residents_active_count(uuid) TO app_user;

COMMIT;
