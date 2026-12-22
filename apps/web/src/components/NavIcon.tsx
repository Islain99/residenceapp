// Icônes de la navigation (barre du bas sur téléphone, menu « Plus ») : traits
// de même épaisseur, couleur du texte (currentColor). Dessinées ici plutôt que
// des caractères (◷ ✉…), qui s'affichent différemment d'un téléphone à
// l'autre (l'enveloppe devient un émoji en couleur sur iPhone).
import type { ReactNode } from 'react';

const PATHS: Record<string, ReactNode> = {
  // Relève : presse-papiers coché
  releve: <>
    <rect x="8" y="3" width="8" height="4" rx="1" />
    <path d="M16 5h2a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2" />
    <path d="m9 14 2 2 4-4" />
  </>,
  // Journal : livre ouvert
  journal: <>
    <path d="M2.5 5H8a4 4 0 0 1 4 4v11a3 3 0 0 0-3-3H2.5z" />
    <path d="M21.5 5H16a4 4 0 0 0-4 4v11a3 3 0 0 1 3-3h6.5z" />
  </>,
  // Suivis : cercle coché
  suivis: <>
    <circle cx="12" cy="12" r="9" />
    <path d="m8.5 12 2.5 2.5 5-5" />
  </>,
  // Messages : bulle
  messages: <path d="M20.5 11.5a8 8 0 0 1-11.7 7.1L3.5 20l1.4-4.8a8 8 0 1 1 15.6-3.7z" />,
  // Agenda : calendrier
  agenda: <>
    <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
    <path d="M8 3v4M16 3v4M3.5 10h17" />
  </>,
  // Horaires : horloge
  horaires: <>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7.5V12l3 2" />
  </>,
  // Résidents : deux personnes
  residents: <>
    <circle cx="9" cy="8" r="3.5" />
    <path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
    <path d="M15.5 4.6a3.5 3.5 0 0 1 0 6.8M17.5 14.2A6.5 6.5 0 0 1 21.5 20" />
  </>,
  // Médicaments : gélule
  medicaments: <>
    <rect x="3.2" y="8.5" width="17.6" height="7" rx="3.5" transform="rotate(-45 12 12)" />
    <path d="m9.5 9.5 5 5" />
  </>,
  // Formations : toque de diplômé
  formations: <>
    <path d="M2.5 9 12 4.5 21.5 9 12 13.5z" />
    <path d="M6.5 11v4.5c0 1.4 2.5 3 5.5 3s5.5-1.6 5.5-3V11" />
    <path d="M21.5 9v5" />
  </>,
  // Statistiques : colonnes sur une ligne de base
  statistiques: <>
    <path d="M3 20h18" />
    <path d="M6 16v-4M11 16V7M16 16v-6M21 16V4" />
  </>,
  // Incidents : triangle d'avertissement
  incidents: <>
    <path d="M10.3 4.2 2.8 17.5A2 2 0 0 0 4.5 20.5h15a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z" />
    <path d="M12 9.5v4.5" />
    <circle cx="12" cy="17" r=".6" fill="currentColor" />
  </>,
  // Administration : réglages (curseurs)
  admin: <>
    <path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1" />
    <circle cx="15" cy="6" r="2" />
    <circle cx="9" cy="12" r="2" />
    <circle cx="17" cy="18" r="2" />
  </>,
  // Mon profil : silhouette
  profil: <>
    <circle cx="12" cy="8" r="4" />
    <path d="M4 21a8 8 0 0 1 16 0" />
  </>,
  // Aide : point d'interrogation dans un cercle
  aide: <>
    <circle cx="12" cy="12" r="9" />
    <path d="M9.6 9.4a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.7" />
    <circle cx="12" cy="17" r=".6" fill="currentColor" />
  </>,
  // Quitter : porte et flèche
  sortie: <>
    <path d="M14 4H6a1.5 1.5 0 0 0-1.5 1.5v13A1.5 1.5 0 0 0 6 20h8" />
    <path d="M10 12h10.5M17 8.5l3.5 3.5-3.5 3.5" />
  </>,
  // Résidence (plateforme) : la maison
  residence: <>
    <path d="M3 11.5 12 4l9 7.5" />
    <path d="M5.5 9.5V20h13V9.5" />
    <path d="M10 20v-5.5h4V20" />
  </>,
  // Sécurité : bouclier
  securite: <>
    <path d="M12 3.5 19.5 6v5.5c0 4.6-3.2 7.6-7.5 9-4.3-1.4-7.5-4.4-7.5-9V6z" />
    <path d="m9 12 2.2 2.2L15.2 10" />
  </>,
  // Petites actions : flèches, fermer, chercher, lieu, annonce, équipe
  gauche: <path d="M14.5 6 8.5 12l6 6" />,
  droite: <path d="m9.5 6 6 6-6 6" />,
  fermer: <path d="m6 6 12 12M18 6 6 18" />,
  chercher: <>
    <circle cx="10.5" cy="10.5" r="6.5" />
    <path d="m15.5 15.5 5 5" />
  </>,
  lieu: <>
    <path d="M12 21c4.3-4.4 6.5-7.8 6.5-10.8a6.5 6.5 0 0 0-13 0C5.5 13.2 7.7 16.6 12 21z" />
    <circle cx="12" cy="10" r="2.3" />
  </>,
  annonce: <>
    <path d="M4 10v4h3.5l8.5 4.5v-13L7.5 10z" />
    <path d="M19 9.5a4 4 0 0 1 0 5M7.5 14l1.5 5.5" />
  </>,
  equipe: <>
    <circle cx="12" cy="8.5" r="3" />
    <path d="M6.5 19a5.5 5.5 0 0 1 11 0" />
    <path d="M5.8 12.3a2.5 2.5 0 1 1 .7-4.8M2.5 17.5a4.5 4.5 0 0 1 2.7-3.5M18.2 12.3a2.5 2.5 0 1 0-.7-4.8M21.5 17.5a4.5 4.5 0 0 0-2.7-3.5" />
  </>,
  // Barre du haut : cloche, lune, soleil ; tableau de bord : flèche en coin
  cloche: <>
    <path d="M6 10a6 6 0 0 1 12 0c0 5 2 6.5 2 6.5H4S6 15 6 10z" />
    <path d="M10 19.5a2.2 2.2 0 0 0 4 0" />
  </>,
  lune: <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" />,
  soleil: <>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
  </>,
  coin: <path d="M7 17 17 7M8.5 7H17v8.5" />,
  // Connexion : enveloppe, cadenas, œil
  courriel: <>
    <rect x="3" y="5" width="18" height="14" rx="2.5" />
    <path d="m6.5 9 5.5 4.2 5.5-4.2" />
  </>,
  cadenas: <>
    <rect x="4.5" y="10.5" width="15" height="10" rx="2.5" />
    <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3M12 14.5v2" />
  </>,
  entrer: <path d="M4.5 12h15M13.5 18l6-6-6-6" />,
  oeil: <>
    <path d="M2.5 12C5 7.8 8.2 5.8 12 5.8s7 2 9.5 6.2c-2.5 4.2-5.7 6.2-9.5 6.2S5 16.2 2.5 12z" />
    <circle cx="12" cy="12" r="3" />
  </>,
  // Plus : trois points
  plus: <>
    <circle cx="5" cy="12" r="1.3" fill="currentColor" />
    <circle cx="12" cy="12" r="1.3" fill="currentColor" />
    <circle cx="19" cy="12" r="1.3" fill="currentColor" />
  </>,
};

export type NavIconName = keyof typeof PATHS;

export function NavIcon({ name, className = 'size-6' }: { name: NavIconName; className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {PATHS[name]}
    </svg>
  );
}
