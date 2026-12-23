import { Link, Navigate, useParams } from 'react-router'
import { ChevronDownIcon, ListChecksIcon, PencilIcon, PlusIcon } from 'lucide-react'
import { CATEGORY_FIELDS_MAX, FIELD_TYPE_LABELS, type AdminCategoryDetail, type AdminCategoryField } from '@sepotto/shared'
import { useCan } from '@/features/admin/can'
import { DeskButton, useDeskDialogs } from '@/features/admin/desk'
import { DetailState } from '@/features/admin/desk-detail'
import { Breadcrumb, EmptyState } from '@/features/admin/page-parts'
import { Pill } from '@/features/admin/ui'
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { useReportError } from './actions'
import { CategoryMenu } from './category-menu'
import { ConfirmDialog, installmentPhrase } from './dialogs'
import { FieldDialog } from './field-dialog'
import { CategoryPill, MoreMenu, OrderButtons, ToggleItem } from './parts'
import { useCategoryDetail, useCategoryTree, useReorderField, useSetFieldActive } from './queries'
import { fieldStatusCopy } from './status-copy'

const ROOT = '/yonetim/kategoriler'
/** Ana kategori seçili olarak liste adresi */
const listHref = (rootId: string) => `${ROOT}?ana=${encodeURIComponent(rootId)}`

/**
 * Karar #105 · Alt kategori: solda kardeşleri, ortada özel alanları, sağda ilan formundaki görünüşü. Ana kategoriler kendi
 * sayfası yerine listede yönetilir: buraya gelinirse oraya yönlendirilir.
 */
export function AdminCategoryDetailPage() {
  const { id = '' } = useParams()
  const { data, error, refetch } = useCategoryDetail(id)
  if (data?.parent === null) return <Navigate to={listHref(data.id)} replace />
  return (
    <>
      <Breadcrumb
        items={[
          { label: 'Yönetim', to: '/yonetim' },
          { label: 'Kategoriler', to: ROOT },
          ...(data ? [{ label: data.parent.name, to: listHref(data.parent.id) }, { label: data.name }] : []),
        ]}
      />
      {data ? (
        <CategoryDesk category={data} parent={data.parent} />
      ) : (
        <DetailState
          error={error}
          retry={() => void refetch()}
          missing="Kategori bulunamadı"
          backHref={ROOT}
          backLabel="Kategorilere dön"
        />
      )}
    </>
  )
}

function CategoryDesk({ category, parent }: { category: AdminCategoryDetail; parent: NonNullable<AdminCategoryDetail['parent']> }) {
  const may = useCan()
  const dialogs = useDeskDialogs()
  const siblings = useCategoryTree().data?.items.find((r) => r.id === parent.id)?.children ?? []
  const full = category.fields.length >= CATEGORY_FIELDS_MAX
  const edit = (field: AdminCategoryField | null) =>
    dialogs.show((close) => <FieldDialog categoryId={category.id} field={field} onClose={close} />)
  const preview = <FormPreview fields={category.fields.filter((f) => f.isActive)} />

  return (
    <div className="dk dk-three" data-detail>
      <nav className="dk-list" aria-label={`${parent.name} alt kategorileri`}>
        <header>
          <h2>{parent.name}</h2>
          <Link to={listHref(parent.id)} className="dk-btn" data-size="sm">
            Tümü
          </Link>
        </header>
        <div className="dk-items">
          {siblings.map((c) => (
            <Link
              key={c.id}
              to={`${ROOT}/${c.id}`}
              data-off={!c.isActive || undefined}
              aria-current={c.id === category.id ? 'page' : undefined}
            >
              <b>{c.name}</b>
              <small>{c.activeFieldCount} özel alan</small>
              <span>{c.isActive ? `${c.listingCount.toLocaleString('tr-TR')} ilan` : 'Pasif'}</span>
            </Link>
          ))}
        </div>
      </nav>
      <section className="dk-main" aria-labelledby="alt-kategori">
        <header className="dk-head">
          <div>
            <h1 id="alt-kategori">{category.name}</h1>
            <p>
              {category.listingCount} ilan, {category.publishedCount} yayında,{' '}
              {installmentPhrase(category.maxInstallments, parent.maxInstallments)}
            </p>
          </div>
          <CategoryPill isActive={category.isActive} parentActive={parent.isActive} />
          <CategoryMenu category={category} parent={parent} dialogs={dialogs} />
          {may('category.edit') && (
            <DeskButton
              kind="main"
              disabled={full}
              title={full ? `En çok ${CATEGORY_FIELDS_MAX} özel alan olabilir` : undefined}
              onClick={() => edit(null)}
            >
              <PlusIcon aria-hidden />
              Özel alan
            </DeskButton>
          )}
        </header>
        <div className="dk-body">
          {category.fields.length === 0 ? (
            <EmptyState icon={ListChecksIcon} title="Henüz özel alan yok" />
          ) : (
            <Fields category={category} dialogs={dialogs} onEdit={edit} />
          )}
          <div className="dk-narrow dk-context">
            <h3 className="dk-band">İlan formunda</h3>
            {preview}
          </div>
        </div>
      </section>
      <aside className="dk-side dk-wide-only" aria-label="İlan formunda">
        <header>
          <h2>İlan formunda</h2>
        </header>
        <div className="dk-side-body dk-flush">{preview}</div>
      </aside>
      {dialogs.host}
    </div>
  )
}

