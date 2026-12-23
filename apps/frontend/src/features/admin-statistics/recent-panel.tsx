import { useState } from 'react'
import { Link } from 'react-router'
import { STATISTICS_METRIC_LABELS, type StatisticsDay, type StatisticsMetric } from '@sepotto/shared'
import { shortDay, weekdayDay } from '@/features/admin/days'
import { SelectBox } from '@/features/admin/desk'
import { LoadError } from '@/features/admin/page-parts'
import { METRIC_LIST, METRIC_SLUGS, listHref, number, sumOf } from './metrics'
import { useRecentStatistics } from './queries'

const METRICS: StatisticsMetric[] = ['orders', 'members', 'listings', 'reports']

/** Eksenin üst sınırı: ortası da tam sayı olan en yakın değer */
const niceMax = (n: number) =>
  [2, 4, 6, 8, 10, 20, 40, 60, 80, 100, 200, 400, 600, 800, 1000].find((s) => s >= n) ?? Math.ceil(n / 1000) * 1000

/** Karar #94, #105 · Genel bakış › son 14 gün: seçilen ölçü günlük çubuklarla; çubuk o günün listesini açar */
export function RecentPanel() {
  const [metric, setMetric] = useState<StatisticsMetric>('orders')
  const recent = useRecentStatistics()
  const days = recent.data?.days
  return (
    <section aria-label="Son 14 gün">
      <h3 className="dk-band">
        <SelectBox aria-label="Ölçü" value={metric} onChange={(e) => setMetric(e.target.value as StatisticsMetric)}>
          {METRICS.map((m) => (
            <option key={m} value={m}>
              {STATISTICS_METRIC_LABELS[m]}
            </option>
          ))}
        </SelectBox>
        <span>son 14 gün{days && `: ${number(sumOf(days, metric))}`}</span>
        <Link to={`/yonetim/raporlar?olcu=${METRIC_SLUGS[metric]}`}>Raporlar</Link>
      </h3>
      {recent.isError && !days ? (
        <LoadError message={recent.error.message} onRetry={() => void recent.refetch()} />
      ) : (
        <Bars key={metric} days={days} metric={metric} />
      )}
    </section>
  )
}

function Bars({ days, metric }: { days: StatisticsDay[] | undefined; metric: StatisticsMetric }) {
  const max = niceMax(Math.max(2, ...(days ?? []).map((d) => d[metric])))
  return (
    <div className="dk-bars" aria-busy={!days || undefined}>
      <div aria-hidden>
        <span>{number(max)}</span>
        <span>{number(max / 2)}</span>
        <span>0</span>
      </div>
      <ol>
        {days?.map((d, i) => (
          <li key={d.day}>
            <Link to={listHref(METRIC_LIST[metric], d.day, d.day)} aria-label={`${weekdayDay(d.day)}: ${number(d[metric])}`}>
              <i style={{ height: `${(d[metric] / max) * 100}%`, animationDelay: `${i * 22}ms` }} />
              <em aria-hidden>
                {number(d[metric])}
                <small>{shortDay(d.day)}</small>
              </em>
            </Link>
            <span aria-hidden>{i % 2 === 1 ? Number(d.day.slice(8)) : '\u00a0'}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}
