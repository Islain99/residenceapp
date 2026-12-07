// Page « Pour les résidences » : RPA, RI, et les bénéfices par profil
export default {
  title: 'Pensée pour la réalité des résidences du Québec',
  intro: 'Une RPA de 30 logements et une ressource intermédiaire n’ont pas les mêmes équipes ni les mêmes obligations. Havria s’ajuste à votre établissement plutôt que l’inverse.',
  typesLabel: 'Type d’établissement',
  types: {
    rpa: {
      name: 'Résidences privées pour aînés',
      short: 'RPA',
      body: 'Des équipes qui se relaient jour, soir et nuit, des résidents plus ou moins autonomes, des familles à tenir informées.',
      points: [
        'La relève remplace le cahier de bord et les feuilles papier',
        'Les rendez-vous et transports des résidents dans la relève du jour',
        'Les horaires et les remplacements gérés au même endroit',
      ],
    },
    ri: {
      name: 'Ressources intermédiaires',
      short: 'RI',
      body: 'Des usagers aux besoins particuliers, des consignes précises à transmettre, des observations à consigner avec rigueur.',
      points: [
        'Des consignes prioritaires confirmées par chaque intervenant',
        'Un journal par usager, avec l’historique de chaque correction',
        'Le registre des incidents et accidents, de la déclaration à l’analyse',
      ],
    },
  },
  adapt: {
    title: 'Votre résidence, vos réglages',
    body: 'Chaque module s’active selon vos besoins, rôle par rôle : masqué, en consultation ou complet. Des préposés en consultation seulement sur les médicaments, une résidence qui n’utilise pas les horaires : tout se règle, et réactiver un module rend ses données.',
  },
  profilesTitle: 'Ce que chacun y gagne',
  profiles: [
    { role: 'Préposés', gain: 'Moins de papier, plus de temps auprès des résidents', body: 'Une relève claire en arrivant, des notes dictées au micro, des suivis qu’on ne cherche plus.' },
    { role: 'Infirmières', gain: 'Des consignes qui arrivent vraiment', body: 'Chaque consigne prioritaire est confirmée par l’équipe. Le dossier de santé et les médicaments sont à jour, avec leur historique.' },
    { role: 'Responsables', gain: 'Une équipe organisée sans courir après l’information', body: 'Horaires, absences, remplacements, incidents : tout est au même endroit, et chaque action est tracée.' },
    { role: 'Directions', gain: 'Une vue d’ensemble fiable, sans lire des pages de cahier', body: 'Des statistiques sur les résidents et les incidents, comparées à la période précédente, et un journal d’audit pour répondre aux demandes.' },
  ],
  multi: {
    title: 'Plusieurs établissements ?',
    body: 'Chaque résidence garde ses données, ses réglages et son équipe. L’administration de la plateforme gère les résidences sans jamais voir le contenu des dossiers.',
  },
};
