import { Injectable, Logger } from '@nestjs/common';
import {
  PASSWORD_LINK_STATUSES,
  RESET_LINK_TTL_MINUTES,
  type ResetPasswordInput,
  type ResetTokenInfo,
  type UserStatus,
} from '@sepotto/shared';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiException } from '../common/api-exception.js';
import { BackgroundJobs } from '../common/background-jobs.js';
import { Mailer } from '../mail/mailer.js';
import { hashPassword } from './password.js';
import { LoginAttempts } from './login-attempts.js';
import { hashToken, newToken } from './session.js';
import { liftLock } from './two-factor/two-factor.service.js';
import { forgetDevices, recordEvent } from '../account/device.js';

/** Aynı hesaba en fazla bu sıklıkta bağlantı gönderilir (karar tablosu #27): posta kutusunu doldurma girişimine karşı. */
export const RESET_RESEND_COOLDOWN_MS = 60_000;

/**
 * Şifresini yenileyebilecek hesaplar (karar tablosu #28). E-postasını doğrulamamış hesap da yenileyebilir; bağlantı e-postaya
 * gittiği için bu, e-postanın ona ait olduğunu da kanıtlar ve hesap etkinleşir (karar #62). Dondurulmuş hesap da
 * yenileyebilir ama donuk kalır: üye yeni şifresiyle girip açar ya da silmekten vazgeçer. Reddedilmiş ve askıdaki hesaba gönderilmez.
 */
const ELIGIBLE: UserStatus[] = [...PASSWORD_LINK_STATUSES];

/**
 * Şifremi Unuttum ve Yeni Şifre.
 *
 * Bağlantı: rastgele token, veritabanında yalnız SHA-256 özeti (oturum token'ı gibi), 30 dakika geçerli,
 * tek kullanımlık. Yeni bağlantı istenince kullanılmamış eskiler silinir: yalnız son bağlantı geçerlidir.
 */
