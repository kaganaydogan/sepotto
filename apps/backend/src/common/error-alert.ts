import { Logger } from '@nestjs/common';
import type { Mailer } from '../mail/mailer-base.js';
import { errorText, trackWork } from './background-jobs.js';

const WINDOW_MS = 10 * 60_000;
const THRESHOLD = 5;
const QUIET_MS = 60 * 60_000;

/**
 * Site hata vermeye başlarsa haber verir (karar #115): 10 dakikada 5 beklenmeyen hata → `ALERT_EMAIL` adresine bir e-posta, sonra en az
 * bir saat susar. E-postada yalnız hataların türü ve kayıt numarası vardır; mesajı ve kişisel veri yoktur (ayrıntı sunucu günlüğünde).
 * Site tümden kapanırsa buradan haber gidemez: onu dışarıdan `/api/v1/health` adresine bakan izleme hizmeti söyler.
 */
export class ErrorAlert {
  private readonly logger = new Logger('ErrorAlert');
  private recent: { at: number; kind: string }[] = [];
  private quietUntil = 0;

  constructor(
    private readonly mailer: Mailer,
    private readonly to: string,
    private readonly now: () => number = Date.now,
  ) {}

  record(error: unknown, requestId: string): void {
    const at = this.now();
    this.recent = [...this.recent.filter((r) => r.at > at - WINDOW_MS), { at, kind: errorText(error) }].slice(-500);
    if (this.recent.length < THRESHOLD || at < this.quietUntil) return;
    this.quietUntil = at + QUIET_MS;
    const kinds = new Map<string, number>();
    for (const { kind } of this.recent) kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
    const text = [
      `Son 10 dakikada ${this.recent.length} beklenmeyen hata oluştu.`,
      '',
      ...[...kinds].map(([kind, count]) => `${count} × ${kind}`),
      '',
      `Sunucu günlüğünde aranacak son kayıt: ${requestId}`,
      'Hatalar sürse de bir saat boyunca yeni e-posta gelmez.',
    ].join('\n');
    void trackWork(this.mailer.send({ to: this.to, subject: 'Sepotto: site hata veriyor', text })).catch((e: unknown) => {
      this.quietUntil = 0; // gitmedi: sıradaki hatada yeniden denensin
      this.logger.error(`Uyarı e-postası gönderilemedi: ${errorText(e)}`);
    });
  }
}

export function createErrorAlert(mailer: Mailer, env: NodeJS.ProcessEnv = process.env): ErrorAlert | undefined {
  const to = env.ALERT_EMAIL?.trim();
  return to ? new ErrorAlert(mailer, to) : undefined;
}
