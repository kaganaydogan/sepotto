import { Injectable, Logger } from '@nestjs/common';
import {
  BACKUP_CODE_COUNT,
  TWO_FACTOR_EMAIL_CODE_MINUTES,
  TWO_FACTOR_EMAIL_RESEND_SECONDS,
  TWO_FACTOR_FRESH_MINUTES,
  TWO_FACTOR_PENDING_MINUTES,
  isHalfSession,
  isStaff,
  normalizeBackupCode,
  type BackupCodes,
  type Role,
  type SessionUser,
  type TwoFactorEmailSent,
  type TwoFactorInfo,
  type TwoFactorSecret,
  type TwoFactorVerifyInput,
} from '@sepotto/shared';
import type { Prisma } from '../../generated/prisma/client.js';
import { accountMail } from '../../account/account-mail.js';
import { deviceLabel, recordEvent } from '../../account/device.js';
import { ApiException } from '../../common/api-exception.js';
import { BackgroundJobs } from '../../common/background-jobs.js';
import { Mailer } from '../../mail/mailer.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { AuthUser } from '../decorators.js';
import { forbidden } from '../permissions.js';
import { requireRecentAuth } from '../roles.guard.js';
import { hashToken, newToken, sessionExpiry } from '../session.js';
import { base32, codeHash, matchTotp, newBackupCode, newEmailCode, newSecret, otpauthUri, sameHash, seal, unseal } from './crypto.js';
import { sessionAccess } from './stage.js';

type Tx = Prisma.TransactionClient;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Kurulum kodunun sınırları: 5 yanlışta kod ölür, saatte en çok 5 kod gider */
const EMAIL_MAX_FAILURES = 5;
const EMAIL_MAX_SENDS = 5;
const LOCK_LIFT_MS = 24 * HOUR;
/** Doğru koddan önce bu kadar yanlış denendiyse (kilide varmadan) hesap sahibine haber verilir */
const WARN_FAILURES = 3;

/**
 * Kilit yanlış sayısıyla uzar (karar #110). Sayaç doğru kodda sıfırlanır; süre dolunca sıfırlanmaz. Son bir günde iki kez kilitlenmiş
 * hesapta sonraki kilit 24 saattir: hesap sahibinin araya giren girişi sayacı sıfırlayıp yabancıya yeni deneme hakkı vermesin.
 */
export function lockFor(failures: number, recentLocks = 0): number {
  if (failures >= 15 || (failures % 5 === 0 && recentLocks >= 2)) return 24 * HOUR;
  if (failures === 10) return HOUR;
  if (failures === 5) return 15 * MINUTE;
  return 0;
}

interface Locked {
  email: string;
  firstName: string;
  role: Role;
}

/** Yeni token yalnız oturum yarımdan bütüne geçince verilir; çağıran çereze yazar */
export interface Verified {
  user: SessionUser;
  session: { token: string; expiresAt: Date } | null;
}

/**
 * Karar #110 · Ekip hesaplarında iki adımlı giriş. Her yazma hesap satırı kilitliyken yapılır: aynı anda gelen denemeler sıraya girer,
 * sayaç atlanamaz, bir kod iki kez kullanılamaz.
 */
