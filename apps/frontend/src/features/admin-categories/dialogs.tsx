import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { toast } from 'sonner'
import { CircleAlertIcon, FolderInputIcon, FolderPlusIcon, PencilIcon, type LucideIcon } from 'lucide-react'
import {
  CATEGORY_NAME_MAX,
  renameCategorySchema,
  type AdminCategoryDetail,
  type AdminCategoryNode,
} from '@sepotto/shared'
import { applyApiErrors } from '@/lib/form-errors'
import { FormField } from '@/components/form-field'
import { FormNotice } from '@/components/form-notice'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { ActionDialog } from './parts'
import { isStaleError, lockedSubmit } from './actions'
import {
  useCategoryTree,
  useCreateCategory,
  useMoveCategory,
  useRefreshCategories,
  useRenameCategory,
} from './queries'

/** Pencere başlığı: simge + başlık + açıklama. */
function DialogHeading({
  icon: Icon,
  title,
  description,
  tone = 'bg-accent text-primary ring-primary/15',
}: {
  icon: LucideIcon
  title: string
  description: React.ReactNode
  tone?: string
}) {
  return (
    <div className="flex gap-4 pr-6">
      <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-full ring-1', tone)}>
        <Icon className="size-5" aria-hidden />
      </span>
      <div className="space-y-1.5">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </div>
    </div>
  )
}

/** Hata kayıt bu arada değiştiği için mi? Öyleyse pencere kapanır, güncel liste gösterilir. */
function handleStale(error: unknown, onClose: () => void, refresh: () => void): boolean {
  if (!isStaleError(error)) return false
  toast.error(error.message)
  onClose()
  void refresh()
  return true
}

// ───────────── Ekle / yeniden adlandır ─────────────

export type NameDialogMode =
  | { kind: 'root' }
  | { kind: 'child'; parent: { id: string; name: string } }
  | { kind: 'rename'; category: { id: string; name: string } }

const NAME_FIELDS = ['name'] as const

export function CategoryNameDialog({
  mode,
  onClose,
  onDone,
}: {
  mode: NameDialogMode | null
  onClose: () => void
  /** Başarılı olunca güncel kategori (ör. yeni alt kategoriye gitmek için) */
  onDone?: (detail: AdminCategoryDetail) => void
}) {
  return (
    <ActionDialog open={mode !== null} onClose={onClose}>
      {({ setBusy }) => mode && <NameForm mode={mode} setBusy={setBusy} onClose={onClose} onDone={onDone} />}
    </ActionDialog>
  )
}

function NameForm({
  mode,
  setBusy,
  onClose,
  onDone,
}: {
  mode: NameDialogMode
  setBusy: (busy: boolean) => void
  onClose: () => void
  onDone?: (detail: AdminCategoryDetail) => void
}) {
  const create = useCreateCategory()
  const rename = useRenameCategory()
  const refresh = useRefreshCategories()
  const [notice, setNotice] = useState<string | null>(null)

  const form = useForm({
    resolver: zodResolver(renameCategorySchema),
    defaultValues: { name: mode.kind === 'rename' ? mode.category.name : '' },
    mode: 'onTouched',
  })
  const {
    register,
    formState: { errors, isSubmitting },
  } = form
  const length = useWatch({ control: form.control, name: 'name' }).length

  const copy = {
    root: {
      icon: FolderPlusIcon,
      title: 'Yeni ana kategori',
      description: 'Ana kategori alt kategorileri gruplar (ör. Vasıta). İlanlar ve özel alanlar alt kategoride tanımlanır.',
      submit: 'Ekle',
      submitting: 'Ekleniyor…',
      placeholder: 'Ör. Spor ve Outdoor',
    },
    child: {
      icon: FolderPlusIcon,
      title: 'Alt kategori ekle',
      description: (
        <>
          <strong className="text-foreground">{mode.kind === 'child' && mode.parent.name}</strong> altına yeni alt
          kategori. Listenin sonuna eklenir.
        </>
      ),
      submit: 'Ekle',
      submitting: 'Ekleniyor…',
      placeholder: 'Ör. Kamp Malzemesi',
    },
    rename: {
      icon: PencilIcon,
      title: 'Yeniden adlandır',
      description: 'Bu kategorideki ilanlar yeni adla görünür. Eski ad işlem geçmişinde saklanır.',
      submit: 'Kaydet',
      submitting: 'Kaydediliyor…',
      placeholder: undefined,
    },
  }[mode.kind]

  const submit = form.handleSubmit(async ({ name }) => {
    setNotice(null)
    try {
      const detail =
        mode.kind === 'rename'
          ? await rename.mutateAsync({ id: mode.category.id, name })
          : await create.mutateAsync({ name, parentId: mode.kind === 'child' ? mode.parent.id : null })
      toast.success(mode.kind === 'rename' ? 'Kategori adı güncellendi.' : `"${detail.name}" eklendi.`)
      onClose()
      onDone?.(detail)
    } catch (error) {
      if (handleStale(error, onClose, refresh)) return
      setNotice(applyApiErrors(error, form.setError, NAME_FIELDS))
    }
  })

  return (
    <form onSubmit={lockedSubmit(submit, setBusy)} noValidate className="flex flex-col gap-5">
      <DialogHeading icon={copy.icon} title={copy.title} description={copy.description} />
      {notice && <FormNotice notice={{ tone: 'error', message: notice }} />}

      <FormField id="category-name" label="Kategori adı" error={errors.name}>
        {(field) => (
          <div className="space-y-1.5">
            <Input
              {...field}
              autoFocus
              maxLength={CATEGORY_NAME_MAX}
              placeholder={copy.placeholder}
              autoComplete="off"
              className="h-10"
              {...register('name')}
            />
            <p className="text-right text-xs text-muted-foreground tabular-nums">
              {length}/{CATEGORY_NAME_MAX}
            </p>
          </div>
        )}
      </FormField>

      <DialogFooter>
        <Button type="button" variant="outline" size="lg" onClick={onClose} disabled={isSubmitting}>
          Vazgeç
        </Button>
        <Button type="submit" size="lg" disabled={isSubmitting}>
          {isSubmitting ? copy.submitting : copy.submit}
        </Button>
      </DialogFooter>
    </form>
  )
}

