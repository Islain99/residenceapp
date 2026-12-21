# Havria — Migration de Railway/Vercel vers AWS (Canada)

> Document de référence de l'infrastructure de production.
> Dernière mise à jour : 21 décembre 2026 · Auteur : Frank Fosso
> **Aucun mot de passe ni aucune clé secrète dans ce document.** Toutes les valeurs sensibles sont dans AWS Secrets Manager (`havria/api`).

---

## Sommaire

1. [En bref](#1-en-bref)
2. [Avant / après](#2-avant--après)
3. [Architecture](#3-architecture)
4. [Inventaire des ressources AWS](#4-inventaire-des-ressources-aws)
5. [Étapes de la migration, en détail](#5-étapes-de-la-migration-en-détail)
6. [Courriels : de Brevo à Amazon SES](#6-courriels--de-brevo-à-amazon-ses)
7. [Comptes : admin, responsables, comptes fictifs](#7-comptes--admin-responsables-comptes-fictifs)
8. [Exploitation au quotidien](#8-exploitation-au-quotidien)
9. [Problèmes rencontrés et solutions](#9-problèmes-rencontrés-et-solutions)
10. [Reste à faire](#10-reste-à-faire)
11. [Règles de sécurité](#11-règles-de-sécurité)

---

## 1. En bref

Depuis le **20 décembre 2026**, l'application Havria tourne entièrement sur **AWS, région Canada (Central) `ca-central-1`** :

- l'**interface** (React, PWA) sur **AWS Amplify** → `https://app.havria.ca` ;
- l'**API** (Fastify, Node.js 22) sur **Amazon ECS Fargate**, derrière un **Application Load Balancer** → `https://api.havria.ca` ;
- la **base PostgreSQL 17** sur **Amazon RDS**, privée (non joignable depuis Internet) ;
- les **courriels** (invitations, mot de passe oublié, avis) sur **Amazon SES** ;
- les **secrets** dans **AWS Secrets Manager**.

Pourquoi : pouvoir affirmer que les données sont **hébergées au Canada** (argument clé pour les RPA/RI et la Loi 25), avoir des sauvegardes automatiques, du chiffrement, des journaux et un réseau isolé.

La nouvelle base est partie **de zéro avec des données fictives** (`SEED_DEMO=true`). Rien n'a été copié depuis Railway. **Aucune vraie donnée de résident** tant que l'avis juridique (Loi 25 / EFVP) n'est pas obtenu.

- Compte AWS : `440744240823`
- Utilisateurs IAM : `Frank_Havria` et celui d'Islain (groupe `Havria-Equipe`). Jamais le compte root.
- Coût visé : environ **50 à 60 $ / mois** (budget `havria-mensuel`).
- Tableau de suivi (whiteboard) : 11 étapes faites sur 14 au 20 décembre.

---

## 2. Avant / après

| Élément | Avant | Après (AWS ca-central-1) |
| --- | --- | --- |
| Interface `app.havria.ca` | Vercel (compte d'Islain) | Amplify, application « Havria web » |
| Relais `/api` | `apps/web/vercel.json` → Railway | Réécriture Amplify → `https://api.havria.ca` |
| API | Railway (Docker, `apps/api/Dockerfile`) | ECS Fargate, même `Dockerfile` |
| Préparation de la base (`db:setup`) | Étape « pre-deploy » de Railway | Tâche ECS `havria-db-setup`, lancée à la main |
| Base PostgreSQL | Railway | RDS `havria-db` (privée, chiffrée, sauvegardes 7 jours) |
| Variables secrètes | Variables Railway | Secrets Manager `havria/api` |
| Courriels | Brevo (API HTTPS) | Amazon SES (SMTP) |
| Fichiers des formations | Disque / bucket Railway | **À faire** : bucket S3 (étape 6, reportée) |
| DNS `havria.ca` | WHC → Route 53 (déjà fait) | Route 53 (inchangé) |

Railway et Vercel restent allumés **environ une semaine** en secours, puis seront arrêtés (étape 13).

---

## 3. Architecture

```
Navigateur / PWA
      │  https://app.havria.ca
      ▼
┌──────────────────────────┐
│ AWS Amplify (Havria web) │  interface React (apps/web)
│  réécriture /api/<*>  ───┼──► https://api.havria.ca/<*>
└──────────────────────────┘
                                   │  HTTPS (certificat ACM)
                                   ▼
                      ┌───────────────────────────┐
                      │ Application Load Balancer │  havria-alb  (sg: havria-alb-sg)
                      │  443 → groupe cible       │  80 → redirection 301 vers 443
                      └───────────────────────────┘
                                   │  HTTP 3000
                                   ▼
                      ┌───────────────────────────┐
                      │ ECS Fargate, service      │  havria-api  (sg: havria-api-sg)
                      │ havria-api (1 tâche)      │  lit le secret havria/api au démarrage
                      └───────────────────────────┘
                         │ 5432 (TLS)        │ SMTP 465           │ journaux
                         ▼                   ▼                    ▼
                ┌────────────────┐   ┌──────────────┐   ┌─────────────────────┐
                │ RDS PostgreSQL │   │ Amazon SES   │   │ CloudWatch Logs     │
                │ havria-db      │   │ havria.ca    │   │ /ecs/havria-api     │
                │ (privée)       │   └──────────────┘   └─────────────────────┘
                └────────────────┘
```

**Trajet d'une requête**

1. Le navigateur ouvre `app.havria.ca` : Amplify envoie l'interface.
2. L'interface appelle `/api/…` **sur la même adresse**. La réécriture Amplify relaie vers `https://api.havria.ca/…` en retirant `/api` (comme le faisait `vercel.json`). Le cookie de session reste donc sur un seul domaine (`SameSite=Strict`).
3. Le répartiteur `havria-alb` termine le HTTPS (certificat ACM) et transmet à l'API sur le port 3000.
4. L'API se connecte à RDS avec le compte `app_user` (connexion chiffrée) et envoie les courriels par SES.

`TRUST_PROXY=2` : deux proxys sont devant l'API (Amplify/CloudFront, puis le répartiteur). Sans ce réglage, toutes les requêtes sembleraient venir de la même adresse et la limite de connexions par IP s'appliquerait à tout le monde.

Le site vitrine `havria.ca` est une **autre** application Amplify (`havria-site`), indépendante.

---

## 4. Inventaire des ressources AWS

| Ressource | Service | Nom | Rôle |
| --- | --- | --- | --- |
| Budget | Billing | `havria-mensuel` | Alerte de coût mensuel par courriel |
| Groupe de sécurité | EC2 | `havria-alb-sg` | Entrée 443/80 publique (IPv4 + IPv6) |
| Groupe de sécurité | EC2 | `havria-api-sg` | Entrée 3000 depuis `havria-alb-sg` ; **sortie : tout le trafic** |
| Groupe de sécurité | EC2 | `havria-db-sg` | Entrée 5432 depuis `havria-api-sg` seulement |
| Base de données | RDS | `havria-db` | PostgreSQL 17, `db.t4g.micro`, 20 Go gp3, instance unique, chiffrée, sauvegardes 7 jours, protection contre la suppression ; base initiale `Residence_PS`, utilisateur principal `havria_admin` |
| Secret | Secrets Manager | `havria/api` | 8 clés (voir §5.4) |
| Dépôt d'images | ECR | `havria-api` | Image Docker de l'API (balise `v1`) |
| Certificat | ACM | `api.havria.ca` | HTTPS du répartiteur, renouvelé automatiquement |
| Groupe cible | EC2 | `havria-api-tg` | Type IP, HTTP 3000, santé `/health` |
| Répartiteur | EC2 | `havria-alb` | Internet-facing, IPv4, 3 zones ; HTTPS:443 → `havria-api-tg` ; HTTP:80 → 301 |
| Rôle IAM | IAM | `ecsTaskExecutionRole` | `AmazonECSTaskExecutionRolePolicy` + politique en ligne `havria-secret-et-journaux` |
| Cluster | ECS | `havria` | Fargate uniquement |
| Définition de tâche | ECS | `havria-api` | L'API, en continu |
| Définition de tâche | ECS | `havria-db-setup` | Rôles, migrations, données fictives ; s'arrête ensuite |
| Service | ECS | `havria-api` | 1 tâche, derrière le répartiteur, disjoncteur avec restauration |
| Groupe de journaux | CloudWatch | `/ecs/havria-api` | Flux `api/…` et `db-setup/…` |
| Enregistrement DNS | Route 53 | `api.havria.ca` | A / Alias → `havria-alb` |
| Enregistrement DNS | Route 53 | `app.havria.ca` | Créé par Amplify |
| Enregistrement DNS | Route 53 | `_dmarc.havria.ca` | TXT DMARC (`p=none`) |
| Identité | SES | `havria.ca` | Domaine vérifié, Easy DKIM |
| Utilisateur IAM | IAM | `havria-ses-smtp` | Identifiants SMTP de SES (politique `AmazonSesSendingAccess`) |
| Application | Amplify | Havria web (`djzeqvf6tbvvo`) | Interface, branche `main`, monorepo `apps/web`, domaine `app.havria.ca` |

---

## 5. Étapes de la migration, en détail

Toutes les étapes se font dans la **console AWS**, région **Canada (Central)** (vérifier en haut à droite à chaque fois : plusieurs erreurs venaient d'une mauvaise région).

### 5.1 Étape 1 — Budget

Billing → Budgets → Créer un budget → **Budget de dépenses mensuel** (pas « AI cost budget ») → nom `havria-mensuel`, montant ~75 $, alerte par courriel (confirmer l'adresse avec le lien reçu).

### 5.2 Étape 2 — Groupes de sécurité

EC2 → Réseau et sécurité → Groupes de sécurité → Créer, dans le **VPC par défaut**. Descriptions **sans accents** (AWS les refuse).

1. `havria-alb-sg` — entrées : HTTPS et HTTP depuis `0.0.0.0/0` et `::/0`.
2. `havria-api-sg` — entrée : TCP 3000, source `havria-alb-sg`. **Sortie : « Tout le trafic » vers `0.0.0.0/0`** (type de destination « N'importe où-IPv4 »). Sans cette règle, les tâches ne peuvent ni tirer l'image ni lire le secret.
3. `havria-db-sg` — entrée : PostgreSQL 5432, source `havria-api-sg`.

### 5.3 Étape 3 — Base RDS

RDS → Créer une base de données :

- Méthode **Configuration complète** ; moteur **PostgreSQL** (attention : **Aurora est sélectionné par défaut**, ne pas le prendre).
- Modèle **Offre gratuite** ou **Dev/Test** (pas Production : Multi-AZ et options coûteuses).
- Identifiant `havria-db`, utilisateur principal `havria_admin`, gestion des identifiants **Autonome** (« Géré dans Secrets Manager » fait tourner le mot de passe chaque semaine et casserait l'API), mot de passe généré → **le noter tout de suite** (affiché une seule fois).
- Classe `db.t4g.micro`, stockage gp3 20 Go, mise à l'échelle automatique du stockage **décochée**, instance unique.
- Connectivité : pas de ressource EC2, VPC par défaut, groupe de sous-réseaux `default`, **Accès public : Non**, groupe de sécurité `havria-db-sg` seulement (retirer `default`).
- Configuration supplémentaire : nom de base initial (ici `Residence_PS`), sauvegardes 7 jours, chiffrement, **protection contre la suppression**.

Vérification : onglet Connectivité et sécurité → colonne Sécurité → « Accessible publiquement : Non », groupe `havria-db-sg`.

> Le nom de base est `Residence_PS` (pas `residence`). Il n'est pas modifiable dans la console ; `db:setup` l'accepte tel quel. Il apparaît dans les deux adresses de connexion.

### 5.4 Étape 4 — Secret `havria/api`

Secrets Manager → Stocker un nouveau secret → **Autre type de secret** → paires clé/valeur → clé de chiffrement `aws/secretsmanager` → nom `havria/api` → **pas de rotation** → Stocker.

| Clé | D'où vient la valeur | Format |
| --- | --- | --- |
| `DATABASE_ADMIN_URL` | Mot de passe maître RDS (encodé) | `postgresql://havria_admin:<mdp encodé>@havria-db.cx6q66864vxk.ca-central-1.rds.amazonaws.com:5432/Residence_PS?sslmode=no-verify` |
| `DATABASE_URL` | Mot de passe **choisi par nous** pour `app_user` | même forme avec `app_user` |
| `JWT_SECRET` | Généré | 48 octets base64url |
| `MFA_ENCRYPTION_KEY` | Généré | 32 octets en hexadécimal (64 caractères). **Ne plus la changer** une fois des comptes configurés (sinon toutes les doubles authentifications sont à refaire) |
| `SEED_PASSWORD` | Généré | 12 caractères minimum ; mot de passe des comptes fictifs |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | `npx web-push generate-vapid-keys` | Notifications push |
| `SMTP_URL` | Identifiants SMTP SES (voir §6) | `smtps://<utilisateur>:<mdp encodé>@email-smtp.ca-central-1.amazonaws.com:465` |

Commandes PowerShell pour générer les valeurs :

```powershell
# mot de passe app_user, SEED_PASSWORD, JWT_SECRET (changer le nombre d'octets)
node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"
# MFA_ENCRYPTION_KEY
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
# encoder un mot de passe avant de le mettre dans une adresse
node -e "console.log(encodeURIComponent(process.argv[1]))" 'le_mot_de_passe'
```

Points importants :

- **Encodage** : dans une adresse, `+` → `%2B`, `/` → `%2F`, `=` → `%3D` (et surtout pas `%20`, qui est une espace). Toujours passer par `encodeURIComponent`.
- `app_user` **n'existe pas** au départ : `db:setup` le crée avec le mot de passe de `DATABASE_URL`.
- `sslmode=no-verify` : connexion chiffrée sans vérifier le certificat RDS (la version de `pg` traite `require` comme `verify-full`). Amélioration prévue : `verify-full` avec le certificat d'Amazon.
- Chaque clé doit avoir une **valeur non vide** : une clé vide donne « variable … manquante » au démarrage.

### 5.5 Étape 5 — Image Docker dans ECR

1. ECR → Créer un dépôt **privé** `havria-api` (balises mutables, analyse à l'envoi, AES-256).
2. Poste de travail : Docker Desktop + AWS CLI v2. Créer un profil pour `Frank_Havria` (le profil `default` du poste contenait une ancienne clé d'un autre utilisateur) :

```powershell
aws login --profile havria --region ca-central-1
aws sts get-caller-identity --profile havria   # doit finir par user/Frank_Havria
$env:AWS_PROFILE = "havria"
```

3. À la racine du dépôt `residenceapp`, sur `main` à jour :

```powershell
git checkout main
git pull
aws ecr get-login-password --region ca-central-1 | docker login --username AWS --password-stdin 440744240823.dkr.ecr.ca-central-1.amazonaws.com
docker build --platform linux/amd64 -f apps/api/Dockerfile -t havria-api .
docker tag havria-api:latest 440744240823.dkr.ecr.ca-central-1.amazonaws.com/havria-api:v1
docker push 440744240823.dkr.ecr.ca-central-1.amazonaws.com/havria-api:v1
```

L'image contient aussi `database/migrations` et `database/seed`, lus par `db:setup`.

### 5.6 Étape 6 — Bucket S3 des formations (reportée)

Sans S3, les fichiers téléversés dans « Formations » vont sur le disque du conteneur et **disparaissent à chaque redéploiement**. Les documents du dossier résident, eux, sont dans la base et ne sont pas concernés.

À faire avant le premier vrai client :

1. S3 → bucket `havria-formations-440744240823` (Canada Central, accès public bloqué, SSE-S3).
2. CORS : origine `https://app.havria.ca`, méthodes `PUT`, `GET`, `HEAD`, en-têtes `content-type`, `range`, exposés `content-length`, `content-range`, `accept-ranges`.
3. Utilisateur IAM `havria-api-s3` avec une politique limitée au bucket (`s3:PutObject`, `GetObject`, `DeleteObject`, `ListBucket`) — le code exige aujourd'hui une clé d'accès (`S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY`) ; à terme, utiliser le rôle de la tâche.
4. Ajouter au secret `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` ; à la définition `havria-api` : `STORAGE_DRIVER=s3`, `S3_BUCKET`, `S3_REGION=ca-central-1`.

### 5.7 Étape 7 — Certificat `api.havria.ca`

Certificate Manager (région **Canada Central**, celle du répartiteur) → Demander → certificat public → `api.havria.ca`, validation DNS, RSA 2048 → ouvrir le certificat → **Créer des enregistrements dans Route 53** → statut **Émis** en quelques minutes.

### 5.8 Étape 8 — Répartiteur de charge

1. **Groupe cible** `havria-api-tg` : type **Adresses IP** (obligatoire avec Fargate), HTTP 3000, IPv4, VPC par défaut, HTTP1, santé HTTP `/health` (seuil sain 2, codes 200). **Aucune cible** enregistrée à la main.
2. **Application Load Balancer** `havria-alb` : accessible sur Internet, IPv4, VPC par défaut, les 3 zones (1a, 1b, 1d), groupe `havria-alb-sg` seulement, écouteur **HTTPS:443** → transférer vers `havria-api-tg`, politique de sécurité recommandée (TLS 1.3), certificat ACM `api.havria.ca`.
3. Après création : **Ajouter un écouteur** HTTP:80 → Rediriger vers une URL → HTTPS 443, code 301.

Coût : ~20 $ / mois (le poste le plus cher).

### 5.9 Étape 9 — ECS Fargate

**9a. Rôle d'exécution.** IAM → Rôles → `ecsTaskExecutionRole` (créé au besoin : Service AWS → Elastic Container Service Task → `AmazonECSTaskExecutionRolePolicy`). Politique en ligne `havria-secret-et-journaux` :

```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Effect": "Allow", "Action": "secretsmanager:GetSecretValue",
      "Resource": "arn:aws:secretsmanager:ca-central-1:440744240823:secret:havria/api-*" },
    { "Effect": "Allow", "Action": "logs:CreateLogGroup", "Resource": "*" }
  ]
}
```

**9b. Cluster et définitions de tâche.** ECS → Clusters → Créer : `havria`, Fargate seulement, Container Insights désactivé (payant). Puis Définitions de tâches → Créer avec JSON.

Définition `havria-api` :

```json
{
  "family": "havria-api",
  "requiresCompatibilities": ["FARGATE"],
  "networkMode": "awsvpc",
  "cpu": "256",
  "memory": "512",
  "runtimePlatform": { "cpuArchitecture": "X86_64", "operatingSystemFamily": "LINUX" },
  "executionRoleArn": "arn:aws:iam::440744240823:role/ecsTaskExecutionRole",
  "containerDefinitions": [
    {
      "name": "api",
      "image": "440744240823.dkr.ecr.ca-central-1.amazonaws.com/havria-api:v1",
      "essential": true,
      "portMappings": [{ "containerPort": 3000, "protocol": "tcp", "name": "api-3000", "appProtocol": "http" }],
      "environment": [
        { "name": "NODE_ENV", "value": "production" },
        { "name": "TRUST_PROXY", "value": "2" },
        { "name": "APP_URL", "value": "https://app.havria.ca" },
        { "name": "MAIL_FROM", "value": "Havria <no-reply@havria.ca>" },
        { "name": "VAPID_SUBJECT", "value": "mailto:no-reply@havria.ca" }
      ],
      "secrets": [
        { "name": "DATABASE_URL", "valueFrom": "arn:aws:secretsmanager:ca-central-1:440744240823:secret:havria/api-Nx1Tso:DATABASE_URL::" },
        { "name": "JWT_SECRET", "valueFrom": "arn:aws:secretsmanager:ca-central-1:440744240823:secret:havria/api-Nx1Tso:JWT_SECRET::" },
        { "name": "MFA_ENCRYPTION_KEY", "valueFrom": "arn:aws:secretsmanager:ca-central-1:440744240823:secret:havria/api-Nx1Tso:MFA_ENCRYPTION_KEY::" },
        { "name": "VAPID_PUBLIC_KEY", "valueFrom": "arn:aws:secretsmanager:ca-central-1:440744240823:secret:havria/api-Nx1Tso:VAPID_PUBLIC_KEY::" },
        { "name": "VAPID_PRIVATE_KEY", "valueFrom": "arn:aws:secretsmanager:ca-central-1:440744240823:secret:havria/api-Nx1Tso:VAPID_PRIVATE_KEY::" },
        { "name": "SMTP_URL", "valueFrom": "arn:aws:secretsmanager:ca-central-1:440744240823:secret:havria/api-Nx1Tso:SMTP_URL::" }
      ],
      "logConfiguration": {
        "logDriver": "awslogs",
        "options": {
          "awslogs-group": "/ecs/havria-api",
          "awslogs-region": "ca-central-1",
          "awslogs-stream-prefix": "api",
          "awslogs-create-group": "true"
        }
      }
    }
  ]
}
```

Définition `havria-db-setup` (le compte administrateur de la base n'est donné **qu'à elle**) :

```json
{
  "family": "havria-db-setup",
  "requiresCompatibilities": ["FARGATE"],
  "networkMode": "awsvpc",
  "cpu": "256",
  "memory": "512",
  "runtimePlatform": { "cpuArchitecture": "X86_64", "operatingSystemFamily": "LINUX" },
  "executionRoleArn": "arn:aws:iam::440744240823:role/ecsTaskExecutionRole",
  "containerDefinitions": [
    {
      "name": "db-setup",
      "image": "440744240823.dkr.ecr.ca-central-1.amazonaws.com/havria-api:v1",
      "essential": true,
      "command": ["node", "scripts/db-setup.mjs"],
      "environment": [{ "name": "SEED_DEMO", "value": "true" }],
      "secrets": [
        { "name": "DATABASE_ADMIN_URL", "valueFrom": "arn:aws:secretsmanager:ca-central-1:440744240823:secret:havria/api-Nx1Tso:DATABASE_ADMIN_URL::" },
        { "name": "DATABASE_URL", "valueFrom": "arn:aws:secretsmanager:ca-central-1:440744240823:secret:havria/api-Nx1Tso:DATABASE_URL::" },
        { "name": "SEED_PASSWORD", "valueFrom": "arn:aws:secretsmanager:ca-central-1:440744240823:secret:havria/api-Nx1Tso:SEED_PASSWORD::" }
      ],
      "logConfiguration": {
        "logDriver": "awslogs",
        "options": {
          "awslogs-group": "/ecs/havria-api",
          "awslogs-region": "ca-central-1",
          "awslogs-stream-prefix": "db-setup",
          "awslogs-create-group": "true"
        }
      }
    }
  ]
}
```

**9c. Préparer la base** (une fois, puis à chaque nouvelle migration). Cluster `havria` → Tâches → Exécuter une nouvelle tâche :

- Type de lancement **FARGATE**, plateforme LATEST ;
- Type d'application **Tâche**, famille `havria-db-setup`, dernière révision ;
- VPC par défaut, 3 sous-réseaux, groupe **existant** `havria-api-sg` seulement ;
- **IP publique : Activée** (sinon pas d'accès à ECR ni à Secrets Manager).

Résultat attendu (onglet Journaux de la tâche) : rôles `app_migrator`, `app_user`, `app_readonly` créés, migrations `0001` → `0018_formations` appliquées, « données fictives chargées, 9 compte(s) », « terminé », **code de sortie 0**. Le script est idempotent : relancé, il n'applique que les nouvelles migrations.

**9d. Service.** Cluster `havria` → Services → Créer :

- FARGATE, famille `havria-api`, nom de service `havria-api`, 1 tâche ;
- mise à jour propagée, **disjoncteur de déploiement avec restauration** ;
- VPC par défaut, 3 sous-réseaux, groupe `havria-api-sg`, **IP publique activée** ;
- équilibrage de charge : ALB existant `havria-alb`, conteneur `api 3000:3000`, écouteur existant 443:HTTPS, groupe cible existant `havria-api-tg`, période de grâce 60 s ;
- pas de mise à l'échelle automatique.

Vérification : service « steady state », une cible **Saine** dans `havria-api-tg`.

### 5.10 Étape 10 — DNS de l'API

Route 53 → Zones hébergées → `havria.ca` → Créer un enregistrement : nom `api`, type **A**, **Alias** → « Alias vers l'Application Load Balancer » → Canada (Centre) → `dualstack.havria-alb-…` (cliquer dans le champ pour choisir), routage simple, évaluation de l'état : Non.

Test : `https://api.havria.ca/health` → `{"status":"ok","db":"ok"}` (cadenas présent). `http://` redirige vers `https://`.

### 5.11 Étape 11 — Interface sur Amplify

1. **Accès GitHub** : le dépôt appartient à Islain (`Islain99/residenceapp`). Islain a installé l'application GitHub **AWS Amplify** sur son compte, avec accès au seul dépôt `residenceapp`, et créé l'application **Havria web** (branche `main`, monorepo `apps/web`).
2. **Build** (Node 22) :

```yaml
version: 1
applications:
  - appRoot: apps/web
    frontend:
      phases:
        preBuild:
          commands:
            - nvm install 22
            - nvm use 22
            - npm ci
        build:
          commands:
            - npm run build
      artifacts:
        baseDirectory: dist
        files:
          - '**/*'
      cache:
        paths:
          - node_modules/**/*
```

3. **Réécritures** (Hébergement → Réécritures et redirections → éditeur de texte) — équivalent de `vercel.json`, la règle `/api` en premier :

```json
[
  { "source": "/api/<*>", "target": "https://api.havria.ca/<*>", "status": "200" },
  { "source": "</^[^.]+$|\\.(?!(css|gif|ico|jpg|jpeg|js|png|txt|svg|woff|woff2|ttf|map|json|webp|webmanifest|html)$)([^.]+$)/>", "target": "/index.html", "status": "200" }
]
```

4. **En-têtes** (Hébergement → En-têtes et cache personnalisés) :

```yaml
applications:
  - appRoot: apps/web
    customHeaders:
      - pattern: '**'
        headers:
          - key: X-Content-Type-Options
            value: nosniff
          - key: Referrer-Policy
            value: same-origin
          - key: X-Frame-Options
            value: DENY
          - key: Permissions-Policy
            value: camera=(), microphone=(self), geolocation=()
      - pattern: '/sw.js'
        headers:
          - key: Cache-Control
            value: no-cache
      - pattern: '/assets/**'
        headers:
          - key: Cache-Control
            value: public, max-age=31536000, immutable
```

5. Test sur l'adresse provisoire `https://main.djzeqvf6tbvvo.amplifyapp.com` : `/api/health` répond, connexion avec un compte fictif réussie.

`apps/web/vercel.json` ne sert plus à AWS ; il peut être retiré du dépôt une fois Vercel arrêté.

### 5.12 Étape 12 — Bascule de `app.havria.ca` (20 décembre 2026)

1. Route 53 : supprimer l'ancien enregistrement `app.havria.ca` qui pointait vers Vercel.
2. Amplify → Havria web → Domaines personnalisés → **Ajouter un domaine** → saisir **`app.havria.ca`** directement (choisir `havria.ca` échoue : « already associated with another Amplify app », il appartient au site vitrine) → branche `main`, certificat géré par Amplify.
3. Création SSL → configuration SSL → activation (≈ 15 min) → **Disponible**.
4. Test : `https://app.havria.ca/api/health` → `{"status":"ok","db":"ok"}`, connexion avec un compte fictif.

Les utilisateurs repartent d'une base neuve : se reconnecter avec les comptes fictifs ; une PWA installée prend la nouvelle version après deux ouvertures.

### 5.13 Étape 13 — Arrêt de Railway et Vercel (vers le 27 décembre)

Après une semaine sans problème : arrêter le service et la base Railway, retirer `app.havria.ca` du projet Vercel et arrêter le projet, puis mettre à jour la page Sécurité du site vitrine (hébergement au Canada sur AWS).

---

## 6. Courriels : de Brevo à Amazon SES

L'API envoie par SMTP via nodemailer : **aucun code changé**, seule `SMTP_URL` pointe vers SES.

1. **Identité** : `havria.ca` est vérifiée dans SES (Canada Central) avec Easy DKIM. Une identité appartient au compte et à la région : le site vitrine (Lambda des demandes de démo) et l'application l'utilisent tous les deux.
2. **DMARC** : Route 53 → TXT `_dmarc.havria.ca` = `"v=DMARC1; p=none; rua=mailto:<adresse>"`. Passer à `p=quarantine` quand tout est stable.
3. **Accès en production** : SES → Configurer → Demander un accès en production (transactionnel, site `https://havria.ca`). **Tant qu'il n'est pas accordé**, SES n'envoie qu'aux adresses vérifiées (200 / jour) : vérifier chaque adresse invitée dans SES → Identités → Créer une identité → Adresse e-mail.
4. **Identifiants SMTP** : SES → Paramètres SMTP → encadré **Informations d'identification IAM SMTP** → Créer → utilisateur `havria-ses-smtp` → télécharger le .csv. Ne pas utiliser « Mail Manager SMTP » (payant), ni une clé d'accès IAM ordinaire (ce n'est pas un mot de passe SMTP).
5. **`SMTP_URL`** : `smtps://<nom d'utilisateur SMTP>:<mot de passe SMTP encodé>@email-smtp.ca-central-1.amazonaws.com:465`, nom et mot de passe **du même .csv**.
6. **Redéployer** le service (Forcer un nouveau déploiement) après toute modification ; attendre ~5 min après la création d'identifiants.
7. Vérifier : IAM → `havria-ses-smtp` → la clé ne doit plus afficher « Jamais utilisé ».

---

## 7. Comptes : admin, responsables, comptes fictifs

**Comptes fictifs** (résidence de démonstration) : `admin@exemple.test`, `responsable@exemple.test`, `responsable2@exemple.test`, `infirmiere@exemple.test`, `prepose1@exemple.test` à `prepose5@exemple.test`. Mot de passe commun : la clé `SEED_PASSWORD` du secret (Secrets Manager → `havria/api` → Récupérer la valeur → icône de copie). Responsables et admins : double authentification obligatoire (Google/Microsoft Authenticator).

**Créer de vrais comptes** — tout se fait dans l'application, section **Plateforme** (admin), par **invitation** : la personne reçoit un lien et choisit elle-même son mot de passe (12 caractères min.), puis sa double authentification.

- Administrateur : Plateforme → Administrateurs → Inviter un administrateur.
- Nouvelle résidence + responsable : Plateforme → Résidences → Nouvelle résidence (nom, type, fuseau, courriel/prénom/nom du responsable).
- Responsable d'une résidence existante : ouvrir la résidence → Responsables → Inviter.
- Renvoyer une invitation, envoyer un lien de mot de passe, débloquer un compte : depuis la fiche du compte.

Une fois son vrai compte admin créé, désactiver `admin@exemple.test` depuis ce compte (on ne peut pas se désactiver soi-même ni désactiver le dernier admin).

**Double authentification refusée** : supprimer les anciennes entrées « Havria » de l'application d'authentification (celles de l'époque Railway ne marchent plus), mettre l'heure du téléphone en automatique, attendre 15 min après 5 échecs. En dernier recours, remise à zéro : ECS → Exécuter une nouvelle tâche `havria-db-setup` (même réseau que §5.9c) → Remplacements de conteneur → commande `node,scripts/mfa-reset.mjs,<courriel>`.

---

## 8. Exploitation au quotidien

**Mettre à jour l'interface** : un push sur `main` redéploie Amplify automatiquement.

**Mettre à jour l'API** (manuel en attendant GitHub Actions) :

1. Nouvelle image avec une nouvelle balise (`v2`, `v3`…), commandes du §5.5.
2. ECS → Définitions de tâches → `havria-api` → Créer une nouvelle révision → image `:v2`. Idem pour `havria-db-setup`.
3. Si la version contient une **nouvelle migration** : lancer d'abord `havria-db-setup` (dernière révision) et vérifier le code de sortie 0.
4. Cluster `havria` → Services → `havria-api` → Mettre à jour le service → dernière révision → Mettre à jour. Le disjoncteur revient à l'ancienne version si la nouvelle ne démarre pas.

**Changer un secret** : modifier `havria/api`, puis service `havria-api` → Mettre à jour → **Forcer un nouveau déploiement** (une tâche ne lit le secret qu'au démarrage).

**Lire les journaux** : CloudWatch (région Canada Central !) → Groupes de journaux → `/ecs/havria-api` → Rechercher dans tous les flux de journaux → filtre (ex. `courriel`, `error`) → période 1 h.

**Vérifier la santé** : `https://api.havria.ca/health` et `https://app.havria.ca/api/health` → `{"status":"ok","db":"ok"}` ; EC2 → Groupes cibles → `havria-api-tg` → Cibles → Saine.

---

## 9. Problèmes rencontrés et solutions

| Symptôme | Cause | Solution |
| --- | --- | --- |
| Base Aurora créée par erreur | Aurora sélectionné par défaut | Supprimer (désactiver la protection, sans instantané final) ; recréer avec la carte PostgreSQL |
| Nom de base `Residence_PS` | Nom saisi à la création | Gardé ; utilisé dans les adresses |
| `aws login` refusé : profil `default` déjà configuré | Ancienne clé `Frank-garage` sur le poste | Profil séparé `havria` |
| Tâche bloquée « unable to retrieve secret from asm … deadline exceeded » | `havria-api-sg` sans règle sortante | Sortie « Tout le trafic » vers `0.0.0.0/0` + IP publique activée |
| « variable DATABASE_ADMIN_URL manquante » | Clés du secret créées avec des valeurs vides | Remplir toutes les valeurs |
| API qui plante : `ERR_INVALID_URL` | `/` et `+` non encodés dans `SMTP_URL` | `encodeURIComponent` |
| Invitation : « Le courriel d'invitation n'a pas pu être envoyé » / `535 Authentication Credentials Invalid` | `SMTP_URL` avec un ancien nom d'utilisateur SMTP (clé « Jamais utilisé ») | Nom et mot de passe du même .csv, puis Forcer un nouveau déploiement |
| Invitation refusée en mode test | Adresse non vérifiée dans SES (sandbox) | Vérifier l'adresse dans SES, ou obtenir l'accès production |
| Identifiants SMTP exposés (capture, journal d'erreur, message) | Valeur affichée ou écrite par Node.js dans CloudWatch | Supprimer/recréer `havria-ses-smtp`, mettre à jour le secret, redéployer, supprimer les flux de journaux concernés |
| Amplify : « domain already associated with another Amplify app » | `havria.ca` appartient au site vitrine | Ajouter `app.havria.ca` comme domaine à part entière |
| Formulaire « point de terminaison d'entrée » dans SES | C'est Mail Manager (payant) | Annuler ; identifiants IAM SMTP |
| Rien dans CloudWatch | Mauvaise région (Virginie du Nord) | Repasser en Canada (Central) |

---

## 10. Reste à faire

- [ ] Vers le 27 décembre : arrêter Railway et Vercel (Islain), retirer `app.havria.ca` du projet Vercel
- [ ] Page Sécurité du site vitrine : hébergement au Canada sur AWS
- [ ] Accès en production SES confirmé ; DMARC en place
- [ ] Étape 6 : bucket S3 des formations (avant le premier vrai client)
- [ ] Test de restauration RDS à partir d'une sauvegarde
- [ ] Alertes CloudWatch (cible non saine, erreurs 5xx) ; conservation des journaux 30 jours
- [ ] Déploiement automatique de l'API (GitHub Actions → ECR → ECS, avec OIDC, sans clé permanente)
- [ ] `sslmode=verify-full` avec le certificat RDS
- [ ] `SEED_DEMO=false` et retrait de `SEED_PASSWORD` au passage aux vraies données
- [ ] Désactiver la clé d'accès `Frank-garage` si elle ne sert plus
- [ ] Mettre à jour la section « Passage à AWS » de `apps/api/README.md`

---

## 11. Règles de sécurité

- Ne **jamais** envoyer une valeur du secret `havria/api` (ni un mot de passe SMTP, ni le mot de passe maître RDS) par courriel, messagerie, capture d'écran ou dans un outil d'IA. Pour montrer le secret : la liste des **clés** seulement.
- Valeur exposée = valeur à remplacer aussitôt, puis Forcer un nouveau déploiement.
- Le mot de passe maître RDS (`havria_admin`) ne sert qu'à `havria-db-setup` ; l'API utilise toujours `app_user` (aucun DELETE, audit en ajout seul).
- Utilisateurs IAM du groupe `Havria-Equipe` uniquement ; jamais le compte root.
- Aucune vraie donnée de résident avant l'avis juridique (Loi 25 / EFVP).
