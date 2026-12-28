import { Module } from '@nestjs/common';
import { LoggerModule } from './common/logger.module.js';
import { ConfigModule } from './config/config.module.js';
import { DatabaseModule } from './database/database.module.js';
import { AccessModule } from './modules/access/access.module.js';
import { AnalyticsModule } from './modules/analytics/analytics.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { ChatModule } from './modules/chat/chat.module.js';
import { CleanupModule } from './modules/cleanup/cleanup.module.js';
import { CustomersModule } from './modules/customers/customers.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { KnowledgeModule } from './modules/knowledge/knowledge.module.js';
import { LiveModule } from './modules/live/live.module.js';
import { MailModule } from './modules/mail/mail.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { OrganizationsModule } from './modules/organizations/organizations.module.js';
import { SlaModule } from './modules/sla/sla.module.js';
import { TicketsModule } from './modules/tickets/tickets.module.js';

@Module({
  imports: [
    ConfigModule,
    LoggerModule,
    DatabaseModule,
    AccessModule,
    MailModule,
    LiveModule,
    HealthModule,
    AuthModule,
    OrganizationsModule,
    CustomersModule,
    TicketsModule,
    NotificationsModule,
    SlaModule,
    KnowledgeModule,
    ChatModule,
    AnalyticsModule,
    CleanupModule,
  ],
})
export class AppModule {}
