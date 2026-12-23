import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { InvitationsController } from '../invitations/invitations.controller.js';
import { InvitationsService } from '../invitations/invitations.service.js';
import { LiveModule } from '../live/live.module.js';
import { MembersController } from '../members/members.controller.js';
import { MembersService } from '../members/members.service.js';
import { TeamsController } from '../teams/teams.controller.js';
import { TeamsService } from '../teams/teams.service.js';
import { OrganizationsController } from './organizations.controller.js';
import { OrganizationsService } from './organizations.service.js';

/** An organization and the people in it. */
@Module({
  imports: [AuthModule, LiveModule],
  controllers: [OrganizationsController, MembersController, InvitationsController, TeamsController],
  providers: [OrganizationsService, MembersService, InvitationsService, TeamsService],
})
export class OrganizationsModule {}
