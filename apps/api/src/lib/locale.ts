// Langue des comptes (users.locale, migration 0013) et textes envoyés par le
// serveur : courriels et notifications push, en français et en anglais.
//
// Règle du projet : tout texte destiné à une personne existe dans les deux
// langues. Localized<T> l'impose : un texte sans sa version anglaise ne
// compile pas. Les messages d'erreur de l'API restent en français ; l'interface
// en anglais les traduit d'après leur code (apps/web/src/i18n/api-errors.ts).
import { Type } from '@fastify/type-provider-typebox';

export const LOCALES = ['fr', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export const LocaleSchema = Type.Union(LOCALES.map((l) => Type.Literal(l)));
export type Localized<T> = Record<Locale, T>;

// Valeur de la base (ou absente) → langue sûre ; français par défaut
export const asLocale = (value: string | null | undefined): Locale => (value === 'en' ? 'en' : 'fr');

// ---------------------------------------------------------------------
// Courriels
// ---------------------------------------------------------------------
export const MAIL_TEXT = {
  fr: {
    hello: (name: string) => `Bonjour ${name},`,
    buttonFallback: 'Si le bouton ne fonctionne pas, copier ce lien :',
    invite: {
      subject: (residence: string) => `Votre accès à Havria — ${residence}`,
      body: (by: string, residence: string) => `${by} vous a créé un accès à Havria pour ${residence}.`,
      validity: 'Pour l’activer, choisissez votre mot de passe. Le lien est valable 72 heures.',
      button: 'Choisir mon mot de passe',
      footer: 'Si vous n’attendiez pas ce message, vous pouvez l’ignorer.',
      platformSender: 'L’équipe de la plateforme',
      platformPlace: 'l’administration de la plateforme',
    },
    reset: {
      subject: 'Réinitialiser votre mot de passe — Havria',
      body: 'Vous avez demandé à changer votre mot de passe. Le lien est valable 1 heure et ne sert qu’une fois.',
      button: 'Choisir un nouveau mot de passe',
      footer: 'Si vous n’êtes pas à l’origine de cette demande, ignorez ce message : votre mot de passe actuel reste valable.',
    },
    passwordChanged: {
      subject: 'Votre mot de passe a été changé',
      body: 'Le mot de passe de votre compte Havria vient d’être changé.',
      warning: 'Si ce n’est pas vous, choisissez tout de suite un nouveau mot de passe et prévenez votre responsable.',
      button: 'Choisir un nouveau mot de passe',
      footer: 'Courriel automatique, ne pas y répondre.',
    },
    test: {
      subject: 'Essai d’envoi — Havria',
      body: 'Ce courriel confirme que l’envoi fonctionne (invitations, mots de passe oubliés).',
    },
    features: {
      subject: (residence: string) => `Fonctionnalités modifiées — ${residence}`,
      body: (by: string, residence: string) => `${by} (administration de la plateforme) a modifié les fonctionnalités de ${residence} :`,
      change: (who: string, module: string, from: string, to: string) => `• ${who} — ${module} : ${from} → ${to}`,
      exception: (name: string, module: string, from: string, to: string, reason: string | null) =>
        `• Exception pour ${name} — ${module} : ${from} → ${to}${reason ? ` (motif : ${reason})` : ''}`,
      exceptionRemoved: (name: string, module: string, level: string) =>
        `• Exception retirée pour ${name} — ${module} : retour au niveau de son rôle (${level})`,
      effect: 'Les changements s’appliquent tout de suite. Rien n’est effacé : un module réactivé retrouve ses données. Le détail est au journal d’audit.',
      button: 'Ouvrir Havria',
      footer: 'Courriel automatique, ne pas y répondre. Une question : écrivez à l’administration de la plateforme.',
    },
  },
  en: {
    hello: (name: string) => `Hello ${name},`,
    buttonFallback: 'If the button doesn’t work, copy this link:',
    invite: {
      subject: (residence: string) => `Your Havria access — ${residence}`,
      body: (by: string, residence: string) => `${by} created a Havria access for you at ${residence}.`,
      validity: 'To activate it, choose your password. The link is valid for 72 hours.',
      button: 'Choose my password',
      footer: 'If you weren’t expecting this message, you can ignore it.',
      platformSender: 'The platform team',
      platformPlace: 'the platform administration',
    },
    reset: {
      subject: 'Reset your password — Havria',
      body: 'You asked to change your password. The link is valid for 1 hour and works only once.',
      button: 'Choose a new password',
      footer: 'If you didn’t make this request, ignore this message: your current password still works.',
    },
    passwordChanged: {
      subject: 'Your password was changed',
      body: 'The password of your Havria account was just changed.',
      warning: 'If this wasn’t you, choose a new password right away and tell your manager.',
      button: 'Choose a new password',
      footer: 'Automatic email, please don’t reply.',
    },
    test: {
      subject: 'Test email — Havria',
      body: 'This email confirms that sending works (invitations, forgotten passwords).',
    },
    features: {
      subject: (residence: string) => `Features changed — ${residence}`,
      body: (by: string, residence: string) => `${by} (platform administration) changed the features of ${residence}:`,
      change: (who: string, module: string, from: string, to: string) => `• ${who} — ${module}: ${from} → ${to}`,
      exception: (name: string, module: string, from: string, to: string, reason: string | null) =>
        `• Exception for ${name} — ${module}: ${from} → ${to}${reason ? ` (reason: ${reason})` : ''}`,
      exceptionRemoved: (name: string, module: string, level: string) =>
        `• Exception removed for ${name} — ${module}: back to their role’s level (${level})`,
      effect: 'Changes apply right away. Nothing is deleted: a module turned back on gets its data back. Details are in the audit log.',
      button: 'Open Havria',
      footer: 'Automatic email, please don’t reply. Questions: write to the platform administration.',
    },
  },
} satisfies Localized<unknown>;

// Noms des modules, des rôles et des niveaux (courriel de changement)
export const FEATURE_TEXT = {
  fr: {
    features: {
      handover: 'Relève', journal: 'Journal', priority: 'Consignes prioritaires', followUps: 'Suivis',
      messaging: 'Messagerie', announcements: 'Annonces', agenda: 'Agenda', schedule: 'Horaires',
      residents: 'Résidents', stats: 'Statistiques', dictation: 'Dictée',
      health: 'Dossier de santé', medications: 'Médicaments', mar: 'Administration des médicaments',
      documents: 'Documents', incidents: 'Incidents et accidents', absences: 'Absences et remplacements', trainings: 'Formations',
    },
    roles: { prepose: 'Préposés', infirmiere: 'Infirmières', responsable: 'Responsables', intervenant: 'Intervenants' },
    levels: { off: 'Masqué', read: 'Consultation', full: 'Complet' },
  },
  en: {
    features: {
      handover: 'Handover', journal: 'Journal', priority: 'Priority instructions', followUps: 'Follow-ups',
      messaging: 'Messaging', announcements: 'Announcements', agenda: 'Agenda', schedule: 'Schedule',
      residents: 'Residents', stats: 'Statistics', dictation: 'Dictation',
      health: 'Health record', medications: 'Medications', mar: 'Medication administration',
      documents: 'Documents', incidents: 'Incidents and accidents', absences: 'Absences and replacements', trainings: 'Training',
    },
    roles: { prepose: 'Care attendants', infirmiere: 'Nurses', responsable: 'Managers', intervenant: 'External professionals' },
    levels: { off: 'Hidden', read: 'View only', full: 'Full' },
  },
} satisfies Localized<unknown>;

// ---------------------------------------------------------------------
// Notifications push : jamais de nom de résident ni de contenu (Loi 25)
// ---------------------------------------------------------------------
export const PUSH_TEXT = {
  fr: {
    priority: { title: 'Consigne prioritaire', body: 'Nouvelle consigne à lire dans la relève.' },
    announcement: (author: string) => ({ title: `Annonce de ${author}`, body: 'Nouvelle annonce à lire et à confirmer.' }),
    message: (author: string) => ({ title: `Message de ${author}`, body: 'Nouveau message. Ouvrez l’application pour le lire.' }),
    groupMessage: (group: string, author: string) => ({ title: `${group} — ${author}`, body: 'Nouveau message. Ouvrez l’application pour le lire.' }),
    followUpAssigned: { title: 'Suivi assigné', body: 'Un suivi vous a été confié. Ouvrez l’application pour le voir.' },
    followUpDue: { title: 'Suivi à échéance', body: 'Un suivi arrive à échéance. Ouvrez l’application pour le voir.' },
    incident: (number: string) => ({ title: `Déclaration ${number}`, body: 'Un incident ou un accident a été déclaré. Ouvrez l’application pour le voir.' }),
    incidentSerious: (number: string) => ({ title: `Accident grave — ${number}`, body: 'Un accident grave a été déclaré. Ouvrez l’application pour le voir.' }),
    absenceRequested: (name: string) => ({ title: `Demande d’absence : ${name}`, body: 'Une demande est à traiter.' }),
    absenceReported: (name: string) => ({ title: `Absence : ${name}`, body: 'Un quart est à combler.' }),
    absenceApproved: { title: 'Demande approuvée', body: 'Votre demande d’absence est approuvée.' },
    absenceRefused: { title: 'Demande refusée', body: 'Votre demande d’absence est refusée. Ouvrez l’application pour voir le commentaire.' },
    absenceCancelled: { title: 'Absence annulée', body: 'Votre absence a été annulée. Ouvrez l’application pour voir le motif.' },
    absenceCancelRequested: (name: string) => ({ title: `Annulation demandée : ${name}`, body: 'Une absence approuvée est à annuler ou à garder.' }),
    shiftOffered: { title: 'Quart offert', body: 'Un quart est offert à l’équipe. Ouvrez l’application pour le voir.' },
    replacementConfirmed: { title: 'Remplacement confirmé', body: 'Vous remplacez un quart. Il est dans votre horaire.' },
    offerFilled: { title: 'Quart comblé', body: 'Le quart offert est comblé. Merci de vous être rendu disponible.' },
    uncoveredReminder: { title: 'Quart non comblé', body: 'Un quart à venir n’a pas encore de remplaçant.' },
    autoConfirmed: (name: string) => ({ title: 'Remplaçant confirmé automatiquement', body: `${name} remplace un quart qui commence bientôt.` }),
    trainingAssigned: { title: 'Nouvelle formation', body: 'Une formation vous a été assignée. Ouvrez l’application pour la suivre.' },
    trainingDueSoon: { title: 'Formation à terminer', body: 'Une formation arrive à échéance dans les prochains jours.' },
    trainingOverdue: { title: 'Formation en retard', body: 'Une formation assignée a dépassé son échéance.' },
    trainingExpiring: { title: 'Certification à renouveler', body: 'Une de vos certifications expire bientôt. Ouvrez l’application pour la renouveler.' },
    supportNew: { title: 'Nouvelle demande', body: 'Une personne a écrit aux administrateurs. Ouvrez l’application pour la lire.' },
    supportFollowUp: { title: 'Demande : nouveau message', body: 'Une demande a reçu un nouveau message. Ouvrez l’application pour le lire.' },
    supportReply: { title: 'Réponse des administrateurs', body: 'Votre demande a reçu une réponse. Ouvrez l’application pour la lire.' },
    test: { title: 'Notifications activées', body: 'Vous recevrez ici les avis de Havria.' },
  },
  en: {
    priority: { title: 'Priority instruction', body: 'A new instruction is waiting in the handover.' },
    announcement: (author: string) => ({ title: `Announcement from ${author}`, body: 'New announcement to read and confirm.' }),
    message: (author: string) => ({ title: `Message from ${author}`, body: 'New message. Open the app to read it.' }),
    groupMessage: (group: string, author: string) => ({ title: `${group} — ${author}`, body: 'New message. Open the app to read it.' }),
    followUpAssigned: { title: 'Follow-up assigned', body: 'A follow-up was assigned to you. Open the app to see it.' },
    followUpDue: { title: 'Follow-up due', body: 'A follow-up is coming due. Open the app to see it.' },
    incident: (number: string) => ({ title: `Report ${number}`, body: 'An incident or accident was reported. Open the app to see it.' }),
    incidentSerious: (number: string) => ({ title: `Serious accident — ${number}`, body: 'A serious accident was reported. Open the app to see it.' }),
    absenceRequested: (name: string) => ({ title: `Absence request: ${name}`, body: 'A request is waiting for you.' }),
    absenceReported: (name: string) => ({ title: `Absence: ${name}`, body: 'A shift needs to be filled.' }),
    absenceApproved: { title: 'Request approved', body: 'Your absence request is approved.' },
    absenceRefused: { title: 'Request refused', body: 'Your absence request is refused. Open the app to see the comment.' },
    absenceCancelled: { title: 'Absence cancelled', body: 'Your absence was cancelled. Open the app to see the reason.' },
    absenceCancelRequested: (name: string) => ({ title: `Cancellation requested: ${name}`, body: 'An approved absence is to cancel or keep.' }),
    shiftOffered: { title: 'Shift offered', body: 'A shift is offered to the team. Open the app to see it.' },
    replacementConfirmed: { title: 'Replacement confirmed', body: 'You’re covering a shift. It’s in your schedule.' },
    offerFilled: { title: 'Shift filled', body: 'The offered shift is filled. Thanks for making yourself available.' },
    uncoveredReminder: { title: 'Shift not filled', body: 'An upcoming shift has no replacement yet.' },
    autoConfirmed: (name: string) => ({ title: 'Replacement confirmed automatically', body: `${name} is covering a shift that starts soon.` }),
    trainingAssigned: { title: 'New training', body: 'A training was assigned to you. Open the app to take it.' },
    trainingDueSoon: { title: 'Training due soon', body: 'A training is due in the next few days.' },
    trainingOverdue: { title: 'Training overdue', body: 'An assigned training is past its due date.' },
    trainingExpiring: { title: 'Certification to renew', body: 'One of your certifications expires soon. Open the app to renew it.' },
    supportNew: { title: 'New request', body: 'Someone wrote to the administrators. Open the app to read it.' },
    supportFollowUp: { title: 'Request: new message', body: 'A request has a new message. Open the app to read it.' },
    supportReply: { title: 'Reply from the administrators', body: 'Your request got a reply. Open the app to read it.' },
    test: { title: 'Notifications on', body: 'You’ll get Havria alerts here.' },
  },
} satisfies Localized<unknown>;

// Même avis dans les deux langues, à partir des textes ci-dessus
export function pushIn<T>(pick: (text: (typeof PUSH_TEXT)['fr']) => T): Localized<T> {
  return { fr: pick(PUSH_TEXT.fr), en: pick(PUSH_TEXT.en as (typeof PUSH_TEXT)['fr']) };
}
