/**
 * Sunucu loguna yazılacak beklenmeyen hata metni (karar #73; GELISTIRME-KURALLARI.md kural 6: parola, token, oturum bilgisi logda yer almaz).
 * - Prisma hataları: yalnız türü, kodu ve yığın (stack) satırları. MESAJ yazılmaz: Prisma'nın mesajı çağrının argümanlarını
 *   (e-posta, parola özeti, token özeti, ilan metni) olduğu gibi gösterebilir.
 * - Diğer hatalar: mesaj ve yığın, gizli görünen değerler maskelenerek (bağlantı adresindeki parola, `password=`, `token: …`,
 *   `Bearer …`, çerez, uzun onaltılık token). Error olmayan değer de maskelenip kısaltılarak, sarılmış hata (`cause`) da yazılır.
 */
export function safeErrorLog(e: unknown, depth = 0): string {
  if (!(e instanceof Error)) return `bilinmeyen hata (${typeof e}): ${maskSecrets(describe(e)).slice(0, 500)}`;
  // Sarılmış hata (`cause`) da aynı kurallarla yazılır: asıl sebep (sürücü, Prisma) kaybolmasın
  const cause = e.cause !== undefined && depth < 3 ? `\nSebep: ${safeErrorLog(e.cause, depth + 1)}` : '';
  return errorLine(e) + cause;
}

function describe(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

function errorLine(e: Error): string {
  const frames = (e.stack ?? '')
    .split('\n')
    .filter((line) => /^\s+at /.test(line))
    .map(maskSecrets)
    .join('\n');
  const code = (e as { code?: unknown }).code;
  const head = typeof code === 'string' ? `${e.name} (${code})` : e.name;
  if (e.name.startsWith('PrismaClient')) return frames ? `${head}\n${frames}` : head;
  return `${head}: ${maskSecrets(e.message)}${frames ? `\n${frames}` : ''}`;
}

const SECRET_KEYS = 'password|passwd|pwd|passwordHash|token|tokenHash|secret|sid|cookie|authorization|api[_-]?key';

/** Metindeki gizli görünen değerleri `***` yapar (anahtarın adı kalır: neyin gizlendiği anlaşılsın). */
export function maskSecrets(text: string): string {
  return (
    text
      // postgresql://kullanici:PAROLA@sunucu → postgresql://kullanici:***@sunucu
      .replace(/([a-z][a-z0-9+.-]*:\/\/[^:/?#\s@]+:)[^@\s/]+@/gi, '$1***@')
      // Önce "Bearer …": sonraki adım "Authorization: Bearer" görüp yalnız "Bearer" sözcüğünü maskelemesin
      .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/g, '$1 ***')
      // password=..., "token": "...", sid: ...
      .replace(new RegExp(`(["']?(?:${SECRET_KEYS})["']?\\s*[:=]\\s*)("[^"]*"|'[^']*'|[^\\s,;}&]+)`, 'gi'), '$1***')
      // Kimliği olmayan uzun onaltılık dizi (oturum token'ı, özet): UUID'ler tireli olduğu için etkilenmez
      .replace(/\b[0-9a-f]{32,}\b/gi, '***')
  );
}
