// Réglages du déploiement (variables Vite, lues à la compilation).
// Voir apps/site/README.md et .env.example.

// Adresse de l'application Havria (apps/web), pour « Accéder à mon compte ».
// Sans réglage : la page de connexion sur le même domaine.
const appUrl = (import.meta.env.VITE_APP_URL ?? '').replace(/\/+$/, '');
export const LOGIN_URL = appUrl ? `${appUrl}/connexion` : '/connexion';

// Envoi du formulaire de démonstration : adresse qui reçoit un POST JSON.
// Sans réglage, le formulaire n'envoie rien et le dit clairement.
export const DEMO_ENDPOINT: string = import.meta.env.VITE_DEMO_ENDPOINT ?? '';

// Courriel de contact (lien « écrire un courriel », pied de page). Facultatif.
export const CONTACT_EMAIL: string = import.meta.env.VITE_CONTACT_EMAIL ?? '';
