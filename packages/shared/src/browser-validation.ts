import { config } from 'zod';
import { tr } from 'zod/locales';

/**
 * Karar #117 · tarayıcıda Zod kod üretmeyi hiç denemesin. İçerik kuralı (`script-src`) denemeyi zaten engeller; doğrulama aynı sonucu
 * verir ama Firefox her sayfada konsola ihlal yazardı. Şemalar kurulmadan önce çalışmalı: `index.ts` ilk bunu alır.
 */
if ('document' in globalThis) config({ jitless: true });

/** Kendi mesajı yazılmamış kuralların hatası da Türkçe çıkar */
config(tr());
