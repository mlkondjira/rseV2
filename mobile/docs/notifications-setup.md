# Mise en place des notifications push (FCM)

## 1. Firebase
1. Créez un projet sur console.firebase.google.com.
2. Ajoutez une app **Android** (package ex. `com.votreentreprise.rse`) et une app **iOS** (bundle id identique).
3. Téléchargez `google-services.json` et `GoogleService-Info.plist` à la racine de `mobile/`.
4. **iOS** : Paramètres du projet > Cloud Messaging > importez votre clé d'authentification APNs (.p8) depuis votre compte Apple Developer.
   Activez aussi la capacité *Push Notifications* sur l'identifiant d'app Apple.

## 2. Serveur
1. Exécutez `backend/migrations/003_push_audience.sql` dans Supabase (SQL Editor).
2. Firebase > Paramètres > Comptes de service > « Générer une nouvelle clé privée ».
3. Encodez le fichier JSON et placez-le dans l'environnement du serveur :
   `base64 -w0 cle-firebase.json`  ->  `FIREBASE_SERVICE_ACCOUNT_BASE64=...`
   (ne commitez jamais ce fichier ni cette variable)
4. `npm install firebase-admin`

## 3. Application mobile
```
npx expo install @react-native-firebase/app @react-native-firebase/messaging @notifee/react-native expo-build-properties
```
`app.json` :
```json
{
  "expo": {
    "android": { "package": "com.votreentreprise.rse", "googleServicesFile": "./google-services.json" },
    "ios": { "bundleIdentifier": "com.votreentreprise.rse", "googleServicesFile": "./GoogleService-Info.plist" },
    "plugins": [
      "@react-native-firebase/app",
      ["expo-build-properties", { "ios": { "useFrameworks": "static" } }]
    ]
  }
}
```
Ces modules sont natifs : **Expo Go ne fonctionne pas**, il faut un « development build »
(`eas build --profile development --platform android`). En cas d'erreur de build Notifee, suivre sa documentation Expo.

## 4. Vérification
1. Connectez-vous sur un vrai téléphone (les émulateurs iOS ne reçoivent pas de push) et acceptez l'autorisation.
2. `POST /api/v1/devices/test` (avec votre token) : une notification « Test » doit arriver.
   - 503 `PUSH_DISABLED` : variable Firebase absente.   - 404 `NO_DEVICE` : jeton non enregistré.
3. Publiez une annonce **Urgent** avec un autre compte : l'audience la reçoit, pas l'auteur.
