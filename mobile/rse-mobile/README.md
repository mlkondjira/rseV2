# Application mobile RSE (Expo)

Cette application utilise l’API de `backend/` pour toutes les données. Le mobile ne se connecte jamais directement avec la clé `service_role` de Supabase. Le push natif utilise Firebase Cloud Messaging.

## Configuration `.env`

Dans `mobile/rse-mobile/`, copiez `.env.example` vers `.env` :

```dotenv
EXPO_PUBLIC_API_URL=https://api.votre-domaine.fr/api/v1
EXPO_PUBLIC_DEFAULT_COUNTRY_CODE=+221
# EXPO_PUBLIC_SOCKET_URL=https://api.votre-domaine.fr
```

- `EXPO_PUBLIC_API_URL` est obligatoire pour une compilation de production, doit être en HTTPS et se termine par `/api/v1`.
- `EXPO_PUBLIC_DEFAULT_COUNTRY_CODE` est l’indicatif utilisé pour les numéros saisis sans `+`; adaptez-le au pays de vos utilisateurs.
- `EXPO_PUBLIC_SOCKET_URL` est facultatif. Par défaut, le client Socket.IO utilise l’origine de `EXPO_PUBLIC_API_URL`.

Les variables `EXPO_PUBLIC_*` sont intégrées à l’application et visibles par ses utilisateurs. Elles ne doivent contenir aucun mot de passe, clé privée, clé Supabase secrète ou identifiant de service. En développement local, l’URL peut être `http://localhost:3000/api/v1` pour le Web, `http://10.0.2.2:3000/api/v1` pour l’émulateur Android, ou `http://IP_LOCALE_DU_PC:3000/api/v1` pour un téléphone.

## Démarrer et publier

```bash
npm ci
npx expo start
```

Pour héberger la version Web, configurez `EXPO_PUBLIC_API_URL` dans l’environnement du build, puis lancez `npx expo export --platform web`. Publiez le contenu de `dist/` sur un hébergeur statique HTTPS et ajoutez son domaine à `CORS_ORIGINS` côté API.

Pour les applications Android/iOS, configurez les identifiants EAS, les fichiers Firebase natifs, puis créez un *development build* ou un build de production. Les modules Firebase natifs ne fonctionnent pas dans Expo Go. Lisez [la configuration Firebase et push](../../backend/docs/notifications-setup.md) avant de créer le build.

## Notifications Firebase

- Créez un projet Firebase et ajoutez-y les applications Android/iOS avec les identifiants d’application de `app.json`.
- Dans Firebase, créez l’application Android avec l’identifiant `com.mlkcover.rsemobile` et l’application iOS avec le même identifiant (ou remplacez `ios.bundleIdentifier` dans `app.json` par votre propre identifiant avant de l’enregistrer). Téléchargez `google-services.json` et `GoogleService-Info.plist` dans ce dossier pour les builds locaux. Les chemins locaux sont configurés dans `app.json` et les fichiers sont ignorés par Git.
- Pour les builds EAS, téléversez ces deux fichiers comme variables d’environnement de type fichier nommées `GOOGLE_SERVICES_JSON` et `IOS_GOOGLE_SERVICE_INFO_PLIST`. `app.config.js` transmet les chemins temporaires fournis par EAS aux plugins Expo.
- Activez Firebase Cloud Messaging et configurez le compte de service côté backend via `FIREBASE_SERVICE_ACCOUNT_BASE64`.
- Les notifications Web ne sont pas implémentées par ce client; le push est pris en charge sur Android/iOS.

## Comportement en ligne

Le changement de `EXPO_PUBLIC_API_URL` nécessite un nouveau build mobile. Pour les sites Web, il faut reconstruire et republier les assets. L’API doit être disponible en HTTPS et son hébergeur doit prendre en charge WebSocket pour le temps réel.
