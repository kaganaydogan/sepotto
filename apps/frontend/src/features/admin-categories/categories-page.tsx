import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  EllipsisVerticalIcon,
  EyeIcon,
  EyeOffIcon,
  FolderInputIcon,
  FolderTreeIcon,
  InfoIcon,
  ListChecksIcon,
  PencilIcon,
  PlusIcon,
} from 'lucide-react'
import type { AdminCategoryNode } from '@sepotto/shared'
import { Breadcrumb, EmptyState, LoadError, PageHeader } from '@/features/admin/page-parts'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { CategoryStatusText, ReorderButtons } from './parts'
import { SiteLink } from '@/features/admin/ui'
import { categorySearchHref } from '@/features/search/search-params'
import { reportActionError } from './actions'
import { CategoryNameDialog, ConfirmDialog, MoveCategoryDialog, type NameDialogMode } from './dialogs'
import { categoryStatusCopy, type StatusTarget } from './status-copy'
import { useCategoryTree, useRefreshCategories, useReorderCategory, useSetCategoryActive } from './queries'
import { InstallmentsButton } from './installments'

/** Durum süzgeci. "Aktif": yeni ilanda seçilebilenler. "Pasif": kendisi veya ana kategorisi pasif olanlar. */
const FILTERS = [
  { slug: 'tumu', label: 'Tümü' },
  { slug: 'aktif', label: 'Aktif' },
  { slug: 'pasif', label: 'Pasif' },
] as const
type Filter = (typeof FILTERS)[number]['slug']

/** Ekranda gösterilecek ağaç: süzgece göre. */
function filterTree(items: AdminCategoryNode[], filter: Filter): AdminCategoryNode[] {
  if (filter === 'tumu') return items
  if (filter === 'aktif') {
    return items.filter((r) => r.isActive).map((r) => ({ ...r, children: r.children.filter((c) => c.isActive) }))
  }
  // Pasif: pasif ana kategoriler (bütün altlarıyla) + aktif ana kategorilerin pasif altları
  return items
    .map((r) => (r.isActive ? { ...r, children: r.children.filter((c) => !c.isActive) } : r))
    .filter((r) => !r.isActive || r.children.length > 0)
}

/** Süzgeç sayıları: ana ve alt kategoriler birlikte; ana kategorisi pasif olan alt kategori "pasif" sayılır. */
function countByFilter(items: AdminCategoryNode[]): Record<Filter, number> {
  let active = 0
  let inactive = 0
  for (const r of items) {
    if (r.isActive) active++
    else inactive++
    for (const c of r.children) {
      if (r.isActive && c.isActive) active++
      else inactive++
    }
  }
  return { tumu: active + inactive, aktif: active, pasif: inactive }
}

const toStatusTarget = (node: AdminCategoryNode, parent: AdminCategoryNode | null): StatusTarget => ({
  id: node.id,
  name: node.name,
  isActive: node.isActive,
  parentId: node.parentId,
  parentActive: parent?.isActive ?? true,
  listingCount: node.listingCount,
  publishedCount: node.publishedCount,
  childCount: node.children.length,
})

/**
 * Yönetim › Kategoriler (yalnız Sistem Yöneticisi).
 *
 * İki sütun: solda ① ana kategoriler, sağda seçilen ana kategorinin ② alt kategorileri. ③ Özel alanlar
 * alt kategorinin sayfasında. Seçili ana kategori ve süzgeç adreste durur (?ana=…&durum=…): geri tuşu ve
 * bağlantı paylaşımı doğru çalışır. Telefonda önce ana kategori listesi, seçilince alt kategoriler görünür.
 */
