// Contenu de l'export complet d'une résidence. Tout est lu dans une seule
// transaction « repeatable read » : l'export montre la résidence à un instant
// précis, même si l'équipe continue d'écrire pendant sa préparation.
//
//   LISEZ-MOI.txt               contenu, limites, comment ouvrir
//   index-residents.csv         numéro de dossier → résident
//   residents/0001/dossier.pdf  dossier complet, lisible sans l'application
//   residents/0001/acces.csv    qui a consulté ou modifié ce dossier
//   residents/0001/documents/   fichiers joints d'origine
//   registres/*.pdf             incidents, notes générales
//   registres/*.csv, *.json     toutes les tables (lib/residence-export/tables.ts)
//   messagerie/*.csv, *.json    annonces ; échanges entre employés si demandé
//   formations/                 fichiers des formations de la résidence, si demandé
//   inventaire.csv              taille et empreinte SHA-256 de chaque fichier
import { sql, type Transaction } from 'kysely';
import type { DB } from '../../db/types.js';
import { CSV_BOM, csvLine } from '../csv.js';
import type { Storage } from '../storage.js';
import { MAX_ARCHIVE_BYTES, ArchiveTooLarge, type Archive } from './archive.js';
import { generalNotesReport, incidentsReport, residentReport, type ReportContext } from './reports.js';
import { exportedTables, type ExportedTable } from './tables.js';

type Trx = Transaction<DB>;
type Row = Record<string, unknown>;

const BATCH = 1000;
const number = (n: number) => String(n).padStart(4, '0');

export interface BuildOptions {
  db: Trx;                       // transaction de la résidence (lib/rls.ts)
  storage: Storage;
  residenceId: string;
  exportedAt: Date;
  includeMessaging: boolean;
  includeTrainingFiles: boolean;
}

// Lecture par curseur : une table volumineuse (journal d'audit) n'est jamais
// entière en mémoire
let cursors = 0;
async function* rowsOf(db: Trx, table: ExportedTable, residenceId: string, columns: string[]): AsyncGenerator<Row[]> {
  const cursor = sql.id(`export_${++cursors}`);
  const order = sql.join([...columns.keys()].slice(0, 3).map((i) => sql.lit(i + 1)));
  await sql`DECLARE ${cursor} NO SCROLL CURSOR FOR
    SELECT ${sql.join(columns.map((c) => sql.ref(`t.${c}`)))} FROM ${sql.table(table.table)} AS t
    WHERE ${table.where(residenceId)} ORDER BY ${order}`.execute(db);
  try {
    for (;;) {
      const { rows } = await sql<Row>`FETCH ${sql.lit(BATCH)} FROM ${cursor}`.execute(db);
      if (rows.length) yield rows;
      if (rows.length < BATCH) break;
    }
  } finally {
    // Transaction déjà en erreur : le curseur disparaît avec elle
    await sql`CLOSE ${cursor}`.execute(db).catch(() => undefined);
  }
}

const plain = (value: unknown): unknown =>
  value instanceof Date ? value.toISOString() : value !== null && typeof value === 'object' ? JSON.stringify(value) : value;

