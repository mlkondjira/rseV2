# Notifications mobiles Firebase (FCM)

Le client mobile utilise React Native Firebase. Les notifications natives ne fonctionnent pas dans Expo Go : il faut produire un build natif de développement ou de production.

## Configuration Firebase

1. Créez un projet Firebase et activez Firebase Cloud Messaging.
2. Ajoutez une application Android avec l’identifiant `com.mlkcover.rsemobile` (défini dans `mobile/rse-mobile/app.json`). Ajoutez aussi l’application iOS avec le `bundleIdentifier` de ce fichier.
3. Téléchargez `google-services.json` et `GoogleService-Info.plist`, puis placez-les dans `mobile/rse-mobile/`. Les chemins sont référencés dans `app.json`; les fichiers sont ignorés par Git. Pour EAS, ajoutez-les comme secrets fichier et assurez-vous qu’ils sont présents à ces chemins au moment du build.
4. Sur Firebase, créez un compte de service dans les paramètres du projet. Encodez le fichier JSON complet en Base64 sur votre machine, sans le committer :

   PowerShell :
   ```powershell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("firebase-service-account.json"))
   ```

   macOS/Linux :
   ```bash
   base64 < firebase-service-account.json | tr -d '\n'
   ```

5. Définissez la sortie dans le gestionnaire de secrets du serveur sous `FIREBASE_SERVICE_ACCOUNT_BASE64`. Ne placez jamais ce compte de service dans un fichier `EXPO_PUBLIC_*`.
6. Créez un build EAS après avoir configuré les fichiers Firebase et l’URL HTTPS de l’API. À l’ouverture, l’application demande la permission, puis enregistre le jeton FCM auprès de l’API.

Les notifications push sont envoyées aux appareils enregistrés pour les annonces urgentes, publications du planning et événements opérationnels concernés. Le navigateur Web ne reçoit pas de push avec l’implémentation actuelle. Voir aussi le [guide Expo Firebase](https://docs.expo.dev/versions/v58.0.0/guides/using-firebase/) et la [référence Expo app.json](https://docs.expo.dev/versions/v58.0.0/config/app/).
