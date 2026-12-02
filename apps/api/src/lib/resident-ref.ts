// Résident de la résidence de l'utilisateur, pour les routes du dossier de
// santé (profil, médicaments, documents, incidents).
import { Type } from '@fastify/type-provider-typebox';
import { badRequest, notFound } from './errors.js';
import type { Db } from './note-view.js';
import { Nullable } from './schemas.js';

export const ResidentRef = Type.Object({
  id: Type.String(), firstName: Type.String(), lastName: Type.String(), room: Nullable(Type.String()),
});

export async function loadResidentRef(db: Db, residenceId: string, id: string, invalid = false) {
  const row = await db.selectFrom('residents').select(['id', 'first_name', 'last_name', 'room', 'status'])
    .where('id', '=', id).where('residence_id', '=', residenceId).executeTakeFirst();
  if (!row) throw invalid ? badRequest('invalid_resident', 'Résident inconnu.') : notFound('Résident introuvable.');
  return row;
}

export const toResidentRef = (r: { id: string; first_name: string; last_name: string; room: string | null }) =>
  ({ id: r.id, firstName: r.first_name, lastName: r.last_name, room: r.room });

// Personne (auteur, modification) à partir de colonnes préfixées
export const personOf = (id: string | null, first: string | null, last: string | null) =>
  id ? { id, firstName: first!, lastName: last! } : null;
