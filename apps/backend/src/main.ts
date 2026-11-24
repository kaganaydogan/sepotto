import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import { listenHost, loadEnv } from './env.js';

loadEnv();

async function bootstrap() {
  const app = configureApp(await NestFactory.create(AppModule));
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
