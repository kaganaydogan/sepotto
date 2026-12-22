import { useLayoutEffect, useRef, useState } from 'react'
import { ChartColumnIcon } from 'lucide-react'
import {
  STATISTICS_METRIC_LABELS,
  splitRange,
  type ReportBucket,
  type ReportUnit,
  type Statistics,
  type StatisticsDay,
  type StatisticsMetric,
} from '@sepotto/shared'
import { EmptyState } from '@/features/admin/page-parts'
import { longDay, longMonth, shortDay, shortMonth, weekdayDay } from '@/features/admin/days'
import { cn } from '@/lib/utils'
import { metricValue, number, sumOf } from './metrics'
import { useTween } from './use-tween'
import './statistics.css'

const UNIT_LABELS: Record<ReportUnit, string> = { day: 'Günlük', week: 'Haftalık', month: 'Aylık' }

const chartTitle = (unit: ReportUnit, metric: StatisticsMetric) =>
  `${UNIT_LABELS[unit]} ${STATISTICS_METRIC_LABELS[metric].toLocaleLowerCase('tr')}`

interface Column extends ReportBucket {
  value: number
  previous: number
  /** Önceki dönemde karşılık gelen günler; kısa aya denk gelirse olmayabilir */
  previousDays: { from: string; to: string } | null
  isToday: boolean
}

/** Sütunlar: gün gün sayılar, genişliğe göre gün / hafta / ay olarak toplanır */
function chartColumns(data: Statistics, metric: StatisticsMetric, width: number): { unit: ReportUnit; columns: Column[] } {
  const { unit, buckets } = splitRange(data.range, width)
  const total = (days: StatisticsDay[], b: ReportBucket) => sumOf(days.slice(b.first, b.last + 1), metric)
  return {
    unit,
    columns: buckets.map((b) => {
      const before = data.previousDays.slice(b.first, b.last + 1)
      return {
        ...b,
        value: total(data.days, b),
        previous: total(data.previousDays, b),
        previousDays: before.length ? { from: before[0].day, to: before.at(-1)!.day } : null,
        isToday: unit === 'day' && b.from === data.today,
      }
    }),
  }
}

const daysLabel = (d: { from: string; to: string }) => (d.from === d.to ? longDay(d.from) : `${longDay(d.from)} – ${longDay(d.to)}`)

/** Sütunun adı: "8 Aralık Salı", "2 – 8 Aralık", ayın tamamıysa "Kasım 2026" */
function columnLabel(c: Column, unit: ReportUnit): string {
  if (unit === 'day') return weekdayDay(c.from)
  const nextDay = new Date(Date.parse(`${c.to}T00:00:00Z`) + 86_400_000).getUTCDate()
  if (unit === 'month' && c.from.endsWith('-01') && nextDay === 1) return longMonth(c.from)
  return daysLabel(c)
}

/** Eksen: en çok 5 yuvarlak basamak, hep tam sayı */
function axis(max: number): { top: number; step: number } {
  if (max <= 4) return { top: 4, step: 1 }
  const raw = max / 4
  const power = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((n) => n * power).find((n) => n >= raw && Number.isInteger(n)) ?? Math.ceil(raw)
  return { top: Math.ceil(max / step) * step, step }
}
const axisLabel = (n: number, metric: StatisticsMetric) => (metric === 'revenue' && n >= 1000 ? `${number(n / 1000)} B` : number(n))

/** Üst köşeleri yuvarlak sütun */
function barPath(x: number, width: number, top: number, base: number, radius: number): string {
  const r = Math.min(radius, width / 3, base - top)
  return `M${x} ${base}V${top + r}Q${x} ${top} ${x + r} ${top}H${x + width - r}Q${x + width} ${top} ${x + width} ${top + r}V${base}Z`
}

/** Kutunun genişliği (ilk çizimde ölçülür, değişince yeniden) */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => setWidth(Math.floor(el.clientWidth))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return { ref, width }
}

const AXIS_HEIGHT = 24
const TOP = 8

/**
 * Karar #94 · Raporlar'ın grafiği ve tablosu. Fareyle üzerine gelince ya da ok tuşlarıyla gezilince o sütunun ayrıntısı; basınca / Enter
 * ile o günlerin listesi açılır (dokunmatikte ilk dokunuş ayrıntıyı gösterir, ikincisi açar). Ekran okuyucu için "Tablo" görünümü var.
 */
