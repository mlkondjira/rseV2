# RSE — Application mobile (React Native / Expo)

```bash
npx create-expo-app rse-mobile --template blank-typescript

# copiez le dossier src/ de ce projet dans rse-mobile/, et App.tsx doit importer ./src/App
npx expo install expo-secure-store expo-image-picker expo-document-picker expo-file-system expo-image-manipulator \
  @react-native-firebase/app @react-native-firebase/messaging @notifee/react-native expo-build-properties
npm install socket.io-client
```
Variables (`.env`) :
```
EXPO_PUBLIC_API_URL=https://api.votre-domaine.com/api/v1
EXPO_PUBLIC_DEFAULT_COUNTRY_CODE=+221        # indicatif ajouté aux numéros saisis sans "+"
```
Les notifications exigent un *development build* (EAS), pas Expo Go : voir `docs/notifications-setup.md` (dossier back-end).
Pour un test sur émulateur Android, l'API locale est joignable en `http://10.0.2.2:3000/api/v1`.

Écrans : connexion (matricule ou téléphone + code), changement du mot de passe temporaire, fil d'actualités
(onglets Général / Magasin / Rayon, réactions, commentaires, temps réel), publication (managers et RH),
planning de la semaine (lecture pour tous, gestion par les managers et RH).
