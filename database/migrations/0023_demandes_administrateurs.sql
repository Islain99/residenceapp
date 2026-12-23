-- =====================================================================
-- 0023_demandes_administrateurs.sql — Écrire aux administrateurs
--
--   * support_requests : demande d'une personne d'une résidence à
--     l'administration de la plateforme (un problème ou une proposition).
--     Privée : lue par son auteur et par les administrateurs, jamais par le
--     reste de la résidence.
--   * support_messages : les échanges de la demande, le premier message
--     compris. En ajout seul : un message ne se modifie pas.
--   * author_unread / admin_unread : du nouveau pour l'un ou l'autre côté.
--     Une demande lue par un administrateur l'est pour tous.
--
-- Droits : app_user par défaut (0002, sans DELETE), sauf la modification des
-- messages, retirée ici ; app_readonly : aucun.
-- La version est enregistrée dans schema_migrations par 20-migrate.sh.
-- =====================================================================

BEGIN;

CREATE TABLE support_requests (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  residence_id    uuid NOT NULL REFERENCES residences(id),
  created_by      uuid NOT NULL,
  kind            text NOT NULL CHECK (kind IN ('problem', 'suggestion')),
  subject         text NOT NULL CHECK (length(btrim(subject)) BETWEEN 1 AND 150),
  status          text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'closed')),
  author_unread   boolean NOT NULL DEFAULT false,
  admin_unread    boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now(),
  last_message_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT support_requests_author_fk
    FOREIGN KEY (residence_id, created_by) REFERENCES users (residence_id, id)
);
CREATE INDEX support_requests_author ON support_requests (created_by, last_message_at DESC);
CREATE INDEX support_requests_recent ON support_requests (last_message_at DESC);
CREATE INDEX support_requests_admin_unread ON support_requests (id) WHERE admin_unread;

CREATE TABLE support_messages (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id  uuid NOT NULL REFERENCES support_requests(id),
  author_id   uuid NOT NULL REFERENCES users(id),
  from_admin  boolean NOT NULL,
  body        text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 4000),
  created_at  timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX support_messages_request ON support_messages (request_id, created_at);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
    REVOKE UPDATE ON support_messages FROM app_user;
  END IF;
END $$;

COMMIT;
