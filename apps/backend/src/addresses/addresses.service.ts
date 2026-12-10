import { Injectable } from '@nestjs/common';
import { ADDRESS_LIMIT, type Address, type AddressData } from '@sepotto/shared';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiException } from '../common/api-exception.js';
import type { AuthUser } from '../auth/decorators.js';

export const ADDRESS_SELECT = {
  id: true,
  title: true,
  fullName: true,
  phone: true,
  city: true,
  district: true,
  neighborhood: true,
  line: true,
  isDefault: true,
} satisfies Prisma.AddressSelect;

const notFound = () => new ApiException(404, 'ADDRESS_NOT_FOUND', 'Adres bulunamadı.');

/**
 * Adreslerim (karar #84). Her işlem oturumdaki kullanıcının kendi adresleri üzerindedir: başkasının adresi her uçta
 * "bulunamadı" (404) döner. Yazan işlemler kullanıcı satırını kilitler (`FOR UPDATE`): aynı anda gelen iki ekleme üst sınırı aşamaz,
 * iki varsayılan oluşmaz (veritabanında da kısmi tekil indeks var).
 */
@Injectable()
export class AddressesService {
  constructor(private readonly prisma: PrismaService) {}

  list(user: AuthUser): Promise<Address[]> {
    return this.prisma.address.findMany({
      where: { userId: user.id },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
      take: ADDRESS_LIMIT,
      select: ADDRESS_SELECT,
    });
  }

  /** İlk adres kendiliğinden varsayılan olur; `isDefault: true` gelirse öncekinin varsayılanı kalkar */
  create(user: AuthUser, input: AddressData): Promise<Address> {
    return this.prisma.$transaction(async (tx) => {
      await lockUser(tx, user.id);
      const count = await tx.address.count({ where: { userId: user.id } });
      if (count >= ADDRESS_LIMIT) {
        throw new ApiException(409, 'ADDRESS_LIMIT', `En çok ${ADDRESS_LIMIT} adres kaydedebilirsiniz. Kullanmadığınız bir adresi silin.`);
      }
      const isDefault = count === 0 || input.isDefault === true;
      if (isDefault)
        await tx.address.updateMany({
          where: { userId: user.id, isDefault: true },
          data: { isDefault: false },
        });
      return tx.address.create({
        data: { ...fields(input), userId: user.id, isDefault },
        select: ADDRESS_SELECT,
      });
    });
  }

  /** Varsayılan adres `isDefault: false` ile kaldırılamaz (en az biri varsayılan kalır); başka adresi varsayılan yapmak gerekir */
  update(user: AuthUser, id: string, input: AddressData): Promise<Address> {
    return this.prisma.$transaction(async (tx) => {
      await lockUser(tx, user.id);
      const current = await tx.address.findFirst({
        where: { id, userId: user.id },
        select: { isDefault: true },
      });
      if (!current) throw notFound();
      const isDefault = current.isDefault || input.isDefault === true;
      if (isDefault && !current.isDefault) {
        await tx.address.updateMany({
          where: { userId: user.id, isDefault: true },
          data: { isDefault: false },
        });
      }
      return tx.address.update({
        where: { id },
        data: { ...fields(input), isDefault },
        select: ADDRESS_SELECT,
      });
    });
  }

  /** Varsayılan silinirse en son eklenen adres varsayılan olur. Başkasının ya da olmayan adres: 404. */
  async remove(user: AuthUser, id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await lockUser(tx, user.id);
      const current = await tx.address.findFirst({
        where: { id, userId: user.id },
        select: { isDefault: true },
      });
      if (!current) throw notFound();
      await tx.address.delete({ where: { id } });
      if (current.isDefault) {
        const next = await tx.address.findFirst({
          where: { userId: user.id },
          orderBy: { createdAt: 'desc' },
          select: { id: true },
        });
        if (next)
          await tx.address.update({
            where: { id: next.id },
            data: { isDefault: true },
          });
      }
    });
  }

  async setDefault(user: AuthUser, id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await lockUser(tx, user.id);
      const current = await tx.address.findFirst({
        where: { id, userId: user.id },
        select: { isDefault: true },
      });
      if (!current) throw notFound();
      if (current.isDefault) return;
      await tx.address.updateMany({
        where: { userId: user.id, isDefault: true },
        data: { isDefault: false },
      });
      await tx.address.update({ where: { id }, data: { isDefault: true } });
    });
  }
}

async function lockUser(tx: Prisma.TransactionClient, userId: string) {
  await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${userId}::uuid FOR UPDATE`;
}

function fields(a: AddressData) {
  return {
    title: a.title,
    fullName: a.fullName,
    phone: a.phone,
    city: a.city,
    district: a.district,
    neighborhood: a.neighborhood,
    line: a.line,
  };
}
