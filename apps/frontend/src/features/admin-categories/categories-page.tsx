import { Link, useNavigate, useSearchParams } from 'react-router'
import { ChevronLeftIcon, FolderTreeIcon, PlusIcon } from 'lucide-react'
import type { AdminCategoryNode } from '@sepotto/shared'
import { useCan } from '@/features/admin/can'
import { DeskButton, useDeskDialogs } from '@/features/admin/desk'
import { Breadcrumb, EmptyState, LoadError } from '@/features/admin/page-parts'
import { useReportError } from './actions'
import { CategoryMenu } from './category-menu'
import { CategoryNameDialog, installmentPhrase, installmentText } from './dialogs'
import { CategoryPill, OrderButtons } from './parts'
import { useCategoryTree, useReorderCategory } from './queries'

/** Durum süzgeci. "Aktif": yeni ilanda seçilebilenler. "Pasif": kendisi veya ana kategorisi pasif olanlar. */
const FILTERS = [
  { slug: 'tumu', label: 'Tümü', none: 'Alt kategorisi yok' },
  { slug: 'aktif', label: 'Aktif', none: 'Aktif alt kategorisi yok' },
  { slug: 'pasif', label: 'Pasif', none: 'Pasif alt kategorisi yok' },
] as const
type Filter = (typeof FILTERS)[number]

/** Ekranda gösterilecek ağaç: süzgece göre. */
function filterTree(items: AdminCategoryNode[], filter: Filter['slug']): AdminCategoryNode[] {
  if (filter === 'tumu') return items
  if (filter === 'aktif') {
    return items.filter((r) => r.isActive).map((r) => ({ ...r, children: r.children.filter((c) => c.isActive) }))
  }
  // Pasif: pasif ana kategoriler (bütün altlarıyla) + aktif ana kategorilerin pasif altları
  return items
    .map((r) => (r.isActive ? { ...r, children: r.children.filter((c) => !c.isActive) } : r))
    .filter((r) => !r.isActive || r.children.length > 0)
}

/**
 * Karar #105 · Yönetim › Kategoriler: solda ana kategoriler, sağda seçilenin alt kategorileri. Özel alanlar alt kategorinin
 * sayfasında. Seçili ana kategori ve süzgeç adreste durur (?ana=…&durum=…). Dar ekranda önce liste, seçilince alt kategoriler.
 */
export function AdminCategoriesPage() {
  const tree = useCategoryTree()
  return (
    <>
      <Breadcrumb items={[{ label: 'Yönetim', to: '/yonetim' }, { label: 'Kategoriler' }]} />
      {tree.data ? (
        <CategoriesDesk all={tree.data.items} />
      ) : tree.isError ? (
        <div className="dk">
          <LoadError message={tree.error.message} onRetry={() => void tree.refetch()} />
        </div>
      ) : (
        <div className="dk dk-list-main" aria-busy="true" aria-label="Yükleniyor">
          <div className="dk-list animate-pulse" />
          <div className="dk-loading">
            <i />
            <i />
            <i />
          </div>
        </div>
      )}
    </>
  )
}

function CategoriesDesk({ all }: { all: AdminCategoryNode[] }) {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const may = useCan()
  const dialogs = useDeskDialogs()
  const filter = FILTERS.find((f) => f.slug === params.get('durum')) ?? FILTERS[0]
  const visible = filterTree(all, filter.slug)
  /** Adreste seçili ana kategori (dar ekranda alt kategorilere geçişi belirler) */
  const chosen = visible.find((r) => r.id === params.get('ana'))
  /** Geniş ekranda sağda gösterilen: seçili olan, yoksa ilki */
  const shown = chosen ?? visible[0]

  /** Mevcut adresten yeni adres üretir. */
  const hrefWith = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v)
      else next.delete(k)
    }
    return `?${next}`
  }
  const addRoot = () =>
    dialogs.show((close) => (
      // Yeni ana kategori seçilir; süzgeç onu gizlemesin diye kalkar
      <CategoryNameDialog mode={{ kind: 'root' }} onDone={(d) => void navigate(hrefWith({ ana: d.id, durum: null }))} onClose={close} />
    ))

  return (
    <div className="dk dk-list-main" data-detail={chosen ? true : undefined}>
      <nav className="dk-list" aria-label="Ana kategoriler">
        <header>
          <h1>Kategoriler</h1>
          {may('category.edit') && (
            <DeskButton kind="main" size="sm" onClick={addRoot}>
              <PlusIcon aria-hidden />
              Ana kategori
            </DeskButton>
          )}
        </header>
        <div className="dk-list-filter">
          <div className="dk-seg" role="group" aria-label="Durum süzgeci">
            {FILTERS.map((f) => (
              <Link
                key={f.slug}
                to={hrefWith({ durum: f.slug === 'tumu' ? null : f.slug })}
                replace
                aria-current={f === filter ? 'page' : undefined}
              >
                {f.label}
              </Link>
            ))}
          </div>
        </div>
        {visible.length === 0 ? (
          <p className="dk-empty">{filter.slug === 'pasif' ? 'Pasif kategori yok' : 'Kategori yok'}</p>
        ) : (
          <div className="dk-items">
            {visible.map((r) => (
              <Link
                key={r.id}
                to={hrefWith({ ana: r.id })}
                data-off={!r.isActive || undefined}
                aria-current={r === shown ? 'page' : undefined}
              >
                <b>{r.name}</b>
                <small>{r.children.length} alt kategori</small>
                <span>{r.isActive ? `${r.listingCount.toLocaleString('tr-TR')} ilan` : 'Pasif'}</span>
              </Link>
            ))}
          </div>
        )}
      </nav>
      {shown ? (
        <RootDesk
          key={shown.id}
          root={shown}
          total={all.find((r) => r.id === shown.id)?.children.length ?? 0}
          position={visible.indexOf(shown)}
          rootCount={visible.length}
          filter={filter}
          backHref={hrefWith({ ana: null })}
          dialogs={dialogs}
        />
      ) : (
        <section className="dk-main">
          <EmptyState icon={FolderTreeIcon} title={filter.slug === 'pasif' ? 'Pasif kategori yok' : 'Henüz kategori yok'}>
            {all.length === 0 && may('category.edit') && (
              <DeskButton kind="main" onClick={addRoot}>
                <PlusIcon aria-hidden /> Ana kategori ekle
              </DeskButton>
            )}
          </EmptyState>
        </section>
      )}
      {dialogs.host}
    </div>
  )
}

