import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { ArrowDownIcon, ArrowUpIcon, CalendarIcon } from 'lucide-react'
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
import { useCan } from '@/features/admin/can'
import { CsvButton } from '@/features/admin/csv-button'
import { dayRangeLabel } from '@/features/admin/days'
import { Check } from '@/features/admin/desk'
import { Breadcrumb, LoadError } from '@/features/admin/page-parts'
import { CountUp } from '@/features/admin/ui'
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
  const may = useCan()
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
    <>
      <Breadcrumb items={[{ label: 'Yönetim', to: '/yonetim' }, { label: 'Raporlar' }]} />
      <div className="dk dk-single">
        <section className="dk-main" aria-label="Raporlar">
          <header className="dk-head dk-tools dk-report-head">
            <h1>Raporlar</h1>
            <div className="dk-seg" role="group" aria-label="Tarih aralığı">
              {REPORT_PRESETS.map((p) => (
                <button key={p} type="button" aria-pressed={p === preset} onClick={() => choosePreset(p)}>
                  {REPORT_PRESET_LABELS[p]}
                </button>
              ))}
            </div>
            <DateRange
              key={data ? 'ready' : 'loading'}
              range={range}
              today={data?.today}
              onChange={(r) => update({ aralik: null, bas: r.from, bit: r.to })}
            />
            {may('statistics.export') && <CsvButton path={`/admin/statistics/export?${search}`} disabled={!data} />}
          </header>
          <div className="dk-body">
            {report.isError ? (
              <LoadError message={report.error.message} onRetry={() => void report.refetch()} />
            ) : !data ? (
              <div className="dk-loading" aria-busy="true" aria-label="Yükleniyor">
                <i />
                <i />
                <div>
                  <i />
                  <i />
                </div>
              </div>
            ) : (
              <div className="dk-report" data-stale={report.isPlaceholderData || undefined} aria-busy={report.isPlaceholderData}>
                <Summary data={data} metric={metric} onChange={(m) => update({ olcu: m === DEFAULT_METRIC ? null : METRIC_SLUGS[m] })} />
                <section aria-label="Grafik">
                  <header>
                    <h2>{title}</h2>
                    <label data-off={!data.previous.complete || undefined}>
                      <Check
                        checked={showPrevious}
                        disabled={!data.previous.complete}
                        onChange={(e) => update({ onceki: e.target.checked ? '1' : null })}
                      />
                      {data.previous.complete ? 'Önceki dönemle karşılaştır' : 'Önceki dönemin kaydı eksik'}
                    </label>
                    <div className="dk-seg" role="group" aria-label="Görünüm">
                      <button type="button" aria-pressed={!asTable} onClick={() => update({ gorunum: null })}>
                        Grafik
                      </button>
                      <button type="button" aria-pressed={asTable} onClick={() => update({ gorunum: 'tablo' })}>
                        Tablo
                      </button>
                    </div>
                    <Link to={metricHref(data, metric)} className="dk-btn">
                      {listLabel(data, metric)}
                    </Link>
                  </header>
                  <div className={asTable ? undefined : 'dk-plot'}>
                    <StatisticsChart
                      data={data}
                      metric={metric}
                      showPrevious={showPrevious}
                      asTable={asTable}
                      onTitle={onTitle}
                      onOpen={(from, to) => void navigate(metricHref(data, metric, { from, to }))}
                    />
                    {showPrevious && !asTable && (
                      <ul className="stat-chart stat-legend">
                        <li>
                          <i aria-hidden />
                          {dayRangeLabel(data.range.from, data.range.to)}
                        </li>
                        <li>
                          <i aria-hidden data-previous="" />
                          Önceki dönem, {dayRangeLabel(data.previous.from, data.previous.to)}
                        </li>
                      </ul>
                    )}
                  </div>
                </section>
                <DistributionBoxes data={data} />
              </div>
            )}
          </div>
        </section>
      </div>
    </>
  )
}