export function StatisticsChart({
  data,
  metric,
  showPrevious,
  asTable,
  onTitle,
  onOpen,
}: {
  data: Statistics
  metric: StatisticsMetric
  showPrevious: boolean
  asTable: boolean
  /** Başlık sütunların birimine bağlı (telefonda haftalık olabilir): ölçülünce bildirilir */
  onTitle: (title: string) => void
  onOpen: (from: string, to: string) => void
}) {
  const { ref, width } = useWidth()
  const axisWidth = metric === 'revenue' ? 44 : 30
  const { unit, columns } = chartColumns(data, metric, width - axisWidth)
  const title = chartTitle(unit, metric)
  useLayoutEffect(() => {
    if (width > 0) onTitle(title)
  }, [title, width, onTitle])

  const empty = columns.every((c) => c.value === 0)
  return (
    <div ref={ref} className="stat-chart relative">
      {width === 0 ? (
        <div className="h-66" />
      ) : empty ? (
        <EmptyState icon={ChartColumnIcon} title="Bu aralıkta kayıt yok" />
      ) : asTable ? (
        <ChartTable metric={metric} unit={unit} columns={columns} compare={showPrevious} />
      ) : (
        <Bars
          rangeKey={`${data.range.from}:${data.range.to}:${unit}`}
          title={title}
          metric={metric}
          unit={unit}
          columns={columns}
          width={width}
          axisWidth={axisWidth}
          showPrevious={showPrevious}
          onOpen={onOpen}
        />
      )}
    </div>
  )
}

function Bars({
  rangeKey,
  title,
  metric,
  unit,
  columns,
  width,
  axisWidth,
  showPrevious,
  onOpen,
}: {
  /** Aralık değişince gezilen sütun bırakılır */
  rangeKey: string
  title: string
  metric: StatisticsMetric
  unit: ReportUnit
  columns: Column[]
  width: number
  axisWidth: number
  showPrevious: boolean
  onOpen: (from: string, to: string) => void
}) {
  const [pointed, setPointed] = useState({ rangeKey, index: -1, moving: false })
  const active = pointed.rangeKey === rangeKey ? pointed.index : -1
  const setActive = (index: number) => {
    if (index !== active) setPointed({ rangeKey, index, moving: active >= 0 && index >= 0 })
  }
  const [tipWidth, setTipWidth] = useState(0)
  const tip = useRef<HTMLDivElement>(null)
  const touched = useRef(false)
  useLayoutEffect(() => {
    if (tip.current) setTipWidth(tip.current.offsetWidth)
  }, [active])

  const height = width < 640 ? 210 : 264
  const base = height - AXIS_HEIGHT
  const slot = (width - axisWidth) / columns.length
  const { top, step } = axis(Math.max(...columns.map((c) => Math.max(c.value, showPrevious ? c.previous : 0))))
  const y = (n: number) => base - (n / top) * (base - TOP)
  // Boylar eksene oranla geçiş yapar: ölçü, aralık ya da karşılaştırma değişince sütunlar yeni boyuna kayar
  const shares = useTween(columns.map((c) => c.value / top))
  const previousShares = useTween(columns.map((c) => (showPrevious ? c.previous / top : 0)))
  const [compare] = useTween([showPrevious ? 1 : 0])
  const center = (i: number) => axisWidth + slot * (i + 0.5)

  // Önceki dönem aynı günün solunda dar gri sütun
  const previousWidth = compare * Math.max(1.5, Math.min(9, slot * 0.24))
  const gap = compare * Math.min(2, slot * 0.1)
  const barWidth = Math.min(24, Math.max(2, slot - Math.max(2, slot * 0.26) - previousWidth - gap))
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step)
  const labelEvery = Math.max(1, Math.ceil((unit === 'month' ? 34 : 52) / slot))

  const open = (i: number) => {
    const c = columns[i]
    if (c && c.value > 0) onOpen(c.from, c.to)
  }
  const onKeyDown = (e: React.KeyboardEvent) => {
    const last = columns.length - 1
    const next = { ArrowRight: Math.min(last, active + 1), ArrowLeft: active < 0 ? last : Math.max(0, active - 1), Home: 0, End: last }[
      e.key
    ]
    if (next !== undefined) {
      e.preventDefault()
      setActive(next)
    } else if (e.key === 'Enter' && active >= 0) open(active)
    else if (e.key === 'Escape') setActive(-1)
  }

  const current = columns[active]
  const right = center(active) + slot / 2 + 8
  const tipLeft = Math.max(0, right + tipWidth > width ? center(active) - slot / 2 - 8 - tipWidth : right)

  return (
    <div
      role="group"
      tabIndex={0}
      aria-label={`${title}: toplam ${metricValue(
        metric,
        columns.reduce((sum, c) => sum + c.value, 0),
      )}. Ok tuşlarıyla gezilir, Enter listeyi açar.`}
      onKeyDown={onKeyDown}
      onBlur={() => setActive(-1)}
      className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <svg
        aria-hidden
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className="block overflow-visible"
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse') setActive(-1)
        }}
      >
        {ticks.map((t) => (
          <g key={`${top}:${t}`} className="stat-fade">
            <line className={t === 0 ? 'base-line' : 'grid-line'} x1={axisWidth} x2={width} y1={y(t)} y2={y(t)} />
            <text x={axisWidth - 8} y={y(t) + 4} textAnchor="end">
              {axisLabel(t, metric)}
            </text>
          </g>
        ))}
        {current && (
          <rect
            className="band"
            data-moving={pointed.moving ? '' : undefined}
            x={axisWidth + slot * active}
            y={TOP}
            width={slot}
            height={base - TOP}
          />
        )}
        {columns.map((c, i) => {
          const x = center(i) - (barWidth - previousWidth - gap) / 2
          const labelled = (columns.length - 1 - i) % labelEvery === 0
          const labelX = Math.min(center(i), width - 16)
          return (
            <g key={c.from}>
              {previousShares[i] > 0 && previousWidth > 0 && (
                <path
                  className="bar"
                  data-previous=""
                  d={barPath(x - gap - previousWidth, previousWidth, y(previousShares[i] * top), base, 2)}
                />
              )}
              {shares[i] > 0 && (
                <path className="bar" data-today={c.isToday ? '' : undefined} d={barPath(x, barWidth, y(shares[i] * top), base, 4)} />
              )}
              {labelled && labelX - 18 >= axisWidth - 12 && (
                <text className="stat-fade" x={labelX} y={height - 5} textAnchor="middle">
                  {unit === 'month' ? shortMonth(c.from) : c.isToday ? 'Bugün' : shortDay(c.from)}
                </text>
              )}
              <rect
                fill="transparent"
                className={cn(c.value > 0 && 'cursor-pointer')}
                x={axisWidth + slot * i}
                y={0}
                width={slot}
                height={height}
                onPointerDown={(e) => {
                  touched.current = e.pointerType !== 'mouse'
                }}
                onPointerMove={(e) => {
                  if (e.pointerType === 'mouse') setActive(i)
                }}
                onClick={() => {
                  if (touched.current && active !== i) setActive(i)
                  else open(i)
                }}
              />
            </g>
          )
        })}
      </svg>
      <div
        ref={tip}
        role="status"
        data-moving={pointed.moving ? '' : undefined}
        style={{ left: tipLeft }}
        className={cn(
          'stat-tip pointer-events-none absolute top-0 z-10 min-w-37 rounded-lg bg-popover px-3 py-2 text-xs shadow-lg ring-1 ring-border',
          !current && 'opacity-0',
        )}
      >
        {current && (
          <>
            <p className="whitespace-nowrap text-muted-foreground">
              {columnLabel(current, unit)}
              {current.isToday && ' · sürüyor'}
            </p>
            <p className="mt-1 flex items-center gap-2 whitespace-nowrap">
              <i aria-hidden className="h-0.75 w-3 rounded-full bg-(--chart-main)" />
              <b className="text-sm font-bold tabular-nums">{metricValue(metric, current.value)}</b>
            </p>
            {showPrevious && current.previousDays && (
              <p className="flex items-center gap-2 whitespace-nowrap">
                <i aria-hidden className="h-0.75 w-3 rounded-full bg-(--chart-previous)" />
                <b className="font-semibold tabular-nums">{metricValue(metric, current.previous)}</b>
                <span className="text-muted-foreground">{daysLabel(current.previousDays)}</span>
              </p>
            )}
          </>
        )}
      </div>
    </div>
  )
}

