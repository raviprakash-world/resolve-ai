import { Body, Controller, HttpCode, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  organizationSchema,
  type UpdateOrganization,
  updateOrganizationSchema,
} from '@resolveai/shared';
import { Access, type Actor, CurrentActor, UserId } from '../access/access.js';
import { RateLimit } from '../access/rate-limit.guard.js';
import { SignUpGuard } from '../access/sign-up.guard.js';
import { OrganizationsService } from './organizations.service.js';

@ApiTags('organizations')
@ApiBearerAuth()
@Controller()
export class OrganizationsController {
  constructor(private readonly organizations: OrganizationsService) {}

  @Post('organizations')
  @Access('user')
  @UseGuards(SignUpGuard)
  @RateLimit({ max: 10, seconds: 3600 })
  async create(
    @UserId() userId: string,
    @Body({ schema: organizationSchema }) body: { name: string },
  ) {
    return { data: await this.organizations.create(userId, body.name) };
  }

  @Patch('organization')
  @Access('organization:update')
  @HttpCode(204)
  async update(
    @CurrentActor() actor: Actor,
    @Body({ schema: updateOrganizationSchema }) body: UpdateOrganization,
  ) {
    await this.organizations.update(actor, body);
  }
}
