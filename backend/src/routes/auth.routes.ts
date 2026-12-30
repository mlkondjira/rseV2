import { Router } from 'express';
import { authLimiter, otpRequestLimiter, otpVerifyLimiter } from '../middlewares/rateLimit.middleware';
import { authenticate } from '../middlewares/auth.middleware';
import * as ctrl from '../controllers/auth.controller';
import * as otp from '../controllers/otp.controller';

export const authRoutes = Router();

// Public : matricule + code entreprise + mot de passe
authRoutes.post('/login', authLimiter, ctrl.login);

// Public : rotation de refresh token et déconnexion explicite
authRoutes.post('/refresh', authLimiter, ctrl.refresh);
authRoutes.post('/logout', authLimiter, ctrl.logout);

// Public : téléphone + code reçu par WhatsApp ou SMS
authRoutes.post('/otp/request', otpRequestLimiter, otp.requestOtp);
authRoutes.post('/otp/verify', otpVerifyLimiter, otp.verifyOtp);

// Authentifié, SANS requirePasswordChanged (c'est précisément la route qui lève le blocage)
authRoutes.post('/change-password', authLimiter, authenticate, ctrl.changePassword);
