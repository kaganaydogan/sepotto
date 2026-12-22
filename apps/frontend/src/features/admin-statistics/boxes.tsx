import { Link } from 'react-router'
import { REPORT_REASON_LABELS, type ReviewSpeed, type Statistics } from '@sepotto/shared'
import { Panel, PanelLink } from '@/features/admin/page-parts'
import { CASE_ROWS, LISTING_ROWS, ORDER_STAGE_ROWS, type StatusRow } from '@/features/admin/status-rows'
import { cn } from '@/lib/utils'
import { listHref, number, percent, sumOf } from './metrics'
import './statistics.css'

/** Dağılım kutularında en çok bu kadar ana kategori; kalanı "Diğer kategoriler"de toplanır */
const CATEGORY_LIMIT = 6
const REASON_LIMIT = 3

const SPEED_LABELS: [ReviewSpeed, string][] = [
  ['sameDay', 'Aynı gün'],
  ['oneDay', '1 iş günü'],
  ['twoDays', '2 iş günü'],
  ['longer', 'Daha uzun'],
]

/**
 * Karar #94 · Raporlar'ın dağılım kutuları. Bağlantısı olan her sayı, aynı kayıtların süzülmüş listesini açar. Şikâyetler vaka, siparişler
 * paket sayılır (o listelerin satırı da odur); başlıkta şikâyet ve sipariş sayısı ayrıca yazar.
 */
export function DistributionBoxes({ data }: { data: Statistics }) {
  const { from, to } = data.range
  const listings = sumOf(data.days, 'listings')
  const packages = total(data.packages)
  const cases = total(data.cases)
  const reports = sumOf(data.days, 'reports')
  const shown = data.categories.slice(0, CATEGORY_LIMIT)
  const rest = data.categories.slice(CATEGORY_LIMIT).reduce((sum, c) => sum + c.count, 0)
  const most = Math.max(rest, ...shown.map((c) => c.count))
  // Şikâyetler listesinde "Tümü" sekmesi yok: "Tümü" kaydı olan ilk sekmeyi açar
  const firstCase = CASE_ROWS.find((r) => data.cases[r.key] > 0)

  return (
    <div className="grid grid-cols-1 gap-4 @2xl:grid-cols-2 @5xl:grid-cols-3">
      <Panel
        title="İlanlar"
        hint={`${number(listings)} yeni ilan`}
        action={listings > 0 && <PanelLink to={listHref('listings', from, to)}>Tümü</PanelLink>}
      >
        <StatusRows
          label="Yeni ilanların durumu"
          rows={LISTING_ROWS}
          counts={data.listings}
          href={(r) => listHref('listings', from, to, { durum: r.slug })}
        />
      </Panel>

      <Panel title="Kategoriler" hint="yeni ilana göre">
        {listings === 0 ? (
          <None />
        ) : (
          <ul className="py-1.5">
            {shown.map((c) => (
              <Bar
                key={c.id}
                label={c.name}
                count={c.count}
                of={listings}
                width={percent(c.count, most)}
                to={listHref('listings', from, to, { kategori: c.id })}
              />
            ))}
            {rest > 0 && <Bar label="Diğer kategoriler" count={rest} of={listings} width={percent(rest, most)} />}
          </ul>
        )}
      </Panel>

      <Panel
        title="Siparişler"
        hint={`${number(sumOf(data.days, 'orders'))} sipariş · ${number(packages)} paket`}
        action={packages > 0 && <PanelLink to={listHref('orders', from, to)}>Tümü</PanelLink>}
      >
        <StatusRows
          label="Paketlerin aşaması"
          rows={ORDER_STAGE_ROWS}
          counts={data.packages}
          href={(r) => listHref('orders', from, to, { asama: r.slug })}
        />
      </Panel>

      <Panel
        title="Şikâyetler"
        hint={`${number(reports)} şikâyet · ${number(cases)} vaka`}
        action={firstCase && <PanelLink to={listHref('reports', from, to, { durum: firstCase.slug })}>Tümü</PanelLink>}
      >
        <StatusRows
          label="Vakaların sonucu"
          rows={CASE_ROWS}
          counts={data.cases}
          href={(r) => listHref('reports', from, to, { durum: r.slug })}
        />
        {data.reasons.length > 0 && (
          <div className="border-t">
            <h3 className="px-4 pt-3 pb-1 text-xs font-medium text-muted-foreground sm:px-5">En sık nedenler</h3>
            <ul className="divide-y">
              {data.reasons.slice(0, REASON_LIMIT).map((r) => (
                <li key={r.reason} className={ROW}>
                  <span className="min-w-0 flex-1 truncate">{REPORT_REASON_LABELS[r.reason]}</span>
                  <Figures count={r.count} of={reports} />
                </li>
              ))}
            </ul>
          </div>
        )}
      </Panel>

      <ReviewBox review={data.review} />
      <MembersBox steps={data.memberSteps} />
    </div>
  )
}

const total = (counts: Record<string, number>) => Object.values(counts).reduce((a, b) => a + b, 0)

const ROW = 'flex min-h-10.5 items-center gap-2.5 px-4 py-2 text-sm sm:px-5'
const ROW_LINK =
  'transition-colors hover:bg-muted/50 focus-visible:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset'

const None = ({ text = 'Bu aralıkta kayıt yok' }: { text?: string }) => (
  <p className="px-4 py-6 text-sm text-muted-foreground sm:px-5">{text}</p>
)

