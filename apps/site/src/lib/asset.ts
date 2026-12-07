// Adresse d'un fichier de public/ (logo, images). En production le site est à
// la racine (« /logo.png ») ; un aperçu construit avec --base ./ (servi dans un
// sous-dossier) donne « ./logo.png », résolu par la balise <base> d'index.html.
export const asset = (file: string) => `${import.meta.env.BASE_URL}${file}`;

// Préfixe des routes : vide en production ; dans un aperçu servi dans un
// sous-dossier, le dossier d'où la page a été ouverte.
export const routerBasename = (): string | undefined =>
  import.meta.env.BASE_URL === './' && typeof document !== 'undefined'
    ? new URL(document.baseURI).pathname.replace(/\/$/, '') || undefined
    : undefined;
