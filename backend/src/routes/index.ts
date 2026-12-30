import { Router } from 'express';
import { authenticate, requirePasswordChanged } from '../middlewares/auth.middleware';
import { forbidClientTenantId, requireRoles, requireTenant } from '../middlewares/rbac.middleware';
import { auditRoutes } from './audit.routes';
import { authRoutes } from './auth.routes';
import { commentRoutes } from './comments.routes';
import { deviceRoutes } from './devices.routes';
import { mediaRoutes } from './media.routes';
import { orgRoutes } from './org.routes';
import { postRoutes } from './posts.routes';
import { scheduleRoutes } from './schedules.routes';
import { userRoutes } from './user.routes';
import { absenceRoutes } from './absences.routes';
import { shiftRoutes } from './shifts.routes';
import { emergencyRoutes } from './emergency.routes';

export const router = Router();

// Public / auth
router.use('/v1/auth', authRoutes);

// Plateforme SaaS (super_admin) : monté AVANT la chaîne tenant, qui refuserait un super_admin
const platform = Router();
platform.use(authenticate, requireRoles('super_admin'));
// platform.use('/companies', companyRoutes);
router.use('/v1/platform', platform);

// Routes métier tenant : chaîne de sécurité standard
const tenant = Router();
tenant.use(authenticate, requirePasswordChanged, requireTenant, forbidClientTenantId);
tenant.use('/posts', postRoutes);
tenant.use('/comments', commentRoutes);
tenant.use('/media', mediaRoutes);
tenant.use('/org', orgRoutes);
tenant.use('/devices', deviceRoutes);
tenant.use('/audit-logs', auditRoutes);
tenant.use('/schedules', scheduleRoutes);
tenant.use('/users', userRoutes); // /directory : tous ; le reste : hr_admin (voir user.routes.ts)
tenant.use('/absences', absenceRoutes);
tenant.use('/shifts', shiftRoutes);
tenant.use('/emergency-contacts', emergencyRoutes);
router.use('/v1', tenant);

