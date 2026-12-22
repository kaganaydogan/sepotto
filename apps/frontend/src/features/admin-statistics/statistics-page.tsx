import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import {
  REPORT_DEFAULT_PRESET,
  REPORT_MAX_DAYS,
  REPORT_PRESETS,
  REPORT_PRESET_LABELS,
  STATISTICS_METRICS,
  STATISTICS_METRIC_LABELS,
  addDays,
  daysInRange,
  isIsoDay,
  type DayRange,
  type ReportPreset,
  type Statistics,
  type StatisticsMetric,
} from '@sepotto/shared'
import { Checkbox } from '@/components/ui/checkbox'
import { CsvButton } from '@/features/admin/csv-button'
import { dayRangeLabel } from '@/features/admin/days'
import { Breadcrumb, LoadError, PageHeader, PanelLink } from '@/features/admin/page-parts'
import { CountUp } from '@/features/admin/ui'
import { cn } from '@/lib/utils'
import { DistributionBoxes } from './boxes'
import { StatisticsChart } from './chart'
import { METRIC_LIST, METRIC_SLUGS, listHref, metricValue, number, sumOf } from './metrics'
import { useStatistics } from './queries'

const DEFAULT_METRIC: StatisticsMetric = 'listings'

/**
 * Karar #94 · Yönetim › Raporlar (yalnız Sistem Yöneticisi). Üstte aralık, beş özet (basılınca grafiği o ölçüye çevirir), grafik / tablo ve
 * dağılımlar. Her sayı aynı kayıtların süzülmüş listesini açar. Seçimler adreste: `aralik` ya da `bas` + `bit`, `olcu`, `onceki`, `gorunum`.
 */
