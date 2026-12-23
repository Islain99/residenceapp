-- =====================================================================
-- 0022_super_admin_intervenant.sql — Rôles « super_admin » et « intervenant »
--
--   * super_admin : administrateur de la plateforme (sans résidence) qui,
--     en plus, gère les comptes administrateurs. Aucun accès aux dossiers.
--     Base déjà en service : le plus ancien administrateur actif le devient,
--     sinon plus personne ne pourrait inviter un administrateur. Il peut
--     ensuite nommer quelqu'un d'autre (Plateforme › Administrateurs).
--   * intervenant : professionnel externe (physiothérapeute, ergothérapeute…)
--     d'une résidence. Il ne voit que les résidents qui lui sont assignés.
--   * resident_intervenants : assignations. Terminée : ended_at (l'historique
--     reste, jamais de DELETE).
--   * residents : la règle RLS (0019) ajoute l'assignation. Quand l'API agit
--     pour un intervenant, elle inscrit « app.intervenant_id » en plus de
--     « app.residence_id » (apps/api/src/lib/rls.ts) : seuls ses résidents
--     actuels (statut « actif ») existent pour lui, quelle que soit la requête.
--
-- 0020 et 0021 sont réservées au pointage (branches en cours).
-- La version est enregistrée dans schema_migrations par 20-migrate.sh.
-- =====================================================================

BEGIN;

ALTER TABLE users DROP CONSTRAINT users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('prepose', 'infirmiere', 'responsable', 'intervenant', 'admin', 'super_admin'));
ALTER TABLE users DROP CONSTRAINT users_admin_no_residence;
ALTER TABLE users ADD CONSTRAINT users_admin_no_residence
  CHECK ((role IN ('admin', 'super_admin')) = (residence_id IS NULL));

ALTER TABLE residence_features DROP CONSTRAINT residence_features_role_check;
ALTER TABLE residence_features ADD CONSTRAINT residence_features_role_check
  CHECK (role IN ('prepose', 'infirmiere', 'responsable', 'intervenant'));

-- Compte activé d'abord (une invitation en attente ne peut rien administrer)
UPDATE users SET role = 'super_admin'
WHERE id = (SELECT id FROM users WHERE role = 'admin' AND is_active
            ORDER BY (password_hash IS NULL), created_at, id LIMIT 1);

CREATE TABLE resident_intervenants (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  residence_id uuid NOT NULL REFERENCES residences(id),
  resident_id  uuid NOT NULL,
  user_id      uuid NOT NULL,
  assigned_by  uuid NOT NULL REFERENCES users(id),
  assigned_at  timestamptz NOT NULL DEFAULT now(),
  ended_by     uuid REFERENCES users(id),
  ended_at     timestamptz,
  CONSTRAINT resident_intervenants_resident_fk
    FOREIGN KEY (residence_id, resident_id) REFERENCES residents (residence_id, id),
  CONSTRAINT resident_intervenants_user_fk
    FOREIGN KEY (residence_id, user_id) REFERENCES users (residence_id, id),
  CONSTRAINT resident_intervenants_ended CHECK ((ended_at IS NULL) = (ended_by IS NULL))
);
CREATE UNIQUE INDEX resident_intervenants_current
  ON resident_intervenants (user_id, resident_id) WHERE ended_at IS NULL;
CREATE INDEX resident_intervenants_resident ON resident_intervenants (residence_id, resident_id);

DROP POLICY residents_residence ON residents;
CREATE POLICY residents_residence ON residents
  USING (
    residence_id = NULLIF(current_setting('app.residence_id', true), '')::uuid
    AND (
      NULLIF(current_setting('app.intervenant_id', true), '') IS NULL
      OR (status = 'actif' AND EXISTS (
        SELECT 1 FROM resident_intervenants ri
        WHERE ri.resident_id = residents.id
          AND ri.user_id = NULLIF(current_setting('app.intervenant_id', true), '')::uuid
          AND ri.ended_at IS NULL))
    )
  )
  -- Écrire une fiche : jamais au nom d'un intervenant
  WITH CHECK (
    residence_id = NULLIF(current_setting('app.residence_id', true), '')::uuid
    AND NULLIF(current_setting('app.intervenant_id', true), '') IS NULL
  );

COMMIT;