// ───────────── Başka ana kategoriye taşı ─────────────

export function MoveCategoryDialog({
  category,
  onClose,
}: {
  category: { id: string; name: string; parentId: string | null } | null
  onClose: () => void
}) {
  return (
    <ActionDialog open={category !== null} onClose={onClose}>
      {({ setBusy }) => category && <MoveForm category={category} setBusy={setBusy} onClose={onClose} />}
    </ActionDialog>
  )
}

function MoveForm({
  category,
  setBusy,
  onClose,
}: {
  category: { id: string; name: string; parentId: string | null }
  setBusy: (busy: boolean) => void
  onClose: () => void
}) {
  const tree = useCategoryTree()
  const move = useMoveCategory()
  const refresh = useRefreshCategories()
  const [selected, setSelected] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const targets: AdminCategoryNode[] = (tree.data?.items ?? []).filter((r) => r.id !== category.parentId)
  const current = tree.data?.items.find((r) => r.id === category.parentId)

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!selected) {
      setError('Taşınacak ana kategoriyi seçin')
      return
    }
    setError(null)
    setSubmitting(true)
    try {
      const detail = await move.mutateAsync({ id: category.id, parentId: selected })
      toast.success(`"${category.name}" artık "${detail.parent?.name}" altında.`)
      onClose()
    } catch (err) {
      if (handleStale(err, onClose, refresh)) return
      setError(err instanceof Error ? err.message : 'Taşınamadı')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={lockedSubmit(submit, setBusy)} noValidate className="flex flex-col gap-5">
      <DialogHeading
        icon={FolderInputIcon}
        title="Başka ana kategoriye taşı"
        description={
          <>
            <strong className="text-foreground">{category.name}</strong>
            {current && <> şu an {current.name} altında.</>} İlanları ve özel alanlarıyla birlikte taşınır; yeni yerinde
            listenin sonuna eklenir.
          </>
        }
      />

      <fieldset className="space-y-2" aria-describedby={error ? 'move-error' : undefined}>
        <legend className="mb-2 text-sm font-medium">Yeni ana kategori</legend>
        {tree.isPending ? (
          <p className="text-sm text-muted-foreground">Yükleniyor…</p>
        ) : targets.length === 0 ? (
          <p className="text-sm text-muted-foreground">Taşınabilecek başka ana kategori yok.</p>
        ) : (
          <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
            {targets.map((t) => (
              <label
                key={t.id}
                className={cn(
                  'flex cursor-pointer items-center gap-3 rounded-md border px-3 py-2.5 text-sm transition-colors',
                  'has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50',
                  selected === t.id ? 'border-primary bg-accent' : 'hover:bg-muted/60',
                )}
              >
                <input
                  type="radio"
                  name="parentId"
                  value={t.id}
                  checked={selected === t.id}
                  onChange={() => {
                    setSelected(t.id)
                    setError(null)
                  }}
                  className="size-4 accent-primary"
                />
                <span className="min-w-0 flex-1 truncate font-medium">{t.name}</span>
                {!t.isActive && <span className="text-xs font-medium text-warning-strong">pasif</span>}
              </label>
            ))}
          </div>
        )}
        {selected && targets.find((t) => t.id === selected)?.isActive === false && (
          <p className="text-xs text-warning-strong">
            Seçilen ana kategori pasif: taşınan kategori, ana kategori aktifleşene kadar yeni ilanlarda seçilemez.
          </p>
        )}
        {error && (
          <p id="move-error" role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </fieldset>

      <DialogFooter>
        <Button type="button" variant="outline" size="lg" onClick={onClose} disabled={submitting}>
          Vazgeç
        </Button>
        <Button type="submit" size="lg" disabled={submitting || targets.length === 0}>
          {submitting ? 'Taşınıyor…' : 'Taşı'}
        </Button>
      </DialogFooter>
    </form>
  )
}

// ───────────── Onay penceresi (pasife al / aktifleştir) ─────────────

export interface ConfirmCopy {
  title: string
  /** Kime yapılıyor: kalın gösterilir */
  subject: string
  /** İşlemin sonuçları, madde madde */
  effects: string[]
  /** Dikkat çekilecek not (sarı) */
  warning?: string
  confirm: string
  confirming: string
  destructive?: boolean
  icon: LucideIcon
}

/**
 * Onay penceresi (karar #32: pasife alma onayı). Etkiler madde madde gösterilir;
 * kullanıcı ne olacağını bilerek onaylar.
 */
export function ConfirmDialog({
  copy,
  onConfirm,
  onClose,
}: {
  copy: ConfirmCopy | null
  onConfirm: () => Promise<void>
  onClose: () => void
}) {
  return (
    <ActionDialog open={copy !== null} onClose={onClose}>
      {({ setBusy }) => copy && <ConfirmForm copy={copy} onConfirm={onConfirm} setBusy={setBusy} onClose={onClose} />}
    </ActionDialog>
  )
}

function ConfirmForm({
  copy,
  onConfirm,
  setBusy,
  onClose,
}: {
  copy: ConfirmCopy
  onConfirm: () => Promise<void>
  setBusy: (busy: boolean) => void
  onClose: () => void
}) {
  const refresh = useRefreshCategories()
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setSubmitting(true)
    setError(null)
    try {
      await onConfirm()
      onClose()
    } catch (err) {
      if (handleStale(err, onClose, refresh)) return
      setError(err instanceof Error ? err.message : 'İşlem yapılamadı')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={lockedSubmit(submit, setBusy)} className="flex flex-col gap-5">
      <DialogHeading
        icon={copy.icon}
        title={copy.title}
        description={<strong className="break-words text-foreground">{copy.subject}</strong>}
        tone={copy.destructive ? 'bg-destructive-soft text-destructive-strong ring-destructive/20' : undefined}
      />
      <ul className="space-y-2 rounded-md border bg-surface px-4 py-3 text-sm">
        {copy.effects.map((effect) => (
          <li key={effect} className="flex gap-2">
            <span className="mt-2 size-1.5 shrink-0 rounded-full bg-muted-foreground/60" aria-hidden />
            <span>{effect}</span>
          </li>
        ))}
      </ul>
      {copy.warning && (
        <p className="flex gap-2 rounded-md border-l-3 border-warning bg-warning-soft px-3 py-2.5 text-sm text-warning-strong">
          <CircleAlertIcon className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
          {copy.warning}
        </p>
      )}
      {error && <FormNotice notice={{ tone: 'error', message: error }} />}
      <DialogFooter>
        <Button type="button" variant="outline" size="lg" onClick={onClose} disabled={submitting}>
          Vazgeç
        </Button>
        <Button
          type="submit"
          size="lg"
          autoFocus
          disabled={submitting}
          className={cn(copy.destructive && 'bg-destructive-solid text-white hover:bg-destructive-solid/90')}
        >
          {submitting ? copy.confirming : copy.confirm}
        </Button>
      </DialogFooter>
    </form>
  )
}
