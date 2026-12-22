import { addBusinessDays, type CalendarDay, type ReviewSpeed } from '@sepotto/shared';

const toCalendar = (day: string): CalendarDay => {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  return { year, month, day: date };
};
const toKey = (d: CalendarDay) => d.year * 10_000 + d.month * 100 + d.day;

/**
 * İlanın onaya geldiği gün ile karar günü (Türkiye günleri) → süre dilimi. İş günü sayılır: cuma gelip pazartesi karara bağlanan ilan
 * "1 iş günü"dür (onay kuyruğundaki hedef: 1 iş günü).
 */
export function reviewSpeed(submitted: string, decided: string): ReviewSpeed {
  if (decided <= submitted) return 'sameDay';
  const from = toCalendar(submitted);
  const at = toKey(toCalendar(decided));
  if (at <= toKey(addBusinessDays(from, 1))) return 'oneDay';
  if (at <= toKey(addBusinessDays(from, 2))) return 'twoDays';
  return 'longer';
}

export function countSpeeds(rows: { submitted: string; decided: string; count: number }[]) {
  const speeds: Record<ReviewSpeed, number> = { sameDay: 0, oneDay: 0, twoDays: 0, longer: 0 };
  for (const r of rows) speeds[reviewSpeed(r.submitted, r.decided)] += r.count;
  return { decisions: Object.values(speeds).reduce((a, b) => a + b, 0), speeds };
}