export async function buildResidenceExport(archive: Archive, o: BuildOptions): Promise<{ residents: number; missingFiles: number }> {
  const { db, residenceId } = o;
  const residence = await db.selectFrom('residences').select(['name', 'type', 'timezone']).where('id', '=', residenceId).executeTakeFirstOrThrow();

  // Noms affichés à côté des identifiants : l'équipe et, pour l'assistance,
  // les administrateurs de la plateforme
  const people = await db.selectFrom('users').select(['id', 'first_name', 'last_name'])
    .where((eb) => eb.or([eb('residence_id', '=', residenceId), eb('residence_id', 'is', null)])).execute();
  const residents = await db.selectFrom('residents').select(['id', 'first_name', 'last_name', 'room', 'birth_date', 'status', 'admitted_at', 'left_at'])
    .where('residence_id', '=', residenceId).orderBy('last_name').orderBy('first_name').orderBy('id').execute();
  const names = new Map([...people, ...residents].map((p) => [p.id, `${p.first_name} ${p.last_name}`]));
  const categories = await db.selectFrom('note_categories').select(['id', 'label']).where('residence_id', '=', residenceId).execute();
  const context: ReportContext = {
    db, residenceId, residenceName: residence.name, timezone: residence.timezone, exportedAt: o.exportedAt,
    labels: new Map([...names, ...categories.map((c): [string, string] => [c.id, c.label])]),
    nameOf: (id) => (id && names.get(id)) || 'inconnu',
  };

  // Formations d'abord : trop volumineuses, l'export échoue tout de suite
  const trainingFiles = !o.includeTrainingFiles ? [] : await db.selectFrom('training_files as f')
    .innerJoin('trainings as t', 't.id', 'f.training_id')
    .select(['f.id', 'f.storage_key', 'f.file_name', 'f.size_bytes', 'f.title', 't.title as training'])
    .where('t.residence_id', '=', residenceId).where('f.status', '=', 'ready').where('f.removed_at', 'is', null)
    .orderBy('t.title').orderBy('f.position').orderBy('f.id').execute();
  if (trainingFiles.reduce((sum, f) => sum + Number(f.size_bytes), 0) > MAX_ARCHIVE_BYTES) {
    throw new ArchiveTooLarge('fichiers des formations trop volumineux');
  }

  // --- Dossiers des résidents
  await archive.add('index-residents.csv', CSV_BOM + csvLine(['Dossier', 'Nom', 'Prénom', 'Chambre', 'Naissance', 'État', 'Arrivée', 'Départ', 'Identifiant'])
    + residents.map((r, i) => csvLine([`residents/${number(i + 1)}`, r.last_name, r.first_name, r.room, r.birth_date,
      r.status === 'parti' ? 'Parti' : 'Présent', r.admitted_at, r.left_at, r.id])).join(''));
  for (const [i, resident] of residents.entries()) {
    const folder = `residents/${number(i + 1)}`;
    const documents = await db.selectFrom('resident_documents').select(['id', 'mime_type'])
      .where('residence_id', '=', residenceId).where('resident_id', '=', resident.id).orderBy('uploaded_at').orderBy('id').execute();
    const files = documents.map((d, n) => ({
      id: d.id, path: `documents/${number(n + 1)}.${d.mime_type === 'application/pdf' ? 'pdf' : d.mime_type === 'image/png' ? 'png' : 'jpg'}`,
    }));
    const { pdf, entities } = await residentReport(context, resident.id, files);
    await archive.add(`${folder}/dossier.pdf`, pdf);
    await archive.add(`${folder}/acces.csv`, accessLog(db, residenceId, entities, context.nameOf));
    for (const file of files) {
      const { content } = await db.selectFrom('resident_document_files').select('content')
        .where('document_id', '=', file.id).where('residence_id', '=', residenceId).executeTakeFirstOrThrow();
      await archive.add(`${folder}/${file.path}`, content, false);
    }
  }

  // --- Registres
  await archive.add('registres/incidents-registre.pdf', await incidentsReport(context, (id) => context.nameOf(id)));
  await archive.add('registres/notes-generales.pdf', await generalNotesReport(context));
  for (const table of exportedTables(o.includeMessaging)) {
    const { rows: meta } = await sql<{ name: string }>`SELECT attname AS name FROM pg_attribute
      WHERE attrelid = ${table.table}::regclass AND attnum > 0 AND NOT attisdropped ORDER BY attnum`.execute(db);
    const columns = meta.map((c) => c.name).filter((c) => !table.omit?.includes(c));
    const base = `${table.folder}/${table.file}`;
    await archive.add(`${base}.json`, jsonOf(rowsOf(db, table, residenceId, columns)));
    await archive.add(`${base}.csv`, csvOf(rowsOf(db, table, residenceId, columns), columns, names));
  }

  // --- Fichiers des formations
  const missing = new Set<string>();
  if (trainingFiles.length) {
    const paths = trainingFiles.map((f, i) => `formations/${number(i + 1)}${/\.[a-z0-9]{1,8}$/i.exec(f.file_name)?.[0].toLowerCase() ?? ''}`);
    for (const [i, f] of trainingFiles.entries()) {
      // Absent du stockage : signalé, sans priver la résidence du reste.
      // Toute autre erreur (réseau, droits) fait échouer l'export.
      const content = await o.storage.read(f.storage_key);
      if (content) await archive.add(paths[i]!, content, false);
      else missing.add(f.id);
    }
    await archive.add('formations/index.csv', CSV_BOM + csvLine(['Fichier', 'Formation', 'Titre', 'Nom d’origine', 'Identifiant'])
      + trainingFiles.map((f, i) => csvLine([missing.has(f.id) ? 'INTROUVABLE' : paths[i], f.training, f.title, f.file_name, f.id])).join(''));
  }

  await archive.add('LISEZ-MOI.txt', readme(residence.name, context, o, residents.length, missing.size));
  await archive.add('inventaire.csv', CSV_BOM + csvLine(['Fichier', 'Taille (octets)', 'SHA-256'])
    + archive.inventory.map((l) => csvLine([l.name, l.size, l.sha256])).join(''));
  return { residents: residents.length, missingFiles: missing.size };
}