function ChartTable({
  metric,
  unit,
  columns,
  compare,
}: {
  metric: StatisticsMetric
  unit: ReportUnit
  columns: Column[]
  /** Önceki dönem sütunu (grafikteki gibi, kutu işaretliyse) */
  compare: boolean
}) {
  return (
    <div
      // Kaydırılan bölge klavyeyle de kaydırılabilsin
      tabIndex={0}
      role="region"
      aria-label="Tablo"
      className="admin-rise -mx-3 -mt-4 -mb-3 max-h-80 overflow-auto outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:-mx-4"
    >
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-surface text-xs text-muted-foreground shadow-[inset_0_-1px_var(--border)]">
          <tr>
            <th scope="col" className="px-4 py-2 text-left font-medium">
              {unit === 'day' ? 'Gün' : 'Dönem'}
            </th>
            <th scope="col" className="px-4 py-2 text-right font-medium">
              {STATISTICS_METRIC_LABELS[metric]}
            </th>
            {compare && (
              <th scope="col" className="px-4 py-2 text-right font-medium">
                Önceki dönem
              </th>
            )}
          </tr>
        </thead>
        <tbody className="divide-y">
          {columns.toReversed().map((c) => (
            <tr key={c.from} className="admin-row hover:bg-muted/45">
              <td className="px-4 py-2">
                {columnLabel(c, unit)}
                {c.isToday && ' · bugün'}
              </td>
              <td className="px-4 py-2 text-right font-semibold whitespace-nowrap tabular-nums">{metricValue(metric, c.value)}</td>
              {compare && (
                <td className="px-4 py-2 text-right whitespace-nowrap tabular-nums">
                  {c.previousDays ? metricValue(metric, c.previous) : '—'}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
