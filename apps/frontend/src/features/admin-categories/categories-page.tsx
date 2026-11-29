import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ChevronRightIcon,
  EllipsisVerticalIcon,
  EyeIcon,
  EyeOffIcon,
  FolderIcon,
  FolderInputIcon,
  FolderOpenIcon,
  FolderTreeIcon,
  ListChecksIcon,
  ListPlusIcon,
  PencilIcon,
  PlusIcon,
  TagIcon,
  XIcon,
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
import { CategoryStatusBadge, ReorderButtons, StepLabel } from './parts'
import { reportActionError } from './actions'
import { CategoryNameDialog, ConfirmDialog, MoveCategoryDialog, type NameDialogMode } from './dialogs'
import { categoryStatusCopy, type StatusTarget } from './status-copy'
import { useCategoryTree, useRefreshCategories, useReorderCategory, useSetCategoryActive } from './queries'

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
    <div className="space-y-6">
      <div className="space-y-3">
        <Breadcrumb items={[{ label: 'Yönetim', to: '/yonetim' }, { label: 'Kategoriler' }]} />
        <PageHeader
          title="Kategoriler"
          description="Üyeler ilan verirken önce ana kategoriyi, sonra alt kategoriyi seçer ve o alt kategorinin özel alanlarını doldurur."
        >
          {counts && (
            <nav aria-label="Durum süzgeci" className="inline-flex rounded-lg border bg-card p-1 shadow-xs">
              {FILTERS.map((f) => {
                const active = f.slug === filter
                return (
                  <Link
                    key={f.slug}
                    to={hrefWith({ durum: f.slug === 'tumu' ? null : f.slug })}
                    aria-current={active ? 'page' : undefined}
                    title={`${f.label}: ana ve alt kategoriler birlikte ${counts[f.slug]}`}
                    className={cn(
                      'flex h-8 items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors',
                      'focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                      active ? 'bg-primary text-primary-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {f.label}
                    <span className={cn('text-xs tabular-nums', active ? 'text-primary-foreground/80' : 'text-muted-foreground')}>
                      {counts[f.slug]}
                    </span>
                  </Link>
                )
              })}
            </nav>
          )}
        </PageHeader>
      </div>

      {/* Telefonda alt kategoriler açıkken gizlenir (yer kaplamasın) */}
      <HowItWorks items={all} className={cn(chosen && 'max-lg:hidden')} />

      {tree.isPending ? (
        <PanesSkeleton />
      ) : tree.isError ? (
        <section className="rounded-xl border bg-card shadow-xs">
          <LoadError message={tree.error.message} onRetry={() => void tree.refetch()} />
        </section>
      ) : all.length === 0 ? (
        <section className="rounded-xl border bg-card shadow-xs">
          <EmptyState
            icon={FolderTreeIcon}
            title="Henüz kategori yok"
            description="Önce bir ana kategori (ör. Vasıta), sonra altına alt kategoriler (ör. Otomobil) ekleyin."
          >
            <Button size="sm" onClick={open.addRoot}>
              <PlusIcon aria-hidden /> Ana kategori ekle
            </Button>
          </EmptyState>
        </section>
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,19rem)_minmax(0,1fr)]">
          {/* ① Ana kategoriler. Telefonda bir ana kategori seçiliyse gizlenir (alt kategoriler görünür). */}
          <section
            aria-labelledby="ana-kategoriler"
            className={cn('overflow-hidden rounded-xl border bg-card shadow-xs lg:sticky lg:top-24', chosen && 'max-lg:hidden')}
          >
            <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
              <h2 id="ana-kategoriler">
                <StepLabel step={1}>Ana kategoriler</StepLabel>
              </h2>
              <Button size="sm" variant="outline" onClick={open.addRoot} title="Yeni ana kategori ekle">
                <PlusIcon aria-hidden /> Ekle
              </Button>
            </div>
            {visible.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-muted-foreground">
                {filter === 'aktif' ? 'Aktif kategori yok.' : 'Pasif kategori yok.'}
              </p>
            ) : (
              <ul className="space-y-0.5 p-2">
                {visible.map((root) => (
                  <RootItem key={root.id} root={root} selected={root.id === shown?.id} href={hrefWith({ ana: root.id })} />
                ))}
              </ul>
            )}
          </section>

          {/* ② Seçilen ana kategori ve alt kategorileri */}
          {shown ? (
            <RootPanel
              key={shown.id}
              root={shown}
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
            <section className="rounded-xl border bg-card shadow-xs max-lg:hidden">
              <EmptyState icon={FolderTreeIcon} title={filter === 'aktif' ? 'Aktif kategori yok' : 'Pasif kategori yok'} />
            </section>
          )}
        </div>
      )}

      <p className="text-sm text-muted-foreground">
        Kategoriler silinmez, pasife alınır: pasif kategori yeni ilanlarda seçilemez, eski ilanlar kategorisini korur.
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

