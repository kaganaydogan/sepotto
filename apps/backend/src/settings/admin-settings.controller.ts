import { Body, Controller, Get, Header, Put } from '@nestjs/common';
import { listingLimitsUpdateSchema, type AdminSettings, type ListingLimitsUpdate } from '@sepotto/shared';
import { CurrentUser, RecentAuth, Roles, type AuthUser } from '../auth/decorators.js';
import { SettingsService } from './settings.service.js';

/** Karar #94 · Yönetim › Ayarlar. Yalnız Sistem Yöneticisi; kaydetmek şifre doğrulaması ister, her değişiklik işlem geçmişine yazılır. */
@Roles('ADMIN')
@Controller('admin/settings')
export class AdminSettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  get(): Promise<AdminSettings> {
    return this.settings.admin();
  }

  @Put()
  @RecentAuth()
  update(@CurrentUser() actor: AuthUser, @Body({ schema: listingLimitsUpdateSchema }) body: ListingLimitsUpdate): Promise<AdminSettings> {
    return this.settings.update(actor, body);
  }
}
