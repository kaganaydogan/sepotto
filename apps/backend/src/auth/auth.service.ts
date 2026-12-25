import { Injectable, Logger } from '@nestjs/common';
import type { LoginInput, RegisterRequest, RegisterResponse, ReopenAccountInput, SessionUser, UserStatus } from '@sepotto/shared';
import { ACCOUNT_DELETION_DAYS, LEGAL_VERSION, isHalfSession, type Role, type TwoFactorStage } from '@sepotto/shared';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiException } from '../common/api-exception.js';
import { dummyPasswordHash, hashPassword, verifyPassword } from './password.js';
import { EmailVerificationService } from './email-verification.service.js';
import { LoginAttempts, attemptKey, loginLocked } from './login-attempts.js';
import { halfSessionExpiry, hashToken, newToken, sessionExpiry } from './session.js';
import { readStage, sessionAccess } from './two-factor/stage.js';
import { BackgroundJobs } from '../common/background-jobs.js';
import { Mailer } from '../mail/mailer.js';
import { deviceLabel, recordEvent, registerDevice } from '../account/device.js';
import { accountMail, longDate, webUrl } from '../account/account-mail.js';
import { Cooldown } from '../common/cooldown.js';

/** Şifre doğru ama hesap aktif değil: kullanıcıya ne olduğunu söyle (bekleyen hesap uyarısı). */
const INACTIVE_ACCOUNT: Record<Exclude<UserStatus, 'ACTIVE'>, [code: string, message: string]> = {
  PENDING: ['ACCOUNT_PENDING', 'E-posta adresiniz henüz doğrulanmadı. Size gönderdiğimiz bağlantıyı açın ya da yeni bağlantı isteyin.'],
  REJECTED: ['ACCOUNT_REJECTED', 'Kaydınız kabul edilmedi. Ayrıntı için yöneticiye başvurun.'],
  SUSPENDED: ['ACCOUNT_SUSPENDED', 'Hesabınız askıya alındı. Ayrıntı için yöneticiye başvurun.'],
  // Karar #91: dondurulmuş hesap şifreyle açılır; mesajı `frozenError` kurar (silme talebi varsa son günü yazar)
  FROZEN: ['ACCOUNT_FROZEN', 'Hesabınız dondurulmuş.'],
  // Silinen hesabın e-postası değiştiği için buraya gelinmez; gelinirse de hesap yokmuş gibi
  DELETED: ['INVALID_CREDENTIALS', 'E-posta veya şifre hatalı'],
};

/** Girişin geldiği yer. `device`: cihaz çerezindeki değer (tanınan tarayıcı mı) */
interface SignInMeta {
  userAgent?: string;
  previousToken?: string;
  device?: string | null;
}

/** Açılan oturum; `twoFactor` ikinci adımın durumu (yetkiler buna göre gösterilir) */
export interface OpenedSession {
  token: string;
  expiresAt: Date;
  twoFactor: TwoFactorStage;
}

/** "Zaten hesabınız var" e-postası aynı adrese bu sürede bir kez gider: başkasının posta kutusu doldurulamaz */
const REGISTERED_NOTICE_MS = 10 * 60_000;

@Injectable()
export class AuthService {
  private readonly registeredNotice = new Cooldown(REGISTERED_NOTICE_MS);

  /** İsteğe bağlı kısıtlama: yalnız bu alan adlarıyla kayıt (.env → ALLOWED_EMAIL_DOMAINS). Boşsa her e-posta (karar #62). */
  private readonly allowedDomains = parseDomains(process.env.ALLOWED_EMAIL_DOMAINS);
  private readonly jobs = new BackgroundJobs(new Logger('Auth'));

  constructor(
    private readonly prisma: PrismaService,
    private readonly attempts: LoginAttempts,
    private readonly verification: EmailVerificationService,
    private readonly mailer: Mailer,
  ) {
    // Sahte özet açılışta hazırlansın: ilk "kayıtlı olmayan e-posta" denemesi de diğerleri kadar sürsün
    void dummyPasswordHash();
  }

