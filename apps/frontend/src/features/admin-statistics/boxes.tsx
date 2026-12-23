import { Link } from 'react-router'
import { REPORT_REASON_LABELS, type ReviewSpeed, type Statistics } from '@sepotto/shared'
import { CASE_ROWS, LISTING_ROWS, ORDER_STAGE_ROWS, type StatusRow } from '@/features/admin/status-rows'
import { listHref, number, percent, sumOf } from './metrics'

/** Dağılımlarda en çok bu kadar ana kategori; kalanı "Diğer kategoriler"de toplanır */
const CATEGORY_LIMIT = 6
const REASON_LIMIT = 3

const SPEED_LABELS: [ReviewSpeed, string][] = [
  ['sameDay', 'Aynı gün'],
  ['oneDay', '1 iş günü'],
  ['twoDays', '2 iş günü'],
  ['longer', 'Daha uzun'],
]

/**
 * Karar #94, #105 · Raporlar'ın dağılımları. Bağlantısı olan her sayı, aynı kayıtların süzülmüş listesini açar. Şikâyetler vaka,
 * siparişler paket sayılır (o listelerin satırı da odur); başlıkta şikâyet ve sipariş sayısı ayrıca yazar.
 */
export function DistributionBoxes({ data }: { data: Statistics }) {
  const { from, to } = data.range
  const listings = sumOf(data.days, 'listings')
  const orders = sumOf(data.days, 'orders')
  const reports = sumOf(data.days, 'reports')
  const packages = total(data.packages)
  const cases = total(data.cases)
  const { decisions, medianMinutes, speeds } = data.review
  const steps = data.memberSteps
  const shown = data.categories.slice(0, CATEGORY_LIMIT)
  const rest = data.categories.slice(CATEGORY_LIMIT).reduce((sum, c) => sum + c.count, 0)

  return (
    <div className="dk-dist">
      <Box title="Yeni ilanların durumu" note={`${number(listings)} ilan`} to={listHref('listings', from, to)}>
        <Rows rows={statusRows(LISTING_ROWS, data.listings, (r) => listHref('listings', from, to, { durum: r.slug }))} of={listings} />
      </Box>
      <Box title="Kategoriler" note="yeni ilana göre">
        <Rows
          rows={[
            ...shown.map((c) => ({ key: c.id, label: c.name, count: c.count, to: listHref('listings', from, to, { kategori: c.id }) })),
            ...(rest > 0 ? [{ key: 'diger', label: 'Diğer kategoriler', count: rest }] : []),
          ]}
          of={listings}
        />
      </Box>
      <Box
        title="Paketlerin durumu"
        note={`${number(orders)} siparişte ${number(packages)} paket`}
        to={listHref('orders', from, to)}
      >
        <Rows rows={statusRows(ORDER_STAGE_ROWS, data.packages, (r) => listHref('orders', from, to, { asama: r.slug }))} of={packages} />
      </Box>
      <Box title="Şikâyetler" note={`${number(reports)} şikâyet, ${number(cases)} vaka`} to={listHref('reports', from, to)}>
        <Rows rows={statusRows(CASE_ROWS, data.cases, (r) => listHref('reports', from, to, { durum: r.slug }))} of={cases} />
        {data.reasons.length > 0 && (
          <>
            <h4>En sık nedenler</h4>
            <Rows
              rows={data.reasons.slice(0, REASON_LIMIT).map((r) => ({ key: r.reason, label: REPORT_REASON_LABELS[r.reason], count: r.count }))}
              of={reports}
            />
          </>
        )}
      </Box>
      {/* Hedef onay kuyruğundakiyle aynı (1 iş günü). Ortanca: tek geciken ilan sonucu bozmaz. */}
      <Box
        title="İnceleme süresi"
        note={
          medianMinutes === null
            ? `${number(decisions)} karar`
            : `ortanca ${duration(medianMinutes)}, %${percent(speeds.sameDay + speeds.oneDay, decisions)} zamanında`
        }
      >
        <Rows rows={SPEED_LABELS.map(([key, label]) => ({ key, label, count: speeds[key] }))} of={decisions} none="Bu aralıkta karar verilmedi" />
      </Box>
      <Box title="Yeni üyelerin yaptıkları" note={`${number(steps.registered)} kayıt`} to={listHref('users', from, to)}>
        <Rows
          rows={[
            { key: 'kayit', label: 'Kaydoldu', count: steps.registered },
            { key: 'dogrulama', label: 'E-postasını doğruladı', count: steps.verified },
            { key: 'siparis', label: 'Sipariş verdi', count: steps.ordered },
            { key: 'ilan', label: 'İlan verdi', count: steps.listed },
          ]}
          of={steps.registered}
        />
      </Box>
    </div>
  )
}

const total = (counts: Record<string, number>) => Object.values(counts).reduce((a, b) => a + b, 0)

interface Row {
  key: string
  label: string
  count: number
  to?: string
}

const statusRows = <K extends string>(rows: StatusRow<K>[], counts: Record<K, number>, href: (r: StatusRow<K>) => string): Row[] =>
  rows.map((r) => ({ key: r.key, label: r.label, count: counts[r.key], to: href(r) }))

function Box({ title, note, to, children }: { title: string; note: string; to?: string; children: React.ReactNode }) {
  return (
    <section aria-label={title}>
      <h3>
        {title} {to ? <Link to={to}>{note}</Link> : <small>{note}</small>}
      </h3>
      {children}
    </section>
  )
}

/** Ad, sayı, oran; adın arkasındaki zemin en büyük satıra göre uzunluk */
function Rows({ rows, of, none = 'Bu aralıkta kayıt yok' }: { rows: Row[]; of: number; none?: string }) {
  if (of === 0) return <p>{none}</p>
  const most = Math.max(1, ...rows.map((r) => r.count))
  return (
    <ul>
      {rows.map((r) => {
        const body = (
          <>
            <span>
              <i aria-hidden style={{ width: `${(r.count / most) * 100}%` }} />
              <span>{r.label}</span>
            </span>
            <b>{number(r.count)}</b>
            <small>%{percent(r.count, of)}</small>
          </>
        )
        return <li key={r.key}>{r.to && r.count > 0 ? <Link to={r.to}>{body}</Link> : <div data-none={r.count === 0 || undefined}>{body}</div>}</li>
      })}
    </ul>
  )
}

/** "45 dk", "4 saat", "3 gün" */
function duration(minutes: number): string {
  if (minutes < 60) return `${Math.max(1, Math.round(minutes))} dk`
  const hours = Math.round(minutes / 60)
  return hours < 48 ? `${hours} saat` : `${Math.round(hours / 24)} gün`
}
