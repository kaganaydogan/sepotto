import { addDays } from '@sepotto/shared';

/** Türkiye günü (YYYY-AA-GG) → o günün başladığı an. Türkiye 2016'dan beri yaz saati uygulamıyor (+03:00). */
export const dayStart = (day: string) => new Date(`${day}T00:00:00+03:00`);

/** O günün bittiği an (bir sonraki günün başı; karşılaştırma "küçüktür" ile yapılır) */
export const dayEnd = (day: string) => dayStart(addDays(day, 1));

/** Prisma süzgeci: verilen günler arasında (iki uç dahil). İkisi de boşsa süzgeç yok. */
export function betweenDays(from: string | undefined, to: string | undefined): { gte?: Date; lt?: Date } | undefined {
  if (!from && !to) return undefined;
  return { ...(from && { gte: dayStart(from) }), ...(to && { lt: dayEnd(to) }) };
}
