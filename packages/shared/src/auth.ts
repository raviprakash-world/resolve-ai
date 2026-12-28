import { z } from 'zod';
import type { Permission, Role } from './access.js';

export const nameSchema = z.string().trim().min(1, 'Enter a name').max(100);
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email('Enter a valid email address'));
/** An existing password: only its presence is checked, so rule changes never lock anyone out. */
const currentPasswordSchema = z.string().min(1, 'Enter your password').max(128);
const newPasswordSchema = z.string().min(12, 'Use at least 12 characters').max(128);
const tokenSchema = z.string().min(1).max(200);

export const registerSchema = z.object({ name: nameSchema, email: emailSchema });
export const loginSchema = z.object({ email: emailSchema, password: currentPasswordSchema });
export const forgotPasswordSchema = z.object({ email: emailSchema });
export const setPasswordSchema = z.object({ token: tokenSchema, password: newPasswordSchema });
export const changePasswordSchema = z.object({
  currentPassword: currentPasswordSchema,
  newPassword: newPasswordSchema,
});
export const updateProfileSchema = z.object({ name: nameSchema });

export type Register = z.infer<typeof registerSchema>;
export type Login = z.infer<typeof loginSchema>;
export type SetPassword = z.infer<typeof setPasswordSchema>;
export type ChangePassword = z.infer<typeof changePasswordSchema>;

/** The refresh token travels in an HttpOnly cookie and is never in a response body. */
export interface Session {
  accessToken: string;
}

export interface Membership {
  organization: { id: string; name: string; chatEnabled: boolean };
  role: Role;
  permissions: Permission[];
  isAway: boolean;
}

export interface Me {
  id: string;
  name: string;
  email: string;
  memberships: Membership[];
}
