// Page d'accueil
export default {
  hero: {
    // Face bleu nuit : ce qui se passe aujourd'hui. \n = retour à la ligne.
    questions: [
      'UNE CONSIGNE\nOUBLIÉE ?',
      'LE CAHIER\nINTROUVABLE ?',
      'UN SUIVI\nPERDU ?',
      'UN REMPLAÇANT\nÀ TROUVER ?',
    ],
    // Face claire : la réponse Havria
    answers: [
      'TOUT EST\nTRANSMIS.',
      'TOUT EST\nAU MÊME ENDROIT.',
      'CHAQUE SUIVI\nA SON NOM.',
      'L’ÉQUIPE\nEST ORGANISÉE.',
    ],
    tagline: 'Havria réunit la relève, le suivi des résidents et l’organisation de l’équipe des résidences.',
    charmLabel: 'Balancer la clé pour retourner la page',
  },
  problems: {
    title: 'Ce qui se perd entre deux quarts',
    intro: 'Dans beaucoup de résidences, l’information circule encore sur papier, de vive voix et par texto. Chaque relève devient un risque.',
    items: [
      { title: 'Des informations perdues aux changements de quart', body: 'Une consigne dite de vive voix à 15 h n’arrive pas toujours à l’équipe de nuit.' },
      { title: 'Des documents papier difficiles à retrouver', body: 'Le cahier de bord, les feuilles de relève et les fiches s’empilent au poste.' },
      { title: 'Une communication dispersée', body: 'Textos, babillard, appels, notes collées : personne n’a la vue d’ensemble.' },
      { title: 'Des suivis oubliés', body: 'Rappeler une famille, renouveler une ordonnance : rien ne dit qui s’en occupe.' },
      { title: 'Des absences compliquées à gérer', body: 'Trouver un remplaçant la veille, au téléphone, en surveillant le temps supplémentaire.' },
      { title: 'Peu de visibilité pour la direction', body: 'Savoir ce qui se passe vraiment demande de lire des pages, ou de demander.' },
    ],
  },
  deal: {
    title: ['Quatre domaines.', 'Une seule plateforme.'],
    hint: 'Faites défiler pour les découvrir.',
    after: 'Tout ce qui fait tourner une résidence, au même endroit.',
  },
  how: {
    title: 'Une seule plateforme, du premier mot à la dernière action',
    intro: 'Havria remplace les cahiers de bord, les feuilles de relève et les communications dispersées par un parcours simple que toute l’équipe suit de la même façon.',
    steps: [
      { title: 'Noter', body: 'Chaque observation va au journal du résident, tapée ou dictée, avec sa catégorie. Une consigne importante est marquée prioritaire.' },
      { title: 'Relayer', body: 'En début de quart, la relève montre ce qui s’est passé depuis la dernière : consignes prioritaires d’abord, à confirmer une à une.' },
      { title: 'Suivre', body: 'Une action à faire devient un suivi assigné à quelqu’un ou à l’équipe, jusqu’à ce qu’il soit marqué fait.' },
    ],
  },
  modules: {
    title: 'Un aperçu de ce qui change',
    intro: 'Quelques écrans parmi d’autres. Le reste, nous vous le montrons en démonstration, à partir de la réalité de votre résidence.',
    tabsLabel: 'Aperçus de Havria',
    more: 'Et bien d’autres outils, présentés en démonstration.',
    items: {
      handover: { name: 'La relève', body: 'En arrivant, chacun voit ce qui s’est passé depuis son dernier quart. Les consignes importantes passent en premier.' },
      resident: { name: 'Le dossier du résident', body: 'Tout ce qu’il faut savoir sur un résident, au même endroit, et seulement ce que votre rôle permet de voir.' },
      mar: { name: 'Les médicaments', body: 'La feuille d’administration du jour, claire au premier coup d’œil : ce qui est en retard, ce qui est à donner.' },
      schedule: { name: 'Les horaires', body: 'Les quarts, les congés et les remplacements, sans tableau papier ni chaîne de textos.' },
    },
  },
  teams: {
    title: 'Chacun voit ce dont il a besoin',
    intro: 'Le même dossier ne s’affiche pas de la même façon pour tout le monde. Les permissions suivent le rôle de chaque personne.',
    rolesLabel: 'Rôle',
    roles: {
      prepose: { name: 'Préposé·e', body: 'Lit la relève en arrivant, note ce qui se passe, prend les suivis. Voit les alertes utiles au quart, pas le dossier de santé complet.' },
      nurse: { name: 'Infirmière', body: 'Écrit les consignes prioritaires, corrige ou annule une note, gère les résidents, leur dossier de santé et leurs médicaments.' },
      manager: { name: 'Responsable', body: 'Tout ce que fait l’infirmière, plus l’équipe, les horaires, les absences, le journal d’audit et l’export d’un dossier.' },
    },
  },
  security: {
    title: 'Des renseignements protégés, des actions tracées',
    intro: 'Havria traite des renseignements de santé. La sécurité fait partie de chaque écran, pas d’une option à activer.',
    items: [
      { title: 'Permissions par rôle', body: 'Chaque personne n’accède qu’à ce que son rôle permet. L’API refuse le reste.' },
      { title: 'Journal d’audit', body: 'Qui a consulté ou modifié quoi, et quand. Rien ne s’efface.' },
      { title: 'Double authentification', body: 'Obligatoire pour les responsables et l’administration.' },
      { title: 'Appareils partagés', body: 'Déconnexion après 15 minutes sans activité au poste commun, par défaut.' },
    ],
  },
  finalCta: {
    title: 'Découvrez une nouvelle façon de gérer votre résidence.',
    body: 'Une démonstration personnalisée, avec des données fictives, à partir de la réalité de votre résidence.',
  },
};
