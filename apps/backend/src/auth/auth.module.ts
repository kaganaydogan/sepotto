import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { EmailVerificationService } from './email-verification.service.js';
import { LoginAttempts } from './login-attempts.js';
import { PasswordResetService } from './password-reset.service.js';
import { TwoFactorController } from './two-factor/two-factor.controller.js';
import { TwoFactorService } from './two-factor/two-factor.service.js';

// Kayıt Ol, Giriş Yap, Şifremi Unuttum e-posta doğrulama (karar #62) ve iki adımlı giriş (karar #110) bu modülde.
@Module({
  controllers: [AuthController, TwoFactorController],
  providers: [AuthService, EmailVerificationService, LoginAttempts, PasswordResetService, TwoFactorService],
  exports: [LoginAttempts, PasswordResetService, TwoFactorService],
})
export class AuthModule {}
