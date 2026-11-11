import { Injectable, Logger } from '@nestjs/common';
import {
  RESET_LINK_TTL_MINUTES,
  type ResetPasswordInput,
  type ResetTokenInfo,
  type UserStatus,
} from '@sepotto/shared';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiException } from '../common/api-exception.js';
import { Mailer } from '../mail/mailer.js';
import { hashPassword } from './password.js';
import { LoginAttempts } from './login-attempts.js';
import { hashToken, newToken } from './session.js';

/** Aynı hesaba en fazla bu sıklıkta bağlantı gönderilir (karar tablosu #27): posta kutusunu doldurma girişimine karşı. */
export const RESET_RESEND_COOLDOWN_MS = 60_000;

/**
 * Şifresini yenileyebilecek hesaplar (karar tablosu #28). Onay bekleyen kullanıcı şifresini unuttuysa
 * onaydan önce yenileyebilir. Reddedilmiş ve askıdaki hesaba bağlantı gönderilmez.
 */
const ELIGIBLE: UserStatus[] = ['ACTIVE', 'PENDING'];

/**
 * Şifremi Unuttum ve Yeni Şifre.
 *
 * Bağlantı: rastgele token, veritabanında yalnız SHA-256 özeti (oturum token'ı gibi), 30 dakika geçerli,
 * tek kullanımlık. Yeni bağlantı istenince kullanılmamış eskiler silinir: yalnız son bağlantı geçerlidir.
 */
@Injectable()
export class PasswordResetService {
  private readonly logger = new Logger('PasswordReset');
  /** Arka planda süren işler: bağlantı hazırlama, bilgilendirme e-postası (testler bitmelerini bekleyebilsin diye tutulur). */
  private readonly jobs = new Set<Promise<void>>();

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
    this.inBackground(() => this.sendLink(email), 'Şifre yenileme bağlantısı hazırlanamadı');
  }

  /** Arka plandaki işlerin bitmesini bekler (testler için). */
  async whenIdle(): Promise<void> {
    await Promise.all(this.jobs);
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
      // Aynı bağlantıyla iki istek aynı anda gelirse yalnız biri bu koşulu geçer (tek kullanımlık)
      const consumed = await tx.passwordResetToken.updateMany({
        where: { id: link.id, usedAt: null, expiresAt: { gt: new Date() } },
        data: { usedAt: new Date() },
      });
      if (consumed.count === 0) throw linkUsed();

      // Bu arada hesap askıya alındıysa şifre değişmez (ApiException transaction'ı geri alır)
      const updated = await tx.user.updateMany({
        where: { id: link.userId, status: { in: ELIGIBLE } },
        data: { passwordHash },
      });
      if (updated.count === 0) throw linkInvalid();

      await tx.session.deleteMany({ where: { userId: link.userId } });
      await tx.passwordResetToken.deleteMany({ where: { userId: link.userId, usedAt: null } });
    });

    // Hatalı denemelerle kilitlenmiş hesap, şifre yenilenince hemen açılır (giriş kilidi mesajı bunu önerir)
    this.attempts.reset(link.user.email);

    // Hesabın gerçek sahibine haber: şifreyi başkası değiştirdiyse hemen fark etsin (karar tablosu #29).
    // Gönderim başarısız olsa da şifre değişikliği geri alınmaz; hata yalnız log'a yazılır.
    const { email, firstName } = link.user;
    this.inBackground(() => this.sendChangedNotice(email, firstName), 'Şifre değişikliği bildirimi gönderilemedi');
  }

  private async sendLink(email: string): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true, firstName: true, status: true },
    });
    if (!user || !ELIGIBLE.includes(user.status)) return;

    const token = newToken();
    const created = await this.prisma.$transaction(async (tx) => {
      // Satır kilidi: aynı hesaba aynı anda gelen istekler sıraya girer. Kilit olmasa ikisi birden
      // "son 60 saniyede bağlantı yok" görüp iki geçerli bağlantı üretebilirdi.
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${user.id}::uuid FOR UPDATE`;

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
      return true;
    });
    if (!created) return;

    await this.mailer.send({
      to: user.email,
      subject: 'Şifre yenileme bağlantınız',
      text: [
        `Merhaba ${user.firstName},`,
        '',
        'Hesabınız için şifre yenileme isteği aldık. Yeni şifrenizi belirlemek için bağlantıyı açın:',
        resetUrl(token),
        '',
        `Bağlantı ${RESET_LINK_TTL_MINUTES} dakika geçerlidir ve yalnız bir kez kullanılabilir.`,
        'Bu isteği siz yapmadıysanız bu e-postayı dikkate almayın; şifreniz değişmez.',
      ].join('\n'),
    });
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

  /**
   * İşi arka planda çalıştırır: isteğin yanıtını bekletmez. Hata kullanıcıya yansımaz, log'a yazılır
   * (e-posta adresi ve token log'a yazılmaz).
   */
  private inBackground(work: () => Promise<void>, failureMessage: string): void {
    const job: Promise<void> = work()
      .catch((e: unknown) => this.logger.error(`${failureMessage}: ${errorText(e)}`))
      .finally(() => this.jobs.delete(job));
    this.jobs.add(job);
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

/**
 * Log'a yazılacak hata özeti: yalnız hatanın türü ve kodu (ör. "PrismaClientKnownRequestError (P1001)").
 * Hata MESAJI yazılmaz: Prisma'nın hata mesajları sorgudaki değerleri (e-posta adresi gibi) içerebilir.
 */
export function errorText(e: unknown): string {
  if (!(e instanceof Error)) return 'bilinmeyen hata';
  const code = (e as { code?: unknown }).code;
  return typeof code === 'string' ? `${e.name} (${code})` : e.name;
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
