import argon2 from 'argon2';

/**
 * Parola özeti ayarları: argon2id, 64 MiB bellek, 3 tur (OWASP'ın önerdiği alt sınırın üstünde).
 * Özet tuz (salt) ve ayarları kendi içinde taşır; parolanın kendisi hiçbir yere yazılmaz.
 * argon2 ayrı iş parçacığında çalışır, sunucunun diğer isteklerini bekletmez.
 */
const HASH_OPTIONS = { type: argon2.argon2id, memoryCost: 64 * 1024, timeCost: 3, parallelism: 4 } as const;

export function hashPassword(plain: string): Promise<string> {
  return argon2.hash(plain, HASH_OPTIONS);
}
