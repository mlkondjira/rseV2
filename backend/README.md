# RSE — Back-end (Node.js / TypeScript / Supabase)

Réseau social d'entreprise multi-entreprises pour employés de terrain : connexion sans e-mail, fil d'actualités
cloisonné (Général / Magasin / Rayon), réactions, commentaires, notifications push, temps réel, journal d'audit.

## Structure
```
src/
  app.ts, server.ts        Express + Socket.io (même port)
  config/env.ts            variables d'environnement validées (zod)
  middlewares/             auth (JWT + relecture en base), rôles, tenant, limitation de débit, erreurs
  routes/ controllers/ services/ validators/    une couche par responsabilité
  realtime/                salles Socket.io (toutes préfixées par company_id)
  utils/                   jwt, mots de passe (Argon2id), curseurs, contexte de requête
migrations/                001 → 012, appliquées dans l'ordre par `npm run migrate`
supabase/migrations/       miroir horodaté pour Supabase CLI ; garder les fichiers synchronisés avec `migrations/`
tests/                     isolation entre entreprises, auth/offboarding, droits, OTP, temps réel, RLS
scripts/                   migrate.sh, seed.ts
openapi.yaml, docs/        contrat d'API, guides push et OTP
```

## Configuration des variables

Copiez `.env.example` vers `.env` dans `backend/`. Renseignez les vraies valeurs localement et dans le gestionnaire de secrets de l’hébergeur :

| Variable | Valeur / emplacement |
| --- | --- |
| `SUPABASE_URL` | URL HTTPS du projet Supabase (`Settings > API`). |
| `SUPABASE_SERVICE_ROLE_KEY` | Clé secrète serveur Supabase. Ne jamais l’exposer dans le mobile ni dans Git. |
| `JWT_SECRET` | Secret JWT du projet Supabase (`Settings > API > JWT Settings`), utilisé pour vérifier les jetons Supabase. |
| `DATABASE_URL` | URI PostgreSQL de Supabase, uniquement nécessaire pour les migrations (`Connect > Session pooler` conseillé depuis un hébergeur IPv4). Ajoutez `?sslmode=require` si l’URI fournie ne l’inclut pas. |
| `CORS_ORIGINS` | Origines HTTPS exactes du portail RH, séparées par des virgules. Obligatoire en production. Exemple : `https://rh.exemple.fr`. |
| `FIREBASE_SERVICE_ACCOUNT_BASE64` | Compte de service Firebase encodé en base64 ; facultatif si les notifications push ne sont pas activées. |
| `OTP_PEPPER` | Secret aléatoire d’au moins 32 caractères pour les codes OTP. Utilisez une valeur distincte de `JWT_SECRET`. |
| `SMS_PROVIDER` et `TWILIO_*` | Facultatifs. Pour l’envoi SMS : `SMS_PROVIDER=twilio` et identifiants Twilio. N’utilisez pas `console` en production. |
| `WHATSAPP_*` | Facultatifs. Alternative Twilio : jeton, identifiant de numéro et modèle WhatsApp approuvé. |
| `PORT`, `NODE_ENV`, `JWT_ISSUER`, `ACCESS_TOKEN_TTL` | Le port est fourni par la plateforme (`PORT`); les autres ont des valeurs par défaut adaptées au développement. La plateforme doit définir `NODE_ENV=production`. |

Pour générer `OTP_PEPPER` : `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Pour `JWT_SECRET`, copiez la valeur JWT du projet Supabase afin que l’API puisse vérifier ses jetons. L’exemple `.env.example` contient des marqueurs à remplacer et n’est pas une configuration utilisable telle quelle.

## Démarrage local
```bash
npm install
npx supabase init && npx supabase start          # Postgres + API Supabase en local (Docker)
npx supabase status                              # relevez l'URL et la clé service_role
Copy-Item .env.example .env                      # PowerShell ; renseignez ensuite les valeurs Supabase/JWT
npm run migrate                                  # DATABASE_URL local par défaut : port 54322
npm run seed                                     # données de démonstration (entreprises DEMO et AUTRE)
npm run dev
```
Connexion de démonstration : code `DEMO`, matricule `E001`, mot de passe `Demo-1234`.

## Tests
```bash
cp .env.test.example .env.test                   # base LOCALE uniquement (un garde-fou refuse toute autre)
npm run typecheck
npm test
```
- `tenantIsolation` : une entreprise ne lit ni ne modifie rien chez une autre (API, clés composites, SQL).
- `rls` (si `SUPABASE_ANON_KEY` est renseignée) : accès direct à la base avec le jeton d'un employé.
- `schedules` : contraintes des plannings (lundi, unicité par équipe et semaine, clés composites) et visibilité par rôle.
- `schedulesApi` : routes `/schedules` (droits, brouillon/publié, cloisonnement entre entreprises).
- `otp` (si `SMS_PROVIDER=console`) : codes à usage unique, 5 essais, aucune énumération de numéros.

## Déployer en production

Le dépôt inclut `../render.yaml`. Dans Render, créez un Blueprint lié au dépôt, puis renseignez les variables privées affichées pour le service `rse-api`. La commande de build est `npm ci && npm run build`, le démarrage `npm start`, et `/health` sert au contrôle de santé. Un autre hébergeur Node.js convient s’il garde les connexions WebSocket ouvertes.

Avant la première mise en ligne de l’API, depuis `backend/`, exécutez `npm ci`, définissez temporairement `DATABASE_URL` vers la base de production, puis `npm run migrate`. Le script applique les fichiers `migrations/` dans l’ordre et enregistre leur état dans `_migrations`. Ne lancez pas `npm run seed` sur la base de production. Configurez ensuite `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET`, `CORS_ORIGINS` et `OTP_PEPPER` dans les secrets de l’API.

- `CORS_ORIGINS` contient le domaine du portail RH (et toute autre interface web appelant l’API), sans chemin. L’application native n’en a pas besoin.
- Gardez `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET`, `DATABASE_URL`, `OTP_PEPPER`, les identifiants SMS et `FIREBASE_SERVICE_ACCOUNT_BASE64` dans les secrets serveur seulement.
- Configurez une base de production séparée de la base locale et des données de démonstration.
- Le plan Render Free peut mettre le service en veille ; les premières requêtes peuvent alors prendre du temps. Choisissez un service toujours actif si les notifications Socket.IO doivent arriver sans délai.

## Avant la mise en production
- [ ] Définir `CORS_ORIGINS` (origines exactes du portail RH, séparées par des virgules) et `rse-api-base` dans `admin/index.html` si le portail et l'API n'ont pas la même origine.
- [ ] Secrets hors dépôt (clé `service_role`, `OTP_PEPPER`, clés Twilio/Meta/Firebase) ; rotation prévue.
- [ ] HTTPS partout ; `trust proxy` correspond bien à votre hébergeur.
- [ ] Plusieurs instances : adaptateur Redis pour Socket.io.
- [ ] Alertes sur `AUDIT_WRITE_FAILED`, `OTP_SEND_FAILED`, `OTP_DAILY_CAP_REACHED`.
- [ ] Planifier (pg_cron) `purge_audit_logs(…)` (≥ 90 jours) et le ménage de `otp_codes`.
- [ ] Sauvegardes Supabase vérifiées par une restauration réelle.
- [ ] Nettoyage périodique des fichiers envoyés mais jamais publiés (bucket `post-media`).
- [ ] Revue RGPD / loi locale sur les données personnelles : durée de conservation, droit d'effacement par client.