interface Openers {
  addRoot: () => void
  addChild: (root: AdminCategoryNode) => void
  rename: (node: AdminCategoryNode) => void
  move: (node: AdminCategoryNode) => void
  toggle: (node: AdminCategoryNode, parent: AdminCategoryNode | null) => void
}

// ───────────── "Nasıl çalışır?" şeridi ─────────────

const GUIDE_KEY = 'kategoriler.rehber-gizli'

function readGuideHidden(): boolean {
  try {
    return localStorage.getItem(GUIDE_KEY) === '1'
  } catch {
    return false
  }
}

/**
 * Üç seviyeyi gerçek verinizden bir örnekle anlatır: Vasıta → Otomobil → Kilometre, Model yılı → İlan.
 * Gizlenebilir; tercih bu tarayıcıda hatırlanır.
 */
function HowItWorks({ items, className }: { items: AdminCategoryNode[]; className?: string }) {
  const [hidden, setHidden] = useState(readGuideHidden)
  const toggle = (value: boolean) => {
    setHidden(value)
    try {
      if (value) localStorage.setItem(GUIDE_KEY, '1')
      else localStorage.removeItem(GUIDE_KEY)
    } catch {
      // Tarayıcı depolaması kapalıysa yalnız bu sayfa açıkken hatırlanır
    }
  }

  if (hidden) {
    return (
      <Button
        variant="link"
        size="sm"
        className={cn('h-auto p-0 text-muted-foreground', className)}
        onClick={() => toggle(false)}
      >
        Kategoriler nasıl çalışır?
      </Button>
    )
  }

  // Örnek: alanları olan ilk aktif alt kategori; yoksa genel örnek
  const root = items.find((r) => r.isActive && r.children.some((c) => c.isActive && c.fieldLabels.length > 0))
  const child = root?.children.find((c) => c.isActive && c.fieldLabels.length > 0)
  const steps = [
    { step: 1 as const, title: 'Ana kategori', example: root?.name ?? 'Vasıta', text: 'İlanları gruplar' },
    { step: 2 as const, title: 'Alt kategori', example: child?.name ?? 'Otomobil', text: 'İlan buraya verilir' },
    {
      step: 3 as const,
      title: 'Özel alanlar',
      example: child ? child.fieldLabels.slice(0, 2).join(', ') : 'Kilometre, Model yılı',
      text: 'İlan verirken sorulur',
    },
  ]

  return (
    <section aria-label="Kategoriler nasıl çalışır" className={cn('relative rounded-xl border border-primary/15 bg-accent/60 p-4 pr-11 sm:p-5 sm:pr-12', className)}>
      <button
        type="button"
        onClick={() => toggle(true)}
        className="absolute top-3 right-3 rounded-md p-1 text-muted-foreground transition-colors hover:bg-background/70 hover:text-foreground"
        aria-label="Açıklamayı gizle"
        title="Gizle"
      >
        <XIcon className="size-4" />
      </button>
      <ol className="grid gap-3 sm:grid-cols-[1fr_auto_1fr_auto_1fr] sm:items-center">
        {steps.map((s, i) => (
          <li key={s.step} className="contents">
            <div className="flex min-w-0 items-start gap-3">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground tabular-nums">
                {s.step}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold">{s.title}</p>
                <p className="text-sm text-muted-foreground">
                  <span className="font-medium text-foreground">{s.example}</span> · {s.text}
                </p>
              </div>
            </div>
            {i < steps.length - 1 && (
              <ArrowRightIcon className="hidden size-4 text-primary/50 sm:block" aria-hidden />
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}

// ───────────── ① Ana kategori satırı ─────────────

function RootItem({ root, selected, href }: { root: AdminCategoryNode; selected: boolean; href: string }) {
  const Icon = selected ? FolderOpenIcon : FolderIcon
  return (
    <li>
      <Link
        to={href}
        aria-current={selected ? 'true' : undefined}
        className={cn(
          'group flex items-center gap-3 rounded-lg px-2.5 py-2.5 transition-colors',
          'focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
          selected ? 'bg-accent ring-1 ring-primary/20' : 'hover:bg-muted/60',
        )}
      >
        <span
          className={cn(
            'flex size-9 shrink-0 items-center justify-center rounded-lg',
            selected ? 'bg-primary text-primary-foreground' : 'bg-primary/10 text-primary',
            !root.isActive && 'bg-muted text-muted-foreground',
          )}
        >
          <Icon className="size-4.5" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn('block truncate font-medium', !root.isActive && 'text-muted-foreground')}>{root.name}</span>
          <span className="block text-xs text-muted-foreground">
            {root.children.length} alt kategori{root.listingCount > 0 && ` · ${root.listingCount} ilan`}
          </span>
        </span>
        {!root.isActive && <CategoryStatusBadge isActive={false} />}
        <ChevronRightIcon
          className={cn('size-4 shrink-0 text-muted-foreground/60 transition-transform', selected && 'text-primary lg:translate-x-0.5')}
          aria-hidden
        />
      </Link>
    </li>
  )
}

// ───────────── ② Seçilen ana kategori ve alt kategorileri ─────────────

function RootPanel({
  root,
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
    <section aria-labelledby="secili-ana-kategori" className={cn('overflow-hidden rounded-xl border bg-card shadow-xs', className)}>
      {/* Ana kategori başlığı */}
      <div className="border-b bg-muted/30 px-4 py-4 sm:px-5">
        <Link
          to={backHref}
          className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground lg:hidden"
        >
          <ArrowLeftIcon className="size-4" aria-hidden /> Ana kategoriler
        </Link>
        <div className="flex flex-wrap items-start gap-3">
          {/* En az 12rem: dar ekranda düğmeler başlığın altına geçer, başlık sıkışmaz */}
          <div className="min-w-48 flex-1 space-y-1">
            <p className="text-xs font-medium text-muted-foreground">Ana kategori</p>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 id="secili-ana-kategori" className="text-xl font-semibold tracking-tight break-words">
                {root.name}
              </h2>
              <CategoryStatusBadge isActive={root.isActive} />
            </div>
            <p className="text-sm text-muted-foreground">
              {root.children.length} alt kategori · {root.listingCount} ilan
            </p>
          </div>
          <div className="flex items-center gap-1">
            {canReorder && (
              <ReorderButtons
                label={`${root.name} ana kategorisini`}
                isFirst={position === 0}
                isLast={position === total - 1}
                busy={busy}
                onMove={(d) => onReorder(root.id, d)}
              />
            )}
            <Button variant="outline" size="sm" onClick={() => open.rename(root)}>
              <PencilIcon aria-hidden /> Yeniden adlandır
            </Button>
            <RowMenu label={`${root.name} ana kategorisi`}>
              <DropdownMenuItem onSelect={() => open.addChild(root)}>
                <ListPlusIcon aria-hidden /> Alt kategori ekle
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <ToggleItem isActive={root.isActive} onSelect={() => open.toggle(root, null)} />
            </RowMenu>
          </div>
        </div>
        {!root.isActive && (
          <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Bu ana kategori pasif: altındaki alt kategoriler yeni ilanlarda seçilemez.
          </p>
        )}
      </div>

      {/* Alt kategoriler */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 pb-3 sm:px-5">
        <div className="min-w-48 flex-1 space-y-1">
          <h3>
            <StepLabel step={2}>Alt kategoriler</StepLabel>
          </h3>
          <p className="text-sm text-muted-foreground">İlanlar alt kategorilere verilir. Özel alanları düzenlemek için tıklayın.</p>
        </div>
        <Button size="sm" onClick={() => open.addChild(root)}>
          <PlusIcon aria-hidden /> Alt kategori ekle
        </Button>
      </div>

      {root.children.length === 0 ? (
        <div className="px-4 pb-5 sm:px-5">
          <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed px-6 py-10 text-center">
            <TagIcon className="size-5 text-muted-foreground" aria-hidden />
            <p className="font-medium">
              {filter === 'tumu' ? 'Bu ana kategoride alt kategori yok' : 'Bu süzgeçte gösterilecek alt kategori yok'}
            </p>
            {filter === 'tumu' && (
              <p className="max-w-sm text-sm text-muted-foreground">
                Alt kategorisi olmayan ana kategori ilan verirken listede görünmez. Ör. Vasıta için Otomobil, Motosiklet.
              </p>
            )}
          </div>
        </div>
      ) : (
        <ul className={cn('divide-y border-t transition-opacity', busy && 'opacity-70')}>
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
  const shownLabels = child.fieldLabels.slice(0, 4)
  const more = child.fieldLabels.length - shownLabels.length

  return (
    <li className="relative flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/40 sm:px-5">
      <span
        className={cn(
          'flex size-9 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset',
          selectable ? 'bg-card text-primary ring-border' : 'bg-muted text-muted-foreground ring-transparent',
        )}
      >
        <TagIcon className="size-4" aria-hidden />
      </span>

      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {/* "after:" ile bağlantı bütün satırı kaplar */}
          <Link
            to={`/yonetim/kategoriler/${child.id}`}
            className={cn(
              'truncate font-medium after:absolute after:inset-0 focus-visible:outline-none',
              'focus-visible:after:rounded-md focus-visible:after:ring-3 focus-visible:after:ring-ring/50',
              !selectable && 'text-muted-foreground',
            )}
          >
            {child.name}
          </Link>
          {!selectable && <CategoryStatusBadge isActive={child.isActive} parentActive={parent.isActive} />}
        </div>
        {shownLabels.length > 0 ? (
          <p className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-muted-foreground">Özel alanlar:</span>
            {shownLabels.map((label) => (
              <span key={label} className="rounded-md bg-muted px-1.5 py-0.5 font-medium text-foreground/80">
                {label}
              </span>
            ))}
            {more > 0 && <span className="text-muted-foreground">+{more}</span>}
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">Özel alan yok · yalnız başlık, açıklama, fiyat ve fotoğraf sorulur</p>
        )}
      </div>

      <span className="hidden shrink-0 text-sm text-muted-foreground tabular-nums sm:block">{child.listingCount} ilan</span>

      {/* Düğmeler bağlantının üstünde kalır (relative z-10) */}
      <div className="relative z-10 flex shrink-0 items-center">
        {canReorder && (
          <ReorderButtons
            label={`${child.name} alt kategorisini`}
            isFirst={isFirst}
            isLast={isLast}
            busy={busy}
            onMove={(d) => onReorder(child.id, d)}
          />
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
    <DropdownMenuItem onSelect={onSelect} className="text-amber-700 focus:text-amber-800">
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
    <div className="grid gap-5 lg:grid-cols-[minmax(0,19rem)_minmax(0,1fr)]" aria-hidden>
      <div className="space-y-2 rounded-xl border bg-card p-3">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="h-12 animate-pulse rounded-lg bg-muted" />
        ))}
      </div>
      <div className="space-y-3 rounded-xl border bg-card p-5 max-lg:hidden">
        <div className="h-6 w-40 animate-pulse rounded bg-muted" />
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-14 animate-pulse rounded-lg bg-muted" />
        ))}
      </div>
    </div>
  )
}