/** Seçilen ana kategori ve alt kategorileri */
function RootDesk({
  root,
  total,
  position,
  rootCount,
  filter,
  backHref,
  dialogs,
}: {
  root: AdminCategoryNode
  /** Süzgeçten bağımsız alt kategori sayısı */
  total: number
  position: number
  rootCount: number
  filter: Filter
  backHref: string
  dialogs: ReturnType<typeof useDeskDialogs>
}) {
  const navigate = useNavigate()
  const canEdit = useCan()('category.edit')
  const reorder = useReorderCategory()
  const report = useReportError()
  const canReorder = canEdit && filter.slug === 'tumu'
  const move = (id: string, direction: 'up' | 'down') => reorder.mutate({ id, direction }, { onError: report })

  return (
    <section className="dk-main" aria-labelledby="ana-kategori">
      <header className="dk-head">
        <Link to={backHref} className="dk-back">
          <ChevronLeftIcon aria-hidden />
          Kategoriler
        </Link>
        <div>
          <h2 id="ana-kategori">{root.name}</h2>
          <p>
            {root.listingCount} ilan, {root.publishedCount} yayında, {installmentPhrase(root.maxInstallments)}
          </p>
        </div>
        <CategoryPill isActive={root.isActive} />
        {canReorder && (
          <OrderButtons
            label={`${root.name} ana kategorisini`}
            isFirst={position === 0}
            isLast={position === rootCount - 1}
            busy={reorder.isPending}
            onMove={(d) => move(root.id, d)}
          />
        )}
        <CategoryMenu category={root} parent={null} childCount={total} dialogs={dialogs} />
        {canEdit && (
          <DeskButton
            kind="main"
            onClick={() =>
              dialogs.show((close) => (
                <CategoryNameDialog
                  mode={{ kind: 'child', parent: root }}
                  // Özel alanlarını tanımlamak için yeni alt kategorinin sayfasına gidilir
                  onDone={(d) => void navigate(`/yonetim/kategoriler/${d.id}`)}
                  onClose={close}
                />
              ))
            }
          >
            <PlusIcon aria-hidden />
            Alt kategori
          </DeskButton>
        )}
      </header>
      <div className="dk-body">
        {root.children.length === 0 ? (
          <EmptyState icon={FolderTreeIcon} title={filter.none} />
        ) : (
          <table className="dk-table dk-cats" aria-busy={reorder.isPending}>
            <thead>
              <tr>
                {canReorder && <th>Sıra</th>}
                <th>Alt kategori</th>
                <th className="dk-fields">Özel alanlar</th>
                <th>Taksit</th>
                <th className="dk-num">İlan</th>
                <th className="dk-num">Yayında</th>
                <th>Durum</th>
                <th>
                  <span className="sr-only">İşlem</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {root.children.map((c, i) => (
                <tr key={c.id} className="dk-row" data-off={!(c.isActive && root.isActive) || undefined}>
                  {canReorder && (
                    <td className="dk-ord">
                      <OrderButtons
                        label={`${c.name} alt kategorisini`}
                        isFirst={i === 0}
                        isLast={i === root.children.length - 1}
                        busy={reorder.isPending}
                        onMove={(d) => move(c.id, d)}
                      />
                    </td>
                  )}
                  <td className="dk-name">
                    <Link to={`/yonetim/kategoriler/${c.id}`} data-row>
                      <b>{c.name}</b>
                    </Link>
                  </td>
                  <td className="dk-wrap dk-fields" title={c.fieldLabels.join(', ') || undefined}>
                    {c.fieldLabels.length > 0 ? fieldSummary(c.fieldLabels) : <span className="dk-zero">Özel alan yok</span>}
                  </td>
                  <td data-label="Taksit">{installmentText(c.maxInstallments, root.maxInstallments)}</td>
                  <td className="dk-num" data-label="İlan">
                    <Num value={c.listingCount} />
                  </td>
                  <td className="dk-num" data-label="Yayında">
                    <Num value={c.publishedCount} />
                  </td>
                  <td>
                    <CategoryPill isActive={c.isActive} parentActive={root.isActive} />
                  </td>
                  <td className="dk-menu">
                    <CategoryMenu category={c} parent={root} dialogs={dialogs} plain />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  )
}

/** "Marka, Bellek, Disk +2" */
const fieldSummary = (labels: string[]) => labels.slice(0, 3).join(', ') + (labels.length > 3 ? ` +${labels.length - 3}` : '')

const Num = ({ value }: { value: number }) =>
  value === 0 ? <span className="dk-zero">0</span> : <b>{value.toLocaleString('tr-TR')}</b>
