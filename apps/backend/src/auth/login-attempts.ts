import { Injectable } from '@nestjs/common';
import { ApiException } from '../common/api-exception.js';

/** Aynı e-postaya art arda en fazla 5 hatalı deneme; sonra 15 dakika kilit (karar tablosu #17). */
export const LOGIN_LOCK = { maxFailures: 5, windowMs: 15 * 60_000, maxTracked: 10_000 };

interface Entry {
  failures: number;
  /** Bu zamandan sonra sayaç sıfırlanır. */
  resetAt: number;
}

/**
 * Sayacın anahtarı: e-posta ve (varsa) denemenin geldiği güvenilir yer. Yabancı, yanlış şifre deneyerek hesabın sahibini
 * kilitleyemesin diye (karar #107) şunlar kendi sayacını kullanır, hepsinde sınır aynıdır:
 *   - giriş: hesabın daha önce girdiği tarayıcı (cihaz çerezinin özeti)
 *   - şifre doğrulama: açık oturum · e-posta doğrulama: e-postadaki bağlantı
 */
export const attemptKey = (email: string, scope?: string | null) => (scope ? `${email}\n${scope}` : email);

/**
 * E-posta başına hatalı giriş sayacı (deneme sayısını sınırla).
 * IP sınırı (@Throttle) tek bilgisayardan gelen saldırıyı keser; bu sayaç ise farklı adreslerden
 * aynı hesabın şifresini tahmin etmeyi keser.
 *
 * Sayaç bellekte durur: tek sunucu için yeterli, sunucu yeniden başlarsa sıfırlanır.
 */
@Injectable()
export class LoginAttempts {
  private readonly entries = new Map<string, Entry>();

  /** Kilitliyse kalan süre (ms), değilse 0. `email`: `attemptKey` */
  lockedFor(email: string, now = Date.now()): number {
    const entry = this.current(email, now);
    return entry && entry.failures >= LOGIN_LOCK.maxFailures ? entry.resetAt - now : 0;
  }

  recordFailure(email: string, now = Date.now()) {
    // Çok sayıda uydurma e-postayla belleği doldurma girişimine karşı: sınır aşılınca süresi dolanlar silinir
    if (this.entries.size >= LOGIN_LOCK.maxTracked) this.pruneExpired(now);
    const entry = this.current(email, now) ?? { failures: 0, resetAt: now + LOGIN_LOCK.windowMs };
    entry.failures++;
    this.entries.set(email, entry);
  }

  /** Takip edilen e-posta sayısı (test için). */
  get size() {
    return this.entries.size;
  }

  private pruneExpired(now: number) {
    for (const [email, entry] of this.entries) if (entry.resetAt <= now) this.entries.delete(email);
    // Hâlâ doluysa en eski kayıt silinir (Map ekleme sırasını korur); bellek hiçbir durumda sınırı aşmaz
    if (this.entries.size >= LOGIN_LOCK.maxTracked) this.entries.delete(this.entries.keys().next().value!);
  }

  /** Doğru şifre girilince yalnız o sayaç silinir (sahibinin girişi, yabancının denemelerini sıfırlamaz). */
  reset(key: string) {
    this.entries.delete(key);
  }

  /** Şifre yenilenince hesabın bütün sayaçları silinir. */
  resetAll(email: string) {
    this.entries.delete(email);
    for (const key of this.entries.keys()) if (key.startsWith(`${email}\n`)) this.entries.delete(key);
  }

  /** Süresi dolmuş kaydı siler; geçerli kaydı döner. */
  private current(email: string, now: number): Entry | undefined {
    const entry = this.entries.get(email);
    if (entry && entry.resetAt <= now) {
      this.entries.delete(email);
      return undefined;
    }
    return entry;
  }
}

/** Kilit hatası: sayaçlar ayrı olsa da (karar #107) mesaj her yerde aynıdır. */
export function loginLocked(lockedMs: number) {
  const minutes = Math.ceil(lockedMs / 60_000);
  return new ApiException(
    429,
    'LOGIN_LOCKED',
    `Çok fazla hatalı deneme yapıldı. ${minutes} dakika sonra tekrar deneyin veya şifrenizi sıfırlayın.`,
  );
}
