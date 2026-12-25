// PDF lisibles sans l'application : un dossier par résident, le registre des
// incidents, et les notes générales (celles qui ne visent aucun résident).
import type { Transaction } from 'kysely';
import type { DB } from '../../db/types.js';
import { isAccident, reference } from '../../routes/incidents.js';
import { Report } from './pdf.js';

type Trx = Transaction<DB>;

export interface ReportContext {
  db: Trx;
  residenceId: string;
  residenceName: string;
  timezone: string;
  exportedAt: Date;
  nameOf: (id: string | null) => string;   // employé, intervenant, administrateur ou résident
  labels: Map<string, string>;             // noms des personnes et des catégories, par identifiant
}

const CARE_LEVELS: Record<string, string> = {
  A: 'A – Prolonger la vie par tous les soins nécessaires', B: 'B – Prolonger la vie par des soins limités',
  C: 'C – Assurer le confort en priorité', D: 'D – Assurer le confort uniquement',
};
const MOBILITIES: Record<string, string> = {
  autonomous: 'Autonome', aid: 'Aide technique (canne, marchette)', assisted: 'Aide d’une personne',
  wheelchair: 'Fauteuil roulant', bedridden: 'Alité',
};
const ROUTES: Record<string, string> = {
  oral: 'Par la bouche', sublingual: 'Sous la langue', topical: 'Sur la peau', inhaled: 'Inhalée', ophthalmic: 'Dans l’œil',
  otic: 'Dans l’oreille', nasal: 'Dans le nez', rectal: 'Rectale', transdermal: 'Timbre', injection: 'Injection', other: 'Autre',
};
const OUTCOMES: Record<string, string> = { given: 'Donné', refused: 'Refusé', held: 'Retenu', missed: 'Omis' };
const APPOINTMENTS: Record<string, string> = {
  medical: 'Médical', transport: 'Transport', visite: 'Visite', activite: 'Activité', reunion: 'Réunion', autre: 'Autre',
};
const DOCUMENTS: Record<string, string> = {
  prescription: 'Ordonnance', result: 'Résultat', letter: 'Lettre', consent: 'Consentement', care_level: 'Niveau de soins', other: 'Autre',
};
const INCIDENTS: Record<string, string> = {
  fall: 'Chute', medication: 'Médicament', behaviour: 'Comportement, agression', wandering: 'Fugue, errance', injury: 'Blessure',
  choking: 'Étouffement', equipment: 'Matériel, lieux', care: 'Soins', other: 'Autre',
};
const INCIDENT_STATUS: Record<string, string> = { declared: 'Déclaré', reviewing: 'En analyse', closed: 'Fermé', cancelled: 'Annulé' };
// Champs des anciennes versions (jsonb) : nom technique → libellé
const FIELDS: Record<string, string> = {
  description: 'Description', intervention: 'Intervention', occurred_at: 'Date', resident_id: 'Résident', category_id: 'Catégorie',
  is_priority: 'Prioritaire', is_positive: 'Positive', name: 'Nom', dose: 'Dose', route: 'Voie', times: 'Heures', as_needed: 'Au besoin',
  instructions: 'Consignes', prescriber: 'Prescripteur', start_date: 'Début', end_date: 'Fin', allergies: 'Allergies',
  diagnoses: 'Diagnostics', physician: 'Médecin', pharmacy: 'Pharmacie', care_level: 'Niveau de soins', cpr: 'Réanimation',
  care_level_date: 'Date du formulaire', mobility: 'Mobilité', diet: 'Régime', fall_risk: 'Risque de chute',
  wandering_risk: 'Risque de fugue', swallowing_risk: 'Risque de dysphagie', other_alerts: 'Autres alertes', location: 'Lieu',
  type: 'Type', severity: 'Gravité', immediate_actions: 'Mesures immédiates', consequences: 'Conséquences', witnesses: 'Témoins',
  analysis: 'Analyse', preventive_measures: 'Mesures de prévention',
};

function groupBy<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const group = groups.get(key(row));
    if (group) group.push(row);
    else groups.set(key(row), [row]);
  }
  return groups;
}

const yesNo = (value: boolean | null) => value === null ? null : value ? 'Oui' : 'Non';

function formatters({ timezone, labels }: Pick<ReportContext, 'timezone' | 'labels'>) {
  const at = (d: Date | null) => d ? d.toLocaleString('sv-SE', { timeZone: timezone }).slice(0, 16) : null;
  // Ancienne version : seulement les champs remplis
  const previous = (value: unknown) => Object.entries((value ?? {}) as Record<string, unknown>)
    .filter(([, v]) => v !== null && v !== '' && v !== false)
    .map(([k, v]) => `${FIELDS[k] ?? k} : ${v === true ? 'Oui' : Array.isArray(v) ? v.join(', ') : labels.get(String(v)) ?? String(v)}`).join(' ; ');
  return { at, previous };
}

