import { Controller, Get, HttpStatus, Param, Req, Res, StreamableFile } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { createReadStream } from 'node:fs';
import { access } from 'node:fs/promises';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { photoIdSchema } from '@sepotto/shared';
import { CurrentUser, Public, type AuthUser } from '../auth/decorators.js';
import { ApiException } from '../common/api-exception.js';
import { ListingsService } from './listings.service.js';
import type { PhotoSize } from './photo-storage.js';

const sizeSchema = z.enum(['lg', 'sm'], { error: 'Boyut "lg" veya "sm" olmalı' });

/**
 * Fotoğraf isteği sınırı (karar #51): IP başına dakikada 600 (saniyede 10). Her ilan kartı, galeri ve küçük resim
 * ayrı istektir; genel sınırla (120) hızlı gezinen kullanıcının veya kuyruğu inceleyen moderatörün resimleri
 * kırılıyordu. Sınır kaldırılmaz: kötüye kullanım (toplu indirme) yine durdurulur. Güvenlik sınırıdır: kodda sabit,
 * değişikliği test ve karar tablosuyla yapılır.
 */
export const PHOTO_THROTTLE = { ttl: 60_000, limit: 600 };

/**
 * İlan fotoğrafları. Dosyalar doğrudan (statik klasör olarak) sunulmaz: her istekte erişim izni denetlenir
 * (karar #40). Yayındaki ilanın fotoğrafı herkese açıktır (karar #63); ötekiler yalnız sahibine ve yetkiliye, satılan ürünün
 * kapağı bir de onu satın alana (karar #101).
 *
 * Önbellek (karar #53): `private, no-cache` + ETag. Tarayıcı fotoğrafı saklar ama her gösterimden önce sunucuya
 * sorar; izin hâlâ varsa sunucu dosyayı yeniden göndermeden 304 döner (birkaç yüz bayt). İzin kalktıysa (ilan
 * kaldırıldı/pasife alındı, sahibi askıya alındı, taslağını gören çıkış yaptı) 404 döner ve tarayıcı saklı kopyayı
 * GÖSTERMEZ. Eskiden `max-age=86400` vardı: ilanı bir kez açan kişi, ilan kaldırıldıktan sonra da fotoğrafı bir
 * gün görebiliyordu; ortak kullanılan bilgisayarda çıkış yapılınca da sonraki kişi görebiliyordu.
 * Fotoğrafın içeriği kimliğiyle sabittir (değişen fotoğraf yeni kimlik alır), bu yüzden ETag kimlik + boyuttur.
 * "private": ara sunucular (proxy) saklamaz.
 */
@Controller('listing-photos')
export class ListingPhotosController {
  constructor(private readonly listings: ListingsService) {}

  @Public()
  @Throttle({ default: PHOTO_THROTTLE })
  @Get(':photoId/:size')
  async file(
    @CurrentUser() viewer: AuthUser | undefined,
    @Param('photoId', { schema: photoIdSchema }) photoId: string,
    @Param('size', { schema: sizeSchema }) size: PhotoSize,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile | undefined> {
    // Önce izin, sonra dosya: 304 de yalnız izni olana ve dosyası duran fotoğrafa döner. Önbellek başlıkları yalnız
    // başarılı yanıta konur (404 yanıtı fotoğrafın ETag'ini taşımasın).
    const file = await this.listings.photoPath(viewer, photoId, size);
    try {
      await access(file);
    } catch {
      throw new ApiException(404, 'PHOTO_NOT_FOUND', 'Fotoğraf bulunamadı');
    }
    const etag = `"${photoId}-${size}"`;
    res.set({ 'Cache-Control': 'private, no-cache', ETag: etag, 'X-Content-Type-Options': 'nosniff' });
    if (matchesEtag(req.headers['if-none-match'], etag)) {
      res.status(HttpStatus.NOT_MODIFIED);
      return undefined;
    }
    res.set('Content-Type', 'image/webp');
    return new StreamableFile(createReadStream(file));
  }
}

/** `If-None-Match` birden fazla ETag ("a", "b") veya zayıf biçim (W/"a") taşıyabilir */
export function matchesEtag(header: string | undefined, etag: string): boolean {
  if (!header) return false;
  return header.split(',').some((t) => t.trim().replace(/^W\//, '') === etag);
}