@Injectable()
export class TwoFactorService {
  private readonly jobs = new BackgroundJobs(new Logger('TwoFactor'));

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: Mailer,
  ) {}

  /** Arka plandaki e-postaların bitmesini bekler (testler için) */
  whenIdle(): Promise<void> {
    return this.jobs.whenIdle();
  }

  async info(userId: string): Promise<TwoFactorInfo> {
    const [row, backupCodesLeft] = await Promise.all([
      this.prisma.twoFactor.findUnique({ where: { userId }, select: { enabledAt: true } }),
      this.prisma.twoFactorBackupCode.count({ where: { userId, usedAt: null } }),
    ]);
    return { enabledAt: row?.enabledAt?.toISOString() ?? null, backupCodesLeft };
  }

  /** Uygulamadaki kod ya da yedek kod. Yarım oturum bütünlenir; açık oturumda kodun süresi yenilenir. */
  async verify(user: AuthUser, input: TwoFactorVerifyInput, userAgent: string | undefined): Promise<Verified> {
    const now = new Date();
    const token = isHalfSession(user.twoFactor) ? newToken() : null;
    const expiresAt = sessionExpiry(now);
    // Yanlış denemenin sayacı kalıcı olmalı: işlem hata atmaz (geri alınırdı), sonucu döndürür
    const result = await this.prisma.$transaction(async (tx) => {
      const me = await lockStaffUser(tx, user.id);
      const row = await tx.twoFactor.findUnique({ where: { userId: user.id } });
      if (!row?.enabledAt || !row.secret) throw notEnabled();
      if (row.lockedUntil && row.lockedUntil > now) return { error: locked(row.lockedUntil, now) };

      let step = row.lastStep;
      let left: number | null = null;
      let ok = false;
      if (input.code !== undefined) {
        const match = matchTotp(unseal(row.secret, user.id), input.code, now, row.lastStep);
        if (match?.used) return { error: wrongCode('Bu kod az önce kullanıldı. Uygulamadaki yeni kodu yazın.') };
        if (match) {
          ok = true;
          step = match.step;
        }
      } else if (input.backupCode !== undefined) {
        const hash = codeHash('backup', user.id, input.backupCode);
        const used = await tx.twoFactorBackupCode.updateMany({ where: { userId: user.id, codeHash: hash, usedAt: null }, data: { usedAt: now } });
        ok = used.count === 1;
        if (ok) left = await tx.twoFactorBackupCode.count({ where: { userId: user.id, usedAt: null } });
      }

      const device = deviceLabel(userAgent);
      if (!ok) {
        const failures = row.failures + 1;
        const recentLocks = await tx.accountEvent.count({
          where: { userId: user.id, type: 'TWO_FACTOR_LOCKED', createdAt: { gt: new Date(now.getTime() - 24 * HOUR) } },
        });
        const lockMs = lockFor(failures, recentLocks);
        const until = lockMs > 0 ? new Date(now.getTime() + lockMs) : null;
        await tx.twoFactor.update({ where: { userId: user.id }, data: { failures, lockedUntil: until }, select: { userId: true } });
        if (until) await recordEvent(tx, user.id, 'TWO_FACTOR_LOCKED', device);
        const text = input.code !== undefined ? 'Kod yanlış ya da süresi doldu.' : 'Yedek kod yanlış ya da daha önce kullanıldı.';
        return { error: until ? locked(until, now) : wrongCode(text), notify: failures === 5 ? me : null };
      }

      await tx.twoFactor.update({
        where: { userId: user.id },
        data: { lastStep: step, failures: 0, lockedUntil: null },
        select: { userId: true },
      });
      const { count } = await tx.session.updateMany({
        where: { id: user.sessionId, userId: user.id },
        data: { twoFactorAt: now, ...(token && { tokenHash: hashToken(token), expiresAt }) },
      });
      // Oturum bu arada kapatıldı: doğru kod kapalı oturumu geri açmaz
      if (count === 0) throw unauthenticated();
      if (left !== null) await recordEvent(tx, user.id, 'BACKUP_CODE_USED', device);
      return { me, left, device, failures: row.failures };
    });

    if ('error' in result) {
      const { notify, error } = result;
      if (notify) this.mail(accountMail.twoFactorLocked(notify.email, notify.firstName, now));
      throw error;
    }
    const { me, left, device, failures } = result;
    // 5 ve üstü zaten kilitlenirken bildirildi
    if (failures >= WARN_FAILURES && failures < 5) this.mail(accountMail.twoFactorFailures(me.email, me.firstName, now, failures));
    if (left !== null) this.mail(accountMail.backupCodeUsed(me.email, me.firstName, now, device, left));
    const { id, firstName, lastName } = user;
    return {
      user: { id, email: me.email, firstName, lastName, role: me.role, ...(await sessionAccess(this.prisma, { id, role: me.role }, 'on')) },
      session: token ? { token, expiresAt } : null,
    };
  }

  // ───────────────────────── Kurulum ─────────────────────────

  /**
   * Kurulumun ilk adımı: hesabın e-postasına kod. Şifreyi çalan biri kendi telefonunu kaydedemesin. Az önce gittiyse yenisi gitmez;
   * yanıt aynıdır.
   */
  async sendSetupCode(user: AuthUser): Promise<TwoFactorEmailSent> {
    assertMayManage(user);
    const now = new Date();
    const code = newEmailCode();
    const result = await this.prisma.$transaction(async (tx) => {
      const me = await lockStaffUser(tx, user.id);
      const row = await tx.twoFactor.upsert({ where: { userId: user.id }, create: { userId: user.id }, update: {} });
      const nextAt = (row.emailSentAt?.getTime() ?? 0) + TWO_FACTOR_EMAIL_RESEND_SECONDS * 1000;
      if (nextAt > now.getTime() && row.setupSessionId === user.sessionId) return { me, wait: nextAt - now.getTime(), sent: false };
      const freshWindow = !row.emailWindowAt || now.getTime() - row.emailWindowAt.getTime() > HOUR;
      const sends = freshWindow ? 1 : row.emailSends + 1;
      if (sends > EMAIL_MAX_SENDS) throw new ApiException(429, 'TOO_MANY_CODES', 'Çok fazla kod istendi. Bir saat sonra yeniden deneyin.');
      await tx.twoFactor.update({
        where: { userId: user.id },
        data: {
          setupSessionId: user.sessionId,
          pendingSecret: null,
          emailCodeHash: codeHash('email', user.id, code),
          emailCodeUntil: new Date(now.getTime() + TWO_FACTOR_EMAIL_CODE_MINUTES * MINUTE),
          emailFailures: 0,
          emailSentAt: now,
          emailSends: sends,
          ...(freshWindow && { emailWindowAt: now }),
        },
        select: { userId: true },
      });
      return { me, wait: TWO_FACTOR_EMAIL_RESEND_SECONDS * 1000, sent: true };
    });
    if (result.sent) this.mail(accountMail.twoFactorCode(result.me.email, result.me.firstName, code, TWO_FACTOR_EMAIL_CODE_MINUTES));
    return { email: result.me.email, resendIn: Math.ceil(result.wait / 1000) };
  }

  /** İkinci adım: e-postadaki kod doğruysa uygulamaya tanıtılacak anahtar üretilir. Sayfa yenilenirse aynı kod aynı anahtarı verir. */
  async checkSetupCode(user: AuthUser, code: string): Promise<TwoFactorSecret> {
    assertMayManage(user);
    const now = new Date();
    const result = await this.prisma.$transaction(async (tx) => {
      const me = await lockStaffUser(tx, user.id);
      const row = await tx.twoFactor.findUnique({ where: { userId: user.id } });
      const live = row?.setupSessionId === user.sessionId && row.emailCodeHash && row.emailCodeUntil && row.emailCodeUntil > now;
      if (!live || row.emailFailures >= EMAIL_MAX_FAILURES) return { error: codeDead() };
      if (!sameHash(row.emailCodeHash!, codeHash('email', user.id, code))) {
        const emailFailures = row.emailFailures + 1;
        await tx.twoFactor.update({ where: { userId: user.id }, data: { emailFailures }, select: { userId: true } });
        return { error: emailFailures >= EMAIL_MAX_FAILURES ? codeDead() : wrongCode('Kod yanlış.') };
      }
      const secret = row.pendingSecret ? unseal(row.pendingSecret, user.id) : newSecret();
      if (!row.pendingSecret) {
        await tx.twoFactor.update({ where: { userId: user.id }, data: { pendingSecret: seal(secret, user.id) }, select: { userId: true } });
      }
      return { secret, email: me.email };
    });
    if ('error' in result) throw result.error;
    return { secret: base32(result.secret), uri: otpauthUri(result.secret, result.email) };
  }

  /**
   * Son adım: uygulamadaki kod doğruysa kurulum biter. Yedek kodlar yalnız bu yanıtta görünür. Bu oturum bütünlenir, ötekiler kapanır.
   * Telefon değişikliğinde de aynı yol: eski uygulama ve eski yedek kodlar geçersiz olur.
   */
  async finishSetup(user: AuthUser, code: string, userAgent: string | undefined): Promise<BackupCodes & { session: { token: string; expiresAt: Date } }> {
    assertMayManage(user);
    const now = new Date();
    const token = newToken();
    const expiresAt = sessionExpiry(now);
    const codes = newBackupCodes();
    const { me, changed } = await this.prisma.$transaction(async (tx) => {
      const me = await lockStaffUser(tx, user.id);
      const row = await tx.twoFactor.findUnique({ where: { userId: user.id } });
      const started = row?.emailSentAt && now.getTime() - row.emailSentAt.getTime() < TWO_FACTOR_PENDING_MINUTES * MINUTE;
      if (!row?.pendingSecret || row.setupSessionId !== user.sessionId || !started) throw codeDead();
      const match = matchTotp(unseal(row.pendingSecret, user.id), code, now, 0);
      if (!match) throw wrongCode('Kod yanlış ya da süresi doldu.');
      await tx.twoFactor.update({
        where: { userId: user.id },
        data: {
          secret: row.pendingSecret,
          enabledAt: now,
          lastStep: match.step,
          failures: 0,
          lockedUntil: null,
          setupSessionId: null,
          pendingSecret: null,
          emailCodeHash: null,
          emailCodeUntil: null,
          emailFailures: 0,
        },
        select: { userId: true },
      });
      await saveBackupCodes(tx, user.id, codes);
      await tx.session.deleteMany({ where: { userId: user.id, id: { not: user.sessionId } } });
      const { count } = await tx.session.updateMany({
        where: { id: user.sessionId, userId: user.id },
        data: { twoFactorAt: now, tokenHash: hashToken(token), expiresAt },
      });
      if (count === 0) throw unauthenticated();
      await recordEvent(tx, user.id, 'TWO_FACTOR_ENABLED', deviceLabel(userAgent));
      return { me, changed: row.enabledAt !== null };
    });
    this.mail(accountMail.twoFactorEnabled(me.email, me.firstName, now, changed));
    return { codes, session: { token, expiresAt } };
  }

  /** Yeni yedek kodlar; eskilerin hepsi geçersiz olur */
  async renewBackupCodes(user: AuthUser, userAgent: string | undefined): Promise<BackupCodes> {
    if (user.twoFactor !== 'on') throw notEnabled();
    assertMayManage(user);
    const codes = newBackupCodes();
    const now = new Date();
    const me = await this.prisma.$transaction(async (tx) => {
      const locked = await lockStaffUser(tx, user.id);
      if ((await tx.twoFactor.count({ where: { userId: user.id, enabledAt: { not: null } } })) === 0) throw notEnabled();
      await saveBackupCodes(tx, user.id, codes);
      await recordEvent(tx, user.id, 'BACKUP_CODES_RENEWED', deviceLabel(userAgent));
      return locked;
    });
    this.mail(accountMail.backupCodesRenewed(me.email, me.firstName, now));
    return { codes };
  }

  private mail(mail: Parameters<Mailer['send']>[0]) {
    this.jobs.run(() => this.mailer.send(mail), 'İki adımlı giriş e-postası gönderilemedi');
  }
}

