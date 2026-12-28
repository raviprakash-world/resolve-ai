import { z } from 'zod';

/** Mirrors the seed data in the API's migrations; an API test keeps the two equal. */
export const PERMISSIONS = [
  'organization:read',
  'organization:update',
  'members:read',
  'members:manage',
  'teams:read',
  'teams:manage',
  'customers:read',
  'customers:manage',
  'customers:delete',
  'tickets:read',
  'tickets:manage',
  'tickets:delete',
  'knowledge:read',
  'knowledge:manage',
  'analytics:agents',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const roleSchema = z.enum(['org_admin', 'support_manager', 'support_agent']);
export type Role = z.infer<typeof roleSchema>;

export const ROLE_LABELS: Record<Role, string> = {
  org_admin: 'Admin',
  support_manager: 'Manager',
  support_agent: 'Agent',
};
