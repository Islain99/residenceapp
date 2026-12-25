// Aide : guides d'utilisation par rôle et visite guidée interactive.
// Dans un corps de texte, chaque ligne (\n) devient un point de liste.
export default {
  nav: 'Aide',
  title: 'Aide',
  subtitle: 'Guides d’utilisation par rôle et visite guidée de l’application.',
  startTour: 'Lancer la visite guidée',
  tourHint: 'Environ 2 minutes : la visite montre où se trouve chaque chose, écran par écran.',
  chooseRole: 'Guide pour',
  roles: {
    prepose: 'Préposé·e',
    infirmiere: 'Infirmière',
    responsable: 'Responsable',
    intervenant: 'Intervenant externe',
    admin: 'Administration de la plateforme',
    super_admin: 'Super administration',
  },
  general: {
    title: 'Pour tout le monde',
    install: {
      title: 'Installer l’application sur un téléphone',
      body: 'iPhone et iPad : ouvrir l’adresse dans Safari, toucher Partager, puis « Sur l’écran d’accueil ».\nAndroid : ouvrir l’adresse dans Chrome, menu ⋮, puis « Installer l’application ».\nEnsuite, toujours ouvrir l’application depuis son icône.',
    },
    notifications: {
      title: 'Recevoir les notifications',
      body: 'Mon profil › Notifications › « Activer sur cet appareil », puis accepter la demande du téléphone.\nUne notification n’affiche jamais le nom d’un résident ni le texte d’un message : il faut ouvrir l’application.\nSur iPhone, seulement une fois l’application ajoutée à l’écran d’accueil.',
    },
    shared: {
      title: 'Ordinateur ou tablette partagé au poste',
      body: 'Cocher « Appareil partagé » à la connexion.\nLa session se ferme après 15 minutes sans activité (durée réglée par l’administration), et à la fermeture du navigateur.\nToujours se déconnecter en partant.',
    },
    privacy: {
      title: 'Confidentialité (Loi 25)',
      body: 'Ne noter que ce qui est utile aux soins et à la sécurité du résident.\nChaque consultation d’un dossier est inscrite au journal d’audit.\nRien n’est effacé : une note se corrige ou s’annule avec un motif, l’historique reste.',
    },
    contact: {
      title: 'Écrire aux administrateurs',
      body: 'Menu Contact (dans « Plus » sur téléphone) : signaler un problème avec l’application ou proposer une amélioration.\nVotre demande est privée : ni vos collègues ni la responsable ne la voient. La réponse arrive sur la même page.\nNe nommez aucun résident : les administrateurs n’ont pas accès aux dossiers.',
    },
    language: {
      title: 'Langue et apparence',
      body: 'Mon profil › Apparence : français ou anglais, thème clair ou sombre.',
    },
  },
  guides: {
    prepose: {
      intro: 'Votre quotidien : lire la relève en arrivant, noter ce qui se passe, faire les suivis.',
      handover: {
        title: 'En début de quart : la relève',
        body: 'Ouvrir l’onglet Relève : ce qui s’est passé depuis votre dernière relève.\nLire chaque consigne prioritaire et toucher « J’ai lu cette consigne ».\nConfirmer les annonces de la direction (« J’ai lu cette annonce »).\nToucher « J’ai pris connaissance de la relève » : les notes ordinaires sont marquées comme lues.',
      },
      notes: {
        title: 'Écrire une note',
        body: 'Journal › « Nouvelle note » : résident, catégorie, ce qui s’est passé et ce que vous avez fait.\nLe micro permet de dicter au lieu de taper.\nVous pouvez corriger votre note pendant 24 heures ; l’ancienne version est conservée.',
      },
      followUps: {
        title: 'Les suivis',
        body: 'Suivis : les actions à faire issues d’une note.\n« Je m’en occupe » pour prendre un suivi de l’équipe, « Marquer fait » quand c’est réglé (une courte note de clôture aide l’équipe suivante).\nUn suivi en retard apparaît en rouge.',
      },
      messages: {
        title: 'Les messages',
        body: 'Messages privés, groupes, fil de toute l’équipe et annonces.\nUn message se corrige ou se retire pendant 15 minutes ; rien n’est supprimé.\nNe pas y écrire ce qui doit être noté au dossier d’un résident : c’est le journal qui fait foi.',
      },
      agenda: {
        title: 'Agenda et horaires',
        body: 'Agenda : rendez-vous des résidents et activités ; ceux des prochaines 24 heures apparaissent dans la relève.\nHoraires : vos quarts de la semaine.\nSur téléphone, ces deux pages sont dans le menu « Plus ».',
      },
      residents: {
        title: 'Les résidents',
        body: 'Fiche de chaque résident : chambre, contact d’urgence, consignes particulières, et ses notes.',
      },
      medications: {
        title: 'Les médicaments',
        body: 'Médicaments : la feuille d’administration du jour, par heure ; les doses en retard en premier.\nToucher « Donné » après la prise. « Non donné » : refusé, retenu ou omis, avec le motif.\nDose au besoin : « Donner », avec la raison (ex. douleur).\nUne erreur de saisie s’annule avec un motif (vous : pendant 24 heures) ; elle reste visible, barrée.\nLes alertes du résident (allergies, risques, régime) s’affichent avec chaque dose.',
      },
      incidents: {
        title: 'Déclarer un incident ou un accident',
        body: 'Incidents › « Déclarer » (ou depuis la fiche du résident) : quand, où, ce qui s’est passé, ce que vous avez fait.\nGravité A ou B : incident (le résident n’a pas été touché) ; de C à I : accident.\nVous pouvez compléter votre déclaration tant que l’infirmière n’a pas commencé l’analyse.\nL’infirmière et la responsable sont avisées tout de suite.',
      },
      absences: {
        title: 'Absences et quarts offerts',
        body: 'Horaires › Mes absences › « Demander un congé » : vacances (préavis de 14 jours par défaut), congé personnel ou familial, formation. L’aperçu montre les quarts touchés et votre solde de vacances ; la responsable approuve ou refuse.\n« Je ne peux pas venir » : maladie ou imprévu, pour aujourd’hui ou demain. L’absence s’applique tout de suite et la responsable est avisée. N’écrivez pas de renseignement médical.\nUne demande en attente s’annule ; une absence approuvée : « Demander l’annulation ».\nHoraires › Quarts offerts : « Je suis disponible » pour un quart à combler de votre rôle. La responsable choisit ; sans choix une heure avant le quart, le premier disponible est confirmé automatiquement.',
      },
      trainings: {
        title: 'Formations',
        body: 'Formations : vos formations à faire (la plus urgente en premier), facultatives et réussies. Ouvrez une formation et consultez chaque contenu : un document se confirme avec « J’ai lu ce document » ; une vidéo ou un audio compte une fois la lecture (presque) terminée.\nS’il y a un questionnaire, il s’ouvre quand tout est consulté ; réessayez autant de fois que nécessaire. Les bonnes réponses s’affichent après la réussite.\nUne fois réussie : « Télécharger l’attestation » (PDF). Une certification (RCR, PDSB…) est à renouveler dans les 30 jours avant son expiration ; un avis vous le rappelle.',
      },
    },
    infirmiere: {
      intro: 'En plus du travail d’équipe : les consignes prioritaires, les corrections, la gestion des résidents.',
      priority: {
        title: 'Consignes prioritaires',
        body: 'Cocher « Prioritaire » en écrivant une note : chaque employé devra la confirmer une à une à sa relève.\nLes employés en quart reçoivent une notification.\nUne consigne corrigée sur le fond doit être relue par tous.',
      },
      corrections: {
        title: 'Corriger ou annuler une note',
        body: 'Vous pouvez corriger toute note, à tout moment ; chaque version est conservée.\nAnnuler une note demande un motif ; elle reste visible, barrée.',
      },
      residents: {
        title: 'Gérer les résidents',
        body: 'Résidents › « Ajouter un résident » ; modifier une fiche ; noter un départ.\nNotes réservées : visibles seulement par l’infirmière et la responsable.\nStatistiques d’un résident : tendances par mois ou par année (chutes, sommeil…).',
      },
      announcements: {
        title: 'Annonces',
        body: 'Messages › Annonces : publier une consigne pour toute l’équipe.\nChacun confirme sa lecture ; « Lue par N, voir qui manque ».',
      },
      health: {
        title: 'Dossier de santé et médicaments',
        body: 'Fiche du résident › Dossier de santé : allergies, niveau de soins, réanimation, mobilité, risques, régime, diagnostics, médecin et pharmacie. Chaque modification garde la version précédente.\nLes préposés voient seulement les alertes (pas les diagnostics ni les coordonnées).\nMédicaments : ajouter, corriger une erreur de saisie, cesser avec un motif. Un changement de dose ou d’heure : cesser puis ajouter le nouveau.\nDocuments : ordonnances, résultats, lettres (PDF ou photo) ; un document retiré est archivé, jamais effacé.',
      },
      incidents: {
        title: 'Analyser un incident ou un accident',
        body: 'Incidents : tout le registre, avec les chiffres de l’année et l’export CSV.\n« Analyser » : causes, puis mesures pour éviter que ça se reproduise.\nFermer exige l’analyse, les mesures et, pour un accident, la date d’avis à la famille ou au représentant.\nUne déclaration faite par erreur s’annule avec un motif ; une déclaration fermée se rouvre avec un motif.',
      },
      statistics: {
        title: 'Statistiques',
        body: 'Menu Statistiques (infirmière, responsable), onglet Résidents : notes du mois ou de l’année comparées à la période précédente, résidents à surveiller (chutes répétées, plus de consignes prioritaires, beaucoup plus de notes que d’habitude, doses non données), occupation et âges, tableau par résident qu’on trie d’un clic.\nOnglet Incidents : déclarations comparées à l’année précédente, résidents à risque (au moins deux chutes en 90 jours), répartitions par gravité, type, lieu, moment et jour, délais jusqu’à l’analyse et à la fermeture.\nDans les statistiques d’un résident : doses données et non données, ses incidents.',
      },
    },
    responsable: {
      intro: 'En plus de tout ce que fait l’infirmière : l’équipe, les réglages de la résidence et la conformité.',
      security: {
        title: 'Double authentification',
        body: 'Obligatoire pour votre compte : un code de votre application d’authentification à chaque connexion.\nGardez vos codes de secours en lieu sûr ; de nouveaux se génèrent dans Mon profil.\nTéléphone et codes perdus : l’administration de la plateforme réinitialise votre double authentification.',
      },
      absences: {
        title: 'Absences et remplacements',
        body: 'Horaires › Absences : demandes à traiter (préavis court, période bloquée, trop d’absents, solde dépassé), quarts à combler, absences à venir, historique, soldes de vacances.\nUn quart à combler : « Offrir à l’équipe » (seulement le même rôle) ou « Choisir un remplaçant » ; les heures de la semaine s’affichent, avec un avertissement au-delà du seuil (40 h par défaut).\nRappel si un quart n’est pas comblé 12 heures avant ; confirmation automatique du premier disponible une heure avant (couleur violette dans l’horaire).\nSoldes : inscrire le droit annuel de chaque employé (année du 1er mai) et les ajustements.\nAdministration › Absences : maladie appliquée d’office ou non, préavis, maximum d’absents, seuils, périodes bloquées.',
      },
      trainings: {
        title: 'Formations de l’équipe',
        body: 'Formations › Catalogue : vos formations et celles de la plateforme. « Nouvelle formation » : titre, puis le contenu (documents PDF, Word, PowerPoint, Excel ; audios ; vidéos jusqu’à 300 Mo), un questionnaire facultatif et sa note de passage, une validité en mois pour une certification à renouveler. Publiez quand c’est prêt ; « Retirer » la cache sans effacer les réussites.\n« Équipe » : assignez par rôle (y compris les personnes ajoutées plus tard) ou par personne, avec une échéance. Chaque personne y figure avec son état, sa note et son attestation. « Inscrire une formation suivie ailleurs » : une RCR donnée par un organisme, par exemple (la validité part de cette date). « Annuler » une réussite inscrite par erreur (motif au journal).\nFormations › Suivi de l’équipe : tout le personnel et chaque formation assignée, en retard ou à renouveler.\nLes employés reçoivent un avis à l’assignation, trois jours avant l’échéance, en retard, et 30 jours avant l’expiration d’une certification.',
      },
      team: {
        title: 'L’équipe',
        body: 'Administration › Équipe › « Inviter un employé » : il reçoit un courriel et choisit lui-même son mot de passe.\nIntervenant externe (physiothérapeute, ergothérapeute…) : l’inviter avec ce rôle, puis « Résidents assignés » ; il ne voit que ceux-là.\nChanger un rôle ; désactiver un compte (ses sessions se ferment tout de suite).',
      },
      settings: {
        title: 'Réglages de la résidence',
        body: 'Administration › Catégories : les catégories de notes.\nAdministration › Quarts : les quarts types (jour, soir, nuit…).\nHoraires : placer les quarts de l’équipe, semaine par semaine.',
      },
      compliance: {
        title: 'Conformité et plaintes',
        body: 'Administration › Journal d’audit : qui a consulté ou modifié quoi.\nExport complet du dossier d’un résident (Loi 25) depuis sa fiche.\nAdministration › Export : toutes les données de la résidence dans un fichier chiffré, par exemple à la fin du contrat. Son mot de passe n’est montré qu’une fois.\nAdministration › Messagerie : consulter une conversation en cas de plainte, avec un motif (tracé).',
      },
      features: {
        title: 'Fonctionnalités de la résidence',
        body: 'Administration › Fonctionnalités : ce que chaque rôle voit et peut faire, et les exceptions par personne (aussi indiquées dans Équipe).\nCes réglages font partie de l’offre convenue avec votre résidence : pour les changer, écrire à l’administration de la plateforme. Vous êtes prévenue par courriel de chaque changement.\nChanger le rôle d’un employé retire ses exceptions.',
      },
      assistance: {
        title: 'Accès d’assistance',
        body: 'Administration › Assistance : permettre à l’équipe de la plateforme de consulter la résidence pour régler un problème.\nDurée limitée, lecture seule, messagerie exclue ; chaque page consultée est inscrite au journal. Retirable à tout moment.',
      },
    },
    intervenant: {
      intro: 'Vous êtes un professionnel externe : vous voyez seulement les résidents que la responsable vous a assignés.',
      residents: {
        title: 'Vos résidents',
        body: 'Résidents : la fiche de chacun (chambre, contact d’urgence, consignes particulières) et ses alertes de santé (allergies, niveau de soins, risques, régime).\nUn résident manque ou n’est plus suivi : demander à la responsable de la résidence.',
      },
      notes: {
        title: 'Écrire une note',
        body: 'Journal › « Nouvelle note », ou depuis la fiche du résident : toujours sur un de vos résidents. Toute l’équipe de la résidence la lit.\nVous pouvez corriger ou annuler votre note pendant 24 heures.',
      },
      appointments: {
        title: 'Les rendez-vous',
        body: 'Agenda : les rendez-vous de vos résidents, en consultation.',
      },
    },
    superAdmin: {
      intro: 'Vous faites tout ce que fait l’administration, et vous gérez en plus les administrateurs.',
      admins: {
        title: 'Administrateurs',
        body: 'Inviter un administrateur ou un super administrateur, changer son rôle, le désactiver, réinitialiser sa double authentification. Un administrateur ne peut rien de tout cela.\nJamais sur son propre compte : il reste toujours au moins un super administrateur. En nommer un deuxième évite de rester bloqué.\nDernier recours (dernier super administrateur sans téléphone) : npm run mfa:reset sur le serveur.',
      },
    },
    admin: {
      intro: 'Vous gérez les résidences et leurs responsables, jamais le contenu d’une résidence.',
      residences: {
        title: 'Les résidences',
        body: 'Résidences › « Nouvelle résidence » : nom, type, fuseau, et sa responsable (invitée par courriel).\nFiche d’une résidence : modifier, suspendre avec un motif (sessions fermées, données conservées), réactiver.\nResponsables : inviter, nommer un employé, renvoyer l’invitation, lien de mot de passe, réinitialiser la double authentification.',
      },
      features: {
        title: 'Fonctionnalités d’une résidence',
        body: 'Fiche d’une résidence › onglet Fonctionnalités : ce que chaque rôle voit et peut faire. Masqué : la page disparaît ; Consultation : lire sans écrire ; Complet : tout.\nCommencer par une formule (Complète, Essentielle, Journal infirmier), puis ajuster case par case : elle devient « Personnalisée ». Les modules sont regroupés (Relève et journal, Communication, Résidents et soins, Personnel) ; « Masquer partout » et « Par défaut » règlent une ligne d’un coup.\nLe tableau de bord des résidences indique la formule et les modules masqués de chacune.\nUn réglage ne donne jamais plus que le rôle («, (rôle) ») ; un module dont un autre dépend est signalé avant d’enregistrer (sans Journal, pas de Relève).\nExceptions par personne : un autre niveau pour un employé précis, avec un motif ; retirées d’office si son rôle change.\nRien n’est effacé : réactiver un module rend ses données. Chaque changement est inscrit au journal et la responsable reçoit un courriel ; il s’applique en moins d’une minute.',
      },
      security: {
        title: 'Sécurité',
        body: 'Comptes bloqués à débloquer, connexions refusées, événements suspects.\nEnvoi des courriels : vérifier la configuration avec un courriel d’essai.',
      },
      audit: {
        title: 'Journal de la plateforme',
        body: 'Toutes les actions des administrateurs ; elles figurent aussi au journal de la résidence concernée.',
      },
      requests: {
        title: 'Demandes des résidences',
        body: 'Menu Demandes : les problèmes et les propositions envoyés par les personnes des résidences. La pastille compte les demandes avec du nouveau ; lue par un administrateur, une demande l’est pour tous.\nRépondre passe la demande « En cours » et prévient son auteur. « Fermer la demande » quand c’est réglé ; elle se rouvre si l’auteur écrit de nouveau.\nSeul l’auteur voit la demande dans sa résidence ; la responsable ne la voit pas.',
      },
      assistance: {
        title: 'Aider une résidence',
        body: 'Seulement si sa responsable vous accorde un accès d’assistance : « Consulter (lecture seule) » sur le tableau de bord.\nUn bandeau orange rappelle les règles ; « Terminer l’accès » en sortant.',
      },
      usage: {
        title: 'Utilisation',
        body: 'Menu Utilisation : toutes les résidences sur 30 ou 90 jours, comparées à la période d’avant. Employés actifs, notes et connexions jour par jour ; adoption par rôle (vus cette semaine, dans les 30 jours, jamais connectés) ; usage de chaque module par résidence (« masqué » : module non offert).\nFiche d’une résidence › onglet Utilisation : les mêmes chiffres pour elle seule.\nDes chiffres seulement : aucun contenu ni nom de résident.',
      },
      trainings: {
        title: 'Formations de la plateforme',
        body: 'Plateforme › Formations : un catalogue commun. Une formation publiée ici apparaît dans toutes les résidences, qui l’assignent à leur personnel et en gardent les résultats ; elles ne peuvent pas la modifier. Même éditeur que dans une résidence : contenu, questionnaire, validité. La liste indique combien de résidences l’ont assignée et le nombre de réussites.',
      },
      documentation: {
        title: 'Documentation',
        body: 'Menu Documentation : chaque étape du développement de la plateforme, avec son besoin, ce qui a été fait, les migrations de la base, les pull requests et les commits. Recherche (mot, numéro de migration, #PR), filtre par domaine, lien direct vers une étape à partager.',
      },
    },
  },
  tour: {
    progress: '{{n}} sur {{total}}',
    next: 'Suivant',
    prev: 'Précédent',
    skip: 'Quitter la visite',
    finish: 'Terminer',
    dialog: 'Visite guidée',
    offer: {
      title: 'Première visite ?',
      body: 'Une visite guidée de 2 minutes montre où se trouve chaque chose.',
      start: 'Commencer',
      later: 'Plus tard',
    },
    steps: {
      welcome: { title: 'Bienvenue dans Havria', body: 'Voici une courte visite de l’application. Vous pouvez la quitter à tout moment et la relancer depuis la page Aide.' },
      handoverTab: { title: 'La relève', body: 'Votre point de départ à chaque quart : ce qui s’est passé depuis votre dernière relève. La pastille indique les notes non lues.' },
      handoverAck: { title: 'J’ai pris connaissance', body: 'Après avoir lu, confirmez ici. Les consignes prioritaires se confirment d’abord une à une.' },
      journalNew: { title: 'Écrire une note', body: 'Résident, catégorie, ce qui s’est passé et ce que vous avez fait. Le micro permet de dicter la note.' },
      priority: { title: 'Consigne prioritaire', body: 'En écrivant une note, cochez « Prioritaire » : chaque employé devra la confirmer, et l’équipe en quart reçoit une notification.' },
      followUps: { title: 'Les suivis', body: 'Les actions à faire issues des notes. « Je m’en occupe » pour en prendre un, « Marquer fait » quand c’est réglé.' },
      messages: { title: 'Les messages', body: 'Messages privés, groupes, fil de l’équipe et annonces de la direction à confirmer.' },
      agenda: { title: 'Agenda et horaires', body: 'Rendez-vous des résidents et vos quarts de travail. Sur téléphone : dans le menu « Plus ».' },
      residents: { title: 'Les résidents', body: 'La fiche de chaque résident : chambre, contact d’urgence, consignes particulières et ses notes.' },
      residentsAssigned: { title: 'Vos résidents', body: 'Les résidents que la responsable vous a assignés : leur fiche, leurs alertes de santé, leurs notes et leurs rendez-vous.' },
      residentsSupervisor: { title: 'Gérer les résidents', body: 'Ajouter un résident, modifier une fiche, lire les notes réservées et voir les statistiques (tendances par mois ou par année).' },
      admin: { title: 'L’administration', body: 'Inviter les employés, régler les catégories et les quarts, lire le journal d’audit. Sur téléphone : dans le menu « Plus ».' },
      teamInvite: { title: 'Inviter un employé', body: 'Il reçoit un courriel et choisit lui-même son mot de passe. Personne d’autre ne le connaît.' },
      assistance: { title: 'Accès d’assistance', body: 'Dans l’onglet Assistance, vous pouvez permettre à l’équipe de la plateforme de consulter la résidence, pour une durée limitée et en lecture seule.' },
      profile: { title: 'Mon profil', body: 'Votre photo ou avatar, votre mot de passe, la langue, les notifications sur ce téléphone et la double authentification. Sur téléphone : dans « Plus ».' },
      help: { title: 'Besoin d’aide ?', body: 'Les guides par rôle sont ici, et vous pouvez relancer cette visite quand vous voulez. Bonne utilisation !' },
      platformWelcome: { title: 'Bienvenue sur la plateforme', body: 'Vous gérez les résidences et leurs responsables. Le contenu d’une résidence ne s’ouvre qu’avec l’accord de sa responsable.' },
      platformNew: { title: 'Nouvelle résidence', body: 'Nom, type, fuseau horaire et sa responsable : elle reçoit une invitation par courriel, puis crée son équipe.' },
      platformSecurity: { title: 'Sécurité', body: 'Comptes bloqués, connexions refusées, et le courriel d’essai pour vérifier l’envoi des invitations.' },
      platformAudit: { title: 'Journal de la plateforme', body: 'Chaque action d’un administrateur est inscrite ici, et au journal de la résidence concernée.' },
      platformAdmins: { title: 'Administrateurs', body: 'La liste des administrateurs. Le super administrateur les invite ; chacun configure sa double authentification à sa première connexion.' },
    },
  },
};
