import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import type { ChangePassword, Login, Me, Permission, Register, Role } from '@resolveai/shared';
import type { SetPassword } from '@resolveai/shared';
import { hashToken, newToken } from '../../common/tokens.js';
import { isNotFound, PrismaService } from '../../database/prisma.service.js';
import { RateLimiter } from '../access/rate-limit.guard.js';
import { MailService } from '../mail/mail.service.js';
import { hashPassword, verifyPassword } from './password.js';
import { SessionService } from './session.service.js';

const PASSWORD_LINK_HOURS = 1;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
    private readonly mail: MailService,
    private readonly limiter: RateLimiter,
  ) {}

  /**
   * Never says whether the address already has an account: both cases email a link that sets the
   * password. No password is accepted here, so nobody can prepare an account on someone else's
   * address and wait for them to confirm it.
   */
  async register({ name, email }: Register) {
    await this.limitMail(email);
    const user = await this.prisma.user.upsert({
      where: { email },
      create: { email, name },
      update: {},
    });
    await this.sendPasswordLink(user);
  }

  async forgotPassword(email: string) {
    await this.limitMail(email);
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (user) await this.sendPasswordLink(user);
  }

  async setPassword({ token, password }: SetPassword) {
    const passwordHash = await hashPassword(password);
    const userId = await this.prisma.$transaction(async (tx) => {
      // Deleting is the check: of two simultaneous uses, only one finds the row.
      const link = await tx.passwordToken
        .delete({ where: { tokenHash: hashToken(token), expiresAt: { gt: new Date() } } })
        .catch((err: unknown) => {
          if (!isNotFound(err)) throw err;
          throw new BadRequestException({
            code: 'INVALID_LINK',
            message: 'This link has expired or was already used',
          });
        });
      await tx.user.update({ where: { id: link.userId }, data: { passwordHash } });
      await tx.refreshToken.deleteMany({ where: { userId: link.userId } });
      return link.userId;
    });
    return this.sessions.start(userId);
  }

  async login({ email, password }: Login, ip: string) {
    // Per address and place, so an attacker cannot easily lock the owner out; the second limit
    // slows down guessing from many places.
    await this.limiter.hit(`login:${email}:${ip}`, { max: 10, seconds: 900 });
    await this.limiter.hit(`login:${email}`, { max: 100, seconds: 3600 });
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!(await verifyPassword(password, user?.passwordHash)) || !user) {
      throw new UnauthorizedException({
        code: 'WRONG_CREDENTIALS',
        message: 'Wrong email or password',
      });
    }
    return this.sessions.start(user.id);
  }

  async changePassword(userId: string, { currentPassword, newPassword }: ChangePassword) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!(await verifyPassword(currentPassword, user.passwordHash))) {
      throw new BadRequestException({
        code: 'WRONG_PASSWORD',
        message: 'Your current password is wrong',
      });
    }
    const passwordHash = await hashPassword(newPassword);
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { passwordHash } }),
      this.prisma.refreshToken.deleteMany({ where: { userId } }),
      this.prisma.passwordToken.deleteMany({ where: { userId } }),
    ]);
    return this.sessions.start(userId);
  }

  async updateProfile(userId: string, name: string) {
    await this.prisma.user.update({ where: { id: userId }, data: { name } });
  }

  async me(userId: string): Promise<Me> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException('Sign in again');
    const memberships = await this.prisma.scoped('user', userId, (tx) =>
      tx.organizationMember.findMany({
        where: { userId, isActive: true },
        include: { organization: true, role: { include: { permissions: true } } },
        orderBy: { createdAt: 'asc' },
      }),
    );
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      memberships: memberships.map((m) => ({
        organization: {
          id: m.organization.id,
          name: m.organization.name,
          chatEnabled: m.organization.chatEnabled,
        },
        isAway: m.isAway,
        role: m.roleKey as Role,
        permissions: m.role.permissions.map((p) => p.key as Permission),
      })),
    };
  }

  private limitMail(email: string) {
    return this.limiter.hit(`mail:${email}`, { max: 3, seconds: 900 });
  }

  private async sendPasswordLink(user: { id: string; email: string; passwordHash: string | null }) {
    const token = newToken();
    const data = {
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + PASSWORD_LINK_HOURS * 3_600_000),
    };
    await this.prisma.passwordToken.upsert({
      where: { userId: user.id },
      create: { userId: user.id, ...data },
      update: data,
    });
    const isNew = !user.passwordHash;
    this.mail.send(
      user.email,
      isNew ? 'Finish creating your ResolveAI account' : 'Set a new ResolveAI password',
      [
        isNew
          ? 'Open this link to confirm your email address and choose a password:'
          : 'You already have a ResolveAI account. Open this link to choose a new password:',
        this.mail.link('/set-password', token),
        `The link works once, for ${PASSWORD_LINK_HOURS} hour. If you did not ask for this, ignore this email.`,
      ],
    );
  }
}
