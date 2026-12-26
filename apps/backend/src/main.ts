import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import { assertOwnerFileHidden, listenHost, loadEnv } from './env.js';
import { assertDatabaseMatches, assertLiveConfig } from './live/live-config.js';
import { liveEnvReason } from './live/live.js';
import { assertSiteRole } from './live/site-role.js';
import { PrismaService } from './prisma/prisma.service.js';

/** Kapanış bu sürede bitmezse (ör. yanıt vermeyen bir bağlantı) süreç yine de kapanır */
const SHUTDOWN_LIMIT_MS = 20_000;

async function bootstrap() {
  loadEnv();
  assertLiveConfig();
  if (liveEnvReason()) assertOwnerFileHidden();
  const app = configureApp(await NestFactory.create(AppModule));
  // İstek almadan ve zamanlı işler başlamadan önce (onlar `listen` ile başlar)
  await assertDatabaseMatches(app.get(PrismaService));
  if (liveEnvReason()) await assertSiteRole(app.get(PrismaService));

  app.enableShutdownHooks();
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      setTimeout(() => {
        console.error('Kapanış zamanında bitmedi; süreç kapatılıyor.');
        process.exit(1);
      }, SHUTDOWN_LIMIT_MS).unref();
    });
  }

  const port = Number(process.env.PORT ?? 3000);
  try {
    await app.listen(port, listenHost());
  } catch (e) {
    // En sık sebep: başka bir "pnpm dev" penceresi açık kalmış. Ne yapılacağını Türkçe söyle.
    if ((e as NodeJS.ErrnoException).code === 'EADDRINUSE') {
      console.error(
        `\n${port} portu kullanımda: büyük olasılıkla başka bir "pnpm dev" açık. Onu kapatıp yeniden başlatın.\n`,
      );
      await app.close();
      process.exit(1);
    }
    throw e;
  }
  console.log(`API çalışıyor: http://localhost:${port}/api/v1/health`);
}
await bootstrap();
