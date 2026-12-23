import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { EmailVerificationService } from './email-verification.service.js';
import { LoginAttempts } from './login-attempts.js';
import { PasswordResetService } from './password-reset.service.js';

// Kayıt Ol, Giriş Yap, Şifremi Unuttum ve e-posta doğrulama (karar #62) bu modülde.
@Module({
  controllers: [AuthController],
  providers: [AuthService, EmailVerificationService, LoginAttempts, PasswordResetService],
  exports: [LoginAttempts, PasswordResetService],
})
export class AuthModule {}
