// Documentation du développement de la plateforme, étape par étape
// (Plateforme › Documentation). Rédigée d'après l'historique Git : une étape
// par fonctionnalité livrée (une ou plusieurs PR). Contenu en français.
//
// Ajouter une étape : copier la dernière entrée de STEPS, numéro suivant,
// statut 'review' tant que la PR n'est pas fusionnée, puis 'merged'.

export type StepStatus = 'merged' | 'review';

export interface DevSection {
  title: string;
  items: string[];
}

export interface DevStep {
  id: string;               // ancre de la page (#etape-…)
  number: number;
  title: string;
  dates: string;            // AAAA-MM-JJ, ou « AAAA-MM-JJ → AAAA-MM-JJ »
  prs: number[];            // pull requests GitHub (vide : pas encore ouverte)
  branches: string[];
  status: StepStatus;
  area: 'fondations' | 'equipe' | 'soins' | 'plateforme' | 'experience';
  goal: string;             // le besoin ou le problème réglé
  sections: DevSection[];
  migrations?: string[];
  tests?: string;           // tests d'intégration de l'API à la fin de l'étape
  commits: string[];
}

export const OVERVIEW = {
  intro: 'Havria remplace le papier dans la gestion quotidienne des résidences privées pour aînés (RPA) et des ressources intermédiaires (RI) : relève de quart, journal des soins, suivis, résidents, horaires, messagerie, dossier de santé, incidents, absences. À terme, une seule plateforme sert plusieurs résidences, chacune isolée des autres.',
  stack: [
    'Dépôt unique (monorepo) : database/ (PostgreSQL 16), apps/api (Fastify 5, TypeScript, Kysely, TypeBox), apps/web (React 19, Vite, Tailwind CSS, TanStack Query, React Router, i18next).',
    'Base : migrations SQL numérotées appliquées dans l’ordre (schema_migrations), données fictives (seed.sql et seed/additions), serveur principal et réplique avec sauvegardes pgBackRest en développement.',
    'Types de la base générés depuis le schéma SQL (npm run db:types) : une colonne renommée casse la compilation de l’API.',
    'Interface installable (PWA) avec service worker, utilisable sur téléphone, tablette et ordinateur, thème clair ou sombre, français ou anglais.',
    'Déploiement de test : API et base sur Railway, interface sur Vercel (relais /api) ; lancement officiel prévu sur AWS (RDS).',
    'Vérification automatique (GitHub Actions) : lint et build de l’interface, types, build et tests de l’API sur une vraie base, db:setup.',
  ],
  principles: [
    'Isolation des résidences : clés étrangères composées (residence_id, id) dans tout le schéma ; une ligne ne peut pas pointer vers une autre résidence.',
    'Rien n’est supprimé : on corrige (l’ancienne version est gardée), on annule ou on archive avec un motif. Le rôle app_user n’a pas le droit DELETE.',
    'Journal d’audit en ajout seulement : chaque écriture et chaque consultation sensible (dossier, statistiques, accès d’assistance) est inscrite.',
    'Loi 25 : export complet d’un dossier, accès réduit au nécessaire par rôle, aucune donnée de santé dans les notifications ni les courriels, dictée transcrite sur l’appareil.',
    'L’API est seule juge des droits : l’interface masque ce qui n’est pas permis, mais chaque route vérifie le rôle, la résidence et le niveau du module.',
    'Deux langues : une clé de traduction absente en anglais, ou un code d’erreur de l’API sans traduction, fait échouer la compilation ou les tests.',
    'Tests d’intégration sur une vraie base PostgreSQL reconstruite à chaque exécution, jamais sur la base de développement.',
  ],
  roles: [
    'Préposé : relève, journal, suivis, messagerie, agenda, son horaire, ses absences, les quarts offerts.',
    'Infirmière : tout ce que fait le préposé, plus les consignes prioritaires, les corrections, les résidents, le dossier de santé, l’analyse des incidents, les statistiques.',
    'Responsable : toute la résidence, son équipe, ses réglages, son journal d’audit ; double authentification obligatoire.',
    'Intervenant (professionnel externe) : la fiche, les alertes de santé, les notes et les rendez-vous de ses seuls résidents assignés ; il peut leur écrire des notes.',
    'Administration de la plateforme : les résidences et leurs responsables, jamais leur contenu ; des chiffres seulement ; double authentification obligatoire.',
    'Super administration : tout ce que fait l’administration, et elle seule gère les comptes administrateurs.',
  ],
};

export const AREAS: Record<DevStep['area'], string> = {
  fondations: 'Fondations',
  equipe: 'Travail d’équipe',
  soins: 'Résidents et soins',
  plateforme: 'Plateforme et sécurité',
  experience: 'Expérience et accessibilité',
};