const footer = (c: ReportContext, what: string) =>
  `${c.residenceName} – ${what} – exporté le ${formatters(c).at(c.exportedAt)}`;

// --- Incidents ----------------------------------------------------------
type IncidentFilter = { residentId?: string };

async function writeIncidents(report: Report, c: ReportContext, filter: IncidentFilter, residentName?: (id: string) => string) {
  const { at, previous } = formatters(c);
  let query = c.db.selectFrom('incidents').selectAll().where('residence_id', '=', c.residenceId);
  if (filter.residentId) query = query.where('resident_id', '=', filter.residentId);
  const incidents = await query.orderBy('year').orderBy('number').execute();
  const versions = groupBy(incidents.length === 0 ? [] : await c.db.selectFrom('incident_versions').selectAll()
    .where('residence_id', '=', c.residenceId).where('incident_id', 'in', incidents.map((i) => i.id)).orderBy('edited_at').execute(),
  (v) => v.incident_id);
  if (!incidents.length) await report.text('Aucun.');
  for (const i of incidents) {
    await report.item(`${reference(i.year, i.number)} – ${at(i.occurred_at)} – ${INCIDENTS[i.type] ?? i.type} – gravité ${i.severity} (${isAccident(i.severity) ? 'accident' : 'incident'})`, [
      ['Résident', residentName && i.resident_id ? residentName(i.resident_id) : null],
      ['État', INCIDENT_STATUS[i.status]],
      ['Lieu', i.location],
      ['Description', i.description],
      ['Mesures immédiates', i.immediate_actions],
      ['Conséquences', i.consequences],
      ['Témoins', i.witnesses],
      ['Famille avisée', [at(i.family_notified_at), i.family_notified_whom].filter(Boolean).join(', ')],
      ['Médecin ou infirmière avisé', at(i.physician_notified_at)],
      ['Déclaré', `${at(i.declared_at)} par ${c.nameOf(i.declared_by)}`],
      ['Analyse', i.analysis],
      ['Mesures de prévention', i.preventive_measures],
      ['Fermé', i.closed_at && `${at(i.closed_at)} par ${c.nameOf(i.closed_by)}`],
      ['Annulé', i.cancelled_at && `${at(i.cancelled_at)} par ${c.nameOf(i.cancelled_by)}, motif : ${i.cancel_reason}`],
      ...(versions.get(i.id) ?? []).map((v): [string, string] =>
        [`Version précédente (modifiée ${at(v.edited_at)} par ${c.nameOf(v.edited_by)})`, previous(v.previous)]),
    ]);
  }
}

export async function incidentsReport(c: ReportContext, residentName: (id: string) => string): Promise<Uint8Array> {
  const report = await Report.create('Registre des incidents et accidents', footer(c, 'Registre des incidents'));
  await report.title('Registre des incidents et accidents', c.residenceName);
  await writeIncidents(report, c, {}, residentName);
  return report.save();
}

// --- Notes et suivis ----------------------------------------------------
async function writeNotes(report: Report, c: ReportContext, residentId: string | null): Promise<string[]> {
  const { at, previous } = formatters(c);
  const notes = await c.db.selectFrom('notes as n').innerJoin('note_categories as k', 'k.id', 'n.category_id')
    .select(['n.id', 'n.occurred_at', 'n.author_id', 'n.description', 'n.intervention', 'n.is_priority', 'n.status', 'n.cancel_reason',
      'n.cancelled_at', 'n.cancelled_by', 'k.label'])
    .where('n.residence_id', '=', c.residenceId).where('n.resident_id', residentId ? '=' : 'is', residentId)
    .orderBy('n.occurred_at').orderBy('n.id').execute();
  if (!notes.length) await report.text('Aucune.');
  // Par lots : la liste des identifiants d'une requête reste courte
  for (let start = 0; start < notes.length; start += 1000) {
    const batch = notes.slice(start, start + 1000);
    const ids = batch.map((n) => n.id);
    const versions = groupBy(await c.db.selectFrom('note_versions').selectAll().where('residence_id', '=', c.residenceId)
      .where('note_id', 'in', ids).orderBy('edited_at').execute(), (v) => v.note_id);
    const followUps = groupBy(await c.db.selectFrom('follow_ups').selectAll().where('residence_id', '=', c.residenceId)
      .where('note_id', 'in', ids).orderBy('created_at').execute(), (f) => f.note_id);
    for (const n of batch) {
      await report.item(`${at(n.occurred_at)} – ${n.label} – ${c.nameOf(n.author_id)}${n.is_priority ? ' – PRIORITAIRE' : ''}${n.status === 'annulee' ? ' – ANNULÉE' : ''}`, [
        ['', n.description],
        ['Intervention', n.intervention],
        ['Annulée', n.cancelled_at && `${at(n.cancelled_at)} par ${c.nameOf(n.cancelled_by)}, motif : ${n.cancel_reason}`],
        ...(followUps.get(n.id) ?? []).map((f): [string, string] => ['Suivi', [
          f.description, f.assigned_to && `confié à ${c.nameOf(f.assigned_to)}`, f.due_at && `échéance ${at(f.due_at)}`,
          f.closed_at ? `fait ${at(f.closed_at)} par ${c.nameOf(f.closed_by)}` : 'ouvert', f.closing_note,
        ].filter(Boolean).join(' – ')]),
        ...(versions.get(n.id) ?? []).map((v): [string, string] =>
          [`Version précédente (corrigée ${at(v.edited_at)} par ${c.nameOf(v.edited_by)})`, previous(v.previous)]),
      ]);
    }
  }
  return notes.map((n) => n.id);
}

