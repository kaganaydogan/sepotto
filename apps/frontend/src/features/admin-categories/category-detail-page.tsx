import { useState } from 'react'
import { Link, Navigate, useParams } from 'react-router'
import {
  ChevronRightIcon,
  EllipsisVerticalIcon,
  EyeIcon,
  EyeOffIcon,
  FolderIcon,
  FolderInputIcon,
  FolderSearchIcon,
  ListChecksIcon,
  MonitorSmartphoneIcon,
  PencilIcon,
  PlusIcon,
  TagIcon,
} from 'lucide-react'
import {
  CATEGORY_FIELDS_MAX,
  FIELD_TYPE_LABELS,
  type AdminCategoryDetail,
  type AdminCategoryField,
} from '@sepotto/shared'
import { ApiRequestError } from '@/lib/api'
import { Breadcrumb, EmptyState, LoadError } from '@/features/admin/page-parts'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { CategoryStatusBadge, FieldTypeIcon, ReorderButtons, StepLabel } from './parts'
import { reportActionError } from './actions'
import { CategoryNameDialog, ConfirmDialog, MoveCategoryDialog, type ConfirmCopy, type NameDialogMode } from './dialogs'
import { FieldDialog } from './field-dialog'
import { categoryStatusCopy, fieldStatusCopy } from './status-copy'
import {
  useCategoryDetail,
  useRefreshCategories,
  useReorderField,
  useSetCategoryActive,
  useSetFieldActive,
} from './queries'

/** Ana kategori seçili olarak liste adresi */
const listHref = (rootId: string) => `/yonetim/kategoriler?ana=${encodeURIComponent(rootId)}`

/**
 * Alt kategori sayfası: ③ özel alanlar + ilan formunda önizleme.
 * Ana kategoriler kendi sayfası yerine listede (sağ sütun) yönetilir: buraya gelinirse oraya yönlendirilir.
 */
export function AdminCategoryDetailPage() {
  const { id = '' } = useParams()
  const category = useCategoryDetail(id)

  if (category.isPending) return <DetailSkeleton />
  if (category.isError) {
    const notFound =
      category.error instanceof ApiRequestError && (category.error.status === 404 || category.error.status === 400)
    return (
      <div className="space-y-6">
        <Breadcrumb items={[{ label: 'Yönetim', to: '/yonetim' }, { label: 'Kategoriler', to: '/yonetim/kategoriler' }]} />
        <section className="rounded-xl border bg-card shadow-xs">
          {notFound ? (
            <EmptyState icon={FolderSearchIcon} title="Kategori bulunamadı" description="Bağlantı hatalı olabilir.">
              <Button asChild variant="outline" size="sm">
                <Link to="/yonetim/kategoriler">Kategorilere dön</Link>
              </Button>
            </EmptyState>
          ) : (
            <LoadError message={category.error.message} onRetry={() => void category.refetch()} />
          )}
        </section>
      </div>
    )
  }
  if (category.data.parent === null) return <Navigate to={listHref(category.data.id)} replace />
  return <SubcategoryDetail category={category.data} parent={category.data.parent} />
}

