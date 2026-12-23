import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { PrismaModule } from './prisma/prisma.module.js';
import { HealthController } from './health/health.controller.js';
import { SessionGuard } from './auth/session.guard.js';
import { RolesGuard } from './auth/roles.guard.js';
import { AuthModule } from './auth/auth.module.js';
import { MailModule } from './mail/mail.module.js';
import { AdminUsersModule } from './admin-users/admin-users.module.js';
import { CategoriesModule } from './categories/categories.module.js';
import { ListingsModule } from './listings/listings.module.js';
import { ModerationModule } from './moderation/moderation.module.js';
import { ProfileModule } from './profile/profile.module.js';
import { AccountModule } from './account/account.module.js';
import { StaffInboxModule } from './staff-inbox/staff-inbox.module.js';
import { FavoritesModule } from './favorites/favorites.module.js';
import { QuestionsModule } from './questions/questions.module.js';
import { ReviewsModule } from './reviews/reviews.module.js';
import { MessagesModule } from './messages/messages.module.js';
import { ReportsModule } from './reports/reports.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { CartModule } from './cart/cart.module.js';
import { AddressesModule } from './addresses/addresses.module.js';
import { OrdersModule } from './orders/orders.module.js';
import { StatisticsModule } from './statistics/statistics.module.js';
import { StaffModule } from './staff/staff.module.js';

/**
 * Varsayılan istek sınırı: IP başına, uç başına dakikada 120 istek. Giriş gibi uçlarda @Throttle ile daraltılır,
 * ilan fotoğraflarında genişletilir (PHOTO_THROTTLE, karar #51).
 */
export const DEFAULT_THROTTLE = { ttl: 60_000, limit: 120 };

@Module({
  imports: [
    ThrottlerModule.forRoot([DEFAULT_THROTTLE]),
    PrismaModule,
    MailModule,
    AuthModule,
    AdminUsersModule,
    CategoriesModule,
    ListingsModule,
    ModerationModule,
    ProfileModule,
    AccountModule,
    StaffInboxModule,
    FavoritesModule,
    QuestionsModule,
    ReviewsModule,
    MessagesModule,
    ReportsModule,
    NotificationsModule,
    CartModule,
    AddressesModule,
    OrdersModule,
    StatisticsModule,
    StaffModule,
  ],
  controllers: [HealthController],
  providers: [
    // Sıra önemli: önce istek sınırı, sonra oturum, sonra rol kontrolü.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: SessionGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}
