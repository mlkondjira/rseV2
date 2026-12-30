import { ApiError } from '../api/client';

export interface Described {
  message: string;
  clearPassword?: boolean; // vider + refocus le champ mot de passe
  field?: 'currentPassword' | 'newPassword';
}

/** Messages en français simple, sans jargon, avec une action claire pour l'employé. */
export function describeError(e: unknown): Described {
  if (!(e instanceof ApiError)) return { message: 'Une erreur inattendue est survenue. Réessayez.' };

  switch (e.code) {
    case 'AUTH_INVALID_CREDENTIALS':
      return { message: 'Code entreprise, matricule ou mot de passe incorrect. Vérifiez vos informations.', clearPassword: true };
    case 'AUTH_LOCKED':
      return { message: 'Compte bloqué temporairement après plusieurs essais. Réessayez dans 15 minutes ou demandez à vos RH de le débloquer.' };
    case 'AUTH_ACCOUNT_DISABLED':
      return { message: "Votre accès n'est plus actif. Contactez vos RH." };
    case 'COMPANY_SUSPENDED':
      return { message: "L'accès de votre entreprise est suspendu. Contactez votre responsable." };
    case 'RATE_LIMITED':
      return { message: 'Trop de tentatives. Patientez quelques minutes avant de réessayer.' };
    case 'VALIDATION_ERROR':
      return { message: 'Certaines informations sont invalides. Vérifiez les champs.' };
    case 'CURRENT_PASSWORD_INCORRECT':
      return { message: 'Le mot de passe actuel est incorrect.', field: 'currentPassword' };
    case 'PASSWORD_TOO_WEAK':
      return { message: 'Choisissez un mot de passe différent de l’ancien et de votre matricule.', field: 'newPassword' };
    case 'SCHEDULE_EXISTS':
      return { message: 'Un planning existe déjà pour cette équipe et cette semaine. Modifiez-le plutôt que d’en créer un autre.' };
    case 'SCHEDULE_EMPTY':
      return { message: 'Ajoutez un fichier ou une note avant de publier ce planning.' };
    case 'SCHEDULE_NOT_FOUND':
      return { message: 'Ce planning n’existe plus. Actualisez la liste.' };
    case 'COMMENTS_DISABLED':
      return { message: 'Les commentaires sont désactivés pour cette publication.' };
    case 'FORBIDDEN':
      return { message: "Vous n'avez pas le droit d'effectuer cette action." };
    case 'INVALID_TARGET':
      return { message: 'Le magasin ou le rayon choisi est introuvable. Rechargez la liste.' };
    case 'FILE_TOO_LARGE':
      return { message: 'Un fichier est trop lourd. Photos : 10 Mo, vidéos : 50 Mo, PDF : 15 Mo.' };
    case 'MEDIA_NOT_UPLOADED':
    case 'UPLOAD_FAILED':
      return { message: "L'envoi d'un fichier a échoué. Vérifiez votre connexion et réessayez." };
    case 'AUTH_OTP_INVALID':
      return { message: 'Code incorrect ou expiré. Vérifiez-le ou demandez un nouveau code.', clearPassword: true };
    case 'AUTH_OTP_LOCKED':
      return { message: 'Trop d’essais avec ce code. Demandez un nouveau code.', clearPassword: true };
    case 'OTP_DISABLED':
    case 'CHANNEL_UNAVAILABLE':
      return { message: "La connexion par téléphone n'est pas disponible pour le moment. Utilisez votre matricule." };
    case 'TIMEOUT':
      return { message: 'Le serveur met trop de temps à répondre. Vérifiez votre connexion et réessayez.' };
    case 'NETWORK':
      return { message: 'Pas de connexion internet. Vérifiez votre Wi-Fi ou vos données mobiles.' };
    default:
      return { message: 'Un problème est survenu de notre côté. Réessayez dans un instant.' };
  }
}
