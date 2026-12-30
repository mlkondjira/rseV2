# Connexion par téléphone : mise en place

1. Exécuter `migrations/005_otp.sql`.
2. Variables serveur : `OTP_PEPPER` (`openssl rand -hex 32`) + au moins un canal.
3. **SMS** (Twilio) : `SMS_PROVIDER=twilio`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM` ou `TWILIO_MESSAGING_SERVICE_SID`.
   En développement : `SMS_PROVIDER=console` (le code s'affiche dans les logs ; refusé en production).
4. **WhatsApp** (Cloud API de Meta) :
   - compte Meta Business vérifié + numéro WhatsApp Business dédié ;
   - créer un modèle **Authentication** (langue `fr`, bouton « Copier le code ») et attendre son approbation ;
   - `WHATSAPP_ACCESS_TOKEN` (jeton permanent d'un utilisateur système), `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_OTP_TEMPLATE`.
5. Les employés doivent avoir leur téléphone enregistré par les RH, au format international (`+221...`).
6. Surveiller dans les logs : `OTP_SEND_FAILED`, `OTP_DAILY_CAP_REACHED`.
