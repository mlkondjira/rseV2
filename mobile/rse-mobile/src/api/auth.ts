import { api } from './client';
import type { SessionUser } from '../auth/types';

export interface LoginResponse {
  accessToken: string;
  refreshToken?: string;
  mustChangePassword: boolean;
  user: SessionUser;
}

export const login = (body: { companyCode: string; employeeNumber: string; password: string }) =>
  api<LoginResponse>('/auth/login', { method: 'POST', body, auth: false });

export const logout = (refreshToken?: string) =>
  refreshToken
    ? api<{ ok: boolean }>('/auth/logout', { method: 'POST', body: { refreshToken }, auth: false }).catch(() => undefined)
    : Promise.resolve(undefined);

export const changePassword = (body: { currentPassword: string; newPassword: string }) =>
  api<{ accessToken: string; refreshToken?: string }>('/auth/change-password', { method: 'POST', body });

export type OtpChannel = 'whatsapp' | 'sms';

export interface OtpRequestResponse {
  sent: boolean;
  channel: OtpChannel;   // canal par défaut choisi par le serveur (WhatsApp si configuré)
  resendAfterSec: number;
  expiresInSec: number;
}

export const requestOtp = (body: { companyCode: string; phone: string; channel?: OtpChannel }) =>
  api<OtpRequestResponse>('/auth/otp/request', { method: 'POST', body, auth: false });

export const verifyOtp = (body: { companyCode: string; phone: string; code: string }) =>
  api<LoginResponse>('/auth/otp/verify', { method: 'POST', body, auth: false });
