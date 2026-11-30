// Journal d'audit : la personne visée par une ligne, affichée à côté de
// l'action (« a approuvé une absence de Marc Tremblay »).
//   user                      : le compte lui-même
//   absence                   : l'employé absent
//   vacation (droit annuel)   : l'employé (entity_id)
//   détail « user » (uuid)    : absence inscrite, ajustement, remplaçant
// Jamais un résident : le journal de la plateforme ne montre pas de dossier.
import { sql } from 'kysely';

export const auditTargetId = sql<string | null>`CASE
  WHEN l.entity = 'user' THEN l.entity_id
  WHEN l.entity = 'absence' THEN (SELECT a.user_id FROM absences a WHERE a.id = l.entity_id)
  WHEN l.entity = 'vacation' AND l.action = 'set_entitlement' THEN l.entity_id
  WHEN l.details->>'user' ~ '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$' THEN (l.details->>'user')::uuid
END`;

// Filtre par type d'élément : un type, ou plusieurs séparés par des virgules
// (« health_profile,medication,document »)
export const ENTITY_FILTER_PATTERN = '^[a-z_]{1,50}(,[a-z_]{1,50}){0,11}$';
export const entityList = (value: string) => value.split(',');
