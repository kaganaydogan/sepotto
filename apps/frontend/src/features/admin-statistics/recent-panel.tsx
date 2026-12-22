import { Link } from 'react-router'
import { STATISTICS_METRIC_LABELS, type StatisticsDay, type StatisticsMetric } from '@sepotto/shared'
import { LoadError, Panel, PanelLink } from '@/features/admin/page-parts'
import { METRIC_SLUGS, number, sumOf } from './metrics'
import { useRecentStatistics } from './queries'
import './statistics.css'

const METRICS: StatisticsMetric[] = ['members', 'listings', 'orders', 'reports']
const WIDTH = 132
const HEIGHT = 30

/** Karar #94 · Genel bakış › Son 14 gün (yalnız yönetici): her satır raporun o ölçüsünü açar */
export function RecentPanel() {
  const recent = useRecentStatistics()
  const days = recent.data?.days
  return (
    <Panel title="Son 14 gün" action={<PanelLink to="/yonetim/raporlar">Raporlar</PanelLink>}>
      {recent.isError ? (
        <LoadError message={recent.error.message} onRetry={() => void recent.refetch()} />
      ) : (
        <ul className="divide-y" aria-busy={!days || undefined}>
          {METRICS.map((m) => (
            <li key={m}>
              <Link
                to={`/yonetim/raporlar?olcu=${METRIC_SLUGS[m]}`}
                className="grid grid-cols-[minmax(0,1fr)_auto_2.25rem] items-center gap-3 px-4 py-2.5 text-sm transition-colors hover:bg-muted/50 focus-visible:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset sm:px-5"
              >
                <span className="truncate">{STATISTICS_METRIC_LABELS[m]}</span>
                {days ? <MiniBars days={days} metric={m} /> : <span className="h-7.5 w-33 animate-pulse rounded bg-muted" />}
                <span className="text-right font-semibold tabular-nums">{days ? number(sumOf(days, m)) : ''}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}

function MiniBars({ days, metric }: { days: StatisticsDay[]; metric: StatisticsMetric }) {
  const max = Math.max(1, ...days.map((d) => d[metric]))
  const slot = WIDTH / days.length
  return (
    <svg aria-hidden width={WIDTH} height={HEIGHT} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="stat-mini block">
      {days.map((d, i) => {
        const h = d[metric] > 0 ? Math.max(2, (d[metric] / max) * (HEIGHT - 1)) : 1
        return (
          <rect
            key={d.day}
            data-today={i === days.length - 1 ? '' : undefined}
            x={i * slot}
            y={HEIGHT - h}
            width={slot - 2.4}
            height={h}
            rx={Math.min(1.5, h / 2)}
            opacity={d[metric] > 0 ? 1 : 0.35}
            style={{ animationDelay: `${i * 22}ms` }}
          />
        )
      })}
    </svg>
  )
}
