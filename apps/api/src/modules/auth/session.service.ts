import { randomUUID } from 'node:crypto';
import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { hashToken, newToken } from '../../common/tokens.js';
import { PrismaService, type Tx } from '../../database/prisma.service.js';

export const REFRESH_TOKEN_DAYS = 30;

export interface IssuedSession {
  accessToken: string;
  refreshToken: string;
}

@Injectable()
export class SessionService {
  private readonly logger = new Logger(SessionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async start(userId: string): Promise<IssuedSession> {
    // Used tokens are kept for theft detection; this is where the expired ones go.
    await this.prisma.refreshToken.deleteMany({ where: { userId, expiresAt: { lt: new Date() } } });
    return this.issue(this.prisma, userId, randomUUID());
  }

  async refresh(refreshToken: string): Promise<IssuedSession> {
    const tokenHash = hashToken(refreshToken);
    const token = await this.prisma.refreshToken.findUnique({ where: { tokenHash } });
    if (!token || token.expiresAt < new Date()) throw new UnauthorizedException('Sign in again');

    const { userId, familyId } = token;
    const session = await this.prisma.$transaction(async (tx) => {
      // Password changes update the user first and then delete all tokens. Without this lock, one
      // running at the same time could miss the token created here, and the session would survive.
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
      // Conditional update: of two simultaneous uses, only one can win.
      const { count } = await tx.refreshToken.updateMany({
        where: { id: token.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      return count === 1 ? this.issue(tx, userId, familyId) : null;
    });
    if (!session) {
      // Used twice: someone else may hold a copy. End the session for both.
      await this.prisma.refreshToken.deleteMany({ where: { familyId } });
      this.logger.warn(`Refresh token reused by user ${userId}; session ended`);
      throw new UnauthorizedException('Sign in again');
    }
    return session;
  }

  async end(refreshToken: string) {
    const tokenHash = hashToken(refreshToken);
    const token = await this.prisma.refreshToken.findUnique({ where: { tokenHash } });
    if (token) await this.prisma.refreshToken.deleteMany({ where: { familyId: token.familyId } });
  }

  private async issue(tx: Tx, userId: string, familyId: string): Promise<IssuedSession> {
    const refreshToken = newToken();
    await tx.refreshToken.create({
      data: {
        userId,
        familyId,
        tokenHash: hashToken(refreshToken),
        expiresAt: new Date(Date.now() + REFRESH_TOKEN_DAYS * 86_400_000),
      },
    });
    return { refreshToken, accessToken: await this.jwt.signAsync({ sub: userId }) };
  }
}