export function AdminCategoriesPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const filter: Filter = FILTERS.find((f) => f.slug === params.get('durum'))?.slug ?? 'tumu'

  const tree = useCategoryTree()
  const reorder = useReorderCategory()
  const setActive = useSetCategoryActive()
  const refresh = useRefreshCategories()

  const [nameDialog, setNameDialog] = useState<NameDialogMode | null>(null)
  const [moving, setMoving] = useState<{ id: string; name: string; parentId: string | null } | null>(null)
  const [statusTarget, setStatusTarget] = useState<StatusTarget | null>(null)

  const all = tree.data?.items ?? []
  const visible = filterTree(all, filter)
  const counts = tree.data ? countByFilter(all) : undefined
  /** Adreste seçili ana kategori (telefonda alt kategori görünümüne geçişi belirler) */
  const chosen = visible.find((r) => r.id === params.get('ana')) ?? null
  /** Masaüstünde sağ sütunda gösterilen: seçili olan, yoksa ilki */
  const shown = chosen ?? visible[0] ?? null
  const canReorder = filter === 'tumu'

  /** Mevcut adresten yeni adres üretir. */
  const hrefWith = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v)
      else next.delete(k)
    }
    const query = next.toString()
    return query ? `?${query}` : '?'
  }

  const move = (id: string, direction: 'up' | 'down') =>
    reorder.mutate({ id, direction }, { onError: (error) => reportActionError(error, () => void refresh()) })

  const open = {
    addRoot: () => setNameDialog({ kind: 'root' }),
    addChild: (root: AdminCategoryNode) => setNameDialog({ kind: 'child', parent: { id: root.id, name: root.name } }),
    rename: (node: AdminCategoryNode) => setNameDialog({ kind: 'rename', category: { id: node.id, name: node.name } }),
    move: (node: AdminCategoryNode) => setMoving({ id: node.id, name: node.name, parentId: node.parentId }),
    toggle: (node: AdminCategoryNode, parent: AdminCategoryNode | null) => setStatusTarget(toStatusTarget(node, parent)),
  }

  return (
    <div className="space-y-5">
      <Breadcrumb items={[{ label: 'Yönetim', to: '/yonetim' }, { label: 'Kategoriler' }]} />
      <PageHeader
        title="Kategoriler"
        description={
          tree.data && (
            <>
              {all.length} ana kategori · {all.reduce((n, r) => n + r.children.length, 0)} alt kategori
              {counts && counts.pasif > 0 && <> · {counts.pasif} pasif</>}
            </>
          )
        }
      />

      {tree.isPending ? (
        <PanesSkeleton />
      ) : tree.isError ? (
        <section className="admin-box">
          <LoadError message={tree.error.message} onRetry={() => void tree.refetch()} />
        </section>
      ) : all.length === 0 ? (
        <section className="admin-box">
          <EmptyState icon={FolderTreeIcon} title="Henüz kategori yok">
            <Button size="sm" onClick={open.addRoot}>
              <PlusIcon aria-hidden /> Ana kategori ekle
            </Button>
          </EmptyState>
        </section>
      ) : (
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,19rem)_minmax(0,1fr)]">
          {/* Ana kategoriler. Telefonda bir ana kategori seçiliyse gizlenir (alt kategoriler görünür). */}
          <section
            aria-labelledby="ana-kategoriler"
            className={cn('overflow-hidden admin-box lg:sticky lg:top-20', chosen && 'max-lg:hidden')}
          >
            <div className="flex min-h-12 items-center justify-between gap-3 border-b px-4 py-2">
              <h2 id="ana-kategoriler" className="text-[0.9375rem] font-semibold">
                Ana kategoriler
              </h2>
              {counts && <FilterSwitch filter={filter} counts={counts} hrefFor={(f) => hrefWith({ durum: f === 'tumu' ? null : f })} />}
            </div>
            {visible.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-muted-foreground">
                {filter === 'aktif' ? 'Aktif kategori yok.' : 'Pasif kategori yok.'}
              </p>
            ) : (
              <ul className="space-y-0.5 p-1.5">
                {visible.map((root) => (
                  <RootItem key={root.id} root={root} selected={root.id === shown?.id} href={hrefWith({ ana: root.id })} />
                ))}
              </ul>
            )}
            <div className="border-t px-2 py-1.5">
              <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-foreground" onClick={open.addRoot}>
                <PlusIcon aria-hidden /> Ana kategori ekle
              </Button>
            </div>
          </section>

          {/* Seçilen ana kategori ve alt kategorileri */}
          {shown ? (
            <RootPanel
              key={shown.id}
              root={shown}
              childTotal={all.find((r) => r.id === shown.id)?.children.length ?? shown.children.length}
              position={visible.indexOf(shown)}
              total={visible.length}
              canReorder={canReorder}
              busy={reorder.isPending}
              filter={filter}
              backHref={hrefWith({ ana: null })}
              className={cn(!chosen && 'max-lg:hidden')}
              onReorder={move}
              open={open}
            />
          ) : (
            <section className="admin-box max-lg:hidden">
              <EmptyState icon={FolderTreeIcon} title={filter === 'aktif' ? 'Aktif kategori yok' : 'Pasif kategori yok'} />
            </section>
          )}
        </div>
      )}

      <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
        <InfoIcon className="mt-px size-3.5 shrink-0" aria-hidden />
        Kategoriler silinmez, pasife alınır.
      </p>

      <CategoryNameDialog
        mode={nameDialog}
        onClose={() => setNameDialog(null)}
        onDone={(detail) => {
          // Yeni ana kategori seçilir; yeni alt kategoride özel alanlarını tanımlamak için sayfasına gidilir
          if (nameDialog?.kind === 'root') void navigate(hrefWith({ ana: detail.id }))
          else if (nameDialog?.kind === 'child') void navigate(`/yonetim/kategoriler/${detail.id}`)
        }}
      />
      <MoveCategoryDialog category={moving} onClose={() => setMoving(null)} />
      <ConfirmDialog
        copy={statusTarget ? categoryStatusCopy(statusTarget) : null}
        onClose={() => setStatusTarget(null)}
        onConfirm={async () => {
          if (!statusTarget) return
          await setActive.mutateAsync({ id: statusTarget.id, active: !statusTarget.isActive })
        }}
      />
    </div>
  )
}

