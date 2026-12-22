import { Body, Controller, Delete, Get, Header, HttpCode, Param, Post, Query } from '@nestjs/common';
import {
  notificationIdSchema,
  notificationsQuerySchema,
  notificationsReadAllSchema,
  type NotificationOpenResult,
  type NotificationsPage,
  type NotificationsQuery,
  type NotificationsReadAllInput,
  type UnreadNotifications,
} from '@sepotto/shared';
import { CurrentUser, type AuthUser } from '../auth/decorators.js';
import { NotificationsService } from './notifications.service.js';

/** Karar #90 · Bildirimlerim. Hepsi oturum ister; yanıtlar kişiye özeldir, ara sunucular saklamaz (`private, no-store`). */
@Controller('my/notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  /** GET /my/notifications?sekme=&page= — en yeni üstte; sekme sayıları, okunmamış sayısı ve sayım anı da döner */
  @Header('Cache-Control', 'private, no-store')
  @Get()
  list(@CurrentUser() user: AuthUser, @Query({ schema: notificationsQuerySchema }) query: NotificationsQuery): Promise<NotificationsPage> {
    return this.notifications.list(user, query);
  }

  /** GET /my/notifications/unread — zil rozeti */
  @Header('Cache-Control', 'private, no-store')
  @Get('unread')
  unread(@CurrentUser() user: AuthUser): Promise<UnreadNotifications> {
    return this.notifications.unread(user);
  }

  /** POST /my/notifications/read-all { asOf } — gövdesiz yanıt (karar #73) */
  @Post('read-all')
  @HttpCode(204)
  async readAll(@CurrentUser() user: AuthUser, @Body({ schema: notificationsReadAllSchema }) body: NotificationsReadAllInput): Promise<void> {
    await this.notifications.readAll(user, body.asOf);
  }

  /** POST /my/notifications/delete-read { asOf } — okunmuşları siler (okunmamışa dokunmaz) */
  @Post('delete-read')
  @HttpCode(204)
  async removeRead(@CurrentUser() user: AuthUser, @Body({ schema: notificationsReadAllSchema }) body: NotificationsReadAllInput): Promise<void> {
    await this.notifications.removeRead(user, body.asOf);
  }

  /** DELETE /my/notifications/:id */
  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('id', { schema: notificationIdSchema }) id: string): Promise<void> {
    await this.notifications.remove(user, id);
  }

  /** POST /my/notifications/:id/open — okundu olur; hedef yeniden denetlenip adresi döner */
  @Post(':id/open')
  @HttpCode(200)
  open(@CurrentUser() user: AuthUser, @Param('id', { schema: notificationIdSchema }) id: string): Promise<NotificationOpenResult> {
    return this.notifications.open(user, id);
  }
}