export function AdminStatisticsPage() {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const custom = readCustom(params)
  const preset = custom ? null : (REPORT_PRESETS.find((p) => p === params.get('aralik')) ?? REPORT_DEFAULT_PRESET)
  const metric = STATISTICS_METRICS.find((m) => METRIC_SLUGS[m] === params.get('olcu')) ?? DEFAULT_METRIC
  const wantsPrevious = params.get('onceki') === '1'
  const asTable = params.get('gorunum') === 'tablo'
  const search = custom ? `from=${custom.from}&to=${custom.to}` : `aralik=${preset}`
  const report = useStatistics(search)
  const data = report.data
  const [title, setTitle] = useState('')
  const onTitle = useCallback((t: string) => setTitle(t), [])

  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v)
      else next.delete(k)
    }
    setParams(next, { replace: true, preventScrollReset: true })
  }
  const choosePreset = (p: ReportPreset) => update({ aralik: p === REPORT_DEFAULT_PRESET ? null : p, bas: null, bit: null })

  // Özel aralık adresten hemen yazılır; hazır aralığın günleri sunucudan (sunucunun bugünü)
  const range = custom ?? data?.range
  const showPrevious = wantsPrevious && !!data?.previous.complete

  return (
    <div className="@container space-y-5">
      <Breadcrumb items={[{ label: 'Yönetim', to: '/yonetim' }, { label: 'Raporlar' }]} />
      <PageHeader
        title="Raporlar"
        description={
          data ? (
            <>
              {dayRangeLabel(data.range.from, data.range.to)}
              {data.previous.complete
                ? ` · önceki dönem ${dayRangeLabel(data.previous.from, data.previous.to)}`
                : ' · önceki dönem kaydı eksik'}
            </>
          ) : (
            <span className="inline-block h-4 w-72 max-w-full animate-pulse rounded bg-muted align-middle" />
          )
        }
      >
        <CsvButton path={`/admin/statistics/export?${search}`} disabled={!data} />
      </PageHeader>

      <div className="flex flex-col gap-3 @3xl:flex-row @3xl:flex-wrap @3xl:items-center">
        <Segments
          label="Tarih aralığı"
          options={REPORT_PRESETS.map((p) => ({ key: p, label: REPORT_PRESET_LABELS[p] }))}
          value={preset}
          onChange={choosePreset}
        />
        <DateRange
          key={data ? 'ready' : 'loading'}
          range={range}
          today={data?.today}
          custom={!!custom}
          onChange={(r) => update({ aralik: null, bas: r.from, bit: r.to })}
        />
      </div>

      {report.isError ? (
        <section className="admin-box">
          <LoadError message={report.error.message} onRetry={() => void report.refetch()} />
        </section>
      ) : !data ? (
        <Skeleton />
      ) : (
        <div className={cn('space-y-5 transition-opacity', report.isPlaceholderData && 'opacity-60')} aria-busy={report.isPlaceholderData}>
          <Summary data={data} metric={metric} onChange={(m) => update({ olcu: m === DEFAULT_METRIC ? null : METRIC_SLUGS[m] })} />

          <section aria-label="Grafik" className="min-w-0 admin-box">
            <header className="flex min-h-12 flex-wrap items-center gap-x-3.5 gap-y-2 border-b px-4 py-2">
              <h2 className="flex-1 text-[0.9375rem] font-semibold whitespace-nowrap">{title}</h2>
              <div className="order-1 @xl:order-3">
                <PanelLink to={metricHref(data, metric)}>{`Listede aç${listUnit(data, metric)}`}</PanelLink>
              </div>
              <div className="order-2 flex basis-full items-center justify-between gap-3.5 @xl:basis-auto">
                <label
                  className={cn(
                    'flex items-center gap-2 text-[0.8125rem]',
                    data.previous.complete ? 'cursor-pointer' : 'cursor-default text-muted-foreground',
                  )}
                >
                  <Checkbox
                    checked={showPrevious}
                    disabled={!data.previous.complete}
                    onCheckedChange={(v) => update({ onceki: v === true ? '1' : null })}
                  />
                  Önceki dönem
                </label>
                <Segments
                  small
                  label="Görünüm"
                  options={[
                    { key: 'grafik', label: 'Grafik' },
                    { key: 'tablo', label: 'Tablo' },
                  ]}
                  value={asTable ? 'tablo' : 'grafik'}
                  onChange={(v) => update({ gorunum: v === 'tablo' ? v : null })}
                />
              </div>
            </header>
            <div className="overflow-hidden rounded-b-xl px-3 pt-4 pb-3 sm:px-4">
              <StatisticsChart
                data={data}
                metric={metric}
                showPrevious={showPrevious}
                asTable={asTable}
                onTitle={onTitle}
                onOpen={(from, to) => void navigate(metricHref(data, metric, { from, to }))}
              />
              {showPrevious && !asTable && (
                <ul className="stat-chart admin-rise mt-2.5 flex flex-wrap gap-x-4.5 gap-y-1 text-xs text-muted-foreground">
                  <li className="flex items-center gap-2">
                    <i aria-hidden className="size-2.5 rounded-[2px] bg-(--chart-main)" />
                    {dayRangeLabel(data.range.from, data.range.to)}
                  </li>
                  <li className="flex items-center gap-2">
                    <i aria-hidden className="size-2.5 rounded-[2px] bg-(--chart-previous)" />
                    Önceki dönem · {dayRangeLabel(data.previous.from, data.previous.to)}
                  </li>
                </ul>
              )}
            </div>
          </section>

          <DistributionBoxes data={data} />
        </div>
      )}
    </div>
  )
}

/** Ölçünün listesi, aynı günlerle */
const metricHref = (data: Statistics, metric: StatisticsMetric, range: DayRange = data.range) =>
  listHref(METRIC_LIST[metric], range.from, range.to)

/** Listenin satırı grafiğin saydığından farklıysa açılacak listenin sayısı: sipariş → paket, şikâyet → vaka (karar #96) */
function listUnit(data: Statistics, metric: StatisticsMetric): string {
  const total = (counts: Record<string, number>) => number(Object.values(counts).reduce((a, b) => a + b, 0))
  const list = METRIC_LIST[metric]
  if (list === 'orders') return ` · ${total(data.packages)} paket`
  return list === 'reports' ? ` · ${total(data.cases)} vaka` : ''
}

/** Adresteki özel aralık (`bas` + `bit`); bozuksa yok sayılır */
function readCustom(params: URLSearchParams): DayRange | null {
  const from = params.get('bas') ?? ''
  const to = params.get('bit') ?? ''
  return isIsoDay(from) && isIsoDay(to) && from <= to ? { from, to } : null
}

// ───────────────────────── Aralık ─────────────────────────

