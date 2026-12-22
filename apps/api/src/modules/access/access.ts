import {
  createParamDecorator,
  type ExecutionContext,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import type { Permission } from '@resolveai/shared';
import type { Request } from 'express';

/** The signed-in person acting inside one organization. */
export interface Actor {
  userId: string;
  memberId: string;
  organizationId: string;
}

export interface AuthedRequest extends Request {
  userId?: string;
  actor?: Actor;
}

export const ACCESS = 'access';

/**
 * Who may call a route. AccessGuard refuses routes without it.
 * - `public`: anyone
 * - `user`: anyone signed in; the route works on the user's own data
 * - a permission: a member of the organization in the X-Organization-Id header who has it
 */
export const Access = (rule: 'public' | 'user' | Permission) => SetMetadata(ACCESS, rule);

export const UserId = createParamDecorator((_: unknown, ctx: ExecutionContext) => {
  const { userId } = ctx.switchToHttp().getRequest<AuthedRequest>();
  if (!userId) throw new UnauthorizedException();
  return userId;
});

export const CurrentActor = createParamDecorator((_: unknown, ctx: ExecutionContext) => {
  const { actor } = ctx.switchToHttp().getRequest<AuthedRequest>();
  if (!actor) throw new UnauthorizedException();
  return actor;
});