export async function generalNotesReport(c: ReportContext): Promise<Uint8Array> {
  const report = await Report.create('Notes générales', footer(c, 'Notes générales'));
  await report.title('Notes générales du journal', `${c.residenceName} – notes qui ne visent aucun résident`);
  await writeNotes(report, c, null);
  return report.save();
}

// --- Dossier d'un résident ----------------------------------------------
export interface ResidentFile { id: string; path: string }   // document joint et son nom dans l'export

export async function residentReport(c: ReportContext, residentId: string, files: ResidentFile[]) {
  const { db, residenceId } = c;
  const { at, previous } = formatters(c);
  const r = await db.selectFrom('residents').selectAll().where('residence_id', '=', residenceId).where('id', '=', residentId)
    .executeTakeFirstOrThrow();
  const name = `${r.first_name} ${r.last_name}`;
  const report = await Report.create(`Dossier de ${name}`, footer(c, `Dossier de ${name}`));
  await report.title(name, `Dossier du résident – ${c.residenceName}`);

  await report.heading('Fiche');
  await report.field('Date de naissance', r.birth_date);
  await report.field('Chambre', r.room);
  await report.field('État', r.status === 'parti' ? 'Parti' : 'Présent');
  await report.field('Arrivée', r.admitted_at);
  await report.field('Départ', r.left_at);
  await report.field('Contact d’urgence', r.emergency_contact);
  await report.field('Consignes particulières', r.special_instructions);
  await report.field('Notes réservées (infirmière, responsable)', r.restricted_notes);
  const intervenants = await db.selectFrom('resident_intervenants').selectAll()
    .where('residence_id', '=', residenceId).where('resident_id', '=', residentId).orderBy('assigned_at').execute();
  for (const i of intervenants) {
    await report.field('Intervenant externe', `${c.nameOf(i.user_id)}, du ${at(i.assigned_at)}${i.ended_at ? ` au ${at(i.ended_at)}` : ''}`);
  }

  await report.heading('Profil de santé');
  const h = await db.selectFrom('health_profiles').selectAll()
    .where('residence_id', '=', residenceId).where('resident_id', '=', residentId).executeTakeFirst();
  if (!h) await report.text('Aucun profil.');
  else {
    await report.field('Allergies', h.allergies);
    await report.field('Diagnostics', h.diagnoses);
    await report.field('Médecin', h.physician);
    await report.field('Pharmacie', h.pharmacy);
    await report.field('Niveau de soins', h.care_level && CARE_LEVELS[h.care_level]);
    await report.field('Réanimation', yesNo(h.cpr));
    await report.field('Date du formulaire', h.care_level_date);
    await report.field('Mobilité', h.mobility && MOBILITIES[h.mobility]);
    await report.field('Régime', h.diet);
    await report.field('Risque de chute', yesNo(h.fall_risk));
    await report.field('Risque de fugue', yesNo(h.wandering_risk));
    await report.field('Risque de dysphagie', yesNo(h.swallowing_risk));
    await report.field('Autres alertes', h.other_alerts);
    await report.field('Dernière modification', `${at(h.updated_at)} par ${c.nameOf(h.updated_by)}`);
    const versions = await db.selectFrom('health_profile_versions').selectAll()
      .where('residence_id', '=', residenceId).where('resident_id', '=', residentId).orderBy('edited_at').execute();
    for (const v of versions) {
      await report.item(`Version ${v.version}, remplacée ${at(v.edited_at)} par ${c.nameOf(v.edited_by)}`, [['', previous(v.previous)]]);
    }
  }

  await report.heading('Médicaments');
  const medications = await db.selectFrom('medications').selectAll()
    .where('residence_id', '=', residenceId).where('resident_id', '=', residentId).orderBy('start_date').orderBy('name').execute();
  const medicationVersions = groupBy(medications.length === 0 ? [] : await db.selectFrom('medication_versions').selectAll()
    .where('residence_id', '=', residenceId).where('medication_id', 'in', medications.map((m) => m.id)).orderBy('edited_at').execute(),
  (v) => v.medication_id);
  if (!medications.length) await report.text('Aucun.');
  for (const m of medications) {
    await report.item(`${m.name} – ${m.dose}${m.status === 'stopped' ? ' – CESSÉ' : ''}`, [
      ['Voie', ROUTES[m.route]],
      ['Heures', m.as_needed ? 'Au besoin' : (m.times ?? []).join(', ')],
      ['Consignes', m.instructions],
      ['Prescripteur', m.prescriber],
      ['Période', `du ${m.start_date}${m.end_date ? ` au ${m.end_date}` : ''}`],
      ['Cessé', m.stopped_at && `${at(m.stopped_at)} par ${c.nameOf(m.stopped_by)}, motif : ${m.stop_reason}`],
      ...(medicationVersions.get(m.id) ?? []).map((v): [string, string] =>
        [`Version précédente (modifiée ${at(v.edited_at)} par ${c.nameOf(v.edited_by)})`, previous(v.previous)]),
    ]);
  }

  await report.heading('Administration des médicaments');
  const medicationName = new Map(medications.map((m) => [m.id, `${m.name} ${m.dose}`]));
  const doses = await db.selectFrom('medication_administrations').selectAll()
    .where('residence_id', '=', residenceId).where('resident_id', '=', residentId).orderBy('given_at').orderBy('id').execute();
  if (!doses.length) await report.text('Aucune.');
  for (const d of doses) {
    await report.field(at(d.given_at)!, [
      medicationName.get(d.medication_id), OUTCOMES[d.outcome], d.scheduled_for && `prévu ${at(d.scheduled_for)}`,
      c.nameOf(d.recorded_by), d.reason && `motif : ${d.reason}`, d.comment,
      d.cancelled_at && `INSCRIPTION ANNULÉE ${at(d.cancelled_at)} par ${c.nameOf(d.cancelled_by)}, motif : ${d.cancel_reason}`,
    ].filter(Boolean).join(' – '));
  }

  await report.heading('Documents joints');
  const documents = await db.selectFrom('resident_documents').selectAll()
    .where('residence_id', '=', residenceId).where('resident_id', '=', residentId).orderBy('uploaded_at').orderBy('id').execute();
  const pathOf = new Map(files.map((f) => [f.id, f.path]));
  if (!documents.length) await report.text('Aucun.');
  for (const d of documents) {
    await report.item(d.title, [
      ['Fichier', `${pathOf.get(d.id)} (nom d’origine : ${d.file_name})`],
      ['Type', DOCUMENTS[d.category]],
      ['Date du document', d.document_date],
      ['Ajouté', `${at(d.uploaded_at)} par ${c.nameOf(d.uploaded_by)}`],
      ['Archivé', d.archived_at && `${at(d.archived_at)} par ${c.nameOf(d.archived_by)}, motif : ${d.archive_reason}`],
    ]);
  }

  await report.heading('Rendez-vous');
  const appointments = await db.selectFrom('appointments').selectAll()
    .where('residence_id', '=', residenceId).where('resident_id', '=', residentId).orderBy('starts_at').execute();
  if (!appointments.length) await report.text('Aucun.');
  for (const a of appointments) {
    await report.item(`${at(a.starts_at)}${a.ends_at ? ` à ${at(a.ends_at)}` : ''} – ${a.title}${a.status === 'annule' ? ' – ANNULÉ' : ''}`, [
      ['Type', APPOINTMENTS[a.kind]],
      ['Lieu', a.location],
      ['Détails', a.details],
      ['Annulé', a.cancelled_at && `${at(a.cancelled_at)} par ${c.nameOf(a.cancelled_by)}, motif : ${a.cancel_reason}`],
    ]);
  }

  await report.heading('Incidents et accidents');
  await writeIncidents(report, c, { residentId });

  await report.heading('Notes et suivis');
  const noteIds = await writeNotes(report, c, residentId);

  return {
    pdf: await report.save(),
    // Éléments du dossier, pour retrouver qui les a consultés (acces.csv)
    entities: {
      resident: [residentId],
      health_profile: [residentId],
      note: noteIds,
      medication: medications.map((m) => m.id),
      medication_administration: doses.map((d) => d.id),
      document: documents.map((d) => d.id),
      appointment: appointments.map((a) => a.id),
      incident: (await db.selectFrom('incidents').select('id').where('residence_id', '=', residenceId)
        .where('resident_id', '=', residentId).execute()).map((i) => i.id),
    },
  };
}
