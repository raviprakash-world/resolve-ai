import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Customer, CustomerInput, ListCustomers, Page } from '@resolveai/shared';
import { isUniqueViolation, PrismaService } from '../../database/prisma.service.js';
import type { Customer as CustomerRow, Prisma } from '../../generated/prisma/client.js';
import type { Actor } from '../access/access.js';
import { audit } from '../organizations/audit.js';

@Injectable()
export class CustomersService {
  constructor(private readonly prisma: PrismaService) {}

  list(
    { organizationId }: Actor,
    { search, tag, page, pageSize }: ListCustomers,
  ): Promise<Page<Customer>> {
    const contains = { contains: search, mode: 'insensitive' as const };
    const where: Prisma.CustomerWhereInput = {
      organizationId,
      deletedAt: null,
      ...(tag && { tags: { has: tag } }),
      ...(search && {
        OR: [{ name: contains }, { email: contains }, { company: contains }, { phone: contains }],
      }),
    };
    return this.prisma.scoped('organization', organizationId, async (tx) => {
      const total = await tx.customer.count({ where });
      const customers = await tx.customer.findMany({
        where,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
      return { data: customers.map(toCustomer), meta: { page, pageSize, total } };
    });
  }

  get({ organizationId }: Actor, id: string): Promise<Customer> {
    return this.prisma.scoped('organization', organizationId, async (tx) => {
      const customer = await tx.customer.findFirst({
        where: { id, organizationId, deletedAt: null },
      });
      if (!customer) throw new NotFoundException('Customer not found');
      return toCustomer(customer);
    });
  }

  create({ organizationId }: Actor, input: CustomerInput) {
    return this.prisma
      .scoped('organization', organizationId, async (tx) => {
        const { id } = await tx.customer.create({ data: { ...input, organizationId } });
        return { id };
      })
      .catch(emailTaken);
  }

  update(actor: Actor, id: string, input: CustomerInput) {
    const { organizationId } = actor;
    return this.prisma
      .scoped('organization', organizationId, async (tx) => {
        const { count } = await tx.customer.updateMany({
          where: { id, organizationId, deletedAt: null },
          data: input,
        });
        if (count === 0) throw new NotFoundException('Customer not found');
        await audit(tx, actor, 'customer.updated', id);
      })
      .catch(emailTaken);
  }

  /** Tickets stay, and still show the customer's name. */
  remove(actor: Actor, id: string) {
    const { organizationId } = actor;
    return this.prisma.scoped('organization', organizationId, async (tx) => {
      const { count } = await tx.customer.updateMany({
        where: { id, organizationId, deletedAt: null },
        data: { deletedAt: new Date() },
      });
      if (count === 0) throw new NotFoundException('Customer not found');
      await audit(tx, actor, 'customer.deleted', id);
    });
  }
}

const toCustomer = (c: CustomerRow): Customer => ({
  id: c.id,
  name: c.name,
  email: c.email,
  phone: c.phone,
  company: c.company,
  tags: c.tags,
  createdAt: c.createdAt.toISOString(),
});

function emailTaken(err: unknown): never {
  if (!isUniqueViolation(err)) throw err;
  throw new ConflictException({
    code: 'EMAIL_TAKEN',
    message: 'A customer with this email address exists',
  });
}
