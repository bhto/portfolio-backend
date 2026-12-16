# Bérenger Hto - Portfolio Backend

API REST minimaliste et sécurisée servant de backend au portfolio interactif. Conçue pour gérer l'envoi de réponse automatique de mails via le formulaire de contact et de l'interaction client.

## Fonctionnalités

- **Envoi d'email** : Route `POST /send-mail` permettant l'envoi de messages depuis le formulaire de contact du portfolio via [Nodemailer](https://nodemailer.com/).
- **Tracking analytics (sans IP stockée)** : Route `POST /analytics` qui enregistre les événements de conversion envoyés par le frontend (page view, clics CTA, submit/success/error formulaire) avec attribution UTM/referrer et contexte pays/appareil (headers hébergeur + User-Agent). L'IP n'est jamais persistée.
- **Validation des données** : Validation stricte du body de la requête avec [Zod](https://zod.dev/) avant tout traitement.
- **Rate Limiting (contact)** : Protection contre les abus sur `/send-mail` — un seul envoi autorisé par adresse IP toutes les 15 minutes.
- **Rate Limiting (visite)** : Protection sur `/visit/:id` — une seule requête autorisée par adresse IP par minute (adapté à un landing page, pas de rechargement fréquent).
- **Rate Limiting (analytics)** : Protection sur `/analytics` — 60 événements max par IP toutes les 5 minutes.
- **Contexte de visite** : Chaque visite enregistre le pays/ville (déduits de l'IP par les headers Vercel/Cloudflare) et le navigateur, l'OS et le type d'appareil (User-Agent parsé avec Bowser). L'IP elle-même n'est jamais persistée.
- **CORS configuré** : Seule l'URL du client définie dans les variables d'environnement est autorisée à effectuer des requêtes.
- **Gestion d'erreurs centralisée** : Contrôleur dédié pour les routes introuvables (`404`) et les erreurs serveur (`500`).
- **Template d'email JSX** : Le corps de l'email est rendu côté serveur via le moteur JSX de Hono (`renderToString`).

## Technologies utilisées

- **Runtime** : Vercel
- **Framework** : [Hono](https://hono.dev/)
- **Email** : [Nodemailer](https://nodemailer.com/)
- **Validation** : [Zod](https://zod.dev/)
- **Config** : [dotenv](https://github.com/motdotla/dotenv)
- **Langage** : TypeScript (ESNext, NodeNext modules)

## Structure du projet

```
prisma/
├── schema.prisma              # Définition des modèles de la base de données
├── migrations/                # Migrations crées par Prisma
src/
├── index.ts                   # Point d'entrée : serveur, routes, CORS
├── controllers/
│   └── Error.controller.ts    # Gestion des erreurs 404 et 500
├── emails/
│   └── email-template.ts      # Template HTML du corps de l'email
├── middlewares/
│   ├── rate-limiter.ts        # Limitation de débit par IP sur /send-mail (1 req / 15 min)
│   ├── visit-rate-limiter.ts  # Limitation de débit par IP sur /visit/:id (1 req / 1 min)
│   └── analytics-rate-limiter.ts # Limitation de débit par IP sur /analytics (60 req / 5 min)
├── services/
│   └── Mail.service.ts        # Logique d'envoi via Nodemailer
├── lib/
│   ├── client-info.ts         # IP (non stockée), pays/ville et navigateur/OS du visiteur
│   └── prisma.ts              # Singleton prisma pour effectuer une connexion vers la base de données 
└── validators/
    ├── analytics-validator.ts # Schéma Zod pour les événements analytics
    ├── email-validator.ts     # Schéma Zod pour la validation du formulaire
    └── visit-validator.ts     # Schéma Zod pour la validation de l'id visiteur
    types.ts                   # Types de typescript
prisma.config.ts               # Configuration de prisma
```

## Routes API

| Méthode | Route          | Description                                              |
|---------|----------------|----------------------------------------------------------|
| `GET`   | `/`            | Redirige vers l'URL du client (`CLIENT_ADDRESS`)         |
| `POST`  | `/send-mail`   | Envoie un email depuis le formulaire de contact          |
| `POST`  | `/analytics`   | Enregistre un événement analytics (conversion/CTA)        |
| `GET`   | `/visit/:id`   | Enregistre la visite d'un utilisateur                    |

### `POST /send-mail`

**Body attendu (JSON) :**
```json
{
  "name": "Prénom Nom",
  "email": "exemple@mail.com"
}
```

**Réponses :**
- `200` — Email envoyé avec succès
- `429` — Trop de requêtes (rate limit atteint : 1 req / 15 min par IP)
- `400` — Données invalides (validation Zod)
- `500` — Erreur serveur

### `POST /analytics`

**Body attendu (JSON) :**
```json
{
  "name": "cta_contact_click",
  "props": {
    "source": "hero_connect",
    "referrer": "https://...",
    "landing_page": "/?utm_source=linkedin",
    "utm_source": "linkedin"
  }
}
```

**Comportement :** enregistre l'événement (nom + attribution + contexte pays/appareil via headers/User-Agent). L'IP n'est pas stockée. Les payloads invalides sont ignorés silencieusement (`202`) pour ne pas casser le front.

**Réponses :**
- `201` — Événement enregistré
- `202` — Payload invalide ou insertion ignorée (non bloquant)
- `429` — Trop de requêtes (60 req / 5 min par IP)

### `GET /visit/:id`

**Paramètre :**
- `:id` — Identifiant unique du visiteur au format `visitor-<uuid>` (ex. `visitor-abc123`)

**Comportement :**
Si l'identifiant est valide (préfixe `visitor-`), la visite est enregistrée en base de données via Prisma avec :

| Champ            | Source                                                              |
|------------------|---------------------------------------------------------------------|
| `clientId`       | L'identifiant envoyé par le front                                   |
| `country`        | `x-vercel-ip-country` / `cf-ipcountry` (ISO 3166-1 alpha-2)          |
| `city`           | `x-vercel-ip-city` (décodé), si fourni par l'hébergeur               |
| `browser`        | User-Agent parsé (ex. `Chrome`)                                     |
| `browserVersion` | User-Agent parsé (ex. `141.0.0.0`)                                  |
| `os`             | User-Agent parsé (ex. `Linux`, `iOS`, `Windows`)                    |
| `osVersion`      | User-Agent parsé                                                     |
| `device`         | User-Agent parsé (`desktop`, `mobile`, `tablet`, …)                 |

L'adresse IP n'est **jamais stockée** : elle sert uniquement au rate limiting et à la géolocalisation fournie par l'hébergeur. En local, les headers géo sont absents, donc `country` et `city` valent `null`.

**Réponses :**
- `200` — Visite enregistrée (ou ignorée si id invalide)
- `429` — Trop de requêtes (rate limit atteint : 1 req / 1 min par IP)

## Installation & Démarrage

### Prérequis

- Node.js ≥ 24
- Un gestionnaire de paquets : `npm` (recommandé), `pnpm` ou `yarn`
- Un compte SMTP (ex. Gmail, Brevo, etc.)

### Installation

```bash
npm install
```

### Variables d'environnement

Crée un fichier `.env` ou `.env.local` à la racine du projet :

```env
CLIENT_ADDRESS=http://localhost:5173
GOOGLE_EMAIL=adresse@gmail.com
GOOGLE_APP_PASSWORD=google_mot_de_passe_application
NODE_ENV=development
UPSTASH_REDIS_REST_URL=https://xxx.upstash.io
UPSTASH_REDIS_REST_TOKEN=xxxxxx
TURSO_DATABASE_URL=libsql://xxx.xxx.turso.io
TURSO_AUTH_TOKEN=xxxxxxxx
LOCAL_DATABASE_URL=file:./dev.db
```

### Lancer en développement

```bash
npx prisma generate
npx prisma migrate deploy   # applique les migrations (dont AnalyticsEvent)
vercel dev
```

Le serveur démarre sur [http://localhost:3000](http://localhost:3000).

## Licence

Distribué sous licence **Apache 2.0**. Voir le fichier [LICENSE](./LICENSE) pour plus de détails.