/** Kaydı siler (ekipten çıkma, sıfırlama, hesap silme). Çağıran hesap satırını kilitlemiş olmalı. */
export async function forgetTwoFactor(tx: Pick<Tx, 'twoFactor' | 'twoFactorBackupCode'>, userId: string): Promise<boolean> {
  await tx.twoFactorBackupCode.deleteMany({ where: { userId } });
  const { count } = await tx.twoFactor.deleteMany({ where: { userId } });
  return count > 0;
}

/**
 * Şifresini yenileyen kişi e-postasına eriştiğini kanıtladı: yabancının yanlış kodlarla koyduğu kilit kalkar. Günde en çok bir kez;
 * yoksa posta kutusunu ele geçiren sınırsız kod denerdi. İki adımlı giriş açık kalır.
 */
export async function liftLock(tx: Pick<Tx, 'twoFactor'>, userId: string, now: Date): Promise<void> {
  await tx.twoFactor.updateMany({
    where: {
      userId,
      lockedUntil: { gt: now },
      OR: [{ lockLiftedAt: null }, { lockLiftedAt: { lt: new Date(now.getTime() - LOCK_LIFT_MS) } }],
    },
    data: { failures: 0, lockedUntil: null, lockLiftedAt: now },
  });
}

/**
 * Kurulum, telefon değişikliği, yedek kod yenileme: şifre az önce doğrulanmış olmalı (girişte ya da şifre penceresinde); kuruluysa kod
 * da az önce girilmiş olmalı. Açık bırakılmış bilgisayardan ikinci adım değiştirilemez.
 */
