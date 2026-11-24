import { Body, Controller, Get, Patch } from '@nestjs/common';
import { updateProfileSchema, type MyProfile, type UpdateProfileInput } from '@sepotto/shared';
import { CurrentUser, type AuthUser } from '../auth/decorators.js';
import { ProfileService } from './profile.service.js';

/**
 * Profilim. Adreste kullanıcı kimliği YOK: her zaman oturumdaki kullanıcının profili okunur/yazılır,
 * başkasının profili bu uçlardan istenemez. Oturum zorunlu (global SessionGuard), her rol kendi profilini kullanır.
 */
@Controller('my/profile')
export class ProfileController {
  constructor(private readonly profile: ProfileService) {}

  @Get()
  get(@CurrentUser() user: AuthUser): Promise<MyProfile> {
    return this.profile.get(user.id);
  }

  /** Yalnız telefon ve görünürlük izni. Rol, durum, ad gibi alanlar gelirse 400 (sıkı şema). */
  @Patch()
  update(@CurrentUser() user: AuthUser, @Body({ schema: updateProfileSchema }) body: UpdateProfileInput): Promise<MyProfile> {
    return this.profile.update(user.id, body);
  }
}