/** Durum süzgeci (Tümü / Aktif / Pasif): adreste durur; sayılar ana ve alt kategoriler birlikte. */
function FilterSwitch({ filter, counts, hrefFor }: { filter: Filter; counts: Record<Filter, number>; hrefFor: (f: Filter) => string }) {
  return (
    <nav aria-label="Durum süzgeci" className="inline-flex overflow-hidden rounded-md border bg-card">
      {FILTERS.map((f) => {
        const active = f.slug === filter
        return (
          <Link
            key={f.slug}
            to={hrefFor(f.slug)}
            aria-current={active ? 'page' : undefined}
            title={`${f.label}: ana ve alt kategoriler birlikte ${counts[f.slug]}`}
            className={cn(
              'flex h-7 items-center px-2.5 text-xs font-medium transition-colors not-first:border-l',
              'focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset',
              active ? 'bg-accent font-semibold text-accent-foreground' : 'bg-card text-muted-foreground hover:text-foreground',
            )}
          >
            {f.label}
          </Link>
        )
      })}
    </nav>
  )
}

interface Openers {
  addRoot: () => void
  addChild: (root: AdminCategoryNode) => void
  rename: (node: AdminCategoryNode) => void
  move: (node: AdminCategoryNode) => void
  toggle: (node: AdminCategoryNode, parent: AdminCategoryNode | null) => void
}

// ───────────── Ana kategori satırı ─────────────

function RootItem({ root, selected, href }: { root: AdminCategoryNode; selected: boolean; href: string }) {
  return (
    <li>
      <Link
        to={href}
        aria-current={selected ? 'true' : undefined}
        className={cn(
          'group relative flex items-center gap-3 rounded-md px-3 py-2 transition-colors',
          'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
          selected
            ? 'bg-accent before:absolute before:inset-y-2 before:-left-1.5 before:w-[3px] before:rounded-r-full before:bg-primary'
            : 'hover:bg-muted/60',
        )}
      >
        <span className="min-w-0 flex-1">
          <span className={cn('block truncate text-sm font-medium', !root.isActive && 'text-muted-foreground')}>{root.name}</span>
          <span className="block text-xs text-muted-foreground">
            {root.children.length} alt kategori{root.listingCount > 0 && ` · ${root.listingCount} ilan`}
          </span>
        </span>
        {!root.isActive && <CategoryStatusText isActive={false} />}
        <ChevronRightIcon className={cn('size-4 shrink-0 text-muted-foreground/60', selected && 'text-primary')} aria-hidden />
      </Link>
    </li>
  )
}

// ───────────── Seçilen ana kategori ve alt kategorileri ─────────────

/**
 * Alt kategori sütunları (listenin kendi genişliğine göre `@2xl`): Alt kategori | Özel alanlar | İlan | Yayında | Durum.
 * Dar alanda satır kart düzenine döner.
 */
const CHILD_COLUMNS = '@2xl:grid @2xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_3.5rem_4.5rem_8.5rem] @2xl:items-center @2xl:gap-4'

