import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Permission } from '@resolveai/shared';
import { z } from 'zod';
import { PrismaService } from '../../database/prisma.service.js';
import { ACCESS, type Actor, type AuthedRequest } from './access.js';

const uuid = z.uuid();

/** The user as an active member who has the permission, or null. */
export const findMember = (
  prisma: PrismaService,
  organizationId: string,
  userId: string,
  permission: Permission,
) =>
  prisma.scoped('organization', organizationId, (tx) =>
    tx.organizationMember.findFirst({
      where: {
        organizationId,
        userId,
        isActive: true,
        role: { permissions: { some: { key: permission } } },
      },
      select: { id: true },
    }),
  );

@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const rule = this.reflector.getAllAndOverride<'public' | 'user' | Permission | undefined>(
      ACCESS,
      [context.getHandler(), context.getClass()],
    );
    if (!rule) throw new Error(`${context.getHandler().name} has no @Access() rule`);
    if (rule === 'public') return true;

    const req = context.switchToHttp().getRequest<AuthedRequest>();
    req.userId = await this.authenticate(req);
    if (rule !== 'user') req.actor = await this.authorize(req, req.userId, rule);
    return true;
  }

  private async authenticate(req: AuthedRequest) {
    const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (!token) throw new UnauthorizedException('Sign in first');
    try {
      return (await this.jwt.verifyAsync<{ sub: string }>(token)).sub;
    } catch {
      throw new UnauthorizedException('Your session has expired');
    }
  }

  /** Reads the role on every request, so a removed or demoted member loses access at once. */
  private async authorize(req: AuthedRequest, userId: string, permission: Permission) {
    const header = uuid.safeParse(req.headers['x-organization-id']);
    if (!header.success) throw new ForbiddenException('Choose an organization first');
    const organizationId = header.data;
    const member = await findMember(this.prisma, organizationId, userId, permission);
    if (!member) throw new ForbiddenException('You don’t have access to this');
    return { userId, organizationId, memberId: member.id } satisfies Actor;
  }
}
