import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';

// Kayıt Ol, Giriş Yap ve Şifremi Unuttum bu modülde.
@Module({
  controllers: [AuthController],
  providers: [AuthService],
})
export class AuthModule {}
