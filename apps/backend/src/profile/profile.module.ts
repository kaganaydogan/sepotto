import { Module } from '@nestjs/common';
import { ProfileController } from './profile.controller.js';
import { ProfileService } from './profile.service.js';

// Profilim (oturumdaki kullanıcının kendi profili)
@Module({
  controllers: [ProfileController],
  providers: [ProfileService],
})
export class ProfileModule {}
