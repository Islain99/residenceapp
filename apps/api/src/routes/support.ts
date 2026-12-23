// Écrire aux administrateurs de la plateforme : signaler un problème ou faire
// une proposition, puis suivre la réponse (migration 0023).
//
//   Résidence (tous les rôles ; chacun ne voit que ses propres demandes)
//     GET  /support-requests                 mes demandes, les plus récentes d'abord
//     GET  /support-requests/summary         nombre de demandes avec du nouveau
//     GET  /support-requests/:id             la demande et ses messages
//     POST /support-requests                 { kind, subject, body }
//     POST /support-requests/:id/messages    { body } ; rouvre une demande fermée
//     POST /support-requests/:id/read        marquer comme lue
//   Plateforme (admin, super admin ; toutes les résidences)
//     GET  /platform/support-requests        ?status=active|closed|all &kind &residenceId
//     GET  /platform/support-requests/summary
//     GET  /platform/support-requests/:id
//     POST /platform/support-requests/:id/messages   répondre (« ouverte » → « en cours »)
//     PATCH /platform/support-requests/:id   { status }
//     POST /platform/support-requests/:id/read
//
// Une demande est privée : la responsable de la résidence ne la voit pas, et
// elle ne figure pas au journal d'audit de la résidence mais à celui de la
// plateforme (sans son contenu). Refusée aussi en accès d'assistance (auth.ts).
import { Type, type FastifyPluginAsyncTypebox, type Static, type TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import { sql } from 'kysely';
import { authenticate, PLATFORM_ROLES, requireRole, residenceOf } from '../auth.js';
import type { Db } from '../db/index.js';
import { audit } from '../lib/audit.js';
import { notFound } from '../lib/errors.js';
import { pushIn } from '../lib/locale.js';
import { transaction } from '../lib/rls.js';
import { IdParams, Nullable, Person, Uuid } from '../lib/schemas.js';

const Kind = Type.Union([Type.Literal('problem'), Type.Literal('suggestion')]);
const Status = Type.Union([Type.Literal('open'), Type.Literal('in_progress'), Type.Literal('closed')]);
// Texte obligatoire : au moins un caractère visible
const Written = (max: number) => Type.String({ minLength: 1, maxLength: max, pattern: '\\S' });
const MessageBody = Type.Object({ body: Written(4000) });

const Summary = Type.Object({
  id: Type.String(),
  kind: Kind,
  subject: Type.String(),
  status: Status,
  unread: Type.Boolean(),            // du nouveau pour la personne connectée
  createdAt: Type.String(),
  lastMessageAt: Type.String(),
  author: Type.Intersect([Person, Type.Object({ role: Type.String() })]),
  residence: Type.Object({ id: Type.String(), name: Type.String() }),
});
const Detail = Type.Intersect([Summary, Type.Object({
  messages: Type.Array(Type.Object({
    id: Type.String(), body: Type.String(), createdAt: Type.String(), fromAdmin: Type.Boolean(), author: Person,
  })),
})]);
const Page = Type.Object({ items: Type.Array(Summary), nextOffset: Nullable(Type.Integer()) });
const Paging = {
  limit: Type.Integer({ minimum: 1, maximum: 100, default: 30 }),
  offset: Type.Integer({ minimum: 0, maximum: 100_000, default: 0 }),
};
const Unread = Type.Object({ unread: Type.Integer() });

type Side = 'author' | 'admin';
const unreadColumn = (side: Side) => (side === 'admin' ? 'admin_unread' as const : 'author_unread' as const);

const requestQuery = (db: Db) => db.selectFrom('support_requests as s')
  .innerJoin('users as u', 'u.id', 's.created_by')
  .innerJoin('residences as r', 'r.id', 's.residence_id')
  .select(['s.id', 's.kind', 's.subject', 's.status', 's.author_unread', 's.admin_unread', 's.created_at', 's.last_message_at',
    'u.id as user_id', 'u.first_name', 'u.last_name', 'u.role', 'r.id as rid', 'r.name as rname']);

type Row = Awaited<ReturnType<ReturnType<typeof requestQuery>['executeTakeFirstOrThrow']>>;

const toSummary = (row: Row, side: Side): Static<typeof Summary> => ({
  id: row.id,
  kind: row.kind as Static<typeof Kind>,
  subject: row.subject,
  status: row.status as Static<typeof Status>,
  unread: row[unreadColumn(side)],
  createdAt: row.created_at.toISOString(),
  lastMessageAt: row.last_message_at.toISOString(),
  author: { id: row.user_id, firstName: row.first_name, lastName: row.last_name, role: row.role },
  residence: { id: row.rid, name: row.rname },
});

function toPage(rows: Row[], side: Side, { limit, offset }: { limit: number; offset: number }) {
  return {
    items: rows.slice(0, limit).map((row) => toSummary(row, side)),
    nextOffset: rows.length > limit ? offset + limit : null,
  };
}

// authorId : limite à ses propres demandes (404 sinon) ; null : administration
async function detail(db: Db, id: string, authorId: string | null) {
  let query = requestQuery(db).where('s.id', '=', id);
  if (authorId) query = query.where('s.created_by', '=', authorId);
  const row = await query.executeTakeFirst();
  if (!row) throw notFound('Demande introuvable.');
  const messages = await db.selectFrom('support_messages as m')
    .innerJoin('users as u', 'u.id', 'm.author_id')
    .select(['m.id', 'm.body', 'm.created_at', 'm.from_admin', 'u.id as user_id', 'u.first_name', 'u.last_name'])
    .where('m.request_id', '=', id).orderBy('m.created_at').orderBy('m.id').execute();
  return {
    ...toSummary(row, authorId ? 'author' : 'admin'),
    messages: messages.map((m) => ({
      id: m.id, body: m.body, createdAt: m.created_at.toISOString(), fromAdmin: m.from_admin,
      author: { id: m.user_id, firstName: m.first_name, lastName: m.last_name },
    })),
  };
}

const supportRoutes: FastifyPluginAsyncTypebox = async (app) => {
  // Avis aux administrateurs actifs : après le COMMIT, sans contenu
  const notifyAdmins = (requestId: string, isNew: boolean) => app.notifier.later(async (db) => {
    const admins = await db.selectFrom('users').select('id')
      .where('role', 'in', [...PLATFORM_ROLES]).where('is_active', '=', true).execute();
    app.notifier.notify(admins.map((a) => a.id), null, {
      text: pushIn((t) => (isNew ? t.supportNew : t.supportFollowUp)),
      url: `/plateforme/demandes/${requestId}`, tag: `support-${requestId}`,
    });
  });

  // ------------------------------------------------------------ Résidence
  await app.register(async (own) => {
    own.addHook('preHandler', authenticate);
    const typed = own.withTypeProvider<TypeBoxTypeProvider>();

    typed.get('/support-requests', {
      schema: { querystring: Type.Object(Paging), response: { 200: Page } },
    }, async (request) => {
      const { limit, offset } = request.query;
      const rows = await requestQuery(request.db)
        .where('s.residence_id', '=', residenceOf(request)).where('s.created_by', '=', request.user.sub)
        .orderBy('s.last_message_at', 'desc').orderBy('s.id').limit(limit + 1).offset(offset).execute();
      return toPage(rows, 'author', request.query);
    });

    typed.get('/support-requests/summary', { schema: { response: { 200: Unread } } }, async (request) => {
      residenceOf(request);
      const row = await request.db.selectFrom('support_requests').select((c) => c.fn.countAll<string>().as('n'))
        .where('created_by', '=', request.user.sub).where('author_unread', '=', true).executeTakeFirstOrThrow();
      return { unread: Number(row.n) };
    });

    typed.get('/support-requests/:id', {
      schema: { params: IdParams, response: { 200: Detail } },
    }, async (request) => {
      residenceOf(request);
      return detail(request.db, request.params.id, request.user.sub);
    });

    typed.post('/support-requests', {
      config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
      schema: {
        body: Type.Object({ kind: Kind, subject: Written(150), body: Written(4000) }),
        response: { 201: Detail },
      },
    }, async (request, reply) => {
      const { db } = request;
      const { kind, subject, body } = request.body;
      const residenceId = residenceOf(request);
      const id = await transaction(db, async (trx) => {
        const created = await trx.insertInto('support_requests')
          .values({ residence_id: residenceId, created_by: request.user.sub, kind, subject: subject.trim() })
          .returning('id').executeTakeFirstOrThrow();
        await trx.insertInto('support_messages')
          .values({ request_id: created.id, author_id: request.user.sub, from_admin: false, body: body.trim() }).execute();
        await audit(trx, {
          action: 'create', entity: 'support_request', entityId: created.id, userId: request.user.sub,
          details: { kind }, ip: request.ip,
        });
        return created.id;
      });
      notifyAdmins(id, true);
      return reply.code(201).send(await detail(db, id, request.user.sub));
    });

    typed.post('/support-requests/:id/messages', {
      config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
      schema: { params: IdParams, body: MessageBody, response: { 201: Detail } },
    }, async (request, reply) => {
      const { db } = request;
      residenceOf(request);
      const { id } = request.params;
      await transaction(db, async (trx) => {
        const updated = await trx.updateTable('support_requests').set({
          admin_unread: true, last_message_at: sql<Date>`now()`,
          // Écrire de nouveau rouvre une demande fermée
          status: sql<string>`CASE WHEN status = 'closed' THEN 'open' ELSE status END`,
        }).where('id', '=', id).where('created_by', '=', request.user.sub).returning('id').executeTakeFirst();
        if (!updated) throw notFound('Demande introuvable.');
        await trx.insertInto('support_messages')
          .values({ request_id: id, author_id: request.user.sub, from_admin: false, body: request.body.body.trim() }).execute();
      });
      notifyAdmins(id, false);
      return reply.code(201).send(await detail(db, id, request.user.sub));
    });

    typed.post('/support-requests/:id/read', { schema: { params: IdParams } }, async (request, reply) => {
      residenceOf(request);
      await request.db.updateTable('support_requests').set({ author_unread: false })
        .where('id', '=', request.params.id).where('created_by', '=', request.user.sub).execute();
      return reply.code(204).send();
    });
  });

  // ------------------------------------------------------------ Plateforme
  await app.register(async (platform) => {
    platform.addHook('preHandler', requireRole('admin'));
    const typed = platform.withTypeProvider<TypeBoxTypeProvider>();

    typed.get('/platform/support-requests', {
      schema: {
        querystring: Type.Object({
          ...Paging,
          status: Type.Union([Type.Literal('active'), Type.Literal('closed'), Type.Literal('all')], { default: 'active' }),
          kind: Type.Optional(Kind),
          residenceId: Type.Optional(Uuid),
        }),
        response: { 200: Page },
      },
    }, async (request) => {
      const { limit, offset, status, kind, residenceId } = request.query;
      let query = requestQuery(request.db);
      if (status !== 'all') query = query.where('s.status', status === 'closed' ? '=' : '<>', 'closed');
      if (kind) query = query.where('s.kind', '=', kind);
      if (residenceId) query = query.where('s.residence_id', '=', residenceId);
      const rows = await query.orderBy('s.last_message_at', 'desc').orderBy('s.id').limit(limit + 1).offset(offset).execute();
      return toPage(rows, 'admin', request.query);
    });

    typed.get('/platform/support-requests/summary', { schema: { response: { 200: Unread } } }, async (request) => {
      const row = await request.db.selectFrom('support_requests').select((c) => c.fn.countAll<string>().as('n'))
        .where('admin_unread', '=', true).executeTakeFirstOrThrow();
      return { unread: Number(row.n) };
    });

    typed.get('/platform/support-requests/:id', {
      schema: { params: IdParams, response: { 200: Detail } },
    }, async (request) => detail(request.db, request.params.id, null));

    typed.post('/platform/support-requests/:id/messages', {
      schema: { params: IdParams, body: MessageBody, response: { 201: Detail } },
    }, async (request, reply) => {
      const { id } = request.params;
      const author = await transaction(request.db, async (trx) => {
        const updated = await trx.updateTable('support_requests').set({
          author_unread: true, admin_unread: false, last_message_at: sql<Date>`now()`,
          status: sql<string>`CASE WHEN status = 'open' THEN 'in_progress' ELSE status END`,
        }).where('id', '=', id).returning('created_by').executeTakeFirst();
        if (!updated) throw notFound('Demande introuvable.');
        await trx.insertInto('support_messages')
          .values({ request_id: id, author_id: request.user.sub, from_admin: true, body: request.body.body.trim() }).execute();
        await audit(trx, { action: 'reply', entity: 'support_request', entityId: id, userId: request.user.sub, ip: request.ip });
        return updated.created_by;
      });
      app.notifier.notify([author], null, {
        text: pushIn((t) => t.supportReply), url: `/contact/${id}`, tag: `support-${id}`,
      });
      return reply.code(201).send(await detail(request.db, id, null));
    });

    typed.patch('/platform/support-requests/:id', {
      schema: { params: IdParams, body: Type.Object({ status: Status }), response: { 200: Detail } },
    }, async (request) => {
      const { id } = request.params;
      const { status } = request.body;
      await transaction(request.db, async (trx) => {
        const current = await trx.selectFrom('support_requests').select('status').where('id', '=', id).forUpdate().executeTakeFirst();
        if (!current) throw notFound('Demande introuvable.');
        if (current.status === status) return;
        await trx.updateTable('support_requests').set({ status, author_unread: true }).where('id', '=', id).execute();
        await audit(trx, {
          action: 'update', entity: 'support_request', entityId: id, userId: request.user.sub,
          details: { from: current.status, to: status }, ip: request.ip,
        });
      });
      return detail(request.db, id, null);
    });

    typed.post('/platform/support-requests/:id/read', { schema: { params: IdParams } }, async (request, reply) => {
      await request.db.updateTable('support_requests').set({ admin_unread: false }).where('id', '=', request.params.id).execute();
      return reply.code(204).send();
    });
  });
};

export default supportRoutes;