  /**
   * Kayıt Ol. Hesap her zaman ÜYE rolü ve DOĞRULAMA BEKLİYOR durumuyla oluşur; oturum açılmaz.
   * Doğrulama bağlantısı e-postayla gider; hesap bağlantı + şifreyle etkinleşir (karar #62).
   */
  async register(input: RegisterRequest): Promise<RegisterResponse> {
    // Onaylanan metin güncel mi (karar #77)? Eski sekmede açılmış form yeni sürüme kabul yazdıramaz; hesap açılmaz,
    // kullanıcı güncel metni görüp yeniden onaylar. İlk kontrol: ucuz, veritabanına ve parola özetine ulaşmadan.
    if (input.termsVersion !== LEGAL_VERSION) throw termsOutdated();
    this.assertAllowedDomain(input.email);

    // Doğrulanmamış hesabın da üzerine yazılmaz: başkası, sizin bekleyen kaydınızın şifresini değiştiremesin.
    // Reddedilmiş kayıt da burada yakalanır (karar tablosu #9).
    const existing = await this.prisma.user.findUnique({ where: { email: input.email }, select: { id: true } });
    // Özet her durumda hesaplanır: yanıtın süresi e-postanın kayıtlı olup olmadığını ele vermesin
    const passwordHash = await hashPassword(input.password);
    if (existing) return this.alreadyRegistered(input.email);

    // Satıcı adresi (`sellerHandle`, karar #81) veritabanında rastgele üretilir ve benzersizdir: çok düşük olasılıkla başka bir
    // hesabınkiyle çakışabilir. Benzersizlik hatası yalnız e-posta gerçekten kayıtlıysa "e-posta kayıtlı" sayılır; değilse yeni
    // adresle yeniden denenir (her denemede veritabanı yeni değer üretir).
    for (let attempt = 1; ; attempt++) {
      try {
        await this.createPendingUser(input, passwordHash);
        break;
      } catch (e) {
        if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
        // Aynı e-postayla iki istek aynı anda ön kontrolü geçerse veritabanının benzersizlik kuralı yakalar.
        if ((await this.prisma.user.count({ where: { email: input.email } })) > 0) return this.alreadyRegistered(input.email);
        if (attempt >= 3) throw e;
      }
    }
    this.verification.requestLink(input.email);
    return { status: 'PENDING' };
  }

  /**
   * E-posta kayıtlı (karar #107): yanıt yeni kayıttakiyle aynıdır, kimin üye olduğu öğrenilemez. Gerçeği yalnız adresin sahibi,
   * e-postayla öğrenir. Hesaba dokunulmaz.
   */
  private alreadyRegistered(email: string): RegisterResponse {
    if (this.registeredNotice.take(email)) {
      this.jobs.run(() => this.mailer.send(accountMail.alreadyRegistered(email)), 'Kayıtlı hesap e-postası gönderilemedi');
    }
    return { status: 'PENDING' };
  }

  private createPendingUser(input: RegisterRequest, passwordHash: string) {
    return this.prisma.user.create({
      data: {
        email: input.email,
        passwordHash,
        firstName: input.firstName,
        lastName: input.lastName,
        // İstekten gelen değer KULLANILMAZ; veritabanı varsayılanına da güvenilmez, açıkça yazılır.
        role: 'MEMBER',
        status: 'PENDING',
        // Kabul kaydı (karar #77): sürümü sunucu yazar. acceptTerms şemada zorunlu, buraya ancak işaretliyse gelinir.
        termsVersion: LEGAL_VERSION,
        termsAcceptedAt: new Date(),
      },
      select: { id: true },
    });
  }

