import { Injectable } from '@nestjs/common';
import type { MyProfile, UpdateProfileInput } from '@sepotto/shared';
import { ApiException } from '../common/api-exception.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** Profilde okunan sütunlar. Parola özeti, durum gerekçesi gibi alanlar hiç seçilmez (yanıta yanlışlıkla sızmasın). */
const PROFILE_SELECT = {
  firstName: true,
  lastName: true,
  email: true,
  role: true,
  staffRole: { select: { name: true } },
  createdAt: true,
  phone: true,
  showPhone: true,
} as const;

/**
 * Profilim (karar #56). Her işlem oturumdaki kullanıcının kimliğiyle yapılır; başka kullanıcının
 * kimliği hiçbir yerden alınmaz. Bu, kullanıcının kendi kaydıdır, yönetim işlemi değildir: AuditLog yazılmaz
 * (İlanlarım'daki sahip işlemleri gibi).
 */
@Injectable()
export class ProfileService {
  constructor(private readonly prisma: PrismaService) {}

  async get(userId: string): Promise<MyProfile> {
    const [user, groups] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: userId }, select: PROFILE_SELECT }),
      this.prisma.listing.groupBy({
        by: ['status'],
        where: { ownerId: userId, status: { in: ['PUBLISHED', 'COMPLETED'] } },
        _count: { _all: true },
      }),
    ]);
    // Oturum doğrulandıktan sonra hesap silinmişse (çok kısa an): hesabın varlığı hakkında bilgi vermeden 404
    if (!user) throw notFound();
    const count = (s: string) => groups.find((g) => g.status === s)?._count._all ?? 0;
    return {
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      role: user.role,
      staffRole: user.staffRole?.name ?? null,
      memberSince: user.createdAt.toISOString(),
      phone: user.phone,
      showPhone: user.showPhone && !!user.phone,
      listingCounts: { published: count('PUBLISHED'), completed: count('COMPLETED') },
    };
  }

  /**
   * Yalnız `phone` ve `showPhone` yazılır; gövde şeması (sıkı) başka alanı zaten reddeder, burada da sütunlar tek tek
   * seçilir: şema ileride yanlışlıkla genişlese bile rol/durum bu yoldan değişmez.
   * Telefon silinirse "göster" izni de kapanır (boş telefonu gösterme izni anlamsız; sonra girilen numara kendiliğinden
   * görünür olmasın).
   */
  async update(userId: string, input: UpdateProfileInput): Promise<MyProfile> {
    const phone = input.phone === '' ? null : input.phone;
    const { count } = await this.prisma.user.updateMany({
      where: { id: userId, status: 'ACTIVE' },
      data: { phone, showPhone: phone !== null && input.showPhone },
    });
    if (count === 0) throw notFound();
    return this.get(userId);
  }
}

const notFound = () => new ApiException(404, 'PROFILE_NOT_FOUND', 'Profil bulunamadı');