function SubcategoryDetail({
  category,
  parent,
}: {
  category: AdminCategoryDetail
  parent: NonNullable<AdminCategoryDetail['parent']>
}) {
  const setActive = useSetCategoryActive()
  const setFieldActive = useSetFieldActive(category.id)

  const [nameDialog, setNameDialog] = useState<NameDialogMode | null>(null)
  const [moving, setMoving] = useState(false)
  const [confirm, setConfirm] = useState<{ copy: ConfirmCopy; run: () => Promise<unknown> } | null>(null)
  const [fieldDialog, setFieldDialog] = useState<{ field: AdminCategoryField | null } | null>(null)

  const askCategoryStatus = () =>
    setConfirm({
      copy: categoryStatusCopy({
        id: category.id,
        name: category.name,
        isActive: category.isActive,
        parentId: category.parentId,
        parentActive: parent.isActive,
        listingCount: category.listingCount,
        publishedCount: category.publishedCount,
        childCount: 0,
      }),
      run: () => setActive.mutateAsync({ id: category.id, active: !category.isActive }),
    })

  const askFieldStatus = (field: AdminCategoryField) =>
    setConfirm({
      copy: fieldStatusCopy(field),
      run: () => setFieldActive.mutateAsync({ fieldId: field.id, active: !field.isActive }),
    })

  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <Breadcrumb
          items={[
            { label: 'Yönetim', to: '/yonetim' },
            { label: 'Kategoriler', to: '/yonetim/kategoriler' },
            { label: parent.name, to: listHref(parent.id) },
            { label: category.name },
          ]}
        />

        {/* Hiyerarşi: hangi ana kategorinin hangi alt kategorisindeyiz */}
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Link
            to={listHref(parent.id)}
            className="inline-flex items-center gap-2 rounded-lg border bg-card px-2.5 py-1.5 shadow-xs transition-colors hover:bg-muted/60"
          >
            <FolderIcon className="size-4 text-primary" aria-hidden />
            <span className="text-muted-foreground">Ana kategori:</span>
            <span className="font-medium">{parent.name}</span>
          </Link>
          <ChevronRightIcon className="size-4 text-muted-foreground max-sm:hidden" aria-hidden />
          <span className="inline-flex items-center gap-2 rounded-lg border border-primary/20 bg-accent px-2.5 py-1.5">
            <TagIcon className="size-4 text-primary" aria-hidden />
            <span className="text-muted-foreground">Alt kategori:</span>
            <span className="font-medium">{category.name}</span>
          </span>
        </div>

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <h1 className="text-2xl font-semibold tracking-tight break-words sm:text-[1.75rem]">{category.name}</h1>
              <CategoryStatusBadge isActive={category.isActive} parentActive={parent.isActive} />
            </div>
            <p className="text-sm text-muted-foreground">
              {category.activeFieldCount} özel alan · {category.listingCount} ilan
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              onClick={() => setNameDialog({ kind: 'rename', category: { id: category.id, name: category.name } })}
            >
              <PencilIcon aria-hidden /> Yeniden adlandır
            </Button>
            <Button variant="outline" onClick={() => setMoving(true)}>
              <FolderInputIcon aria-hidden /> Taşı
            </Button>
            <Button
              variant="outline"
              onClick={askCategoryStatus}
              className={cn(category.isActive && 'text-amber-700 hover:text-amber-800')}
            >
              {category.isActive ? <EyeOffIcon aria-hidden /> : <EyeIcon aria-hidden />}
              {category.isActive ? 'Pasife al' : 'Aktifleştir'}
            </Button>
          </div>
        </div>

        {!parent.isActive && category.isActive && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Ana kategori ({parent.name}) pasif olduğu için bu alt kategori yeni ilanlarda seçilemez.
          </p>
        )}
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <FieldsPanel
          category={category}
          onAdd={() => setFieldDialog({ field: null })}
          onEdit={(field) => setFieldDialog({ field })}
          onToggle={askFieldStatus}
        />
        <FormPreview category={category} parentName={parent.name} />
      </div>

      <CategoryNameDialog mode={nameDialog} onClose={() => setNameDialog(null)} />
      <MoveCategoryDialog
        category={moving ? { id: category.id, name: category.name, parentId: category.parentId } : null}
        onClose={() => setMoving(false)}
      />
      <FieldDialog categoryId={category.id} state={fieldDialog} onClose={() => setFieldDialog(null)} />
      <ConfirmDialog
        copy={confirm?.copy ?? null}
        onClose={() => setConfirm(null)}
        onConfirm={async () => {
          await confirm?.run()
        }}
      />
    </div>
  )
}

// ───────────── ③ Özel alanlar ─────────────