function assertMayManage(user: AuthUser): void {
  if (!isStaff(user.role)) throw forbidden();
  const now = Date.now();
  if (user.twoFactor === 'on') {
    if (!user.twoFactorAt || now - user.twoFactorAt.getTime() > TWO_FACTOR_FRESH_MINUTES * MINUTE) throw codeNeeded();
    return requireRecentAuth(user);
  }
  if (now - user.signedInAt.getTime() > TWO_FACTOR_PENDING_MINUTES * MINUTE) requireRecentAuth(user);
}

async function lockStaffUser(tx: Tx, id: string): Promise<Locked> {
  const [u] = await tx.$queryRaw<(Locked & { status: string })[]>`
    SELECT email, "firstName", role::text AS role, status::text AS status FROM "User" WHERE id = ${id}::uuid FOR UPDATE`;
  if (!u || u.status !== 'ACTIVE') throw unauthenticated();
  if (!isStaff(u.role)) throw forbidden();
  return u;
}

const newBackupCodes = () => {
  const codes = new Set<string>();
  while (codes.size < BACKUP_CODE_COUNT) codes.add(newBackupCode());
  return [...codes];
};

async function saveBackupCodes(tx: Tx, userId: string, codes: string[]): Promise<void> {
  await tx.twoFactorBackupCode.deleteMany({ where: { userId } });
  await tx.twoFactorBackupCode.createMany({
    data: codes.map((c) => ({ userId, codeHash: codeHash('backup', userId, normalizeBackupCode(c)) })),
  });
}