/** Ölçünün listesi, aynı günlerle */
const metricHref = (data: Statistics, metric: StatisticsMetric, range: DayRange = data.range) =>
  listHref(METRIC_LIST[metric], range.from, range.to)

/** Listenin satırı grafiğin saydığından farklıysa açılacak listenin sayısı da yazar: sipariş → paket, şikâyet → vaka (karar #96) */
function listLabel(data: Statistics, metric: StatisticsMetric): string {
  const total = (counts: Record<string, number>) => number(Object.values(counts).reduce((a, b) => a + b, 0))
  const list = METRIC_LIST[metric]
  if (list === 'orders') return `Listede aç (${total(data.packages)} paket)`
  return list === 'reports' ? `Listede aç (${total(data.cases)} vaka)` : 'Listede aç'
}

/** Adresteki özel aralık (`bas` + `bit`); bozuksa yok sayılır */
function readCustom(params: URLSearchParams): DayRange | null {
  const from = params.get('bas') ?? ''
  const to = params.get('bit') ?? ''
  return isIsoDay(from) && isIsoDay(to) && from <= to ? { from, to } : null
}

// ───────────────────────── Aralık ─────────────────────────

/** Sitenin ilk yılından eskisi elle yazılırken geçilen ara değerdir ("0002", "0202") */
const FIRST_YEAR = '2020'

/**
 * İki gün kutusu. Elle yazarken ara değerler uygulanmasın diye yazma bitince (0,7 sn), kutudan çıkınca ya da Enter'da uygulanır. Uçlar
 * ters düşerse değiştirilen uç geçerlidir, öteki ona uyar; aralık en çok 366 gün.
 */
function DateRange({
  range,
  today,
  onChange,
}: {
  range: DayRange | undefined
  today: string | undefined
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
    />
  )
  return (
    <span className="dk-days dk-input" role="group" aria-label="Özel aralık">
      <CalendarIcon aria-hidden />
      {field('from', 'Başlangıç')}
      <i aria-hidden>–</i>
      {field('to', 'Bitiş')}
    </span>
  )
}

// ───────────────────────── Özet ─────────────────────────

/** Beş özet: basılınca grafik o ölçüye geçer. Karşılaştırma nötr renkte: artış her ölçüde iyi değildir (ör. şikâyet). */
function Summary({ data, metric, onChange }: { data: Statistics; metric: StatisticsMetric; onChange: (m: StatisticsMetric) => void }) {
  return (
    <div role="group" aria-label="Özet" className="dk-kpis">
      {STATISTICS_METRICS.map((m) => (
        <button key={m} type="button" aria-pressed={m === metric} onClick={() => onChange(m)}>
          <span>{STATISTICS_METRIC_LABELS[m]}</span>
          <strong>
            <CountUp value={Math.round(sumOf(data.days, m))} format={(n) => metricValue(m, n)} highlight={false} />
          </strong>
          {data.previous.complete && (
            <small>
              <Change data={data} metric={m} />
            </small>
          )}
        </button>
      ))}
    </div>
  )
}

/** "↑ %21, önceki 100". Önceki sayı 10'dan küçükse yüzde yanıltır: fark yazılır. */
function Change({ data, metric }: { data: Statistics; metric: StatisticsMetric }) {
  const now = sumOf(data.days, metric)
  const before = sumOf(data.previousDays, metric)
  if (before === 0) return now > 0 ? 'önceki dönemde yok' : 'değişim yok'
  const difference = now - before
  if (difference === 0) return `aynı, önceki ${metricValue(metric, before)}`
  const Icon = difference > 0 ? ArrowUpIcon : ArrowDownIcon
  const amount = before >= 10 ? `%${number(Math.round((Math.abs(difference) / before) * 100))}` : metricValue(metric, Math.abs(difference))
  return (
    <>
      <Icon aria-hidden />
      <span className="sr-only">{difference > 0 ? 'arttı' : 'azaldı'} </span>
      {amount}, önceki {metricValue(metric, before)}
    </>
  )
}
