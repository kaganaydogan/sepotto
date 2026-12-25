import { Injectable, Logger } from '@nestjs/common';
import { VERIFY_LINK_TTL_HOURS, type SessionUser, type VerifyEmailInput, type VerifyTokenInfo } from '@sepotto/shared';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiException } from '../common/api-exception.js';
import { BackgroundJobs } from '../common/background-jobs.js';
import { Mailer } from '../mail/mailer.js';
import { LoginAttempts, attemptKey, loginLocked } from './login-attempts.js';
import { verifyPassword } from './password.js';
import { hashToken, newToken } from './session.js';

/** Etkinleşen hesap; yetkileri oturum açılınca belli olur (karar #110) */
type VerifiedUser = Pick<SessionUser, 'id' | 'email' | 'firstName' | 'lastName' | 'role'>;

/** Aynı hesaba en fazla bu sıklıkta doğrulama e-postası gider (karar #62). */
export const VERIFY_RESEND_COOLDOWN_MS = 60_000;

/**
 * E-posta doğrulama (karar #62). Kayıt olan hesap PENDING'dir; e-postadaki bağlantı VE kayıttaki şifreyle etkinleşir.
 *
 * Bağlantı neden tek başına yetmez? Biri başkasının e-postasıyla, kendi bildiği bir şifreyle kayıt olabilir. E-postanın
 * gerçek sahibi gelen bağlantıya tıklasa bile hesap o kişinin şifresiyle açılmamalı. Şifreyi bilmeyen gerçek sahip
 * "Şifremi Unuttum" ile yeni şifre belirler; bu da e-postanın ona ait olduğunu kanıtlar (PasswordResetService).
 *
 * Token: rastgele, veritabanında yalnız SHA-256 özeti, 24 saat, tek kullanımlık; yenisi istenince eskisi silinir.
 */