async function* jsonOf(batches: AsyncIterable<Row[]>) {
  let first = true;
  yield '[';
  for await (const rows of batches) {
    yield rows.map((row) => {
      const line = `${first ? '' : ','}\n${JSON.stringify(row)}`;
      first = false;
      return line;
    }).join('');
  }
  yield '\n]\n';
}

// À droite de chaque identifiant de personne, son nom (« author_id_nom »)
async function* csvOf(batches: AsyncIterable<Row[]>, columns: string[], names: Map<string, string>) {
  const isPerson = (c: string) => /_by$/.test(c) || ['user_id', 'author_id', 'resident_id', 'assigned_to'].includes(c);
  yield CSV_BOM + csvLine(columns.flatMap((c) => isPerson(c) ? [c, `${c}_nom`] : [c]));
  for await (const rows of batches) {
    yield rows.map((row) => csvLine(columns.flatMap((c) =>
      isPerson(c) ? [row[c], names.get(String(row[c]))] : [plain(row[c])]))).join('');
  }
}

// Consultations et modifications d'un dossier, d'après le journal d'audit
async function* accessLog(db: Trx, residenceId: string, entities: Record<string, string[]>, nameOf: (id: string | null) => string) {
  yield CSV_BOM + csvLine(['Date (UTC)', 'Personne', 'Action', 'Élément', 'Identifiant de l’élément']);
  const sources = Object.entries(entities).filter(([, ids]) => ids.length);
  // Un type à la fois : chaque requête suit l'index (entity, entity_id)
  for (const [entity, all] of sources) {
    for (let start = 0; start < all.length; start += BATCH) {
      const rows = await db.selectFrom('audit_log').select(['at', 'user_id', 'action', 'entity', 'entity_id'])
        .where('residence_id', '=', residenceId).where('entity', '=', entity).where('entity_id', 'in', all.slice(start, start + BATCH))
        .orderBy('at').orderBy('id').execute();
      yield rows.map((r) => csvLine([r.at.toISOString(), r.user_id ? nameOf(r.user_id) : '', r.action, r.entity, r.entity_id])).join('');
    }
  }
}

function readme(name: string, c: ReportContext, o: BuildOptions, residents: number, missing: number): string {
  const when = c.exportedAt.toLocaleString('fr-CA', { timeZone: c.timezone, dateStyle: 'long', timeStyle: 'short' });
  return `${[
    `EXPORT COMPLET – ${name}`,
    `Données au ${when} (${c.timezone}). ${residents} dossier(s) de résident.`,
    '',
    'CONFIDENTIEL : ces fichiers contiennent des renseignements de santé et des',
    'renseignements personnels. Gardez-les chiffrés, dans un endroit à accès limité.',
    '',
    'CONTENU',
    '- index-residents.csv : quel dossier correspond à quel résident.',
    '- residents/ : pour chaque résident, présent ou parti, dossier.pdf (dossier complet),',
    '  acces.csv (qui a consulté ou modifié le dossier) et documents/ (fichiers joints d’origine).',
    '- registres/ : registre des incidents et notes générales en PDF ; toutes les données en',
    '  CSV (Excel) et en JSON (pour les reprendre dans un autre logiciel).',
    `- messagerie/ : ${o.includeMessaging ? 'annonces et échanges entre employés.' : 'annonces de la direction seulement. Les échanges entre employés n’ont PAS été demandés.'}`,
    `- formations/ : ${o.includeTrainingFiles ? 'fichiers des formations créées par la résidence, s’il y en a.' : 'PAS demandé (fichiers des formations créées par la résidence).'}`,
    ...(missing ? [`  ATTENTION : ${missing} fichier(s) introuvable(s) dans le stockage, marqué(s) INTROUVABLE dans formations/index.csv.`] : []),
    '- inventaire.csv : taille et empreinte SHA-256 de chaque fichier, pour vérifier que rien ne manque.',
    '',
    'À SAVOIR',
    '- Les heures des PDF sont celles de la résidence ; celles des CSV et des JSON sont en temps universel (UTC).',
    '- Les PDF remplacent les caractères rares (emoji) par « ? » ; le texte exact est dans les JSON.',
    '- Dans les CSV, une cellule qui commence par = + - ou @ est précédée d’une apostrophe, pour',
    '  qu’Excel ne l’exécute pas comme une formule.',
    '',
    'NON INCLUS',
    '- Les mots de passe et autres secrets de connexion.',
    '- Les demandes aux administrateurs de la plateforme : elles sont privées pour leur auteur.',
    '- Les fichiers des formations du catalogue de la plateforme, qui ne viennent pas de la résidence.',
  ].join('\r\n')}\r\n`;
}
