import { config } from 'zod';

/**
 * Karar #117 · tarayıcıda Zod kod üretmeyi hiç denemesin. İçerik kuralı (`script-src`) denemeyi zaten engeller; doğrulama aynı sonucu
 * verir ama Firefox her sayfada konsola ihlal yazardı. Şemalar kurulmadan önce çalışmalı: `index.ts` ilk bunu alır.
 */
if ('document' in globalThis) config({ jitless: true });
