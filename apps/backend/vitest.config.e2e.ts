import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // Bütün e2e dosyaları AYNI veritabanını kullanır. Paralel çalışınca bir dosyanın oluşturduğu kayıt, diğerinin
    // genel sayımını (ör. onay kuyruğundaki ilan sayısı) bozabilir: testler sırayla çalışır, sonuç her seferinde aynıdır.
    fileParallelism: false,
  },
});
