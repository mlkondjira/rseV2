import { api } from './client';

export type EmergencyCategory = 'sst' | 'security' | 'management' | 'medical' | 'maintenance';

export interface EmergencyContact {
  id: string;
  storeId: string | null;
  category: EmergencyCategory;
  title: string;
  contactName: string | null;
  phone: string;
  userId: string | null;
  isDuty: boolean;
  notes: string | null;
  position: number;
  createdAt: string;
  updatedAt: string;
  user: {
    id: string;
    name: string;
    avatarPath: string | null;
    employeeNumber: string;
  } | null;
  storeName: string | null;
}

export function listEmergencyContacts(params?: { category?: EmergencyCategory }) {
  const qs = params?.category ? `?category=${params.category}` : '';
  return api<EmergencyContact[]>(`/emergency-contacts${qs}`);
}