function RootPanel({
  root,
  childTotal,
  position,
  total,
  canReorder,
  busy,
  filter,
  backHref,
  className,
  onReorder,
  open,
}: {
  root: AdminCategoryNode
  /** Süzgeçten bağımsız toplam alt kategori sayısı (süzgeç listeyi daraltır, başlıktaki sayı değişmez) */
  childTotal: number
  position: number
  total: number
  canReorder: boolean
  busy: boolean
  filter: Filter
  backHref: string
  className?: string
  onReorder: (id: string, direction: 'up' | 'down') => void
  open: Openers
}) {
  return (
    <section aria-labelledby="secili-ana-kategori" className={cn('@container overflow-hidden admin-box', className)}>
      {/* Ana kategorinin kendisi: adı, durumu, sayıları, işlemleri */}
      <div className="border-b px-4 py-3.5 sm:px-5">
        <Link to={backHref} className="mb-2.5 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground lg:hidden">
          <ChevronLeftIcon className="size-4" aria-hidden /> Ana kategoriler
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-3">
          {/* En az 12rem: dar ekranda düğmeler başlığın altına geçer, başlık sıkışmaz */}
          <div className="min-w-48 flex-1">
            <p className="text-xs text-muted-foreground">Ana kategori</p>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1">
              <h2 id="secili-ana-kategori" className="text-lg font-semibold tracking-tight break-words">
                {root.name}
              </h2>
              <CategoryStatusText isActive={root.isActive} />
              {root.isActive && (
                <SiteLink
                  to={categorySearchHref(root.id)}
                  title="Kategoriyi sitede aç"
                  className="text-[0.8125rem] font-medium text-primary"
                >
                  Sitede gör
                </SiteLink>
              )}
            </div>
            <p className="mt-0.5 text-sm text-muted-foreground tabular-nums">
              {childTotal} alt kategori · {root.listingCount} ilan, {root.publishedCount} yayında
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {canReorder && (
              <ReorderButtons
                label={`${root.name} ana kategorisini`}
                isFirst={position === 0}
                isLast={position === total - 1}
                busy={busy}
                onMove={(d) => onReorder(root.id, d)}
              />
            )}
            <InstallmentsButton category={root} />
            <Button variant="outline" size="sm" onClick={() => open.rename(root)}>
              <PencilIcon aria-hidden /> Yeniden adlandır
            </Button>
            {root.isActive ? (
              <Button
                variant="outline"
                size="sm"
                className="border-destructive/40 text-destructive-strong hover:bg-destructive-soft hover:text-destructive-strong"
                onClick={() => open.toggle(root, null)}
              >
                <EyeOffIcon aria-hidden /> Pasife al
              </Button>
            ) : (
              <Button variant="outline" size="sm" onClick={() => open.toggle(root, null)}>
                <EyeIcon aria-hidden /> Aktifleştir
              </Button>
            )}
          </div>
        </div>
        {!root.isActive && (
          <p className="mt-3 rounded-md bg-warning-soft px-3 py-2 text-sm text-warning-strong">
            Bu ana kategori pasif: altındaki alt kategoriler yeni ilanlarda seçilemez.
          </p>
        )}
      </div>

      {/* Alt kategoriler: hangi ana kategorinin içinde olunduğu başlıkta yazar (hiyerarşi ilk bakışta anlaşılsın) */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b bg-surface px-4 py-2.5 sm:px-5">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <h3 className="text-sm font-semibold break-words">{root.name} içindeki alt kategoriler</h3>
          <span className="text-xs text-muted-foreground">ilanlar alt kategoriye verilir</span>
        </div>
        <Button size="sm" onClick={() => open.addChild(root)}>
          <PlusIcon aria-hidden /> Alt kategori ekle
        </Button>
      </div>

      {root.children.length === 0 ? (
        <div className="flex flex-col items-center gap-1.5 px-6 py-10 text-center">
          <p className="text-sm font-medium">
            {filter === 'tumu' ? 'Bu ana kategoride alt kategori yok' : 'Bu süzgeçte gösterilecek alt kategori yok'}
          </p>
          {filter === 'tumu' && (
            <p className="max-w-sm text-sm text-muted-foreground">Alt kategorisi olmayan ana kategori ilan verirken görünmez.</p>
          )}
        </div>
      ) : (
        <>
          <div
            aria-hidden
            className="hidden items-center gap-3 border-b px-4 py-2 text-xs font-medium text-muted-foreground @2xl:flex sm:px-5"
          >
            {canReorder && <span className="w-16 shrink-0">Sıra</span>}
            <div className={cn('flex-1', CHILD_COLUMNS)}>
              <span>Alt kategori</span>
              <span>Özel alanlar</span>
              <span className="text-right">İlan</span>
              <span className="text-right">Yayında</span>
              <span>Durum</span>
            </div>
            <span className="w-12 shrink-0" />
          </div>
          <ul className={cn('divide-y transition-opacity', busy && 'opacity-70')}>
            {root.children.map((child, i) => (
              <ChildRow
                key={child.id}
                child={child}
                parent={root}
                isFirst={i === 0}
                isLast={i === root.children.length - 1}
                canReorder={canReorder}
                busy={busy}
                onReorder={onReorder}
                open={open}
              />
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

/** Alt kategori satırı. Satırın tamamı tıklanabilir (alt kategori sayfasına gider); düğmeler ayrı çalışır. */
function ChildRow({
  child,
  parent,
  isFirst,
  isLast,
  canReorder,
  busy,
  onReorder,
  open,
}: {
  child: AdminCategoryNode
  parent: AdminCategoryNode
  isFirst: boolean
  isLast: boolean
  canReorder: boolean
  busy: boolean
  onReorder: (id: string, direction: 'up' | 'down') => void
  open: Openers
}) {
  const selectable = child.isActive && parent.isActive
  const fields = child.fieldLabels.length > 0 ? child.fieldLabels.join(', ') : null

  return (
    <li className="group relative flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-muted/40 sm:px-5">
      {canReorder && (
        <div className="relative z-10 w-16 shrink-0">
          <ReorderButtons
            label={`${child.name} alt kategorisini`}
            isFirst={isFirst}
            isLast={isLast}
            busy={busy}
            onMove={(d) => onReorder(child.id, d)}
          />
        </div>
      )}

      <div className={cn('min-w-0 flex-1', CHILD_COLUMNS)}>
        {/* "after:" ile bağlantı bütün satırı kaplar */}
        <Link
          to={`/yonetim/kategoriler/${child.id}`}
          className={cn(
            'block truncate text-sm font-medium after:absolute after:inset-0 focus-visible:outline-none',
            'focus-visible:after:rounded-md focus-visible:after:ring-2 focus-visible:after:ring-ring',
            !selectable && 'text-muted-foreground',
          )}
        >
          {child.name}
        </Link>
        <p
          className={cn('truncate text-xs @2xl:text-sm', fields ? 'text-foreground/85' : 'text-muted-foreground')}
          title={fields ?? undefined}
        >
          {fields ?? 'Özel alan yok'}
        </p>
        <span className="hidden text-right text-sm tabular-nums @2xl:block">{child.listingCount}</span>
        <span className="hidden text-right text-sm tabular-nums @2xl:block">{child.publishedCount}</span>
        <div className="mt-1 flex flex-wrap items-center gap-x-2.5 @2xl:mt-0 @2xl:block">
          <CategoryStatusText isActive={child.isActive} parentActive={parent.isActive} />
          <span className="text-xs text-muted-foreground tabular-nums @2xl:hidden">{child.listingCount} ilan</span>
        </div>
      </div>

      {/* Düğmeler bağlantının üstünde kalır (relative z-10) */}
      <div className="relative z-10 flex shrink-0 items-center gap-1">
        {child.isActive && parent.isActive && (
          <SiteLink
            to={categorySearchHref(child.id)}
            title={`${child.name} kategorisini sitede aç`}
            className="px-1.5 text-xs font-medium text-muted-foreground max-sm:hidden"
          >
            Sitede
          </SiteLink>
        )}
        <RowMenu label={`${child.name} alt kategorisi`}>
          <DropdownMenuItem asChild>
            <Link to={`/yonetim/kategoriler/${child.id}`}>
              <ListChecksIcon aria-hidden /> Özel alanları düzenle
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => open.rename(child)}>
            <PencilIcon aria-hidden /> Yeniden adlandır
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => open.move(child)}>
            <FolderInputIcon aria-hidden /> Başka ana kategoriye taşı
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <ToggleItem isActive={child.isActive} onSelect={() => open.toggle(child, parent)} />
        </RowMenu>
      </div>
      <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground/60" aria-hidden />
    </li>
  )
}

function RowMenu({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="size-8 shrink-0" aria-label={`${label} için işlemler`}>
          <EllipsisVerticalIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function ToggleItem({ isActive, onSelect }: { isActive: boolean; onSelect: () => void }) {
  return isActive ? (
    <DropdownMenuItem onSelect={onSelect} className="text-destructive-strong focus:text-destructive-strong">
      <EyeOffIcon aria-hidden /> Pasife al
    </DropdownMenuItem>
  ) : (
    <DropdownMenuItem onSelect={onSelect}>
      <EyeIcon aria-hidden /> Aktifleştir
    </DropdownMenuItem>
  )
}

function PanesSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,19rem)_minmax(0,1fr)]" aria-busy="true" aria-label="Yükleniyor">
      <div className="space-y-1.5 admin-box p-2">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="h-11 animate-pulse rounded-md bg-muted" />
        ))}
      </div>
      <div className="space-y-3 admin-box p-5 max-lg:hidden">
        <div className="h-6 w-40 animate-pulse rounded bg-muted" />
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-10 animate-pulse rounded-md bg-muted" />
        ))}
      </div>
    </div>
  )
}
