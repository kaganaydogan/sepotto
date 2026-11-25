import { Logger } from '@nestjs/common';

/**
 * İsteğin yanıtını bekletmeyen işler (e-posta gönderimi). Yanıtın süresi, e-postanın sistemde kayıtlı olup olmadığını
 * ele vermesin diye arka planda yapılır. Hata kullanıcıya yansımaz, log'a yazılır (e-posta adresi ve token yazılmaz).
 */
export class BackgroundJobs {
  private readonly jobs = new Set<Promise<void>>();

  constructor(private readonly logger: Logger) {}

  run(work: () => Promise<void>, failureMessage: string): void {
    const job: Promise<void> = work()
      .catch((e: unknown) => this.logger.error(`${failureMessage}: ${errorText(e)}`))
      .finally(() => this.jobs.delete(job));
    this.jobs.add(job);
  }

  /** Süren işlerin bitmesini bekler (testler için). */
  async whenIdle(): Promise<void> {
    await Promise.all(this.jobs);
  }
}

/**
 * Log'a yazılacak hata özeti: yalnız hatanın türü ve kodu (ör. "PrismaClientKnownRequestError (P1001)").
 * Hata MESAJI yazılmaz: Prisma'nın hata mesajları sorgudaki değerleri (e-posta adresi gibi) içerebilir.
 */
export function errorText(e: unknown): string {
  if (!(e instanceof Error)) return 'bilinmeyen hata';
  const code = (e as { code?: unknown }).code;
  return typeof code === 'string' ? `${e.name} (${code})` : e.name;
}
