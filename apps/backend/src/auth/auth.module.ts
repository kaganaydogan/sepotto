import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';

// Kayıt Ol, Giriş Yap ve Şifremi Unuttum bu modülde geliştirilecek.
@Module({
  controllers: [AuthController],
})
export class AuthModule {}
