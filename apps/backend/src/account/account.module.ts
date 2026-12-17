import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { AccountController } from './account.controller.js';
import { AccountService } from './account.service.js';

// Karar #91 · Hesabım: giriş ve güvenlik, hareketler, bildirim tercihleri, dondurma ve silme talebi, verilerim, özet
@Module({
  imports: [AuthModule],
  controllers: [AccountController],
  providers: [AccountService],
})
export class AccountModule {}