function Fields({
  category,
  dialogs,
  onEdit,
}: {
  category: AdminCategoryDetail
  dialogs: ReturnType<typeof useDeskDialogs>
  onEdit: (field: AdminCategoryField) => void
}) {
  const may = useCan()
  const canEdit = may('category.edit')
  const canToggle = may('category.toggle')
  const reorder = useReorderField(category.id)
  const setActive = useSetFieldActive(category.id)
  const report = useReportError()
  return (
    <table className="dk-table dk-cats" aria-busy={reorder.isPending}>
      <thead>
        <tr>
          {canEdit && <th>Sıra</th>}
          <th>Özel alan</th>
          <th>Tür</th>
          <th>Doldurma</th>
          <th>
            <span className="sr-only">İşlem</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {category.fields.map((f, i) => (
          <tr key={f.id} className={canEdit ? 'dk-row' : undefined} data-off={!f.isActive || undefined}>
            {canEdit && (
              <td className="dk-ord">
                <OrderButtons
                  label={`${f.label} alanını`}
                  isFirst={i === 0}
                  isLast={i === category.fields.length - 1}
                  busy={reorder.isPending}
                  onMove={(direction) => reorder.mutate({ fieldId: f.id, direction }, { onError: report })}
                />
              </td>
            )}
            <td className="dk-name dk-wrap">
              {canEdit ? (
                <button type="button" data-row aria-label={`${f.label} alanını düzenle`} onClick={() => onEdit(f)}>
                  <b>{f.label}</b>
                </button>
              ) : (
                <b>{f.label}</b>
              )}
              {f.options.length > 0 && <small>{f.options.join(', ')}</small>}
            </td>
            <td>{FIELD_TYPE_LABELS[f.type]}</td>
            <td>
              {!f.isActive ? (
                <Pill tone="muted">Pasif</Pill>
              ) : f.required ? (
                <Pill tone="success">Zorunlu</Pill>
              ) : (
                <span className="dk-zero">İsteğe bağlı</span>
              )}
            </td>
            <td className="dk-menu">
              {(canEdit || canToggle) && (
                <MoreMenu label={f.label} plain>
                  {canEdit && (
                    <DropdownMenuItem onSelect={() => onEdit(f)}>
                      <PencilIcon aria-hidden /> Düzenle
                    </DropdownMenuItem>
                  )}
                  {canEdit && canToggle && <DropdownMenuSeparator />}
                  {canToggle && (
                    <ToggleItem
                      isActive={f.isActive}
                      onSelect={() =>
                        dialogs.show((close) => (
                          <ConfirmDialog
                            copy={fieldStatusCopy(f)}
                            run={() => setActive.mutateAsync({ fieldId: f.id, active: !f.isActive })}
                            onClose={close}
                          />
                        ))
                      }
                    />
                  )}
                </MoreMenu>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** Üyenin ilan verirken göreceği alanlar (yalnız aktifler, sırayla). Yalnız gösterim: hiçbir şey yazılmaz, kaydedilmez. */
function FormPreview({ fields }: { fields: AdminCategoryField[] }) {
  if (fields.length === 0) return <p className="dk-empty">Bu kategoriye özel alan sorulmaz</p>
  return (
    <div className="dk-formview" inert>
      {fields.map((f) => (
        <div key={f.id} className="dk-field">
          <span>
            {f.label} {!f.required && <small>isteğe bağlı</small>}
          </span>
          {f.type === 'BOOLEAN' ? (
            <div className="dk-seg">
              <button type="button">Evet</button>
              <button type="button">Hayır</button>
            </div>
          ) : (
            <span className="dk-input">
              {f.type === 'NUMBER' ? 'Sayı girin' : f.type === 'TEXT' ? 'Yazın' : `Seçin (${f.options.length} seçenek)`}
              {f.type === 'SELECT' && <ChevronDownIcon aria-hidden />}
            </span>
          )}
        </div>
      ))}
    </div>
  )
}
