import { Link, useLocation, useParams } from 'react-router'
import { AlertTriangleIcon, SearchXIcon } from 'lucide-react'
import { OWNER_EDITABLE_STATUSES } from '@sepotto/shared'
import { useCategoryOptions } from '@/features/catalog/queries'
import { Button } from '@/components/ui/button'
import { ApiRequestError } from '@/lib/api'
import { ListingEditor } from './listing-editor'
import { useListingLimits, useMyListing } from './queries'
import { StatusView } from './status-view'

/**
 * İlan Ver. Adresler:
 *   /ilan-ver        yeni ilan (ilk kayıtta sunucuda taslak oluşur, adres /ilan-ver/<id> olur)
 *   /ilan-ver/<id>   kayıtlı taslağa devam (sayfa yenilenince veriler sunucudan gelir)
 * İlan onaya gönderildiyse form yerine durum ekranı gösterilir.
 *
 * Dosyalar: listing-editor.tsx (form ve akış), editor-parts.tsx (görsel parçalar), category-picker.tsx,
 * attribute-fields.tsx, photo-manager.tsx, listing-preview.tsx, status-view.tsx, form-model.ts (kurallar), queries.ts.
 */
export function CreateListingPage() {
  const { id } = useParams()
  const location = useLocation()
  const categories = useCategoryOptions(true)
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

  if (listing.data && !OWNER_EDITABLE_STATUSES.includes(listing.data.status)) {
    return <StatusView listing={listing.data} />
  }
  return (
    <ListingEditor
      key={formKey}
      formKey={formKey}
      initial={listing.data ?? null}
      categories={categories.data}
      limits={limits.data}
    />
  )
}

function Problem({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center py-16 text-center sm:py-24">
      <span className="grid size-16 place-items-center rounded-2xl bg-card text-primary shadow-sm ring-1 ring-border">
        {icon}
      </span>
      <h1 className="mt-6 text-2xl font-bold tracking-tight">{title}</h1>
      <p className="mt-2 text-muted-foreground">{text}</p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Button asChild variant="cta" size="lg" className="h-10 px-5">
          <Link to="/ilan-ver">Yeni ilan ver</Link>
        </Button>
        <Button asChild variant="outline" size="lg" className="h-10 px-5">
          <Link to="/ilanlarim">İlanlarım</Link>
        </Button>
      </div>
    </div>
  )
}

/** Yüklenirken formun iskeleti: sayfa zıplamaz, kullanıcı neyin geleceğini görür. */
function FormSkeleton() {
  const block = 'rounded-2xl bg-card ring-1 ring-border'
  return (
    <div className="mx-auto max-w-6xl animate-pulse" role="status">
      <span className="sr-only">Form hazırlanıyor…</span>
      <div className="mb-6 space-y-2" aria-hidden>
        <div className="h-4 w-32 rounded bg-muted" />
        <div className="h-8 w-48 rounded bg-muted" />
        <div className="h-4 w-80 max-w-full rounded bg-muted" />
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]" aria-hidden>
        <div className="space-y-6">
          <div className={`${block} h-56`} />
          <div className={`${block} h-96`} />
          <div className={`${block} h-56`} />
        </div>
        <div className="space-y-4">
          <div className={`${block} h-80`} />
          <div className={`${block} h-64`} />
        </div>
      </div>
    </div>
  )
}
