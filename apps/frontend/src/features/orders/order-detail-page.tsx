import { useState } from 'react'
import { Link, useParams } from 'react-router'
import type { BuyerPackageView } from '@sepotto/shared'
import { ApiRequestError } from '@/lib/api'
import { SALES_LINK } from '@/app/layouts/legal-links'
import { useOrder } from '@/features/checkout/queries'
import { PackageDialog, type DialogTarget, type PackageDialogKind } from './package-dialog'
import { Timeline } from './package-parts'
import { BuyerPackage } from './my-orders-page'
import { Crumb, EmptyState, LoadError, PageHead } from '@/components/list-page'
import { dayTime, tl } from './format'

/*
 * Sipariş ayrıntısı (karar #86). Yalnız alıcısı açar (başkasının siparişi ve olmayan numara aynı "bulunamadı").
 * Solda paketler (durum, ürünler, geçmiş, düğmeler), sağda teslimat adresi ve ödeme özeti.
 */

const CARD_NAMES: Record<string, string> = { VISA: 'Visa', MASTERCARD: 'Mastercard', TROY: 'Troy' }

export function OrderDetailPage() {
  const { no } = useParams()
  const valid = !!no && /^SP-\d{8}$/.test(no)
  const order = useOrder(valid ? no : undefined)
  const [dialog, setDialog] = useState<{ target: DialogTarget | null; open: boolean }>({ target: null, open: false })
  const open = (kind: PackageDialogKind, pkg: BuyerPackageView) => setDialog({ target: { kind, pkg, key: Date.now() }, open: true })

  const notFound = !valid || (order.error instanceof ApiRequestError && order.error.status === 404)
  const o = order.data
  const crumbs = (
    <>
      <Crumb to="/siparislerim">Siparişlerim</Crumb>
      <Crumb>{valid ? no : 'Sipariş'}</Crumb>
    </>
  )

  if (notFound) {
    return (
      <div className="pb-16">
        <PageHead crumbs={crumbs} title="Sipariş bulunamadı" />
        <EmptyState title="Bu sipariş bulunamadı" action="Siparişlerime dön" to="/siparislerim" />
      </div>
    )
  }

  const a = o?.shippingAddress
  return (
    <div className="pb-16">
      <PageHead
        crumbs={crumbs}
        title={`Sipariş ${no}`}
        sub={
          o && (
            <>
              {dayTime(o.createdAt)} · {o.packages.length} paket ·{' '}
              <b className="font-semibold text-foreground tabular-nums">{tl(o.total)}</b>
            </>
          )
        }
      />
      {order.isPending ? (
        <div aria-hidden className="h-80 animate-pulse rounded-[0.625rem] border bg-card" />
      ) : order.isError || !o || !a ? (
        <LoadError what="Sipariş" onRetry={() => void order.refetch()} busy={order.isFetching} />
      ) : (
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="grid min-w-0 gap-4">
            {o.packages.map((p) => (
              <article key={p.id} className="overflow-hidden rounded-[0.625rem] border bg-card">
                <BuyerPackage p={p} onAction={open}>
                  <Timeline events={p.events} />
                </BuyerPackage>
              </article>
            ))}
          </div>
          <div className="grid min-w-0 gap-4">
            <SideBox title="Teslimat adresi">
              <b className="font-semibold text-foreground">
                {a.title} · {a.fullName}
              </b>
              <br />
              {a.neighborhood} {a.line}
              <br />
              {a.district} / {a.city}
            </SideBox>
            <SideBox title="Ödeme">
              <dl className="grid gap-1.75">
                <Row
                  k={`${o.card.brand ? CARD_NAMES[o.card.brand] : 'Kart'} •••• ${o.card.last4}`}
                  v={o.installments > 1 ? `${o.installments} taksit` : 'Tek çekim'}
                />
                <Row k="Ürünler" v={tl(o.itemsTotal)} />
                <Row k="Kargo" v={o.shippingTotal ? tl(o.shippingTotal) : 'Ücretsiz'} />
                {o.installmentTotal !== o.total && <Row k="Vade farkıyla" v={tl(o.installmentTotal)} />}
                <div className="mt-1 flex justify-between gap-3 border-t pt-2.5 text-base font-semibold text-foreground">
                  <dt>Toplam</dt>
                  <dd className="tabular-nums">{tl(o.total)}</dd>
                </div>
              </dl>
            </SideBox>
            <p className="px-1 text-[0.875rem] text-foreground/85">
              İptal ve iade kuralları{' '}
              <Link to={SALES_LINK.path} className="font-semibold underline underline-offset-[3px] hover:text-primary">
                {SALES_LINK.title}
              </Link>
              'nda.
            </p>
          </div>
        </div>
      )}
      <PackageDialog target={dialog.target} open={dialog.open} onClose={() => setDialog((d) => ({ ...d, open: false }))} />
    </div>
  )
}

function SideBox({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="overflow-hidden rounded-[0.625rem] border bg-card">
      <h2 className="border-b px-5 py-3.75 text-base font-semibold tracking-[-0.01em]">{title}</h2>
      <div className="px-5 py-4 text-[0.875rem] leading-relaxed break-words text-foreground/85">{children}</div>
    </section>
  )
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt>{k}</dt>
      <dd className="tabular-nums">{v}</dd>
    </div>
  )
}