export const STEPS: DevStep[] = [
  {
    id: 'base-de-donnees', number: 1, title: 'Base de données PostgreSQL', dates: '2026-10-06 → 2026-10-07',
    prs: [], branches: ['main'], status: 'merged', area: 'fondations',
    goal: 'Poser un schéma solide pour plusieurs résidences, avec sauvegardes, reprise après panne et droits minimaux, avant d’écrire la moindre route.',
    sections: [
      { title: 'Schéma initial', items: [
        'Tables des résidences, utilisateurs, résidents, catégories et notes du journal, suivis, lectures et journal d’audit (0001_init.sql).',
        'Clés étrangères composées (residence_id, id) : une note ne peut viser qu’un résident de sa propre résidence.',
        'Rôles : app_user (l’API, sans DELETE), app_readonly (rapports, sans mots de passe ni notes réservées), réplication.',
      ] },
      { title: 'Exploitation', items: [
        'Serveur principal et réplique en Docker, archivage continu (WAL) et sauvegardes pgBackRest, scripts de bascule, de retour et de restauration d’essai.',
        'Garde contre deux serveurs principaux après une bascule (marqueur dans le dépôt pgBackRest).',
        'Migrations appliquées dans l’ordre et notées dans schema_migrations ; données fictives pour le développement.',
        'Prise en charge de Windows : fins de ligne LF forcées (.gitattributes), Git Bash.',
      ] },
    ],
    migrations: ['0001_init', '0002_privileges'],
    commits: ['8274e93', '8e2c5f3'],
  },
  {
    id: 'api-authentification-journal', number: 2, title: 'API : authentification et journal de soins', dates: '2026-10-07',
    prs: [1], branches: ['feat/api-auth-journal'], status: 'merged', area: 'fondations',
    goal: 'Permettre au personnel de se connecter en sécurité et de consigner ce qui se passe auprès des résidents, avec un historique qui ne s’efface jamais.',
    sections: [
      { title: 'Authentification', items: [
        'Mots de passe Argon2id ; jeton d’accès de 15 minutes ; jeton de renouvellement à usage unique, renouvelé à chaque usage, avec détection de réutilisation (vol de jeton : toutes les sessions sont fermées).',
        'Limite de tentatives, réponses 401 uniformes, connexions inscrites au journal d’audit.',
      ] },
      { title: 'Journal de soins', items: [
        'Catégories de notes ; liste filtrée, recherche plein texte insensible aux accents, pagination par curseur.',
        'Créer, corriger (la version précédente est gardée), annuler avec un motif. L’auteur corrige pendant 24 h ; l’infirmière et la responsable en tout temps.',
        'Tout est limité à la résidence de la personne ; création, correction, annulation et consultation sont auditées.',
      ] },
    ],
    tests: '32 tests d’intégration',
    commits: ['23da80e'],
  },
  {
    id: 'api-residents-suivis-releve', number: 3, title: 'API : résidents, suivis, relève et lectures', dates: '2026-10-07',
    prs: [2], branches: ['feat/api-residents-followups-handover'], status: 'merged', area: 'equipe',
    goal: 'Rendre visible ce qui s’est passé depuis le dernier quart et ce qui reste à faire, sans rien perdre entre deux équipes.',
    sections: [
      { title: 'Résidents', items: [
        'Liste triée à la française, recherche par nom ou chambre ; fiche ; ajout et modification par l’infirmière et la responsable.',
        'Notes réservées visibles seulement par elles ; départ par statut « parti » et date, jamais de suppression.',
      ] },
      { title: 'Suivis et relève', items: [
        'Suivi créé depuis une note, assigné à une personne ou à l’équipe, avec échéance et retard signalé ; un suivi fermé est figé.',
        'Relève : notes depuis la dernière relève confirmée (consignes prioritaires d’abord), compteurs, suivis ouverts. La confirmation garde l’heure de la lecture pour ne pas perdre les notes écrites entre-temps (horloge de la base, pas de l’API).',
        'Accusés de lecture : « lue par moi », filtre « non lues », lecteurs d’une note.',
      ] },
    ],
    migrations: ['0003_follow_up_author'],
    tests: '55 tests',
    commits: ['3c1cb1c'],
  },
  {
    id: 'interface-web', number: 4, title: 'Interface web', dates: '2026-10-08',
    prs: [3], branches: ['feat/web'], status: 'merged', area: 'fondations',
    goal: 'Donner au personnel un outil aussi simple qu’un cahier, sur le téléphone de l’unité comme sur l’ordinateur du poste.',
    sections: [
      { title: 'Écrans', items: [
        'Relève (consignes, suivis, nouvelles notes, confirmation), Journal (recherche, filtres gardés dans l’adresse), détail d’une note (lecture, suivi, correction, annulation, historique), Suivis, Résidents.',
        'Navigation du bas sur téléphone ; thème sombre automatique pour les quarts de nuit.',
      ] },
      { title: 'Session', items: [
        'Jeton d’accès en mémoire seulement, jeton de renouvellement dans un cookie httpOnly SameSite=Strict ; renouvellement automatique sur 401, un seul à la fois entre onglets (Web Locks).',
        'Mode « jeton » gardé dans l’API pour une future application mobile.',
      ] },
    ],
    tests: '60 tests',
    commits: ['6b8df72'],
  },
  {
    id: 'comptes-invitations', number: 5, title: 'Comptes : invitations et mot de passe', dates: '2026-10-08',
    prs: [4], branches: ['feat/accounts'], status: 'merged', area: 'plateforme',
    goal: 'Que la responsable gère son équipe sans jamais connaître le mot de passe de quelqu’un.',
    sections: [
      { title: 'Ce qui a été fait', items: [
        'Page Équipe : inviter par courriel (lien de 72 h), renvoyer, changer le rôle, désactiver (sessions fermées tout de suite), réactiver ; jamais soi-même.',
        'L’employé choisit son mot de passe depuis l’invitation ; « Mot de passe oublié ? » donne la même réponse que l’adresse existe ou non, lien d’une heure à usage unique.',
        'Liens conservés en SHA-256, jeton dans le fragment de l’adresse (jamais envoyé au serveur dans les journaux).',
        'Courriels par SMTP (Mailpit en développement) ; README principal et guide de démarrage.',
      ] },
    ],
    migrations: ['0004_account_tokens'],
    tests: '75 tests',
    commits: ['ef1b233', '7e0a0f5'],
  },
  {
    id: 'securite-admin-pwa', number: 6, title: 'Sécurité, administration de la résidence, PWA et déploiement', dates: '2026-10-11',
    prs: [5], branches: ['feat/priorites'], status: 'merged', area: 'plateforme',
    goal: 'Aligner les règles d’accès sur la réalité du milieu (appareils partagés, même Wi-Fi), donner à la responsable ses outils de conformité et préparer la mise en ligne.',
    sections: [
      { title: 'Sécurité', items: [
        'Consigne prioritaire réservée à l’infirmière et à la responsable.',
        'Blocage d’un compte après 5 mauvais mots de passe (15 min), limite par adresse IP portée à 30 par minute (personnel sur le même Wi-Fi).',
        'Session de 12 h ; option « appareil partagé » : avertissement à 14 min, déconnexion à 15 min sans activité.',
        'Compte relu à chaque requête : une désactivation ou un changement de rôle s’applique immédiatement ; mot de passe de 12 caractères minimum.',
      ] },
      { title: 'Administration (responsable)', items: [
        'Journal d’audit filtrable ; export complet d’un dossier de résident en JSON (Loi 25), lui-même audité ; gestion des catégories de notes.',
      ] },
      { title: 'PWA et déploiement', items: [
        'Application installable, service worker (interface seulement, jamais les réponses /api), bandeau et page hors connexion.',
        'db:setup idempotent (rôles, droits, migrations, données fictives), TRUST_PROXY pour la vraie adresse IP derrière Vercel et Railway, vercel.json, CI GitHub Actions.',
      ] },
    ],
    migrations: ['0005_login_lockout'],
    commits: ['9da9ac5', 'bf2114c', '0de1926', 'bb93946'],
  },
  {
    id: 'agenda', number: 7, title: 'Agenda des rendez-vous', dates: '2026-10-11',
    prs: [6], branches: ['feat/agenda'], status: 'merged', area: 'equipe',
    goal: 'Ne plus oublier un rendez-vous médical ou une sortie : tout le personnel voit ce qui est prévu.',
    sections: [
      { title: 'Ce qui a été fait', items: [
        'Rendez-vous d’un résident ou de la résidence, annulation avec motif, aucune suppression.',
        'Tout le personnel consulte et ajoute ; l’auteur, l’infirmière ou la responsable modifie ou annule ; écritures auditées.',
        'Page Agenda (semaine jour par jour, filtres), rendez-vous à venir sur la fiche du résident et dans la relève (prochaines 24 h).',
      ] },
    ],
    migrations: ['0006_agenda'],
    tests: '110 tests',
    commits: ['60d6622'],
  },
  {
    id: 'horaires-statistiques', number: 8, title: 'Horaires du personnel et statistiques d’un résident', dates: '2026-10-11 → 2026-10-12',
    prs: [7], branches: ['feat/horaires-mois'], status: 'merged', area: 'equipe',
    goal: 'Remplacer l’horaire papier affiché au poste, et aider l’infirmière à repérer une tendance chez un résident.',
    sections: [
      { title: 'Horaires', items: [
        'Quarts types (Jour, Soir, Nuit par défaut) en heure locale ; un employé, un jour, un quart, heures ajustables, retrait sans suppression.',
        'Mon horaire (congés, total d’heures), grille de l’équipe avec la couverture par quart, copie de la semaine précédente, calendrier du mois.',
      ] },
      { title: 'Statistiques d’un résident', items: [
        'Par mois ou par année, comparées à la période précédente : catégories, évolution, moments de la journée, suivis, rendez-vous ; au fuseau de la résidence.',
        'Infirmière et responsable seulement, consultation auditée ; une seule teinte de graphique, validée en clair et en sombre.',
        'Données fictives : un an d’historique et une tendance marquée chez un résident.',
      ] },
    ],
    migrations: ['0007_horaires'],
    tests: '132 tests',
    commits: ['978042e', '4872081', 'c29b74b', '760b238'],
  },
  {
    id: 'logo', number: 9, title: 'Logo de l’application', dates: '2026-10-12',
    prs: [8, 9], branches: ['feat/logo', 'feat/logo-transparent'], status: 'merged', area: 'experience',
    goal: 'Une identité visuelle reconnaissable sur l’écran d’accueil du téléphone et dans l’en-tête.',
    sections: [
      { title: 'Ce qui a été fait', items: [
        'Logo (maison, cœur, feuille) : versions légères générées depuis la source (16 Ko au lieu de 1,2 Mo), favicon, icônes de l’application installée.',
        'Fond transparent et version pour le thème sombre ; nouvelle version du service worker pour remplacer l’ancien cache.',
      ] },
    ],
    commits: ['7b25610', '810397c'],
  },
  {
    id: 'deploiement', number: 10, title: 'Mise en ligne : Railway et Vercel', dates: '2026-10-11 → 2026-10-12',
    prs: [10], branches: ['fix/deploiement'], status: 'merged', area: 'fondations',
    goal: 'Mettre une version de test en ligne pour les essais en résidence.',
    sections: [
      { title: 'Ce qui a été fait', items: [
        'Dockerfile de l’API construit depuis la racine (il contient les migrations et les données fictives).',
        'vercel.json relaie /api vers l’API Railway ; l’API écoute en IPv6 et IPv4 dans l’image ; guide Railway corrigé.',
        'db:setup affiche la vraie erreur si les données fictives échouent.',
      ] },
    ],
    commits: ['a5d9851', '24592e5', '9271381', '7a2650b'],
  },
  {
    id: 'lectures-suivis', number: 11, title: 'Lectures, relève et suivis affinés', dates: '2026-10-12 → 2026-10-13',
    prs: [11], branches: ['fix/lecture-suivis'], status: 'merged', area: 'equipe',
    goal: 'Coller aux habitudes réelles : une consigne prioritaire doit être lue une à une, et une correction importante doit être relue.',
    sections: [
      { title: 'Ce qui a été fait', items: [
        'L’auteur a lu sa note ; « J’ai pris connaissance » confirme les notes ordinaires, mais les consignes prioritaires se confirment d’abord une à une.',
        'Correction de fond : la consigne revient dans la relève, une note ordinaire est marquée « modifiée depuis votre lecture » ; « Pas encore lue par » sur une consigne active.',
        '« Je m’en occupe » sur un suivi ; départ d’un résident : ses suivis ouverts sont fermés.',
        'Téléphone : quatre onglets et un menu « Plus ».',
      ] },
    ],
    migrations: ['0008_note_reads_logic'],
    commits: ['b6f5039'],
  },
  {
    id: 'messagerie', number: 12, title: 'Messagerie interne et annonces', dates: '2026-10-13',
    prs: [12], branches: ['feat/messagerie'], status: 'merged', area: 'equipe',
    goal: 'Sortir les échanges de l’équipe des messageries personnelles (texto, Messenger), où l’information se perd et n’est pas protégée.',
    sections: [
      { title: 'Ce qui a été fait', items: [
        'Conversations privées, de groupe et d’équipe ; annonces avec accusé de lecture, à confirmer dans la relève.',
        'Message modifiable ou retirable pendant 15 minutes, jamais supprimé ; consultation par la responsable tracée.',
        'Page Messages (ordinateur et téléphone), pastille de non-lus, onglet Administration › Messagerie.',
      ] },
    ],
    migrations: ['0009_messaging'],
    commits: ['b1139e2'],
  },
  {
    id: 'administration-plateforme', number: 13, title: 'Administration de la plateforme et accès d’assistance', dates: '2026-10-13',
    prs: [13], branches: ['feat/admin-plateforme'], status: 'merged', area: 'plateforme',
    goal: 'Servir plusieurs résidences : les créer, nommer leurs responsables, les aider, sans jamais voir le contenu des dossiers.',
    sections: [
      { title: 'Ce qui a été fait', items: [
        'Résidences : indicateurs chiffrés, création avec réglages de départ et invitation de la responsable, modification, suspension (sessions fermées, données gardées).',
        'Responsables : inviter, nommer, renvoyer, réinitialiser, désactiver (jamais la dernière) ; sécurité (comptes bloqués, refus de connexion) ; journal ; administrateurs.',
        'Accès d’assistance : accordé par la responsable, limité dans le temps, lecture seule, messagerie et exports exclus, chaque page consultée tracée.',
        'Deuxième résidence fictive pour vérifier l’isolation.',
      ] },
    ],
    migrations: ['0010_platform'],
    commits: ['5466902'],
  },
  {
    id: 'sessions-mfa-push', number: 14, title: 'Sessions, double authentification et notifications push', dates: '2026-10-14',
    prs: [14], branches: ['feat/securite-notifications'], status: 'merged', area: 'plateforme',
    goal: 'Protéger les comptes qui voient le plus, et prévenir le personnel sans qu’il ait à garder l’application ouverte.',
    sections: [
      { title: 'Double authentification', items: [
        'Obligatoire pour les responsables et les administrateurs : code TOTP, 10 codes de secours, secret chiffré, pas de rejeu, mauvais codes comptés dans le blocage ; réinitialisation par un administrateur ou par script.',
        'Rechargements rapprochés : un jeton remplacé depuis moins de 30 s redonne une session au lieu de tout fermer.',
      ] },
      { title: 'Notifications push', items: [
        'Web Push : messages, annonces, consignes prioritaires (employés en quart), suivis assignés et échéances ; aucun contenu dans la notification ; préférences par personne.',
      ] },
    ],
    migrations: ['0011_security_push'],
    commits: ['2273acb', '1743454'],
  },
  {
    id: 'courriels', number: 15, title: 'Courriels par API HTTPS', dates: '2026-10-15 → 2026-10-27',
    prs: [15, 16, 27], branches: ['feat/courriels', 'fix/essais-courriel-notifications', 'fix/courriel-erreur'], status: 'merged', area: 'plateforme',
    goal: 'Railway bloque le SMTP sortant : les invitations ne partaient pas.',
    sections: [
      { title: 'Ce qui a été fait', items: [
        'Envoi par l’API HTTPS de Resend ou de Brevo, prioritaires sur SMTP ; échecs inscrits au journal du serveur.',
        'Plateforme › Sécurité : fournisseur configuré et courriel d’essai à l’adresse de son choix ; notification d’essai dans Mon compte.',
        'Le refus du fournisseur (clé refusée, expéditeur non confirmé…) n’est plus masqué en « erreur interne ».',
      ] },
    ],
    commits: ['65e3548', 'f8210ec', '2f751e3'],
  },
  {
    id: 'dictee', number: 16, title: 'Dictée des notes', dates: '2026-10-15 → 2026-10-21',
    prs: [17, 22], branches: ['feat/dictee', 'fix/iphone-dictee-date'], status: 'merged', area: 'experience',
    goal: 'Écrire une note les mains occupées ou en fin de quart, sans envoyer la voix d’un résident à un service externe.',
    sections: [
      { title: 'Ce qui a été fait', items: [
        'Bouton « Dicter » : reconnaissance sur l’appareil seulement (Web Speech API, processLocally) ; sans reconnaissance locale, pas de bouton (Loi 25).',
        'Safari sur iPhone ne transcrit qu’en ligne : le bouton reste caché et une aide rappelle le micro du clavier.',
        'Champs de date et d’heure corrigés dans Safari (débordement de la fenêtre « Nouvelle note »).',
      ] },
    ],
    commits: ['5285afd', '069ca4d', '72280b9', '815c6ee', 'f428c50'],
  },
  {
    id: 'profil', number: 17, title: 'Profil et avatars', dates: '2026-10-16',
    prs: [18], branches: ['feat/profil'], status: 'merged', area: 'experience',
    goal: 'Que chacun mette ses coordonnées à jour et change son mot de passe sans passer par la responsable.',
    sections: [
      { title: 'Ce qui a été fait', items: [
        'Mon profil : prénom, nom, téléphone, couleur ; changement de mot de passe (actuel exigé, autres sessions fermées, courriel d’avis) ; tout audité.',
        'Rond avec les initiales ou avatar illustré choisi dans une galerie de 24 personnages dessinés dans le navigateur (aucune image stockée).',
      ] },
    ],
    migrations: ['0012_profile'],
    commits: ['13ca821', '1ad9271'],
  },
  {
    id: 'theme-navigation', number: 18, title: 'Thème clair et navigation du téléphone', dates: '2026-10-19',
    prs: [19], branches: ['feat/theme-navigation'], status: 'merged', area: 'experience',
    goal: 'Une interface lisible partout, quel que soit le réglage de l’appareil.',
    sections: [
      { title: 'Ce qui a été fait', items: [
        'Thème clair par défaut ; « Sombre » ou « Comme l’appareil » au choix, gardé sur l’appareil, appliqué avant le premier affichage.',
        'Barre du bas avec icônes dessinées (les caractères spéciaux s’affichaient différemment sur iPhone), menu « Plus » en panneau.',
        'Barre d’accueil de l’iPhone prise en compte ; barre de confirmation de la relève fixée au-dessus de la navigation.',
      ] },
    ],
    commits: ['ef48865'],
  },
  {
    id: 'bilingue', number: 19, title: 'Interface bilingue français / anglais', dates: '2026-10-19',
    prs: [20], branches: ['feat/bilingue'], status: 'merged', area: 'experience',
    goal: 'Accueillir le personnel anglophone, nombreux dans certaines résidences.',
    sections: [
      { title: 'Ce qui a été fait', items: [
        'i18next : tous les écrans en deux langues ; une clé absente de l’anglais fait échouer la compilation.',
        'Langue gardée sur l’appareil et dans le compte ; dates, heures, dictée et page hors connexion suivent la langue.',
        'Erreurs de l’API traduites d’après leur code ; courriels et notifications dans la langue du destinataire.',
      ] },
    ],
    migrations: ['0013_locale'],
    commits: ['3a00fed'],
  },
  {
    id: 'aide', number: 20, title: 'Aide et visite guidée', dates: '2026-10-20',
    prs: [21], branches: ['feat/aide-tutoriel'], status: 'merged', area: 'experience',
    goal: 'Former une nouvelle employée sans mobiliser une collègue pendant un quart.',
    sections: [
      { title: 'Ce qui a été fait', items: [
        'Page Aide : guide de chaque rôle (cumulatif : infirmière ⊃ préposé, responsable ⊃ infirmière) et une section pour tous.',
        'Visite guidée proposée à la première connexion sur l’appareil, relançable ; chaque étape ouvre sa page et met l’élément en évidence ; quatre parcours.',
      ] },
    ],
    commits: ['bb8077f'],
  },
  {
    id: 'fonctionnalites', number: 21, title: 'Fonctionnalités activables', dates: '2026-10-26 → 2026-10-27',
    prs: [23, 24, 25, 26, 28],
    branches: ['feat/fonctionnalites-fondations', 'feat/fonctionnalites-api', 'feat/fonctionnalites-admin', 'feat/fonctionnalites-exceptions', 'feat/fonctionnalites-verification'],
    status: 'merged', area: 'plateforme',
    goal: 'Chaque résidence n’a pas les mêmes besoins (une RI sans médicaments, une petite RPA sans horaires) : offrir des formules et régler chaque module par rôle.',
    sections: [
      { title: 'Modèle', items: [
        'Catalogue des modules, trois niveaux (masqué, consultation, complet), plafond par rôle, dépendances (ex. Administration des médicaments exige Médicaments).',
        'Formules en un clic : Complète, Essentielle, Journal infirmier ; exceptions par personne, avec motif, retirées d’office à un changement de rôle.',
      ] },
      { title: 'Contrôle dans l’API', items: [
        'Chaque route déclare son module et son niveau (lib/feature-routes.ts) ; une route sans règle empêche l’API de démarrer.',
        'Refus 403 feature_disabled ou feature_read_only ; aucune notification pour un module masqué ; accès d’assistance compris.',
      ] },
      { title: 'Réglage et interface', items: [
        'Plateforme : grille modules × rôles, conséquences des dépendances confirmées avant l’enregistrement, courriel aux responsables, audit avant → après.',
        'Interface des employés : navigation, boutons, sections et visite guidée sans ce qui est masqué ; message clair sur la page d’un module masqué.',
        'Vérification complète dans le navigateur sur deux résidences réglées différemment, ordinateur et téléphone.',
      ] },
    ],
    migrations: ['0014_features'],
    commits: ['daff04b', 'c929805', 'e9bdf8c', '3061ac7', '4673b99', 'b669e68'],
  },
  {
    id: 'havria', number: 22, title: 'Nom de l’application : Havria', dates: '2026-11-29',
    prs: [29], branches: ['feat/nom-havria'], status: 'merged', area: 'experience',
    goal: 'Donner un nom à l’application ; le module Journal garde le sien.',
    sections: [
      { title: 'Ce qui a été fait', items: [
        'Havria partout où le nom désigne l’application : interface, PWA, courriels, notifications, nom de la double authentification, README.',
        'Présentation de l’état du projet (docs/Journal-de-bord_etat-du-projet.pptx) : problèmes du milieu et réponses de la plateforme.',
      ] },
    ],
    commits: ['4ae6a3e', '7fffbfb'],
  },
  {
    id: 'dossier-sante-incidents', number: 23, title: 'Dossier de santé et registre des incidents', dates: '2026-11-30',
    prs: [30], branches: ['feat/dossier-medical'], status: 'merged', area: 'soins',
    goal: 'Remplacer le cartable des médicaments, la feuille d’administration (FADM) et le registre papier des incidents et accidents.',
    sections: [
      { title: 'Dossier de santé', items: [
        'Profil de santé versionné (allergies, diagnostics, médecin, pharmacie, niveau de soins et RCR, mobilité, régime, risques de chute, d’errance et de déglutition) avec historique ; alertes santé pour les préposés.',
        'Médicaments : posologie, horaires, au besoin, cessation avec motif ; administration (FADM) : dose donnée, refusée, retenue ou omise, annulation d’une erreur.',
        'Documents joints (PDF, images), archivage sans suppression, consultation tracée.',
      ] },
      { title: 'Incidents et accidents', items: [
        'Déclaration numérotée par année (gravité A à I), analyse et mesures par l’infirmière ou la responsable, fermeture, réouverture, annulation ; export du registre.',
      ] },
      { title: 'Modules et données', items: [
        'Cinq nouveaux modules activables (santé, médicaments, administration, documents, incidents) ; la formule Essentielle masque médicaments, administration et documents.',
        'Données fictives chargées aussi sur une base de démonstration existante (SEED_DEMO=true).',
      ] },
    ],
    migrations: ['0015_dossier_sante'],
    commits: ['2d69f36', '30b2a93', 'd1a9eb5', 'f8370de', '825c19f', 'efd8763'],
  },
  {
    id: 'absences', number: 24, title: 'Absences du personnel et remplacements', dates: '2026-11-30',
    prs: [31, 32], branches: ['feat/absences'], status: 'merged', area: 'equipe',
    goal: 'Une absence de dernière minute ne doit pas laisser un quart vide : demander, approuver, trouver un remplaçant du bon rôle, sans appels en chaîne.',
    sections: [
      { title: 'Demandes', items: [
        'Vacances, congé, formation : en attente de la responsable (préavis de 14 jours, périodes bloquées, maximum d’absents signalés). Maladie et imprévu : appliqués dès le signalement (réglable).',
        'Banque de vacances : droit annuel en jours (année du 1er mai), ajustements avec motif, solde affiché avant la demande.',
      ] },
      { title: 'Remplacements', items: [
        'Candidats du même rôle seulement, occupés ou absents écartés, heures de la semaine avec avertissement au-delà de 40 h.',
        'Offre à l’équipe, « Je suis disponible », choix de la responsable ; sans choix une heure avant le quart, le premier disponible est confirmé automatiquement (en violet dans l’horaire) ; rappel 12 h avant.',
      ] },
      { title: 'Autour', items: [
        'Journaux d’audit lisibles pour la santé, les incidents, les horaires et les absences (personne visée nommée, jamais un résident).',
        'Plateforme : grille des fonctionnalités regroupée, « Masquer partout » et « Par défaut », modules masqués sur le tableau de bord.',
        'Test de la confirmation automatique rendu indépendant de l’heure d’exécution.',
      ] },
    ],
    migrations: ['0016_absences'],
    tests: '324 tests',
    commits: ['5262e47', 'a4e2442', '1130cd3', 'ed55d0a', 'c98617c', 'd27bf36', 'cb9ca9d', 'acabcdb'],
  },
  {
    id: 'statistiques', number: 25, title: 'Statistiques de la résidence et utilisation de la plateforme', dates: '2026-11-30',
    prs: [], branches: ['feat/statistiques'], status: 'review', area: 'soins',
    goal: 'Passer de chiffres dispersés à une vue d’ensemble : repérer les résidents à surveiller, comprendre les incidents, voir si les équipes adoptent l’outil.',
    sections: [
      { title: 'Résidence (infirmière, responsable)', items: [
        'Résidents : chiffres clés comparés à la période précédente, résidents à surveiller (chutes répétées, hausses nettes par rapport à toute la résidence, doses non données), occupation et âges, tableau triable.',
        'Incidents : comparaison avec l’année précédente, résidents à risque (2 chutes en 90 jours), gravité, type, lieu, moment, jour, délais jusqu’à l’analyse et la fermeture.',
        'Statistiques d’un résident : doses et incidents.',
      ] },
      { title: 'Plateforme (des chiffres seulement)', items: [
        'Employés actifs, notes et connexions jour par jour sur 30 ou 90 jours ; adoption par rôle ; usage de chaque module par résidence, modules masqués indiqués.',
        'En-tête : les onglets qui ne tiennent pas passent dans « Plus » selon la largeur.',
      ] },
    ],
    tests: '330 tests',
    commits: ['b963322', 'a3d6c13'],
  },
  {
    id: 'documentation', number: 26, title: 'Documentation du développement', dates: '2026-12-01',
    prs: [], branches: ['feat/documentation'], status: 'review', area: 'plateforme',
    goal: 'Garder une trace claire de chaque étape pour l’équipe, les futurs développeurs et les partenaires.',
    sections: [
      { title: 'Ce qui a été fait', items: [
        'Page Plateforme › Documentation : vue d’ensemble (technologies, principes, rôles) et chaque étape avec son besoin, ce qui a été fait, ses migrations, ses PR et ses commits.',
        'Table des matières, recherche, filtre par domaine, lien direct vers chaque étape.',
      ] },
    ],
    commits: [],
  },
  {
    id: 'sessions', number: 27, title: 'Durée des sessions', dates: '2026-12-01',
    prs: [], branches: ['fix/sessions'], status: 'review', area: 'plateforme',
    goal: 'Une session restait ouverte indéfiniment : chaque renouvellement automatique redonnait 12 h, même sans personne devant l’écran. À l’inverse, une simple coupure réseau renvoyait à la page de connexion. Fermer les sessions inactives, laisser l’administration régler les durées, et ne déconnecter que sur refus réel.',
    sections: [
      { title: 'Ce qui a été fait', items: [
        'Inactivité mesurée d’après les actions de la personne (clic, clavier, toucher), envoyée par l’interface à chaque renouvellement : un onglet resté ouvert ne prolonge plus la session.',
        'Par défaut : 3 h sans action (15 min sur un appareil partagé), et au plus 12 h après la connexion. Appliqué par l’API, qui refuse le renouvellement (session_idle, session_max) et l’inscrit au journal.',
        'Plateforme › Sécurité › Sessions : les trois durées, avec leurs limites, les valeurs par défaut et la dernière modification (auditée). Les sessions ouvertes suivent un nouveau réglage dans les 15 minutes.',
        'Interface : avertissement avant la fin pour inactivité (« Je suis là ») et 5 minutes avant la durée maximale ; message sur la page de connexion qui dit pourquoi la session s’est fermée.',
        'Une coupure réseau ou une erreur du serveur pendant le renouvellement ne déconnecte plus : la requête échoue comme une erreur réseau et la session est gardée. Au chargement de la page, quelques nouveaux essais, puis un avis « Serveur injoignable » si le serveur ne répond toujours pas.',
      ] },
    ],
    migrations: ['0017_session_policy'],
    commits: [],
  },
  {
    id: 'trainings', number: 28, title: 'Formations du personnel', dates: '2026-12-05',
    prs: [], branches: ['feat/formations'], status: 'review', area: 'plateforme',
    goal: 'Gérer les formations que les employés doivent suivre : contenu en documents, audios et vidéos, questionnaire, assignation, suivi de l’équipe, certifications à renouveler et attestations. Une formation se crée dans une résidence ou dans le catalogue commun de la plateforme.',
    sections: [
      { title: 'Ce qui a été fait', items: [
        'Stockage objet compatible S3 pour les fichiers (jusqu’à 300 Mo) : le navigateur envoie et lit directement dans le bucket avec des adresses signées, sans passer par Vercel ; l’API vérifie la taille et le type réel de chaque fichier avant de le rendre visible. Stockage sur disque pour le développement.',
        'Mes formations : à faire (la plus urgente en premier), facultatives, réussies. Lecteur PDF, audio et vidéo dans la page ; documents Office à télécharger. Une vidéo ou un audio compte à 90 % de la lecture.',
        'Questionnaire à choix unique corrigé par l’API, note de passage réglable ; les bonnes réponses ne sont montrées qu’après la réussite. Réussite automatique et attestation PDF avec code de vérification.',
        'Responsable : catalogue (résidence + plateforme), éditeur (contenu avec progression d’envoi, ordre, questionnaire, publication), assignation par rôle ou par personne avec échéance, état de chaque personne, formation suivie ailleurs, annulation d’une réussite, tableau de suivi de l’équipe.',
        'Certifications : validité en mois, renouvellement ouvert 30 jours avant l’expiration ; avis push à l’assignation, 3 jours avant l’échéance, en retard et avant l’expiration.',
        'Plateforme › Formations : catalogue commun publié dans toutes les résidences, avec son usage. Module « Formations » dans les fonctionnalités activables.',
        'Correctif des tests d’absences qui échouaient la fin de semaine (données fictives placées dans la semaine utilisée par les tests).',
      ] },
    ],
    migrations: ['0018_formations'],
    commits: [],
  },
  {
    id: 'super-admin-intervenant', number: 29, title: 'Rôles super admin et intervenant', dates: '2026-12-23',
    prs: [], branches: ['claude/project-thread-nk9egr'], status: 'review', area: 'plateforme',
    goal: 'Contrôler qui administre la plateforme, et ouvrir à un professionnel externe les seuls dossiers dont il a besoin (Loi 25).',
    sections: [
      { title: 'Super admin', items: [
        'Tous les droits de l’administrateur, sans accès aux dossiers ; lui seul invite, nomme, désactive un administrateur ou agit sur son compte.',
        'Base déjà en service : le plus ancien administrateur actif devient super admin à la migration.',
      ] },
      { title: 'Intervenant externe', items: [
        'Invité par la responsable, qui choisit ses résidents (Équipe › Résidents assignés). Aucun résident assigné : aucun dossier visible.',
        'Fiche, alertes de santé, notes et rendez-vous de ces résidents ; il écrit des notes sur eux. Tout le reste lui est refusé d’office par l’API.',
        'Isolation dans la base : la règle RLS de residents tient compte de l’assignation (app.intervenant_id). Assignations et retraits inscrits au journal d’audit.',
      ] },
    ],
    migrations: ['0022_super_admin_intervenant'],
    commits: [],
  },
  {
    id: 'demandes-administrateurs', number: 30, title: 'Écrire aux administrateurs', dates: '2026-12-23',
    prs: [], branches: ['feat/contact-administrateurs'], status: 'review', area: 'plateforme',
    goal: 'Permettre à toute personne d’une résidence de signaler un problème ou de faire une proposition aux administrateurs de la plateforme, et d’en suivre la réponse.',
    sections: [
      { title: 'Ce qui a été fait', items: [
        'Résidence › Contact, pour tous les rôles : nouvelle demande (problème ou proposition), liste de ses demandes, échange de messages. Écrire dans une demande fermée la rouvre.',
        'Plateforme › Demandes, pour tous les administrateurs : filtres par état, type et résidence, réponse, fermeture et réouverture.',
        'Pastille dans le menu des deux côtés, et avis push sans contenu : aux administrateurs pour un nouveau message, à l’auteur pour une réponse.',
        'Demande privée : ni les collègues ni la responsable ne la voient. Elle est inscrite au journal de la plateforme, sans son contenu, et non à celui de la résidence. Fermée en accès d’assistance.',
      ] },
    ],
    migrations: ['0023_demandes_administrateurs'],
    commits: [],
  },
  {
    id: 'formations-lecteurs', number: 31, title: 'Formations : nouvelle présentation', dates: '2026-12-23',
    prs: [], branches: ['feat/formations-lecteurs'], status: 'review', area: 'plateforme',
    goal: 'Rendre les formations plus agréables à suivre : vidéos et documents dans de vrais lecteurs, avancement visible d’un coup d’œil.',
    sections: [
      { title: 'Ce qui a été fait', items: [
        'Mes formations : la plus urgente en grand avec son avancement, les autres en cartes illustrées par catégorie.',
        'Page d’une formation : lecteur à gauche, programme à droite (vignette par format, contenus consultés, questionnaire), contenu suivant proposé à la fin.',
        'Lecteur vidéo et audio de l’application : reculer ou avancer de 10 secondes, vitesse, plein écran, raccourcis clavier. Message et téléchargement si le navigateur ne lit pas le format.',
        'Lecteur PDF (PDF.js, servi par l’application, chargé au besoin) : pages, zoom, plein écran, texte sélectionnable ; même rendu sur téléphone. Repli sur l’aperçu du navigateur.',
        'Correctif : à 90 % d’une vidéo, la page passait au contenu suivant avant la fin.',
      ] },
    ],
    migrations: [],
    commits: [],
  },
  {
    id: 'export-residence', number: 32, title: 'Export complet d’une résidence', dates: '2026-12-23',
    prs: [], branches: ['feat/export-residence'], status: 'review', area: 'plateforme',
    goal: 'Rendre à une résidence toutes ses données, lisibles sans l’application, à la fin du contrat ou en tout temps. Première étape de la gestion des fins de contrat.',
    sections: [
      { title: 'Ce qui a été fait', items: [
        'Administration › Export (responsable, mot de passe redemandé) : un ZIP chiffré en AES-256 avec un PDF par résident, ses documents joints et ses consultations, les registres en CSV et JSON, et un inventaire avec l’empreinte de chaque fichier.',
        'Préparé en arrière-plan à partir d’un seul instantané de la base, gardé dans le stockage objet, supprimé après 7 jours. Le mot de passe du fichier est montré une fois et n’est enregistré nulle part.',
        'Échanges entre employés : exclus par défaut ; inclus seulement avec un motif inscrit au journal. Demandes aux administrateurs et secrets de connexion : jamais.',
        'Un test vérifie que chaque table de la base est exportée ou écartée avec une raison : une nouvelle table ne peut pas être oubliée.',
      ] },
    ],
    migrations: ['0024_export_residence'],
    commits: [],
  },
];
