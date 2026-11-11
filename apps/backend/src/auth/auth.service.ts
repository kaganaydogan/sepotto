import { Injectable, Logger } from '@nestjs/common';
import type { RegisterInput, RegisterResponse } from '@sepotto/shared';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiException } from '../common/api-exception.js';
import { hashPassword } from './password.js';

@Injectable()
export class AuthService {
  /** Kayıt olunabilecek e-posta alan adları (.env → ALLOWED_EMAIL_DOMAINS). */
  private readonly allowedDomains = parseDomains(process.env.ALLOWED_EMAIL_DOMAINS);

  constructor(private readonly prisma: PrismaService) {
    if (this.allowedDomains.length === 0) {
      new Logger('Auth').warn('ALLOWED_EMAIL_DOMAINS tanımlı değil: her alan adından kayıt başvurusu kabul ediliyor.');
    }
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