  /**
   * Giriş Yap. Sırasıyla: kilit → parola → hesap durumu → yeni oturum.
   * Yanlış e-posta ile yanlış parola aynı yanıtı alır; hangisinin yanlış olduğu söylenmez.
   * Hesap durumu ancak parola doğruysa açıklanır (parolayı bilmeyen hesabın durumunu öğrenemez).
   */
  async login(
    input: LoginInput,
    meta: SignInMeta = {},
  ): Promise<{ token: string; expiresAt: Date; user: SessionUser }> {
    const attempt = await this.attemptOf(input.email, meta.device);
    const lockedMs = this.attempts.lockedFor(attempt);
    if (lockedMs > 0) throw loginLocked(lockedMs);

    const user = await this.prisma.user.findUnique({ where: { email: input.email } });
    // Hesap yoksa da bir özet kontrol edilir: yanıt süresi hesabın varlığını ele vermesin.
    const passwordOk = await verifyPassword(user?.passwordHash ?? (await dummyPasswordHash()), input.password);
    if (!user || !passwordOk) {
      this.attempts.recordFailure(attempt);
      throw new ApiException(401, 'INVALID_CREDENTIALS', 'E-posta veya şifre hatalı');
    }
    this.attempts.reset(attempt);

    if (user.status === 'FROZEN') throw await this.frozenError(user.id);
    if (user.status !== 'ACTIVE') {
      const [code, message] = INACTIVE_ACCOUNT[user.status];
      throw new ApiException(user.status === 'DELETED' ? 401 : 403, code, message);
    }

    const { id, email, firstName, lastName, role } = user;
    const session = await this.openSession(id, meta, user.passwordHash);
    // Parola doğrulandıktan sonra şifre yenilendi ya da hesap askıya alındı: eski şifreyle oturum açılmaz
    if (!session) throw new ApiException(401, 'INVALID_CREDENTIALS', 'E-posta veya şifre hatalı');
    return { ...session, user: { id, email, firstName, lastName, role, ...(await sessionAccess(this.prisma, { id, role }, session.twoFactor)) } };
  }

  /** Kişiye gösterilen ekip rolü ve yetkiler; ikinci adım eksikse boş */
  accessOf(user: { id: string; role: Role; twoFactor: TwoFactorStage }) {
    return sessionAccess(this.prisma, user, user.twoFactor);
  }

  /**
   * Yeni oturum: giriş ve e-posta doğrulama kullanır. `verifiedPasswordHash`: çağıranın doğruladığı parolanın özeti.
   * Hesap hâlâ ETKİN ve parola hâlâ AYNI mı, oturumla aynı transaction'da, hesap satırı kilitlenerek denetlenir
   * (kontrol ile oturum kaydı arasında yarış penceresi kalmaz). Şifre yenileme ve askı aynı satırı güncelleyip bütün oturumları siler: ya onlardan önce açılan oturum onlarca
   * silinir, ya da onlardan sonra gelen bu denetim tutmaz ve oturum hiç açılmaz (null). Eski şifreyle açık oturum kalmaz.
   */
  async openSession(
    userId: string,
    meta: { userAgent?: string; previousToken?: string },
    verifiedPasswordHash: string,
  ): Promise<OpenedSession | null> {
    // Her girişte YENİ token: önceden ele geçirilmiş bir token girişle geçerli hâle gelemez.
    const token = newToken();
    const opened = await this.prisma.$transaction(async (tx) => {
      const current = await tx.$queryRaw<{ role: Role }[]>`
        SELECT role::text AS role FROM "User"
        WHERE id = ${userId}::uuid AND status = 'ACTIVE' AND "passwordHash" = ${verifiedPasswordHash}
        FOR UPDATE`;
      if (!current[0]) return null;
      // Karar #110 · ikinci adım bekleniyorsa oturum kısa ömürlüdür; kod girilince uzar
      const twoFactor = await readStage(tx, { id: userId, role: current[0].role }, null);
      const expiresAt = isHalfSession(twoFactor) ? halfSessionExpiry() : sessionExpiry();
      // Bu tarayıcının önceki oturumu (başka hesapla açılmış olsa bile) kapanır: tarayıcı başına tek oturum
      if (meta.previousToken) await tx.session.deleteMany({ where: { tokenHash: hashToken(meta.previousToken) } });
      // Süresi dolmuş eski oturumları temizle (tablo şişmesin)
      await tx.session.deleteMany({ where: { userId, expiresAt: { lt: new Date() } } });
      await tx.session.create({
        data: { userId, tokenHash: hashToken(token), expiresAt, userAgent: meta.userAgent?.slice(0, 255) },
      });
      return { expiresAt, twoFactor };
    });
    return opened && { token, ...opened };
  }

