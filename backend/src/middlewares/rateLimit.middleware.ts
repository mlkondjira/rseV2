import rateLimit from 'express-rate-limit';

/**
 * Limite par IP. Volontairement large : les opérateurs mobiles partagent souvent une même IP
 * (CGNAT) entre de nombreux employés. La vraie protection brute-force est le verrouillage
 * PAR COMPTE (5 échecs => 15 min) dans auth.service.
 */
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { code: 'RATE_LIMITED', message: 'Trop de requêtes. Réessayez plus tard.' } },
});

/** Anti-spam des commentaires : par UTILISATEUR (placé derrière authenticate), pas par IP partagée. */
export const commentLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.auth?.userId ?? 'anonymous',
  message: { error: { code: 'RATE_LIMITED', message: 'Vous commentez trop vite. Patientez un instant.' } },
});

/** OTP : par IP (large à cause du CGNAT). Les vrais garde-fous sont par employé : 3 envois/10 min, 5 essais/code. */
export const otpRequestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { code: 'RATE_LIMITED', message: 'Trop de demandes. Réessayez plus tard.' } },
});
export const otpVerifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 80,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { code: 'RATE_LIMITED', message: 'Trop de tentatives. Réessayez plus tard.' } },
});