@Injectable()
export class PasswordResetService {
  private readonly jobs = new BackgroundJobs(new Logger('PasswordReset'));

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: Mailer,
    private readonly attempts: LoginAttempts,
  ) {}

  /**
   * Şifremi Unuttum isteği. Hesap var mı, yok mu — hiçbir şey dönmez ve hemen döner:
   * veritabanı sorgusu, token kaydı ve e-posta arka planda yapılır. Böylece ne yanıtın içeriği
   * ne de yanıtın süresi e-postanın sistemde kayıtlı olup olmadığını ele verir.
   */
  requestLink(email: string): void {
    this.jobs.run(() => this.sendLink(email), 'Şifre yenileme bağlantısı hazırlanamadı');
  }

  /** Arka plandaki işlerin bitmesini bekler (testler için). */
  whenIdle(): Promise<void> {
    return this.jobs.whenIdle();
  }

  /** Yeni Şifre ekranı açılınca: bağlantı geçerli mi? Geçerliyse hangi hesaba ait olduğu döner. */
  async checkLink(token: string): Promise<ResetTokenInfo> {
    const link = await this.findUsableLink(token);
    return { email: link.user.email };
  }

  /**
   * Yeni şifreyi kaydeder. Tek transaction içinde: bağlantı tüketilir, şifre değişir, kullanıcının
   * bütün oturumları kapanır (şifreyi bilen başka biri açık oturumda kalamaz), kalan bağlantıları silinir.
   */
  async resetPassword(input: ResetPasswordInput): Promise<void> {
    const link = await this.findUsableLink(input.token);
    // Pahalı özet transaction'dan ÖNCE hesaplanır: transaction kısa sürsün
    const passwordHash = await hashPassword(input.password);

    await this.prisma.$transaction(async (tx) => {
      // Önce hesap satırı, sonra bağlantı (hesap işlemlerinin ortak kilit sırası, karar #96): iki işlem birbirini kilitlemez
      await tx.$queryRaw`SELECT 1 FROM "User" WHERE id = ${link.userId}::uuid FOR UPDATE`;
      // Aynı bağlantıyla iki istek aynı anda gelirse yalnız biri bu koşulu geçer (tek kullanımlık)
      const consumed = await tx.passwordResetToken.updateMany({
        where: { id: link.id, usedAt: null, expiresAt: { gt: new Date() } },
        data: { usedAt: new Date() },
      });
      if (consumed.count === 0) throw linkUsed();

      // Bu arada hesap askıya alındıysa şifre değişmez (ApiException transaction'ı geri alır)
      const updated = await tx.user.updateMany({
        where: { id: link.userId, status: { in: ELIGIBLE } },
        data: { passwordHash, passwordChangedAt: new Date() },
      });
      if (updated.count === 0) throw linkInvalid();

      // Bağlantı e-postaya gitti: e-posta bu kişinin. Doğrulanmamış hesap etkinleşir; başkasının bu e-postayla, kendi
      // şifresiyle açtığı kayıt da böylece gerçek sahibine geçer (karar #62).
      const verifiedAt = new Date();
      await tx.user.updateMany({ where: { id: link.userId, status: 'PENDING' }, data: { status: 'ACTIVE' } });
      await tx.user.updateMany({ where: { id: link.userId, emailVerifiedAt: null }, data: { emailVerifiedAt: verifiedAt } });
      await tx.emailVerificationToken.deleteMany({ where: { userId: link.userId, usedAt: null } });

      await tx.session.deleteMany({ where: { userId: link.userId } });
      await tx.passwordResetToken.deleteMany({ where: { userId: link.userId, usedAt: null } });
      // Eski şifreyi bilen birinin başlattığı e-posta değişikliği de düşer (bağlantı oturumsuz açılır)
      await tx.emailChangeToken.deleteMany({ where: { userId: link.userId, usedAt: null } });
      await forgetDevices(tx, link.userId);
      await liftLock(tx, link.userId, verifiedAt);
      await recordEvent(tx, link.userId, 'PASSWORD_RESET', null);
    });

    // Hatalı denemelerle kilitlenmiş hesap, şifre yenilenince hemen açılır (giriş kilidi mesajı bunu önerir)
    this.attempts.resetAll(link.user.email);

    // Hesabın gerçek sahibine haber: şifreyi başkası değiştirdiyse hemen fark etsin (karar tablosu #29).
    // Gönderim başarısız olsa da şifre değişikliği geri alınmaz; hata yalnız log'a yazılır.
    const { email, firstName } = link.user;
    this.jobs.run(() => this.sendChangedNotice(email, firstName), 'Şifre değişikliği bildirimi gönderilemedi');
  }

  private async sendLink(email: string): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true, firstName: true, status: true },
    });
    if (!user || !ELIGIBLE.includes(user.status)) return;
    const token = await this.issue(user);
    if (token) await this.mailer.send(linkMail(user, token, 'Hesabınız için şifre yenileme isteği aldık.'));
  }

  /**
   * Karar #105 · Yönetimin gönderdiği bağlantı: aynı token kuralları (yalnız hesabın e-postasına gider, yönetim bağlantıyı görmez).
   * `inTx` hesap satırı kilitliyken çalışır: yetki yeniden denetlenir ve işlem kaydı yazılır; hata atarsa bağlantı oluşmaz.
   * Az önce bağlantı gittiyse ya da hesap uygun değilse `false`.
   */
  async sendByStaff(
    user: { id: string; email: string; firstName: string },
    inTx: (tx: Prisma.TransactionClient) => Promise<void>,
  ): Promise<boolean> {
    const token = await this.issue(user, inTx);
    if (!token) return false;
    const mail = linkMail(user, token, 'Sepotto destek ekibi size şifre yenileme bağlantısı gönderdi.');
    this.jobs.run(() => this.mailer.send(mail), 'Şifre yenileme bağlantısı gönderilemedi');
    return true;
  }

  /** Bağlantıyı oluşturur; token yalnız e-postaya yazılmak üzere döner */
  private async issue(
    user: { id: string; email: string },
    inTx?: (tx: Prisma.TransactionClient) => Promise<void>,
  ): Promise<string | null> {
    const token = newToken();
    const created = await this.prisma.$transaction(async (tx) => {
      // Satır kilidi: aynı hesaba aynı anda gelen istekler sıraya girer. Kilit olmasa ikisi birden
      // "son 60 saniyede bağlantı yok" görüp iki geçerli bağlantı üretebilirdi.
      const [current] = await tx.$queryRaw<{ email: string; status: UserStatus }[]>`
        SELECT email, status::text AS status FROM "User" WHERE id = ${user.id}::uuid FOR UPDATE`;
      // Arada e-posta değiştiyse bağlantı eski adrese gitmez (karar #96)
      if (current?.email !== user.email || !ELIGIBLE.includes(current.status)) return false;

      const now = new Date();
      const recent = await tx.passwordResetToken.findFirst({
        where: { userId: user.id, usedAt: null, createdAt: { gt: new Date(now.getTime() - RESET_RESEND_COOLDOWN_MS) } },
        select: { id: true },
      });
      if (recent) return false; // az önce bağlantı gönderildi; yenisi gönderilmez

      // Kullanılmamış eski bağlantılar geçersiz olur; süresi geçmiş kayıtlar da temizlenir (tablo şişmesin)
      await tx.passwordResetToken.deleteMany({
        where: { userId: user.id, OR: [{ usedAt: null }, { expiresAt: { lt: now } }] },
      });
      await tx.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash: hashToken(token),
          expiresAt: new Date(now.getTime() + RESET_LINK_TTL_MINUTES * 60_000),
        },
      });
      await inTx?.(tx);
      return true;
    });
    return created ? token : null;
  }
  /** "Şifreniz değiştirildi" e-postası. Bağlantı veya token İÇERMEZ. */
  private sendChangedNotice(to: string, firstName: string): Promise<void> {
    return this.mailer.send({
      to,
      subject: 'Şifreniz değiştirildi',
      text: [
        `Merhaba ${firstName},`,
        '',
        'Hesabınızın şifresi az önce şifre yenileme bağlantısıyla değiştirildi ve açık oturumlarınız kapatıldı.',
        '',
        'Bu işlemi siz yaptıysanız başka bir şey yapmanıza gerek yok.',
        'Siz yapmadıysanız hemen "Şifremi Unuttum" ile yeni bir şifre belirleyin ve sistem yöneticisine haber verin.',
      ].join('\n'),
    });
  }

  /** Bağlantıyı bulur; geçersiz, kullanılmış veya süresi dolmuşsa nedenini söyleyen hata fırlatır. */
  private async findUsableLink(token: string) {
    const link = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash: hashToken(token) },
      select: {
        id: true,
        userId: true,
        expiresAt: true,
        usedAt: true,
        user: { select: { email: true, firstName: true, status: true } },
      },
    });
    if (!link || !ELIGIBLE.includes(link.user.status)) throw linkInvalid();
    if (link.usedAt) throw linkUsed();
    if (link.expiresAt <= new Date()) throw linkExpired();
    return link;
  }
}

