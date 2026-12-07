// Page « Plateforme » : ce que Havria change, par grand domaine.
// Volontairement sans liste exhaustive : le détail se voit en démonstration.
export default {
  title: 'Tout ce qui fait tourner une résidence, enfin réuni',
  intro: 'Havria remplace le cahier de bord, les feuilles de relève et une bonne part du travail administratif. Voici les quatre grands domaines qu’elle couvre.',
  areasLabel: 'Domaines de la plateforme',
  areas: [
    {
      id: 'communication',
      name: 'Communication et relève',
      pitch: 'L’information passe d’un quart à l’autre sans se perdre.',
      points: [
        'Une relève qui montre à chacun ce qui s’est passé depuis son dernier quart',
        'Des consignes prioritaires confirmées par chaque membre de l’équipe',
        'Des suivis assignés, une messagerie interne et des annonces avec confirmation de lecture',
      ],
    },
    {
      id: 'residents',
      name: 'Suivi des résidents',
      pitch: 'Un dossier complet et à jour, que l’on consulte en quelques secondes.',
      points: [
        'La fiche, le dossier de santé et les documents de chaque résident',
        'Les alertes utiles au quart, visibles par toute l’équipe',
        'La feuille d’administration des médicaments, dose par dose',
      ],
    },
    {
      id: 'staff',
      name: 'Gestion du personnel',
      pitch: 'Des horaires clairs et des remplacements trouvés plus vite.',
      points: [
        'Les quarts de l’équipe, semaine par semaine',
        'Les demandes de congé et les banques de vacances',
        'Des quarts à combler offerts à l’équipe, avec un avertissement de temps supplémentaire',
      ],
    },
    {
      id: 'compliance',
      name: 'Gestion et conformité',
      pitch: 'Une vue d’ensemble pour la direction, et des traces pour chaque action.',
      points: [
        'Un registre des incidents et accidents, de la déclaration à la fermeture',
        'Des statistiques comparées à la période précédente',
        'Un journal d’audit et l’export complet du dossier d’un résident',
      ],
    },
  ],
  everywhere: {
    title: 'Au poste, sur la tablette, dans la poche',
    body: 'Havria fonctionne dans le navigateur, sur ordinateur, tablette et téléphone. Sur téléphone et tablette, elle s’installe comme une application, directement depuis le navigateur, et envoie des notifications sans jamais afficher de nom de résident.',
    points: ['Français et anglais, pour toute l’équipe', 'Dictée des notes au micro', 'Aucune installation sur vos serveurs'],
  },
  demoHook: {
    title: 'Le reste se voit mieux en vrai',
    body: 'Lors d’une démonstration, nous parcourons Havria avec vous, sur des données fictives, en suivant une journée type de votre résidence.',
  },
};
