import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { LoginAttempts } from './login-attempts.js';
import { PasswordResetService } from './password-reset.service.js';

// Kayıt Ol, Giriş Yap ve Şifremi Unuttum bu modülde.
@Module({
  controllers: [AuthController],
  providers: [AuthService, LoginAttempts, PasswordResetService],
})
export class AuthModule {}
