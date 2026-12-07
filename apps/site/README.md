# Site vitrine Havria (`apps/site`)

Site public et commercial de Havria. Son but : donner envie et amener les résidences à **demander une démonstration**. Il ne présente pas toutes les fonctionnalités et n'affiche aucun forfait ni prix : ces détails sont présentés pendant la démonstration.

Ce site est **séparé de l'application** (`apps/web`). Les deux ne partagent ni code exécuté, ni cookie, ni session. Il a son propre déploiement.

## Pages (FR / EN)

| Page | Français | Anglais |
| --- | --- | --- |
| Accueil | `/` | `/en` |
| Plateforme | `/plateforme` | `/en/platform` |
| Pour les résidences | `/residences` | `/en/residences` |
| Sécurité et confidentialité | `/securite` | `/en/security` |
| Demander une démonstration | `/demonstration` | `/en/demo` |

La liste des pages et de leurs adresses se trouve dans `src/lib/pages.ts`. Le routeur, les liens, le changement de langue, le pré-rendu et le sitemap s'appuient tous sur cette liste.

## Démarrer

```bash
cd apps/site
npm install
npm run dev        # http://localhost:5174
npm run build      # vérification des types, build, puis pré-rendu HTML de chaque page
npm run preview    # aperçu de dist/ (les adresses sans « / » final s'ouvrent sur l'accueil : c'est normal en local, Vercel les sert correctement)
npm run lint
```

## Réglages (variables d'environnement, voir `.env.example`)

| Variable | Rôle | Sans réglage |
| --- | --- | --- |
| `VITE_APP_URL` | Adresse de l'application (`apps/web`). Le bouton « Accéder à mon compte » ouvre `<VITE_APP_URL>/connexion` | Le bouton ouvre `/connexion` sur le domaine du site |
| `VITE_SITE_URL` | Adresse publique du site. Sert aux adresses canoniques, aux liens hreflang, à `sitemap.xml` et à l'image de partage | Pas de sitemap, pas d'adresse canonique |
| `VITE_DEMO_ENDPOINT` | Service qui reçoit les demandes de démonstration (POST JSON) | Le formulaire est validé, mais n'envoie rien et l'indique clairement |
| `VITE_CONTACT_EMAIL` | Courriel de contact, affiché dans le pied de page et proposé pour envoyer la demande par courriel | Pas de lien courriel |

Le formulaire envoie ce JSON : `{ name, email, residence, role, type, phone, message, consent, lang, source }`. Les valeurs possibles de `type` sont `rpa`, `ri`, `both` et `other`.

## Déploiement (Vercel)

Créer un **nouveau projet Vercel** relié au même dépôt, avec ces réglages :

- **Root Directory** : `apps/site`
- Framework et commandes : lus dans `vercel.json`
- Variables : celles du tableau ci-dessus

`cleanUrls` sert `/plateforme` à partir de `dist/plateforme/index.html`. Une adresse inconnue reçoit `404.html`.

## Organisation du code

```
src/
  lib/pages.ts        pages et adresses dans chaque langue
  lib/seo.ts          titre, description, canonique, hreflang, Open Graph, données structurées
  lib/config.ts       variables d'environnement
  i18n/fr, i18n/en    tous les textes (l'anglais doit avoir les mêmes clés que le français, sinon la compilation échoue)
  components/         en-tête, menu mobile, pied de page, blocs communs
  components/product/ écrans de l'application reproduits avec des données fictives
  pages/              une page par fichier
  entry-server.tsx    rendu HTML pour le pré-rendu
scripts/prerender.mjs pages HTML, 404, sitemap.xml, robots.txt
```

**Règles de contenu :**
- Pas de faux témoignages, de chiffres commerciaux inventés ni de prix.
- Aucune certification ni conformité garantie n'est annoncée.
- Les fonctions encore en développement (pointage, horaires avancés) ne sont pas mentionnées.
- L'application mobile est présentée comme une application web installable depuis le navigateur, pas comme une app des magasins d'applications.

Les écrans reproduits (`components/product/`) suivent les intitulés réels de l'application. Pour les remplacer par de vraies captures, il suffit de changer le contenu d'un `AppFrame`.

Le logo vient de `apps/web/brand/logo-original.png`. Les fichiers `havria-mark*.webp` et `havria-og.png` (image de partage, 1200 × 630) en sont tirés.
