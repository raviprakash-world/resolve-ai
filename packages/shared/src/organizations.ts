import { z } from 'zod';
import { type Role, roleSchema } from './access.js';
import { emailSchema, nameSchema, setPasswordSchema } from './auth.js';

export const organizationSchema = z.object({ name: nameSchema });
export const updateOrganizationSchema = organizationSchema
  .extend({ chatEnabled: z.boolean() })
  .partial();
export type UpdateOrganization = z.infer<typeof updateOrganizationSchema>;

/** The query of every paged list. */
export const listSchema = z.object({
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export const listMembersSchema = listSchema;
export type ListMembers = z.infer<typeof listMembersSchema>;

export const updateMemberSchema = z.object({
  role: roleSchema.optional(),
  title: z.string().trim().max(100).optional(),
  isActive: z.boolean().optional(),
});
export type UpdateMember = z.infer<typeof updateMemberSchema>;

export const availabilitySchema = z.object({ isAway: z.boolean() });
/** available: has the app open. away: has said so, with the app open or not. */
export type Availability = 'available' | 'away' | 'offline';

export const inviteSchema = z.object({ email: emailSchema, role: roleSchema });
export type Invite = z.infer<typeof inviteSchema>;

export const invitationTokenSchema = setPasswordSchema.pick({ token: true });
export const registerFromInvitationSchema = setPasswordSchema.extend({ name: nameSchema });
export type RegisterFromInvitation = z.infer<typeof registerFromInvitationSchema>;

export const teamSchema = z.object({ name: nameSchema });

export interface Page<T> {
  data: T[];
  meta: { page: number; pageSize: number; total: number };
}

export interface Member {
  id: string;
  name: string;
  email: string;
  role: Role;
  title: string;
  isActive: boolean;
  availability: Availability;
}

export interface Invitation {
  id: string;
  email: string;
  role: Role;
  expiresAt: string;
}

/** What someone holding an invitation link may see before signing in. */
export interface InvitationPreview {
  organizationName: string;
  email: string;
  role: Role;
}

export interface Team {
  id: string;
  name: string;
  members: { id: string; name: string }[];
}
