// Dernière action de la personne (clic, toucher, clavier, défilement).
//
// Partagée entre les onglets (localStorage) : une personne active dans un
// onglet n'est pas déconnectée par un autre resté ouvert en arrière-plan.
// Envoyée à l'API à chaque renouvellement de session (POST /auth/refresh) :
// le serveur mesure l'inactivité d'après elle, pas d'après les appels
// automatiques de l'interface (actualisation des listes, avis).
const STORAGE_KEY = 'journal:last-activity';
export const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;

let local = 0;          // cet onglet (si le stockage est indisponible)
let lastWrite = 0;

function readShared(): number {
  try {
    return Number(localStorage.getItem(STORAGE_KEY)) || 0;
  } catch {
    return 0;
  }
}

export function lastActivity(): number {
  return Math.max(local, readShared());
}

// force : écrit tout de suite (connexion, « Je suis là ») ; sinon au plus une
// écriture toutes les 10 s
export function markActivity(force = false) {
  const now = Date.now();
  local = now;
  if (!force && now - lastWrite < 10_000) return;
  lastWrite = now;
  try {
    localStorage.setItem(STORAGE_KEY, String(now));
  } catch {
    // navigation privée : suivi dans cet onglet seulement
  }
}

let listening = false;
const onEvent = () => markActivity();

// Suivi des actions, une seule fois par onglet
export function trackActivity() {
  if (listening) return;
  listening = true;
  for (const event of ACTIVITY_EVENTS) window.addEventListener(event, onEvent, { passive: true });
}
