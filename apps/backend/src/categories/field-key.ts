/** Türkçe harflerin İngilizce karşılıkları: anahtar yalnız a-z ve 0-9 içerir. */
const ASCII: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', i: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };

const KEY_MAX = 40;

/**
 * Özel alanın sistem anahtarı (ilanda değerin saklandığı ad), alan adından üretilir (karar #33):
 *   "Kilometre" → "kilometre" · "Model yılı" → "modelYili" · "Oda sayısı (1+1)" → "odaSayisi11"
 * Aynı kategoride kullanılmış anahtar (pasif alanlar dahil) varsa sonuna sayı eklenir: "durum2".
 * Anahtar bir kez üretilir ve bir daha DEĞİŞMEZ; alan adı sonradan değişse de eski ilanlar bozulmaz.
 */
export function fieldKeyFrom(label: string, takenKeys: Iterable<string>): string {
  const words = label
    .toLocaleLowerCase('tr')
    .replace(/[çğıiöşüâîû]/g, (ch) => ASCII[ch] ?? ch)
    .normalize('NFD')
    .replace(/\p{M}/gu, '') // kalan aksan işaretleri
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

  let base = words.map((w, i) => (i === 0 ? w : w[0].toUpperCase() + w.slice(1))).join('');
  if (!/^[a-z]/.test(base)) base = `alan${base[0]?.toUpperCase() ?? ''}${base.slice(1)}`;
  base = base.slice(0, KEY_MAX);

  const taken = new Set(takenKeys);
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base.slice(0, KEY_MAX - String(n).length)}${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}
