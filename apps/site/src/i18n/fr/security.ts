// Page « Sécurité et confidentialité ». Mécanismes réellement en place dans
// l'application ; aucune certification ni conformité garantie n'est annoncée.
export default {
  title: 'La confidentialité des résidents, prise au sérieux',
  intro: 'Une résidence confie à Havria des renseignements de santé. Voici les mécanismes en place dans l’application pour les protéger et pour savoir, en tout temps, qui a fait quoi.',
  groups: [
    {
      name: 'Où vivent vos données',
      items: [
        { title: 'Hébergement au Canada', status: 'En cours', body: 'Les données des résidences seront hébergées au Canada, dans la région infonuagique canadienne. Le déménagement est en cours : nous vous disons en démonstration où il en est.' },
        { title: 'Connexions chiffrées', body: 'Tout ce qui circule entre l’appareil et le serveur passe par une connexion chiffrée, au poste comme sur le téléphone.' },
        { title: 'Une démonstration sans vraies données', body: 'La démonstration se fait avec des résidents fictifs. Aucun renseignement réel n’est demandé pour découvrir Havria.' },
      ],
    },
    {
      name: 'Qui peut voir quoi',
      items: [
        { title: 'Permissions selon le rôle', body: 'Préposé, infirmière, responsable : chacun n’accède qu’à ce que son rôle permet. Le serveur vérifie chaque demande ; l’écran ne fait que refléter ces règles.' },
        { title: 'Protection des informations sensibles', body: 'Le profil de santé complet et les notes réservées ne sont visibles que par l’infirmière et la responsable. Chaque résidence ne voit que ses propres données.' },
        { title: 'Notifications sans données nominatives', body: 'Une notification annonce une consigne, un message ou un suivi, sans jamais afficher le nom d’un résident ni le contenu. Il faut ouvrir l’application.' },
      ],
    },
    {
      name: 'Ce qui reste tracé',
      items: [
        { title: 'Historique des modifications', body: 'Une note ou un dossier de santé corrigé garde sa version précédente. Une note annulée reste visible, avec son motif. Rien n’est supprimé.' },
        { title: 'Journal d’audit', body: 'Les consultations et les modifications sensibles sont inscrites : qui, quoi, quand. La responsable le consulte dans l’administration de sa résidence.' },
      ],
    },
    {
      name: 'Qui peut se connecter',
      items: [
        { title: 'Double authentification', body: 'Obligatoire pour les responsables et l’administration de la plateforme : un code d’une application d’authentification à chaque connexion, avec des codes de secours.' },
        { title: 'Déconnexion automatique', body: 'Une session se ferme après une période sans activité, plus courte sur un appareil partagé au poste. Aucune donnée de résident n’est gardée hors connexion.' },
      ],
    },
    {
      name: 'Loi 25',
      items: [
        { title: 'Demandes d’accès', body: 'L’export complet du dossier d’un résident aide la résidence à répondre à une demande d’accès à ses renseignements personnels.' },
      ],
    },
  ],
  disclaimer: 'Havria fournit des outils qui aident votre résidence à protéger les renseignements personnels. Ils ne remplacent pas vos propres politiques ni l’avis de votre conseiller juridique, et l’application ne détient pas de certification officielle.',
  demoHook: {
    title: 'Des questions sur la protection des données ?',
    body: 'Nous en parlons volontiers pendant la démonstration, avec la personne responsable de la protection des renseignements personnels de votre résidence.',
  },
};