@Injectable()
export class EmailVerificationService {
  private readonly jobs = new BackgroundJobs(new Logger('EmailVerification'));

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: Mailer,
    private readonly attempts: LoginAttempts,
  ) {}

  /** Doğrulama bağlantısı gönderir. Hesap yoksa ya da zaten etkinse hiçbir şey olmaz ve bu dışarıdan anlaşılmaz. */
  requestLink(email: string): void {
    this.jobs.run(() => this.sendLink(email), 'Doğrulama bağlantısı hazırlanamadı');
  }

  whenIdle(): Promise<void> {
    return this.jobs.whenIdle();
  }

  /** Doğrulama ekranı açılınca: bağlantı geçerli mi? Geçerliyse hangi hesap olduğu döner. */
  async checkLink(token: string): Promise<VerifyTokenInfo> {
    const link = await this.findUsableLink(token);
    return { email: link.user.email };
  }

  /**
   * Bağlantı + şifre doğruysa hesabı etkinleştirir ve kullanıcıyı döner (oturumu controller açar).
   * `verifiedPasswordHash`: doğrulanan şifrenin özeti; oturum açılırken hâlâ aynı mı diye bakılır (`AuthService.openSession`).
   * YANITA YAZILMAZ: yalnız sunucu içinde kalır.
   * Yanlış şifreler bağlantı başına sayılır: bağlantıyı ele geçiren, şifreyi sınırsız deneyemez (#17); giriş ekranında yanlış
   * deneyen yabancı da doğrulamayı kilitleyemez (#107).
   */
  async confirm(input: VerifyEmailInput): Promise<{ user: VerifiedUser; verifiedPasswordHash: string }> {
    const link = await this.findUsableLink(input.token);
    const { user } = link;

    const attempt = attemptKey(user.email, `link:${link.id}`);
    const lockedMs = this.attempts.lockedFor(attempt);
    if (lockedMs > 0) throw loginLocked(lockedMs);
    if (!(await verifyPassword(user.passwordHash, input.password))) {
      this.attempts.recordFailure(attempt);
      const message = 'Şifre hatalı. Kayıt olurken belirlediğiniz şifreyi girin.';
      throw new ApiException(400, 'WRONG_PASSWORD', message, { password: [message] });
    }
    this.attempts.reset(attempt);

    await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      // Önce hesap satırı, sonra bağlantı (hesap işlemlerinin ortak kilit sırası, karar #96): iki işlem birbirini kilitlemez
      await tx.$queryRaw`SELECT 1 FROM "User" WHERE id = ${user.id}::uuid FOR UPDATE`;
      // Aynı bağlantıyla iki istek aynı anda gelirse yalnız biri bu koşulu geçer (tek kullanımlık)
      const consumed = await tx.emailVerificationToken.updateMany({
        where: { id: link.id, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (consumed.count === 0) throw linkUsed();
      // Şifre bu arada değiştiyse (Şifremi Unuttum) eski şifreyle etkinleşmez; hesap reddedildiyse hiç etkinleşmez
      const updated = await tx.user.updateMany({
        where: { id: user.id, status: 'PENDING', passwordHash: user.passwordHash },
        data: { status: 'ACTIVE', emailVerifiedAt: now },
      });
      if (updated.count === 0) throw linkInvalid();
      await tx.emailVerificationToken.deleteMany({ where: { userId: user.id, usedAt: null } });
    });

    const { id, email, firstName, lastName, role } = user;
    return { user: { id, email, firstName, lastName, role }, verifiedPasswordHash: user.passwordHash };
  }

  private async sendLink(email: string): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true, firstName: true, status: true },
    });
    if (user?.status !== 'PENDING') return;

    const token = newToken();
    const created = await this.prisma.$transaction(async (tx) => {
      // Satır kilidi: aynı hesaba aynı anda gelen istekler sıraya girer (iki geçerli bağlantı oluşmaz)
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${user.id}::uuid FOR UPDATE`;
      const now = new Date();
      const recent = await tx.emailVerificationToken.findFirst({
        where: { userId: user.id, usedAt: null, createdAt: { gt: new Date(now.getTime() - VERIFY_RESEND_COOLDOWN_MS) } },
        select: { id: true },
      });
      if (recent) return false; // az önce gönderildi
      await tx.emailVerificationToken.deleteMany({ where: { userId: user.id } });
      await tx.emailVerificationToken.create({
        data: {
          userId: user.id,
          tokenHash: hashToken(token),
          expiresAt: new Date(now.getTime() + VERIFY_LINK_TTL_HOURS * 3_600_000),
        },
      });
      return true;
    });
    if (!created) return;

    await this.mailer.send({
      to: user.email,
      subject: 'E-posta adresinizi doğrulayın',
      text: [
        `Merhaba ${user.firstName},`,
        '',
        'Üyeliğinizi tamamlamak için bağlantıyı açın ve kayıt olurken belirlediğiniz şifreyi girin:',
        verifyUrl(token),
        '',
        `Bağlantı ${VERIFY_LINK_TTL_HOURS} saat geçerlidir ve yalnız bir kez kullanılabilir.`,
        'Bu kaydı siz yapmadıysanız bu e-postayı dikkate almayın; hesap etkinleşmez.',
      ].join('\n'),
    });
  }

  private async findUsableLink(token: string) {
    const link = await this.prisma.emailVerificationToken.findUnique({
      where: { tokenHash: hashToken(token) },
      select: {
        id: true,
        expiresAt: true,
        usedAt: true,
        user: {
          select: { id: true, email: true, firstName: true, lastName: true, role: true, status: true, passwordHash: true },
        },
      },
    });
    if (!link) throw linkInvalid();
    if (link.usedAt || link.user.status === 'ACTIVE') throw linkUsed();
    if (link.user.status !== 'PENDING') throw linkInvalid();
    if (link.expiresAt <= new Date()) throw linkExpired();
    return link;
  }
}

/** Token `#` işaretinden sonra durur: tarayıcı bu kısmı sunucuya göndermez, kayıtlara ve "Referer"e düşmez. */
function verifyUrl(token: string): string {
  const web = (process.env.WEB_URL ?? 'http://localhost:5173').replace(/\/+$/, '');
  return `${web}/eposta-dogrula#${token}`;
}

function linkInvalid() {
  return new ApiException(
    400,
    'VERIFY_LINK_INVALID',
    'Bu bağlantı geçerli değil. Birden fazla bağlantı istediyseniz yalnız en son gelen geçerlidir.',
  );
}

function linkUsed() {
  return new ApiException(400, 'VERIFY_LINK_USED', 'Bu hesap zaten doğrulanmış. Giriş yapabilirsiniz.');
}

function linkExpired() {
  return new ApiException(
    400,
    'VERIFY_LINK_EXPIRED',
    `Bu bağlantının süresi doldu (bağlantılar ${VERIFY_LINK_TTL_HOURS} saat geçerlidir). Giriş ekranından yeni bağlantı isteyin.`,
  );
}
