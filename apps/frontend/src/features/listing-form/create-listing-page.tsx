import { Link, Navigate, useLocation, useParams } from 'react-router'
import { AlertTriangleIcon, SearchXIcon } from 'lucide-react'
import { LISTING_TITLE_MAX, canOwnerEdit } from '@sepotto/shared'
import { useCategoryOptions } from '@/features/catalog/queries'
import { Button } from '@/components/ui/button'
import { EditorTopBar } from './editor-shell'
import { useDocumentTitle } from '@/lib/document-title'
import { ApiRequestError } from '@/lib/api'
import { ListingEditor } from './listing-editor'
import { useListingLimits, useMyListing } from './queries'
import { StatusView } from './status-view'

/**
 * İlan Ver ve İlan Düzenle. Adresler:
 *   /ilan-ver?baslik=...       ana sayfadaki satış alanından (karar #67): başlık dolu gelir, adresten hemen silinir
 *   /ilan-ver                  yeni ilan (ilk kayıtta sunucuda taslak oluşur, adres /ilan-ver/<id> olur)
 *   /ilan-ver/<id>             kayıtlı taslağa devam (sayfa yenilenince veriler sunucudan gelir)
 *   /ilanlarim/<id>/duzenle    reddedilen, pasif veya yayındaki ilanı düzenle; başarıda İlanlarım'a dönülür
 * Düzenlenemeyen ilanda (onay bekleyen, tamamlanan, kaldırılan) form yerine durum ekranı gösterilir.
 *
 * Sayfa "odak ekranı"dır (rota handle.focus): site menüsü yok; üstte koyu şerit (editor-shell.tsx), altta formun çubuğu.
 *
 * Dosyalar: listing-editor.tsx (form ve akış), editor-mode.ts (moda göre metinler), editor-shell.tsx (üst alan, kurallar),
 * category-step.tsx + category-suggest.ts (1. adım), detail-fields.tsx + attribute-fields.tsx + photo-manager.tsx +
 * photo-quality.ts (2. adım), listing-preview.tsx (3. adım), live-card.tsx (canlı kart), editor-bar.tsx (alt çubuk),
 * editor-parts.tsx (pencereler), status-view.tsx (bitiş sahnesi), editor.css (hareketler), form-model.ts (kurallar), queries.ts.
 */
export function CreateListingPage() {
  return <ListingFormPage editRoute={false} />
}

export function EditListingPage() {
  return <ListingFormPage editRoute />
}

function ListingFormPage({ editRoute }: { editRoute: boolean }) {
  useDocumentTitle(editRoute ? 'İlanı Düzenle' : 'İlan Ver')
  const { id } = useParams()
  const location = useLocation()
  const categories = useCategoryOptions()
  const limits = useListingLimits()
  const listing = useMyListing(id)

  // Form, ilk kayıtta adres /ilan-ver → /ilan-ver/<id> olurken yeniden kurulmasın (yazılanlar ve yüklemeler sürsün);
  // menüden yeniden "İlan Ver"e basılınca ise boş form açılsın.
  const formKey = (location.state as { formKey?: string } | null)?.formKey ?? id ?? location.key

  if (listing.error instanceof ApiRequestError && listing.error.status === 404) {
    return (
      <Problem
        icon={<SearchXIcon className="size-8" aria-hidden />}
        title="İlan bulunamadı"
        text="Bu ilan size ait değil ya da silinmiş olabilir."
      />
    )
  }
  if (categories.isError || limits.isError || listing.isError) {
    return (
      <Problem
        icon={<AlertTriangleIcon className="size-8" aria-hidden />}
        title="Form yüklenemedi"
        text="Sunucuya ulaşılamadı. Bağlantınızı kontrol edip sayfayı yenileyin."
      />
    )
  }
  if (categories.isPending || limits.isPending || (id && listing.isPending)) return <FormSkeleton />

  if (listing.data && !canOwnerEdit(listing.data.status)) {
    return <StatusView listing={listing.data} />
  }
  // Taslak dışındaki ilanın düzenleme adresi tektir (eski /ilan-ver/<id> bağlantıları oraya gider)
  if (!editRoute && listing.data && listing.data.status !== 'DRAFT') {
    return <Navigate to={`/ilanlarim/${listing.data.id}/duzenle`} replace />
  }
  return (
    <ListingEditor
      key={formKey}
      formKey={formKey}
      startTitle={id ? '' : (new URLSearchParams(location.search).get('baslik') ?? '').trim().slice(0, LISTING_TITLE_MAX)}
      initial={listing.data ?? null}
      categories={categories.data}
      limits={limits.data}
      editRoute={editRoute}
    />
  )
}

function Problem({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) {
  return (
    <div className="flex flex-1 flex-col">
      <section className="lf-band pb-28">
        <div className="mx-auto w-full max-w-7xl px-4 sm:px-6">
          <EditorTopBar />
        </div>
      </section>
      <div className="mx-auto -mt-20 w-full max-w-md px-4 pb-12">
        <div className="lf-in flex flex-col items-center rounded-lg bg-card px-6 py-10 text-center lf-soft ring-1 ring-border">
          <span className="grid size-14 place-items-center rounded-full bg-muted text-primary">{icon}</span>
          <h1 className="mt-5 text-2xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-2 text-muted-foreground">{text}</p>
          <div className="mt-7 flex flex-wrap justify-center gap-2.5">
            <Button asChild variant="cta" size="lg" className="h-11 rounded-full px-5">
              <Link to="/ilan-ver">Yeni ilan ver</Link>
            </Button>
            <Button asChild variant="outline" size="lg" className="h-11 rounded-full px-5">
              <Link to="/ilanlarim">İlanlarım</Link>
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}

/** Yüklenirken formun iskeleti: üst alan hemen görünür, kutular parlayan iskelet (sayfa zıplamaz). */
function FormSkeleton() {
  const block = 'lf-shimmer rounded-lg ring-1 ring-border'
  return (
    <div className="flex flex-1 flex-col" role="status">
      <span className="sr-only">Form hazırlanıyor…</span>
      <section className="lf-band pb-28" aria-hidden>
        <div className="mx-auto w-full max-w-7xl px-4 sm:px-6">
          <EditorTopBar />
          <div className="space-y-3 pt-10">
            <div className="h-3 w-40 rounded bg-foreground/12" />
            <div className="h-12 w-80 max-w-full rounded bg-foreground/8" />
          </div>
        </div>
      </section>
      <div className="mx-auto -mt-16 grid w-full max-w-7xl grid-cols-1 gap-6 px-4 sm:px-6 lg:grid-cols-[minmax(0,1fr)_21rem]" aria-hidden>
        <div className="space-y-4">
          <div className={`${block} h-56`} />
          <div className={`${block} h-96`} />
        </div>
        <div className={`${block} h-80 max-lg:hidden`} />
      </div>
    </div>
  )
}
