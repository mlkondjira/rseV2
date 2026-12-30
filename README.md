# RSE — Réseau social d’entreprise

Application mobile Expo, portail RH web statique et API Node.js/TypeScript. L’API utilise PostgreSQL/Supabase pour les données et le stockage, Socket.IO pour le temps réel et Firebase Cloud Messaging pour les notifications mobiles.

## Architecture

- `backend/` : API REST `/api/v1`, Socket.IO, migrations SQL et intégrations Supabase/Firebase.
- `mobile/rse-mobile/` : application Expo (Android, iOS et Web).
- `admin-app/` : portail RH React + Vite + TypeScript ; son origine doit être autorisée dans CORS.
- `render.yaml` : blueprint pour héberger l’API sur Render. La base et le stockage restent sur Supabase.

## Démarrage local

1. Installez Node.js 22.13 ou plus récent (requis par Expo SDK 58; compatible avec le backend) et Docker Desktop (requis par Supabase local).
2. Dans `backend/`, lancez `npm ci`, copiez `.env.example` en `.env` (PowerShell : `Copy-Item .env.example .env`), puis remplissez les valeurs Supabase/JWT indiquées ci-dessous.
3. Depuis `backend/`, lancez `npx supabase init`, puis `npx supabase start`. Appliquez les migrations locales avec `npm run migrate` en ayant aussi défini `DATABASE_URL` (l’URL PostgreSQL locale est affichée par `npx supabase status`). Vous pouvez ensuite lancer `npm run seed` et `npm run dev`.
4. Dans `mobile/rse-mobile/`, lancez `npm ci`, copiez `.env.example` en `.env`, et utilisez `EXPO_PUBLIC_API_URL=http://localhost:3000/api/v1` pour le Web local. Pour un téléphone physique, utilisez l’adresse IP locale de l’ordinateur, par exemple `http://192.168.1.25:3000/api/v1`.
5. Démarrez l’application avec `npx expo start`.
6. Dans `admin-app/`, lancez `npm ci` puis `npm run dev` pour ouvrir le portail RH sur `http://localhost:5173` (proxy automatique vers `http://localhost:3000`).

Les données de démonstration sont créées uniquement si vous exécutez explicitement `npm run seed` sur votre base locale. N’exécutez pas ce script sur la base de production.

## Déploiement en ligne

1. Créez un projet Supabase de production et conservez ses identifiants privés.
2. Déployez l’API : sur Render, créez un Blueprint depuis ce dépôt et renseignez les variables `sync: false` dans le tableau de bord du service. Ou choisissez un hébergeur Node.js qui accepte WebSocket, avec répertoire `backend`, commande de build `npm ci && npm run build`, commande de lancement `npm start` et contrôle de santé `/health`.
3. Depuis `backend/`, définissez temporairement `DATABASE_URL` avec l’URL PostgreSQL de production, puis exécutez `npm ci && npm run migrate`. Le script applique les migrations du dossier `backend/migrations/` dans l’ordre. Gardez cette URL hors des logs et ne la mettez pas dans l’application mobile.
4. Dans les secrets de l’hébergeur, configurez `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET`, `CORS_ORIGINS` et `OTP_PEPPER`. Ajoutez Twilio ou WhatsApp si la connexion OTP par téléphone doit envoyer des codes. Configurez Firebase avant d’activer le push.
5. Après attribution du domaine API en HTTPS, mettez `EXPO_PUBLIC_API_URL=https://api.votre-domaine.fr/api/v1` dans `mobile/rse-mobile/.env` et dans les variables de build Expo/EAS. Reconstruisez l’application mobile après changement de cette URL.
6. Déployez `admin-app/` (`npm ci && npm run build`, dossier publié `dist/`) sur un service de site statique avec HTTPS. Ajoutez son origine exacte à `CORS_ORIGINS` (par exemple `https://rh.votre-domaine.fr`, sans chemin), puis redéployez l’API. Configurez `VITE_API_URL=https://api.votre-domaine.fr/api/v1` (ou la balise `meta[name="rse-api-base"]` de `admin-app/index.html`) si l’API est sur une origine distincte. Les en-têtes de sécurité/CSP sont fournis dans `admin-app/public/_headers`.

Les noms des variables, leur emplacement et les exemples de valeurs sont détaillés dans [backend/README.md](backend/README.md) et [mobile/rse-mobile/README.md](mobile/rse-mobile/README.md). Les secrets ne doivent jamais être préfixés `EXPO_PUBLIC_` ni intégrés au dépôt : les variables Expo publiques sont visibles dans le binaire mobile.

## Documentation

- [Guide du backend, migrations et variables d’environnement](backend/README.md)
- [Guide Expo, `.env` mobile et notifications](mobile/rse-mobile/README.md)
- [Configuration OTP](backend/docs/otp-setup.md)
