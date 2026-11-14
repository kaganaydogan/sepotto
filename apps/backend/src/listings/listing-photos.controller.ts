import { Controller, Get, Param, Res, StreamableFile } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { createReadStream } from 'node:fs';
import { access } from 'node:fs/promises';
import type { Response } from 'express';
import { z } from 'zod';
import { photoIdSchema } from '@sepotto/shared';
import { CurrentUser, type AuthUser } from '../auth/decorators.js';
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
 * (karar #40). Fotoğraf kimliği değişmediği için tarayıcı kendi önbelleğinde tutabilir; "private" olduğundan
 * ara sunucular (proxy) saklamaz.
 */
@Controller('listing-photos')
export class ListingPhotosController {
  constructor(private readonly listings: ListingsService) {}

  @Throttle({ default: PHOTO_THROTTLE })
  @Get(':photoId/:size')
  async file(
    @CurrentUser() viewer: AuthUser,
    @Param('photoId', { schema: photoIdSchema }) photoId: string,
    @Param('size', { schema: sizeSchema }) size: PhotoSize,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const file = await this.listings.photoPath(viewer, photoId, size);
    try {
      await access(file);
    } catch {
      throw new ApiException(404, 'PHOTO_NOT_FOUND', 'Fotoğraf bulunamadı');
    }
    res.set({
      'Content-Type': 'image/webp',
      'Cache-Control': 'private, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
    });
    return new StreamableFile(createReadStream(file));
  }
}