/** Açık oturumda kodun yeniden girilmesi gerekiyor: panel kod penceresini açar */
export const codeNeeded = () => new ApiException(403, 'TWO_FACTOR_REQUIRED', 'Devam etmek için doğrulama kodunu girin.');
const unauthenticated = () => new ApiException(401, 'UNAUTHENTICATED', 'Oturum açmanız gerekiyor');
const notEnabled = () => new ApiException(409, 'TWO_FACTOR_NOT_ENABLED', 'İki adımlı giriş kurulu değil. Sayfayı yenileyin.');
const wrongCode = (message: string) => new ApiException(400, 'WRONG_CODE', message, { code: [message] });
const codeDead = () => new ApiException(400, 'CODE_EXPIRED', 'Bu kod artık geçerli değil. Yeni kod isteyin.');

function locked(until: Date, now: Date) {
  const minutes = Math.ceil((until.getTime() - now.getTime()) / MINUTE);
  const wait = minutes >= 120 ? `${Math.ceil(minutes / 60)} saat` : `${minutes} dakika`;
  return new ApiException(
    429,
    'TWO_FACTOR_LOCKED',
    `Çok fazla yanlış kod girildi. ${wait} sonra yeniden deneyin. Bu denemeler size ait değilse şifrenizi yenileyin.`,
  );
}