function Figures({ count, of }: { count: number; of: number }) {
  return (
    <span className="flex shrink-0 items-baseline tabular-nums">
      <span className="font-semibold">{number(count)}</span>
      <span className="w-10.5 text-right text-xs text-muted-foreground">%{percent(count, of)}</span>
    </span>
  )
}

/** Durum dağılımı: tek şerit + satırlar (renk yalnız işaret; adı ve sayısı yanında) */
function StatusRows<K extends string>({
  label,
  rows,
  counts,
  href,
}: {
  label: string
  rows: StatusRow<K>[]
  counts: Record<K, number>
  href: (row: StatusRow<K>) => string
}) {
  const sum = total(counts)
  if (sum === 0) return <None />
  return (
    <>
      <div
        role="img"
        aria-label={`${label}: ${rows.map((r) => `${r.label} ${counts[r.key]}`).join(', ')}`}
        className="mx-4 mt-3.5 mb-1.5 flex h-2 gap-0.5 overflow-hidden rounded-full sm:mx-5"
      >
        {rows
          .filter((r) => counts[r.key] > 0)
          .map((r) => (
            <span key={r.key} className={cn('admin-fill stat-share min-w-0.75', r.swatch)} style={{ flex: `${counts[r.key]} 0 0` }} />
          ))}
      </div>
      <ul className="divide-y">
        {rows.map((r) => {
          const body = (
            <>
              <span aria-hidden className={cn('size-2 shrink-0 rounded-[2px]', r.swatch)} />
              <span className="min-w-0 flex-1 truncate">{r.label}</span>
              <Figures count={counts[r.key]} of={sum} />
            </>
          )
          return (
            <li key={r.key}>
              {counts[r.key] > 0 ? (
                <Link to={href(r)} className={cn(ROW, ROW_LINK)}>
                  {body}
                </Link>
              ) : (
                <div className={ROW}>{body}</div>
              )}
            </li>
          )
        })}
      </ul>
    </>
  )
}

/** Ad + sayı + altında oran çubuğu */
function Bar({ label, count, of, width, to }: { label: string; count: number; of: number; width: number; to?: string }) {
  const body = (
    <>
      <span className="flex items-baseline gap-2.5">
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <Figures count={count} of={of} />
      </span>
      <span aria-hidden className="mt-1.5 block h-2 overflow-hidden rounded-[2px] bg-muted">
        <span className="admin-fill stat-share block h-full rounded-r-[4px] bg-primary" style={{ width: `${width}%` }} />
      </span>
    </>
  )
  const box = 'block px-4 pt-2 pb-2.5 text-sm sm:px-5'
  return (
    <li>
      {to ? (
        <Link to={to} className={cn(box, ROW_LINK)}>
          {body}
        </Link>
      ) : (
        <div className={box}>{body}</div>
      )}
    </li>
  )
}

/** "45 dk", "4 saat", "3 gün" */
function duration(minutes: number): string {
  if (minutes < 60) return `${Math.max(1, Math.round(minutes))} dk`
  const hours = Math.round(minutes / 60)
  return hours < 48 ? `${hours} saat` : `${Math.round(hours / 24)} gün`
}

/** İnceleme süresi: onaya geliş → karar. Hedef onay kuyruğundakiyle aynı (1 iş günü). Ortanca: tek geciken ilan sonucu bozmaz. */
function ReviewBox({ review }: { review: Statistics['review'] }) {
  const { decisions, medianMinutes, speeds } = review
  const most = Math.max(...Object.values(speeds))
  return (
    <Panel title="İnceleme süresi" hint={`${number(decisions)} karar`}>
      {decisions === 0 || medianMinutes === null ? (
        <None text="Bu aralıkta karar verilmedi" />
      ) : (
        <>
          <dl className="grid grid-cols-2 divide-x border-b">
            <BigFigure label="Ortanca bekleme" value={duration(medianMinutes)} />
            <BigFigure label="Hedefte · 1 iş günü" value={`%${percent(speeds.sameDay + speeds.oneDay, decisions)}`} />
          </dl>
          <ul className="py-1.5">
            {SPEED_LABELS.map(([key, label]) => (
              <Bar key={key} label={label} count={speeds[key]} of={decisions} width={percent(speeds[key], most)} />
            ))}
          </ul>
        </>
      )}
    </Panel>
  )
}

function BigFigure({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col-reverse justify-end px-4 py-3 sm:px-5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-2xl font-bold tracking-[-0.035em] tabular-nums">{value}</dd>
    </div>
  )
}

/** Aralıkta kaydolan üyeler bugüne kadar ne yaptı */
function MembersBox({ steps }: { steps: Statistics['memberSteps'] }) {
  const rows: [string, number][] = [
    ['Kaydoldu', steps.registered],
    ['E-postasını doğruladı', steps.verified],
    ['Sipariş verdi', steps.ordered],
    ['İlan verdi', steps.listed],
  ]
  return (
    <Panel title="Yeni üyeler" hint={`${number(steps.registered)} kayıt`}>
      {steps.registered === 0 ? (
        <None />
      ) : (
        <ul className="py-1.5">
          {rows.map(([label, count]) => (
            <Bar key={label} label={label} count={count} of={steps.registered} width={percent(count, steps.registered)} />
          ))}
        </ul>
      )}
    </Panel>
  )
}
