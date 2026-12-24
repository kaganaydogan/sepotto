import { Logger } from '@nestjs/common';

/** Yanıtı beklenmeyen, süren bütün işler (e-postalar, zamanlı taramalar). Sunucu kapanırken veritabanından önce bunlar beklenir. */
const pending = new Set<Promise<unknown>>();

/** İşi "sürüyor" diye kaydeder ve aynısını döner; hata çağıranındır, burada yutulmaz ve yazılmaz. */
export function trackWork<T>(work: Promise<T>): Promise<T> {
  const settled: Promise<unknown> = work.then(
    () => pending.delete(settled),
    () => pending.delete(settled),
  );
  pending.add(settled);
  return work;
}

/** Süren işler bitene kadar bekler, en çok `limitMs`. Süre dolduysa `false`. */
export async function workSettled(limitMs: number): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), limitMs);
  });
  // Biten iş yenisini başlatmış olabilir: liste boşalana kadar
  const drain = async () => {
    while (pending.size > 0) await Promise.all(pending);
    return true as const;
  };
  try {
    return await Promise.race([drain(), limit]);
  } finally {
    clearTimeout(timer);
  }
}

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
    void trackWork(job);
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