function FieldsPanel({
  category,
  onAdd,
  onEdit,
  onToggle,
}: {
  category: AdminCategoryDetail
  onAdd: () => void
  onEdit: (field: AdminCategoryField) => void
  onToggle: (field: AdminCategoryField) => void
}) {
  const reorder = useReorderField(category.id)
  const refresh = useRefreshCategories()
  const full = category.fields.length >= CATEGORY_FIELDS_MAX

  return (
    <section aria-labelledby="ozel-alanlar" className="overflow-hidden rounded-xl border bg-card shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-4 sm:px-5">
        <div className="min-w-48 flex-1 space-y-1">
          <h2 id="ozel-alanlar">
            <StepLabel step={3}>Özel alanlar</StepLabel>
          </h2>
          <p className="text-sm text-muted-foreground">
            Bu alt kategoride ilan verirken başlık, açıklama ve fiyatın yanında sorulacak bilgiler. Bu sırayla sorulur.
          </p>
        </div>
        <Button onClick={onAdd} disabled={full} title={full ? `En fazla ${CATEGORY_FIELDS_MAX} alan` : undefined}>
          <PlusIcon aria-hidden /> Alan ekle
        </Button>
      </div>

      {category.fields.length === 0 ? (
        <EmptyState
          icon={ListChecksIcon}
          title="Henüz özel alan yok"
          description="Ör. Otomobil için Kilometre ve Model yılı, Telefon için Ürün durumu. Alan eklenmezse ilan verirken yalnız temel bilgiler sorulur."
        >
          <Button size="sm" variant="outline" onClick={onAdd}>
            <PlusIcon aria-hidden /> İlk alanı ekle
          </Button>
        </EmptyState>
      ) : (
        <ul className={cn('divide-y transition-opacity', reorder.isPending && 'opacity-70')}>
          {category.fields.map((field, i) => (
            <li key={field.id} className={cn('flex items-start gap-3 px-4 py-3.5 sm:px-5', !field.isActive && 'bg-muted/30')}>
              <FieldTypeIcon type={field.type} className={cn(!field.isActive && 'opacity-50')} />
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className={cn('font-medium', !field.isActive && 'text-muted-foreground')}>{field.label}</span>
                  {field.required ? (
                    <span className="rounded-md bg-primary/10 px-1.5 py-0.5 text-xs font-medium text-primary">Zorunlu</span>
                  ) : (
                    <span className="text-xs text-muted-foreground">İsteğe bağlı</span>
                  )}
                  {!field.isActive && <CategoryStatusBadge isActive={false} />}
                </div>
                <p className="text-sm text-muted-foreground">{FIELD_TYPE_LABELS[field.type]}</p>
                {field.options.length > 0 && (
                  <ul className="flex flex-wrap gap-1.5" aria-label={`${field.label} seçenekleri`}>
                    {field.options.map((o) => (
                      <li key={o} className="rounded-md border bg-background px-2 py-0.5 text-xs">
                        {o}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <ReorderButtons
                label={`${field.label} alanını`}
                isFirst={i === 0}
                isLast={i === category.fields.length - 1}
                busy={reorder.isPending}
                onMove={(direction) =>
                  reorder.mutate({ fieldId: field.id, direction }, { onError: (e) => reportActionError(e, () => void refresh()) })
                }
              />
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="size-8 shrink-0" aria-label={`${field.label} için işlemler`}>
                    <EllipsisVerticalIcon />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  <DropdownMenuItem onSelect={() => onEdit(field)}>
                    <PencilIcon aria-hidden /> Düzenle
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  {field.isActive ? (
                    <DropdownMenuItem onSelect={() => onToggle(field)} className="text-amber-700 focus:text-amber-800">
                      <EyeOffIcon aria-hidden /> Pasife al
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem onSelect={() => onToggle(field)}>
                      <EyeIcon aria-hidden /> Aktifleştir
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          ))}
        </ul>
      )}
      {full && (
        <p className="border-t px-4 py-2.5 text-xs text-muted-foreground sm:px-5">
          Bir alt kategoride en fazla {CATEGORY_FIELDS_MAX} alan olabilir (pasifler dahil).
        </p>
      )}
    </section>
  )
}

// ───────────── İlan formunda önizleme ─────────────

/**
 * Üyenin ilan verirken göreceği formun bu alt kategoriye özel kısmı (yalnız aktif alanlar, sırayla).
 * Yalnız gösterim içindir: kutular devre dışıdır, hiçbir şey kaydedilmez.
 */
function FormPreview({ category, parentName }: { category: AdminCategoryDetail; parentName: string }) {
  const active = category.fields.filter((f) => f.isActive)
  return (
    <aside aria-labelledby="onizleme" className="rounded-xl border bg-card shadow-xs xl:sticky xl:top-24">
      <div className="flex items-start gap-3 border-b px-4 py-4">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent text-primary">
          <MonitorSmartphoneIcon className="size-4" aria-hidden />
        </span>
        <div className="space-y-0.5">
          <h2 id="onizleme" className="font-semibold">
            İlan formunda önizleme
          </h2>
          <p className="text-sm text-muted-foreground">Üye ilan verirken bu alanları böyle görür.</p>
        </div>
      </div>

      <div className="space-y-4 p-4" inert>
        <div className="space-y-1.5">
          <PreviewLabel label="Kategori" required />
          <div className="flex h-9 items-center rounded-lg border bg-muted/40 px-3 text-sm">
            {parentName} › {category.name}
          </div>
        </div>
        <p className="border-t border-dashed pt-3 text-xs text-muted-foreground">
          Başlık, açıklama, fiyat ve fotoğraflar her ilanda sorulur. Bu alt kategoriye özel olanlar:
        </p>
        {active.length === 0 ? (
          <p className="rounded-lg border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">
            Özel alan eklendiğinde burada görünür.
          </p>
        ) : (
          active.map((f) => <PreviewField key={f.id} field={f} />)
        )}
      </div>
    </aside>
  )
}

function PreviewLabel({ label, required }: { label: string; required: boolean }) {
  return (
    <p className="text-sm font-medium">
      {label}
      {required ? (
        <span className="ml-0.5 text-destructive" aria-hidden>
          *
        </span>
      ) : (
        <span className="ml-1.5 text-xs font-normal text-muted-foreground">(isteğe bağlı)</span>
      )}
    </p>
  )
}

function PreviewField({ field }: { field: AdminCategoryField }) {
  const box = 'flex h-9 items-center rounded-lg border bg-background px-3 text-sm text-muted-foreground'
  return (
    <div className="space-y-1.5">
      <PreviewLabel label={field.label} required={field.required} />
      {field.type === 'NUMBER' && <div className={box}>Sayı girin</div>}
      {field.type === 'TEXT' && <div className={box}>Yazın…</div>}
      {field.type === 'SELECT' && (
        <div className={cn(box, 'justify-between')}>
          <span>Seçin ({field.options.length} seçenek)</span>
          <ChevronRightIcon className="size-4 rotate-90" aria-hidden />
        </div>
      )}
      {field.type === 'BOOLEAN' && (
        <div className="flex gap-2">
          {['Evet', 'Hayır'].map((v) => (
            <span key={v} className="flex h-9 flex-1 items-center justify-center rounded-lg border bg-background text-sm">
              {v}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

function DetailSkeleton() {
  return (
    <div className="space-y-6" aria-hidden>
      <div className="h-4 w-56 animate-pulse rounded bg-muted" />
      <div className="h-8 w-72 animate-pulse rounded bg-muted" />
      <div className="grid gap-5 xl:grid-cols-[1fr_22rem]">
        <div className="h-64 animate-pulse rounded-xl bg-muted" />
        <div className="h-64 animate-pulse rounded-xl bg-muted max-xl:hidden" />
      </div>
    </div>
  )
}
