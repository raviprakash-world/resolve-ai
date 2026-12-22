import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  Invitation,
  InvitationPreview,
  Invite,
  RegisterFromInvitation,
  Role,
} from '@resolveai/shared';
import { hashToken, newToken } from '../../common/tokens.js';
import { isUniqueViolation, PrismaService, type Tx } from '../../database/prisma.service.js';
import type { Actor } from '../access/access.js';
import { hashPassword } from '../auth/password.js';
import { MailService } from '../mail/mail.service.js';
import { audit } from '../organizations/audit.js';

const INVITATION_DAYS = 7;

interface FoundInvitation {
  id: string;
  organizationId: string;
  email: string;
  roleKey: string;
}

@Injectable()
export class InvitationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  list({ organizationId }: Actor): Promise<Invitation[]> {
    return this.prisma.scoped('organization', organizationId, async (tx) => {
      const invitations = await tx.invitation.findMany({
        where: { organizationId },
        orderBy: { createdAt: 'desc' },
      });
      return invitations.map((i) => ({
        id: i.id,
        email: i.email,
        role: i.roleKey as Role,
        expiresAt: i.expiresAt.toISOString(),
      }));
    });
  }

  /** Inviting the same address again replaces the old link, so this is also "resend". */
  async create(actor: Actor, { email, role }: Invite) {
    const { organizationId } = actor;
    const token = newToken();
    const data = {
      roleKey: role,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + INVITATION_DAYS * 86_400_000),
    };
    const organization = await this.prisma.scoped('organization', organizationId, async (tx) => {
      const member = await tx.organizationMember.findFirst({
        where: { organizationId, user: { email } },
      });
      if (member) {
        throw new ConflictException({
          code: 'ALREADY_MEMBER',
          message: member.isActive
            ? 'This person is already a member'
            : 'This person is a deactivated member. Reactivate them instead',
        });
      }
      const invitation = await tx.invitation.upsert({
        where: { organizationId_email: { organizationId, email } },
        create: { organizationId, email, ...data },
        update: data,
      });
      await audit(tx, actor, 'invitation.sent', invitation.id, { email, role });
      return tx.organization.findUniqueOrThrow({ where: { id: organizationId } });
    });
    this.mail.send(email, `Join ${organization.name} on ResolveAI`, [
      `You are invited to join ${organization.name} on ResolveAI. Open this link to accept:`,
      this.mail.link('/invitation', token),
      `The link works for ${INVITATION_DAYS} days. If you did not expect this, ignore this email.`,
    ]);
  }

  revoke(actor: Actor, id: string) {
    const { organizationId } = actor;
    return this.prisma.scoped('organization', organizationId, async (tx) => {
      const { count } = await tx.invitation.deleteMany({ where: { id, organizationId } });
      if (count === 0) throw new NotFoundException('Invitation not found');
      await audit(tx, actor, 'invitation.revoked', id);
    });
  }

  async preview(token: string): Promise<InvitationPreview> {
    const { organizationId, email, roleKey } = await this.find(token);
    const organization = await this.prisma.scoped('organization', organizationId, (tx) =>
      tx.organization.findUniqueOrThrow({ where: { id: organizationId } }),
    );
    return { organizationName: organization.name, email, role: roleKey as Role };
  }

  /** For someone who already has an account. */
  async accept(userId: string, token: string) {
    const invitation = await this.find(token);
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.email !== invitation.email) {
      throw new ForbiddenException({
        code: 'WRONG_ACCOUNT',
        message: `This invitation is for ${invitation.email}. Sign in with that account`,
      });
    }
    await this.prisma.scoped('organization', invitation.organizationId, (tx) =>
      this.join(tx, invitation, userId),
    );
    return { organizationId: invitation.organizationId };
  }

  /** For someone new. The link was emailed to them, so it also proves they own the address. */
  async register({ token, name, password }: RegisterFromInvitation) {
    const invitation = await this.find(token);
    const { email, organizationId } = invitation;
    const passwordHash = await hashPassword(password);
    return this.prisma.scoped('organization', organizationId, async (tx) => {
      // Matches nothing when the account already has a password; the insert then fails as well.
      const started = await tx.user.updateMany({
        where: { email, passwordHash: null },
        data: { name, passwordHash },
      });
      const user =
        started.count === 1
          ? await tx.user.findUniqueOrThrow({ where: { email } })
          : await tx.user.create({ data: { email, name, passwordHash } }).catch((err: unknown) => {
              if (!isUniqueViolation(err)) throw err;
              throw new ConflictException({
                code: 'ACCOUNT_EXISTS',
                message: 'You already have an account. Sign in to accept the invitation',
              });
            });
      // A sign-up link that is still open must not be able to replace this password.
      await tx.passwordToken.deleteMany({ where: { userId: user.id } });
      await this.join(tx, invitation, user.id);
      return user.id;
    });
  }

  private async find(token: string): Promise<FoundInvitation> {
    const tokenHash = hashToken(token);
    const invitation = await this.prisma.scoped('invitation', tokenHash, (tx) =>
      tx.invitation.findUnique({ where: { tokenHash, expiresAt: { gt: new Date() } } }),
    );
    if (!invitation) throw invalidInvitation();
    return invitation;
  }

  private async join(tx: Tx, invitation: FoundInvitation, userId: string) {
    const { id, organizationId, roleKey } = invitation;
    // Checks the role too: an admin may have changed the invitation since it was read.
    const { count } = await tx.invitation.deleteMany({ where: { id, organizationId, roleKey } });
    if (count === 0) throw invalidInvitation();
    const member = await tx.organizationMember.create({
      data: { organizationId, userId, roleKey },
    });
    await audit(tx, { organizationId, userId }, 'invitation.accepted', member.id, {
      role: roleKey,
    });
  }
}

const invalidInvitation = () =>
  new BadRequestException({
    code: 'INVALID_LINK',
    message: 'This invitation has expired or was withdrawn. Ask for a new one',
  });