  /**
   * Bu denemenin sayacı: hesabın daha önce girdiği tarayıcıysa kendi sayacı, değilse e-postanın ortak sayacı (karar #107). Hesap olsun
   * olmasın aynı sorgu çalışır; süre farkı hesabın varlığını ele vermez.
   */
  private async attemptOf(email: string, device: string | null | undefined): Promise<string> {
    if (!device) return attemptKey(email);
    const deviceHash = hashToken(device);
    const known = await this.prisma.knownDevice.findFirst({ where: { deviceHash, user: { email } }, select: { id: true } });
    return attemptKey(email, known && `device:${deviceHash}`);
  }

  /**
   * Karar #91 · Dondurulmuş hesabı aç: girişteki e-posta ve şifre yeniden gelir. Kilit ve şifre girişteki gibi denetlenir; hesap
   * DONDURULMUŞ ve şifre aynıyken, satır kilitlenerek ETKİN yapılır, açık silme talebi "vazgeçildi" olur ve oturum açılır.
   * Hesap zaten etkinse bu bir giriştir.
   */
  async reopen(
    input: ReopenAccountInput,
    meta: SignInMeta,
  ): Promise<{ token: string; expiresAt: Date; user: SessionUser }> {
    const attempt = await this.attemptOf(input.email, meta.device);
    const lockedMs = this.attempts.lockedFor(attempt);
    if (lockedMs > 0) throw loginLocked(lockedMs);
    const user = await this.prisma.user.findUnique({ where: { email: input.email } });
    const passwordOk = await verifyPassword(user?.passwordHash ?? (await dummyPasswordHash()), input.password);
    if (!user || !passwordOk) {
      this.attempts.recordFailure(attempt);
      throw new ApiException(401, 'INVALID_CREDENTIALS', 'E-posta veya şifre hatalı');
    }
    this.attempts.reset(attempt);
    if (user.status === 'ACTIVE') return this.login(input, meta);
    if (user.status !== 'FROZEN') {
      const [code, message] = INACTIVE_ACCOUNT[user.status];
      throw new ApiException(403, code, message);
    }
    const device = deviceLabel(meta.userAgent);
    const reopened = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.user.updateMany({
        where: { id: user.id, status: 'FROZEN', passwordHash: user.passwordHash },
        data: { status: 'ACTIVE', frozenAt: null },
      });
      if (count === 0) return false;
      await tx.accountRequest.updateMany({
        where: { userId: user.id, type: 'DELETE', status: 'OPEN' },
        data: { status: 'CANCELLED', resolvedAt: new Date(), note: 'Üye vazgeçti' },
      });
      await recordEvent(tx, user.id, 'ACCOUNT_REOPENED', device);
      return true;
    });
    if (!reopened) throw new ApiException(409, 'ACCOUNT_STATE_CHANGED', 'Hesabınızın durumu değişti. Yeniden giriş yapın.');
    const session = await this.openSession(user.id, meta, user.passwordHash);
    if (!session) throw new ApiException(401, 'INVALID_CREDENTIALS', 'E-posta veya şifre hatalı');
    const { id, email, firstName, lastName, role } = user;
    return { ...session, user: { id, email, firstName, lastName, role, ...(await sessionAccess(this.prisma, { id, role }, session.twoFactor)) } };
  }

  /**
   * Karar #91 · Başarılı girişten sonra: cihaz tanınır, hareket yazılır; daha önce tanınan bir cihazı olan hesaba yeni cihazdan
   * girilmişse e-posta gider (arka planda). Hata girişi bozmaz.
   */
  async recordLogin(user: { id: string; email: string; firstName: string }, deviceToken: string, userAgent: string | undefined) {
    const device = deviceLabel(userAgent);
    try {
      const { isNew } = await this.prisma.$transaction(async (tx) => {
        const r = await registerDevice(tx, user.id, deviceToken);
        await recordEvent(tx, user.id, r.isNew ? 'NEW_DEVICE_LOGIN' : 'LOGIN', device);
        return r;
      });
      if (!isNew) return;
      const at = new Date();
      this.jobs.run(
        () =>
          this.mailer.send({
            to: user.email,
            subject: 'Hesabınıza yeni bir cihazdan giriş yapıldı',
            text: [
              `Merhaba ${user.firstName},`,
              '',
              `${longDate(at)} tarihinde hesabınıza yeni bir cihazdan giriş yapıldı:`,
              device,
              '',
              'Bu siz değilseniz o cihazdan çıkış yapın ve şifrenizi değiştirin:',
              webUrl('/hesabim/guvenlik'),
            ].join('\n'),
          }),
        'Yeni cihaz e-postası gönderilemedi',
      );
    } catch {
      // Hareket kaydı girişin önüne geçmez
    }
  }

  /** Arka plandaki e-postaların bitmesini bekler (testler için) */
  whenIdle(): Promise<void> {
    return this.jobs.whenIdle();
  }

  /** Dondurulmuş hesabın giriş yanıtı: silme talebi varsa son günü söyler (yalnız şifre doğruysa çağrılır) */
  private async frozenError(userId: string): Promise<ApiException> {
    const request = await this.prisma.accountRequest.findFirst({
      where: { userId, type: 'DELETE', status: 'OPEN' },
      select: { createdAt: true },
    });
    if (request) {
      const due = new Date(request.createdAt.getTime() + ACCOUNT_DELETION_DAYS * 24 * 60 * 60 * 1000);
      return new ApiException(403, 'ACCOUNT_DELETION_PENDING', `Hesabınız en geç ${longDate(due)} tarihinde silinecek. Silinene kadar vazgeçebilirsiniz.`);
    }
    return new ApiException(403, 'ACCOUNT_FROZEN', 'Hesabınız dondurulmuş. Açtığınızda ilanlarınız yeniden yayına girer.');
  }

  /** Çıkış Yap: oturum kaydı silinir; aynı token bir daha kullanılamaz. Oturum yoksa sessizce geçer. */
  async logout(token: string | undefined) {
    if (token) await this.prisma.session.deleteMany({ where: { tokenHash: hashToken(token) } });
  }

  private assertAllowedDomain(email: string) {
    if (this.allowedDomains.length === 0) return;
    const domain = email.slice(email.lastIndexOf('@') + 1);
    if (!this.allowedDomains.includes(domain)) {
      const list = this.allowedDomains.map((d) => `@${d}`).join(', ');
      const message = `Yalnız şu adreslerle kayıt olabilirsiniz: ${list}`;
      throw new ApiException(400, 'VALIDATION_ERROR', 'Formda hatalı alanlar var', { email: [message] });
    }
  }
}

/**
 * Formun gösterdiği yasal metin sürümü güncel değil (karar #77): sekme metin güncellenmeden önce açılmış. Hata onay kutusunun
 * altına yazılır; form kutuyu boşaltır, kullanıcı sayfayı yenileyip güncel metni onaylar.
 */
function termsOutdated() {
  const message = 'Kullanım koşulları güncellendi. Sayfayı yenileyip güncel metni okuyun ve yeniden onaylayın.';
  return new ApiException(409, 'TERMS_OUTDATED', message, { acceptTerms: [message] });
}

/** "firma.com, Firma.com.tr" → ["firma.com", "firma.com.tr"] */
function parseDomains(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((d) => d.trim().toLowerCase().replace(/^@/, ''))
    .filter(Boolean);
}
