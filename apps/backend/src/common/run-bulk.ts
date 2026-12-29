import { Logger } from '@nestjs/common';
import type { BulkResult } from '@sepotto/shared';
import { ApiException } from './api-exception.js';
import { safeErrorLog } from './log-redaction.js';

const logger = new Logger('BulkAction');

/**
 * Karar #129 · toplu işlem: kayıtlar sırayla, her biri kendi veritabanı işleminde. Kuralın geri çevirdiği kayıt ötekileri durdurmaz, nedeni
 * yanıtta döner. Aynı kayıt iki kez seçilmişse bir kez işlenir.
 */
export async function runBulk<T>(items: T[], keyOf: (item: T) => string, run: (item: T) => Promise<unknown>): Promise<BulkResult> {
  const result: BulkResult = { done: 0, failed: [] };
  for (const [key, item] of new Map(items.map((i) => [keyOf(i), i]))) {
    try {
      await run(item);
      result.done += 1;
    } catch (e) {
      if (!(e instanceof ApiException)) logger.error(safeErrorLog(e));
      result.failed.push({ key, message: e instanceof ApiException ? e.message : 'İşlem kaydedilemedi, tekrar deneyin.' });
    }
  }
  return result;
}
