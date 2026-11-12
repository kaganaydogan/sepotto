import { Injectable, Logger } from '@nestjs/common';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { ApiException } from '../common/api-exception.js';

/** sharp'ın bildirdiği biçim → MIME türü. Yalnız bu üçü kabul edilir (karar #14). */
const FORMAT_MIME: Record<string, string> = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

/** Çok büyük çözünürlüklü (ör. 20.000 × 20.000) dosya sunucuyu yormasın: en fazla 50 megapiksel. */
const MAX_INPUT_PIXELS = 50_000_000;

export type PhotoSize = 'lg' | 'sm';
const SIZES: Record<PhotoSize, { box: number; quality: number }> = {
  lg: { box: 1600, quality: 82 },
  sm: { box: 480, quality: 78 },
};

export interface ProcessedPhoto {
  lg: Buffer;
  sm: Buffer;
  /** Büyük boyun ölçüleri */
  width: number;
  height: number;
}

/**
 * Fotoğrafların işlenmesi ve diskte saklanması (yerel disk, `STORAGE_DIR`).
 *
 * Güvenlik ("sunucu gerçek içeriği doğrular"):
 * - Dosya türüne tarayıcının söylediği ada/uzantıya göre DEĞİL, sharp'ın dosyanın içeriğini okumasına göre karar verilir.
 *   Adı .jpg olan bir PDF veya bozuk dosya reddedilir.
 * - Her fotoğraf yeniden kodlanır (WEBP). Böylece dosyaya gizlenmiş içerik taşınmaz ve EXIF bilgileri
 *   (telefonun kaydettiği KONUM, cihaz bilgisi) silinir; yalnız yön bilgisi uygulanıp atılır.
 * - Kullanıcının verdiği dosya adı hiç kullanılmaz; diskteki ad sunucunun ürettiği kimliktir.
 */
@Injectable()
export class PhotoStorage {
  /** apps/backend klasörü (src/ ve dist/ aynı derinlikte olduğu için ikisinde de doğru) */
  private readonly backendRoot = fileURLToPath(new URL('../../', import.meta.url));
  readonly root = path.resolve(this.backendRoot, process.env.STORAGE_DIR ?? '../../storage');

  /** İçeriği doğrular ve iki boy üretir. Geçersiz dosyada 400 döner. */
  async process(buffer: Buffer, allowedTypes: readonly string[]): Promise<ProcessedPhoto> {
    let format: string | undefined;
    try {
      ({ format } = await sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS }).metadata());
    } catch {
      throw invalidPhoto();
    }
    const mime = format ? FORMAT_MIME[format] : undefined;
    if (!mime || !allowedTypes.includes(mime)) throw invalidPhoto();

    try {
      // rotate(): EXIF'teki yönü uygular (dik çekilen fotoğraf yan görünmesin). Çıktıya metadata yazılmaz.
      const base = sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' }).rotate();
      const render = (size: PhotoSize) =>
        base
          .clone()
          .resize({ width: SIZES[size].box, height: SIZES[size].box, fit: 'inside', withoutEnlargement: true })
          .webp({ quality: SIZES[size].quality })
          .toBuffer({ resolveWithObject: true });
      const [lg, sm] = await Promise.all([render('lg'), render('sm')]);
      return { lg: lg.data, sm: sm.data, width: lg.info.width, height: lg.info.height };
    } catch {
      throw invalidPhoto();
    }
  }

  /** storage/ altındaki göreli yol: listings/<ilan>/<fotoğraf>-lg.webp */
  key(listingId: string, photoId: string, size: PhotoSize): string {
    return `listings/${listingId}/${photoId}-${size}.webp`;
  }

  private readonly logger = new Logger(PhotoStorage.name);

  async save(key: string, data: Buffer): Promise<void> {
    const file = this.absolute(key);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, data);
  }

  /**
   * Bir fotoğrafın iki boyunu yazar. Biri yazılıp diğeri hata verirse yazılanı da siler: diskte sahipsiz dosya kalmaz.
   */
  async savePhoto(keys: { lg: string; sm: string }, photo: ProcessedPhoto): Promise<void> {
    // allSettled: biri hata verse bile diğerinin bitmesi beklenir; yoksa temizlik yazmadan önce çalışıp
    // geç biten dosya diskte kalırdı
    const results = await Promise.allSettled([this.save(keys.lg, photo.lg), this.save(keys.sm, photo.sm)]);
    const failed = results.find((r) => r.status === 'rejected');
    if (failed) {
      await this.remove([keys.lg, keys.sm]);
      throw failed.reason;
    }
  }

  /**
   * Dosyaları siler; zaten yoksa hata vermez. HİÇ hata fırlatmaz: veritabanı işlemi bittikten SONRA çağrılır ve
   * asıl kayıt odur. Silme başarısız olursa (ör. Windows'ta dosya o an okunuyor) kullanıcıya "hata" gösterilip
   * başarılı işlem başarısız sanılmasın; dosya sahipsiz kalır (kimse erişemez), günlüğe yazılır.
   */
  async remove(keys: string[]): Promise<void> {
    const results = await Promise.allSettled(keys.map(async (k) => rm(this.absolute(k), { force: true })));
    for (const [i, r] of results.entries()) {
      if (r.status === 'rejected') this.logger.warn(`Fotoğraf dosyası silinemedi (${keys[i]}): ${String(r.reason)}`);
    }
  }

  /** Göreli yolu diskteki tam yola çevirir. Yol storage klasörünün dışına çıkamaz. */
  absolute(key: string): string {
    const file = path.resolve(this.root, key);
    if (!file.startsWith(this.root + path.sep)) throw new Error(`Geçersiz dosya yolu: ${key}`);
    return file;
  }
}

function invalidPhoto() {
  return new ApiException(
    400,
    'PHOTO_INVALID',
    'Bu dosya geçerli bir fotoğraf değil. Yalnız JPEG, PNG veya WEBP fotoğraf yüklenebilir.',
  );
}