/**
 * Token adres çubuğunda `#` işaretinden sonra durur: bu kısım tarayıcıdan sunucuya hiç gönderilmez,
 * bu yüzden sunucu/proxy kayıtlarına ve başka sitelere giden "Referer" bilgisine düşmez.
 */
function resetUrl(token: string): string {
  const web = (process.env.WEB_URL ?? 'http://localhost:5173').replace(/\/+$/, '');
  return `${web}/yeni-sifre#${token}`;
}

/** Şifre yenileme e-postası; `lead` neden geldiğini söyler */
function linkMail(user: { email: string; firstName: string }, token: string, lead: string) {
  return {
    to: user.email,
    subject: 'Şifre yenileme bağlantınız',
    text: [
      `Merhaba ${user.firstName},`,
      '',
      `${lead} Yeni şifrenizi belirlemek için bağlantıyı açın:`,
      resetUrl(token),
      '',
      `Bağlantı ${RESET_LINK_TTL_MINUTES} dakika geçerlidir ve yalnız bir kez kullanılabilir.`,
      'Bu isteği siz yapmadıysanız bu e-postayı dikkate almayın; şifreniz değişmez.',
    ].join('\n'),
  };
}

function linkInvalid() {
  return new ApiException(
    400,
    'RESET_LINK_INVALID',
    'Bu bağlantı geçerli değil. Birden fazla bağlantı istediyseniz yalnız en son gelen geçerlidir.',
  );
}

function linkUsed() {
  return new ApiException(400, 'RESET_LINK_USED', 'Bu bağlantı daha önce kullanıldı. Şifrenizi yeniden değiştirmek için yeni bağlantı isteyin.');
}

function linkExpired() {
  return new ApiException(
    400,
    'RESET_LINK_EXPIRED',
    `Bu bağlantının süresi doldu (bağlantılar ${RESET_LINK_TTL_MINUTES} dakika geçerlidir). Yeni bağlantı isteyin.`,
  );
}
