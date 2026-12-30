export type UserRole = 'hr_admin' | 'store_manager' | 'employee';
export type UserStatus = 'active' | 'suspended' | 'offboarded';
export type PostScope = 'company' | 'store' | 'team';
export type PageId =
  | 'dashboard'
  | 'employees'
  | 'posts'
  | 'schedules'
  | 'absences'
  | 'emergency'
  | 'audit';

export interface AuthUser {
  id: string;
  role: UserRole;
  companyId: string | null;
  storeId: string | null;
  departmentId: string | null;
  firstName: string;
  lastName: string;
  employeeNumber: string;
  companyCode: string;
}

export interface Store {
  id: string;
  name: string;
  code?: string;
}

export interface Department {
  id: string;
  storeId: string;
  name: string;
}

export interface OrgData {
  stores: Store[];
  departments: Department[];
}

export interface Employee {
  id: string;
  employeeNumber: string;
  firstName: string;
  lastName: string;
  phone?: string | null;
  role: UserRole;
  status: UserStatus;
  storeId: string | null;
  departmentId: string | null;
  mustChangePassword?: boolean;
  lockedUntil?: string | null;
  lastLoginAt?: string | null;
}

export interface PostItem {
  id: string;
  title?: string | null;
  body: string;
  scope: PostScope;
  isUrgent?: boolean;
  is_urgent?: boolean;
  isPinned?: boolean;
  is_pinned?: boolean;
  requiresAcknowledgement?: boolean;
  requires_acknowledgement?: boolean;
  acknowledgementsCount?: number;
  publishedAt?: string;
  published_at?: string;
  author?: { name?: string };
  media?: unknown[];
  poll?: { totalVotes?: number };
}

export interface ScheduleDoc {
  id: string;
  title?: string;
  storeId: string;
  weekStart: string;
  status: string;
  fileUrl?: string;
  createdAt?: string;
}

export interface ShiftItem {
  id: string;
  userId: string;
  storeId: string;
  departmentId?: string | null;
  date: string;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  roleLabel?: string | null;
  deptName?: string | null;
  isModified?: boolean;
  user?: { name?: string; employeeNumber?: string };
}

export interface ShiftSwap {
  id: string;
  status: string;
  createdAt: string;
  requester?: { name?: string };
  target?: { name?: string } | null;
  requesterShift?: { date?: string; startTime?: string; endTime?: string };
  targetShift?: { date?: string; startTime?: string; endTime?: string } | null;
  managerComment?: string | null;
}

export interface AbsenceItem {
  id: string;
  type: string;
  status: string;
  reason?: string | null;
  manager_note?: string | null;
  estimated_delay_minutes?: number | null;
  created_at?: string;
  user?: {
    first_name?: string;
    last_name?: string;
    employee_number?: string;
    phone?: string;
  };
  store?: { name?: string };
  department?: { name?: string };
}

export interface EmergencyContact {
  id: string;
  title: string;
  category: string;
  contactName?: string | null;
  phone: string;
  notes?: string | null;
  isDuty?: boolean;
  storeId?: string | null;
  storeName?: string | null;
  userId?: string | null;
}

export interface AuditLog {
  id: string;
  createdAt?: string;
  created_at?: string;
  action: string;
  actor?: { name?: string; employeeNumber?: string | null };
  targetType?: string | null;
  targetId?: string | null;
  metadata?: Record<string, unknown>;
}
