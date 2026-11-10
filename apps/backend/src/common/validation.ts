import { StandardSchemaValidationPipe } from '@nestjs/common';
import { ApiException } from './api-exception.js';

/**
 * Global doğrulama: controller'da `@Body({ schema: registerSchema })` yazmak yeterli.
 * zod şemaları @sepotto/shared içinde durur; aynı şemayı web formu da kullanır.
 * zod, şemada olmayan alanları (ör. "role") atar — istemci rolünü kendi seçemez.
 */
export function createValidationPipe() {
  return new StandardSchemaValidationPipe({
    exceptionFactory: (issues) => {
      const fieldErrors: Record<string, string[]> = {};
      for (const issue of issues) {
        const key =
          issue.path
            ?.map((p) => (typeof p === 'object' && p !== null ? String(p.key) : String(p)))
            .join('.') || '_';
        (fieldErrors[key] ??= []).push(issue.message);
      }
      return new ApiException(400, 'VALIDATION_ERROR', 'Formda hatalı alanlar var', fieldErrors);
    },
  });
}
