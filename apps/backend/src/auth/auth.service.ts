import { Injectable, Logger } from '@nestjs/common';
import type { LoginInput, RegisterInput, RegisterResponse, SessionUser, UserStatus } from '@sepotto/shared';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiException } from '../common/api-exception.js';
import { dummyPasswordHash, hashPassword, verifyPassword } from './password.js';
import { LoginAttempts } from './login-attempts.js';
import { hashToken, newToken, sessionExpiry } from './session.js';

/** Şifre doğru ama hesap aktif değil: kullanıcıya ne olduğunu söyle (PDF: "bekleyen hesap uyarısı"). */
const INACTIVE_ACCOUNT: Record<Exclude<UserStatus, 'ACTIVE'>, [code: string, message: string]> = {
  PENDING: ['ACCOUNT_PENDING', 'Hesabınız yönetici onayı bekliyor. Onaylandığında giriş yapabilirsiniz.'],
  REJECTED: ['ACCOUNT_REJECTED', 'Kayıt başvurunuz onaylanmadı. Ayrıntı için yöneticiye başvurun.'],
  SUSPENDED: ['ACCOUNT_SUSPENDED', 'Hesabınız askıya alındı. Ayrıntı için yöneticiye başvurun.'],
};

@Injectable()
export class AuthService {
  /** Kayıt olunabilecek e-posta alan adları (.env → ALLOWED_EMAIL_DOMAINS). */
  private readonly allowedDomains = parseDomains(process.env.ALLOWED_EMAIL_DOMAINS);

  constructor(
    private readonly prisma: PrismaService,
    private readonly attempts: LoginAttempts,
  ) {
    if (this.allowedDomains.length === 0) {
      new Logger('Auth').warn('ALLOWED_EMAIL_DOMAINS tanımlı değil: her alan adından kayıt başvurusu kabul ediliyor.');
    }
    // Sahte özet açılışta hazırlansın: ilk "kayıtlı olmayan e-posta" denemesi de diğerleri kadar sürsün
    void dummyPasswordHash();
  }

  /**
   * Kayıt Ol. Hesap her zaman ÜYE rolü ve ONAY BEKLİYOR durumuyla oluşur;
   * oturum açılmaz, giriş ancak yönetici onayından sonra mümkündür.
   */
  async register(input: RegisterInput): Promise<RegisterResponse> {
    this.assertCorporateEmail(input.email);

    // Önce ucuz kontrol: kayıtlı e-posta için pahalı parola özetini hiç hesaplama.
    // Reddedilmiş başvuru da burada yakalanır (karar tablosu #9: aynı e-postayla yeniden başvurulamaz).
    const existing = await this.prisma.user.findUnique({ where: { email: input.email }, select: { id: true } });
    if (existing) throw emailTaken();

    const passwordHash = await hashPassword(input.password);
    try {
      await this.prisma.user.create({
        data: {
          email: input.email,
          passwordHash,
          firstName: input.firstName,
          lastName: input.lastName,
          // İstekten gelen değer KULLANILMAZ; veritabanı varsayılanına da güvenilmez, açıkça yazılır.
          role: 'MEMBER',
          status: 'PENDING',
        },
        select: { id: true },
      });
    } catch (e) {
      // Aynı e-postayla iki istek aynı anda ön kontrolü geçerse veritabanının benzersizlik kuralı yakalar.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw emailTaken();
      throw e;
    }
    return { status: 'PENDING' };
  }

  /**
   * Giriş Yap. Sırasıyla: kilit → parola → hesap durumu → yeni oturum.
   * Yanlış e-posta ile yanlış parola aynı yanıtı alır; hangisinin yanlış olduğu söylenmez.
   * Hesap durumu ancak parola doğruysa açıklanır (parolayı bilmeyen hesabın durumunu öğrenemez).
   */
  async login(
    input: LoginInput,
    meta: { userAgent?: string; previousToken?: string } = {},
  ): Promise<{ token: string; expiresAt: Date; user: SessionUser }> {
    const lockedMs = this.attempts.lockedFor(input.email);
    if (lockedMs > 0) {
      const minutes = Math.ceil(lockedMs / 60_000);
      throw new ApiException(
        429,
        'LOGIN_LOCKED',
        `Çok fazla hatalı deneme yapıldı. ${minutes} dakika sonra tekrar deneyin veya şifrenizi sıfırlayın.`,
      );
    }

    const user = await this.prisma.user.findUnique({ where: { email: input.email } });
    // Hesap yoksa da bir özet kontrol edilir: yanıt süresi hesabın varlığını ele vermesin.
    const passwordOk = await verifyPassword(user?.passwordHash ?? (await dummyPasswordHash()), input.password);
    if (!user || !passwordOk) {
      this.attempts.recordFailure(input.email);
      throw new ApiException(401, 'INVALID_CREDENTIALS', 'E-posta veya şifre hatalı');
    }
    this.attempts.reset(input.email);

    if (user.status !== 'ACTIVE') {
      const [code, message] = INACTIVE_ACCOUNT[user.status];
      throw new ApiException(403, code, message);
    }

    // Her girişte YENİ token: önceden ele geçirilmiş bir token girişle geçerli hâle gelemez.
    const token = newToken();
    const expiresAt = sessionExpiry();
    await this.prisma.$transaction([
      // Bu tarayıcının önceki oturumu (başka hesapla açılmış olsa bile) kapanır: tarayıcı başına tek oturum
      ...(meta.previousToken
        ? [this.prisma.session.deleteMany({ where: { tokenHash: hashToken(meta.previousToken) } })]
        : []),
      // Süresi dolmuş eski oturumları temizle (tablo şişmesin)
      this.prisma.session.deleteMany({ where: { userId: user.id, expiresAt: { lt: new Date() } } }),
      this.prisma.session.create({
        data: { userId: user.id, tokenHash: hashToken(token), expiresAt, userAgent: meta.userAgent?.slice(0, 255) },
      }),
    ]);

    const { id, email, firstName, lastName, role } = user;
    return { token, expiresAt, user: { id, email, firstName, lastName, role } };
  }

  /** Çıkış Yap: oturum kaydı silinir; aynı token bir daha kullanılamaz. Oturum yoksa sessizce geçer. */
  async logout(token: string | undefined) {
    if (token) await this.prisma.session.deleteMany({ where: { tokenHash: hashToken(token) } });
  }

  private assertCorporateEmail(email: string) {
    if (this.allowedDomains.length === 0) return;
    const domain = email.slice(email.lastIndexOf('@') + 1);
    if (!this.allowedDomains.includes(domain)) {
      const list = this.allowedDomains.map((d) => `@${d}`).join(', ');
      const message = `Yalnız e-posta adresiyle kayıt olabilirsiniz (${list})`;
      throw new ApiException(400, 'VALIDATION_ERROR', 'Formda hatalı alanlar var', { email: [message] });
    }
  }
}

/**
 * Hesabın durumu (onay bekliyor, reddedildi, askıda) yanıtta belli edilmez; hepsi için aynı mesaj.
 */
function emailTaken() {
  const message = 'Bu e-posta adresiyle daha önce kayıt olunmuş. Giriş yapmayı deneyin veya yöneticiye başvurun.';
  return new ApiException(409, 'EMAIL_TAKEN', message, { email: [message] });
}

/** "ornek.com.tr, Sepotto.test" → ["ornek.com.tr", "sepotto.test"] */
function parseDomains(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((d) => d.trim().toLowerCase().replace(/^@/, ''))
    .filter(Boolean);
}
