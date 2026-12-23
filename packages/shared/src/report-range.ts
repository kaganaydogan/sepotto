import { istanbulDay } from './installments.js';

/**
 * Karar #94 · Raporların takvimi (sunucu ve tarayıcı aynı kuralı kullanır). Günler Türkiye günüdür ve "YYYY-AA-GG" metniyle taşınır;
 * bütün aralıklarda iki uç da dahildir.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const pad = (n: number) => String(n).padStart(2, '0');
const toTime = (day: string) => Date.parse(`${day}T00:00:00Z`);
const toDay = (time: number) => new Date(time).toISOString().slice(0, 10);

/** Verilen anın Türkiye günü */
export function isoDayOf(at: Date): string {
  const d = istanbulDay(at);
  return `${d.year}-${pad(d.month)}-${pad(d.day)}`;
}

/** Var olan bir gün mü ("2026-02-30" değil) */
export function isIsoDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = toTime(value);
  return !Number.isNaN(time) && toDay(time) === value;
}

const LONG_DAY = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
/** "2026-12-31" → "31 Aralık 2026" */
export const longDay = (day: string): string => LONG_DAY.format(new Date(toTime(day)));

export const addDays = (day: string, count: number): string => toDay(toTime(day) + count * DAY_MS);

/** Aralıktaki gün sayısı (iki uç dahil) */
export const daysInRange = (from: string, to: string): number => Math.round((toTime(to) - toTime(from)) / DAY_MS) + 1;

/** Hazır aralıklar (adresteki değer) */
export const REPORT_PRESETS = ['7', '30', '90', 'bu-ay', 'gecen-ay', 'bu-yil'] as const;
export type ReportPreset = (typeof REPORT_PRESETS)[number];
export const REPORT_PRESET_LABELS: Record<ReportPreset, string> = {
  '7': '7 gün',
  '30': '30 gün',
  '90': '90 gün',
  'bu-ay': 'Bu ay',
  'gecen-ay': 'Geçen ay',
  'bu-yil': 'Bu yıl',
};
export const REPORT_DEFAULT_PRESET: ReportPreset = '30';
/** Bir raporun en uzun aralığı: artık yılın tamamı */
export const REPORT_MAX_DAYS = 366;

export interface DayRange {
  from: string;
  to: string;
}

/** Ayın `count` ay öncesinin / sonrasının ilk günü */
function monthStart(day: string, count: number): string {
  const [year, month] = day.split('-').map(Number) as [number, number];
  return toDay(Date.UTC(year, month - 1 + count, 1));
}

export function presetRange(preset: ReportPreset, today: string): DayRange {
  if (preset === 'bu-ay') return { from: monthStart(today, 0), to: today };
  if (preset === 'gecen-ay') return { from: monthStart(today, -1), to: addDays(monthStart(today, 0), -1) };
  if (preset === 'bu-yil') return { from: `${today.slice(0, 4)}-01-01`, to: today };
  return { from: addDays(today, 1 - Number(preset)), to: today };
}

/**
 * Karşılaştırılan dönem: "Bu ay / Geçen ay" bir ay, "Bu yıl" bir yıl öncesinin aynı günleri; diğerleri hemen önceki aynı uzunluk.
 * Kısa aya denk gelirse o ayın sonunda biter (31 Mart → 1–28 Şubat). Seçili aralığın içine taşmaz.
 */
export function previousRange(range: DayRange, preset: ReportPreset | null): DayRange {
  const length = daysInRange(range.from, range.to);
  const from =
    preset === 'bu-yil'
      ? monthStart(range.from, -12)
      : preset === 'bu-ay' || preset === 'gecen-ay'
        ? monthStart(range.from, -1)
        : addDays(range.from, -length);
  const to = addDays(from, length - 1);
  const limit = addDays(range.from, -1);
  return { from, to: to < limit ? to : limit };
}

export type ReportUnit = 'day' | 'week' | 'month';

/** Grafiğin bir sütunu: `days` dizisindeki ilk ve son günün sırası */
export interface ReportBucket extends DayRange {
  first: number;
  last: number;
}

/**
 * Sütunlara bölme: 92 güne kadar günlük, 190 güne kadar haftalık (sondan geriye yedişer gün), üstü aylık. Sütun `minSlot` pikselden dar
 * kalacaksa (telefon) günlük yerine haftalık.
 */
export function splitRange(range: DayRange, width: number, minSlot = 6.5): { unit: ReportUnit; buckets: ReportBucket[] } {
  const total = daysInRange(range.from, range.to);
  const bucket = (first: number, last: number): ReportBucket => ({
    first,
    last,
    from: addDays(range.from, first),
    to: addDays(range.from, last),
  });
  const buckets: ReportBucket[] = [];
  if (total <= 92 && width / total >= minSlot) {
    for (let i = 0; i < total; i++) buckets.push(bucket(i, i));
    return { unit: 'day', buckets };
  }
  if (total <= 190) {
    for (let last = total - 1; last >= 0; last -= 7) buckets.unshift(bucket(Math.max(0, last - 6), last));
    return { unit: 'week', buckets };
  }
  for (let first = 0; first < total; ) {
    const next = monthStart(addDays(range.from, first), 1);
    const last = Math.min(total - 1, daysInRange(range.from, next) - 2);
    buckets.push(bucket(first, last));
    first = last + 1;
  }
  return { unit: 'month', buckets };
}