/** Seçenek kapsülü (sekmelerle aynı görünüm); seçim sayfayı değiştirmediği için bağlantı değil düğme */
function Segments<K extends string>({
  label,
  options,
  value,
  onChange,
  small = false,
}: {
  label: string
  options: { key: K; label: string }[]
  value: K | null
  onChange: (key: K) => void
  small?: boolean
}) {
  const box = useRef<HTMLDivElement>(null)
  const pill = useRef<HTMLSpanElement>(null)
  const placed = useRef(false)
  // Seçili hap: ilk çizimde yerinde, seçim değişince kayarak; genişlik değişince (yazı tipi, ekran) yeniden ölçülür
  useLayoutEffect(() => {
    const el = box.current
    const p = pill.current
    if (!el || !p) return
    const place = (animate: boolean) => {
      const on = el.querySelector<HTMLElement>('[aria-pressed=true]')
      p.style.opacity = on ? '1' : '0'
      if (!on) {
        placed.current = false
        return
      }
      if (!animate || !placed.current) p.style.transition = 'none'
      p.style.width = `${on.offsetWidth}px`
      p.style.transform = `translateX(${on.offsetLeft}px)`
      void p.offsetWidth
      p.style.transition = ''
      placed.current = true
      // Telefonda yana kayan kapsülde seçili öğe görünür kalsın (sayfayı kaydırmadan)
      if (on.offsetLeft < el.scrollLeft || on.offsetLeft + on.offsetWidth > el.scrollLeft + el.clientWidth) {
        el.scrollTo({ left: on.offsetLeft - el.clientWidth / 2 + on.offsetWidth / 2, behavior: animate ? 'smooth' : 'auto' })
      }
    }
    place(true)
    let started = false
    const observer = new ResizeObserver(() => {
      if (started) place(false)
      started = true
    })
    for (const item of el.children) if (item !== p) observer.observe(item)
    return () => observer.disconnect()
  }, [value])

  return (
    <div
      ref={box}
      role="group"
      aria-label={label}
      className="relative flex w-fit max-w-full gap-0.5 overflow-x-auto rounded-full bg-muted p-1 [scrollbar-width:none]"
    >
      <span ref={pill} aria-hidden className="admin-tabs-pill absolute inset-y-1 left-0 rounded-full bg-card opacity-0" />
      {options.map((o) => (
        <button
          key={o.key}
          type="button"
          aria-pressed={o.key === value}
          onClick={() => onChange(o.key)}
          className={cn(
            'relative shrink-0 rounded-full text-[0.8125rem] font-medium whitespace-nowrap text-foreground/70 transition-colors hover:text-foreground',
            'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset',
            'aria-pressed:font-semibold aria-pressed:text-foreground',
            small ? 'h-7 px-2.5' : 'h-9 px-3.5 md:h-8',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** Sitenin ilk yılından eskisi elle yazılırken geçilen ara değerdir ("0002", "0202") */
const FIRST_YEAR = '2020'

/**
 * İki gün kutusu. Elle yazarken ara değerler uygulanmasın diye yazma bitince (0,7 sn), kutudan çıkınca ya da Enter'da uygulanır. Uçlar
 * ters düşerse değiştirilen uç geçerlidir, öteki ona uyar; aralık en çok 366 gün.
 */
function DateRange({
  range,
  today,
  custom,
  onChange,
}: {
  range: DayRange | undefined
  today: string | undefined
  custom: boolean
  onChange: (range: DayRange) => void
}) {
  const [draft, setDraft] = useState<{ side: 'from' | 'to'; value: string } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  const apply = (d: { side: 'from' | 'to'; value: string } | null) => {
    clearTimeout(timer.current)
    setDraft(null)
    if (!d || !range || !today || !isIsoDay(d.value) || d.value < FIRST_YEAR || d.value === range[d.side]) return
    const value = d.value > today ? today : d.value
    const next = { ...range, [d.side]: value }
    if (d.side === 'from') {
      const longest = addDays(value, REPORT_MAX_DAYS - 1)
      if (next.to < value) next.to = value
      else if (daysInRange(value, next.to) > REPORT_MAX_DAYS) next.to = longest
    } else {
      const longest = addDays(value, 1 - REPORT_MAX_DAYS)
      if (next.from > value) next.from = value
      else if (daysInRange(next.from, value) > REPORT_MAX_DAYS) next.from = longest
    }
    onChange(next)
  }
  const field = (side: 'from' | 'to', label: string) => (
    <input
      type="date"
      aria-label={label}
      value={draft?.side === side ? draft.value : (range?.[side] ?? '')}
      max={today}
      disabled={!range || !today}
      onChange={(e) => {
        const d = { side, value: e.target.value }
        setDraft(d)
        clearTimeout(timer.current)
        timer.current = setTimeout(() => apply(d), 700)
      }}
      onBlur={() => apply(draft)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') apply(draft)
      }}
      className={cn(
        'h-9 w-full min-w-0 rounded-md border border-input bg-card px-2 text-sm tabular-nums outline-none @3xl:w-auto',
        'focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50',
        custom && 'border-primary',
      )}
    />
  )
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 @3xl:flex">
      {field('from', 'Başlangıç')}
      <span aria-hidden className="text-muted-foreground">
        –
      </span>
      {field('to', 'Bitiş')}
    </div>
  )
}

// ───────────────────────── Özet ─────────────────────────

/** Beş özet: basılınca grafik o ölçüye geçer. Karşılaştırma nötr renkte: artış her ölçüde iyi değildir (ör. şikâyet). */
function Summary({ data, metric, onChange }: { data: Statistics; metric: StatisticsMetric; onChange: (m: StatisticsMetric) => void }) {
  return (
    <div
      role="group"
      aria-label="Özet"
      className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border @xl:grid-cols-6 @4xl:grid-cols-5"
    >
      {STATISTICS_METRICS.map((m, i) => {
        const selected = m === metric
        return (
          <button
            key={m}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange(m)}
            className={cn(
              'relative min-w-0 bg-card px-3 py-3 text-left @xs:px-4 transition-colors hover:bg-surface aria-pressed:bg-surface',
              'after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:origin-left after:scale-x-0 after:bg-primary after:transition-transform after:duration-300 aria-pressed:after:scale-x-100',
              'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset',
              i === 4 && '@max-xl:col-span-2',
              i < 3 ? '@xl:col-span-2 @4xl:col-span-1' : '@xl:col-span-3 @4xl:col-span-1',
            )}
          >
            <span className="block text-[0.8125rem] font-medium text-muted-foreground">{STATISTICS_METRIC_LABELS[m]}</span>
            <strong className="mt-0.5 block truncate text-lg font-bold @xs:text-2xl tracking-[-0.035em] text-brand-deep tabular-nums dark:text-foreground">
              <CountUp value={Math.round(sumOf(data.days, m))} format={(n) => metricValue(m, n)} highlight={false} />
            </strong>
            {data.previous.complete && (
              <span className="mt-px block text-xs break-words text-muted-foreground">
                <Change data={data} metric={m} />
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}

/** "▲ %21 · önceki 100". Önceki sayı 10'dan küçükse yüzde yanıltır: fark yazılır. */
function Change({ data, metric }: { data: Statistics; metric: StatisticsMetric }) {
  const now = sumOf(data.days, metric)
  const before = sumOf(data.previousDays, metric)
  if (before === 0) return now > 0 ? 'önceki dönemde yok' : 'değişim yok'
  const difference = now - before
  if (difference === 0) return `aynı · önceki ${metricValue(metric, before)}`
  const up = difference > 0
  const amount = before >= 10 ? `%${number(Math.round((Math.abs(difference) / before) * 100))}` : metricValue(metric, Math.abs(difference))
  return (
    <>
      <b className="font-semibold text-foreground">
        <span className="sr-only">{up ? 'arttı' : 'azaldı'} </span>
        <svg aria-hidden viewBox="0 0 10 10" className="mr-1 inline-block size-2.25 align-baseline">
          <path fill="currentColor" d={up ? 'M5 1.5 9 8H1z' : 'M5 8.5 1 2h8z'} />
        </svg>
        {amount}
      </b>{' '}
      · önceki {metricValue(metric, before)}
    </>
  )
}

function Skeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Yükleniyor">
      <div className="h-24 animate-pulse rounded-xl border bg-card" />
      <div className="h-86 animate-pulse admin-box" />
      <div className="grid grid-cols-1 gap-4 @2xl:grid-cols-2 @5xl:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="h-72 animate-pulse admin-box" />
        ))}
      </div>
    </div>
  )
}
