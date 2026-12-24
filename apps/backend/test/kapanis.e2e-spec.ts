/**
 * Sunucunun kapanışı (karar #106): süren istek yanıtını alır, başlamış e-posta gider, zamanlı e-posta turu kalanını kuyruğa geri koyar;
 * veritabanı bağlantısı en son kapanır.
 */
import { Controller, Get, Logger, Module, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { PrismaPg } from '@prisma/adapter-pg';
import { loadEnv } from '../src/env.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { Public } from '../src/auth/decorators.js';
import { BackgroundJobs } from '../src/common/background-jobs.js';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { Mailer, type Mail } from '../src/mail/mailer.js';
import { NotificationMailer } from '../src/notifications/notification-mailer.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { testTarget } from './test-target.js';

loadEnv();

const later = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const runId = randomUUID().slice(0, 8);
const testEmail = (name: string) => `e2e-kapanis-${runId}-${name}@sepotto.test`;

class SlowMailer extends Mailer {
  readonly sent: Mail[] = [];
  started = () => {};
  async send(mail: Mail) {
    this.started();
    await later(300);
    this.sent.push(mail);
  }
}

/** Yavaş istek: yanıttan önce veritabanını yeniden sorar, sonra yanıtı beklemeyen bir iş başlatır */
@Controller('probe')
class SlowController {
  static arrived = () => {};
  static background: string[] = [];
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Get('yavas')
  async slow() {
    SlowController.arrived();
    await later(300);
    const [row] = await this.prisma.$queryRaw<{ ok: number }[]>`SELECT 1 AS ok`;
    new BackgroundJobs(new Logger('Deneme')).run(async () => {
      await later(200);
      await this.prisma.$queryRaw`SELECT 1 AS ok`;
      SlowController.background.push('bitti');
    }, 'olmadı');
    return row;
  }
}

@Module({ imports: [AppModule], controllers: [SlowController] })
class TestAppModule {}

describe('Sunucunun kapanışı (e2e, karar #106)', () => {
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: testTarget().databaseUrl }) });
  const mailer = new SlowMailer();
  let app: INestApplication;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [TestAppModule] }).overrideProvider(Mailer).useValue(mailer).compile();
    app = configureApp(moduleRef.createNestApplication());
  });
  afterAll(async () => {
    await db.user.deleteMany({ where: { email: { startsWith: `e2e-kapanis-${runId}-` } } });
    await db.$disconnect();
  });

  it('süren istek yanıtlanır, başlattığı iş veritabanı kapanmadan biter; yeni istek alınmaz', async () => {
    await app.listen(0, '127.0.0.1');
    const url = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/api/v1/probe/yavas`;
    const arrived = new Promise<void>((r) => (SlowController.arrived = r));
    const response = fetch(url, { headers: { connection: 'close' } });
    await arrived;
    const closed = app.close();
    const res = await response;
    expect([res.status, await res.json()]).toEqual([200, { ok: 1 }]);
    await closed;
    expect(SlowController.background).toEqual(['bitti']);
    await expect(fetch(url)).rejects.toThrow();
  });

  it('e-posta turu yarıda kalırsa: süren gider, kalanı denenmemiş gibi kuyruğa döner ve sonra gider', async () => {
    await app.init();
    const user = await db.user.create({
      data: { email: testEmail('uye'), passwordHash: 'x', firstName: 'Test', lastName: 'Üye', status: 'ACTIVE' },
      select: { id: true },
    });
    const at = new Date();
    for (const subject of ['Birinci', 'İkinci', 'Üçüncü']) {
      await db.notification.create({
        data: { userId: user.id, type: 'QUESTION_RECEIVED', subject, targetId: randomUUID(), emailPending: true, createdAt: at },
      });
    }
    const mine = () => mailer.sent.filter((m) => m.to === testEmail('uye'));
    const started = new Promise<void>((r) => (mailer.started = r));
    const round = app.get(NotificationMailer).sendDue(at);
    await started;
    await app.close();
    await round;

    expect(mine().length).toBeLessThan(3);
    const rows = await db.notification.findMany({ where: { userId: user.id } });
    for (const n of rows) {
      const sent = mine().some((m) => m.text.includes(n.subject));
      expect(n, n.subject).toMatchObject(sent ? { emailAttempts: 1 } : { emailAttempts: 0, emailedAt: null, emailPending: true });
    }

    // Sunucu yeniden açılınca kalanlar gider; hiçbiri iki kez gitmez
    const again = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(Mailer).useValue(mailer).compile();
    const next = configureApp(again.createNestApplication());
    await next.init();
    await next.get(NotificationMailer).sendDue(new Date(at.getTime() + 1_000));
    await next.close();
    expect(mine()).toHaveLength(3);
    expect(new Set(mine().map((m) => m.text)).size).toBe(3);
  }, 20_000);
});
