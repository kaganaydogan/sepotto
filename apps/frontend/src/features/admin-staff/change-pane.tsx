import { MinusIcon, PlusIcon, TriangleAlertIcon, Undo2Icon, XIcon } from 'lucide-react'
import { PERMISSION_AREAS, permissionLabel } from '@sepotto/shared'
import { DeskButton, ReasonBox, useSheet } from '@/features/admin/desk'
import type { PermissionDraft } from './draft'

const PERSONAL = new Set(PERMISSION_AREAS.flatMap((a) => a.items.filter((i) => i.personal).map((i) => i.key)))

/**
 * Sağ bölmenin "değişiklik var" hâli: ne eklenecek, ne kalkacak, gerekçe ve kaydet. Dar ekranda alttan açılan levha olur (`open`).
 */
export function ChangePane({
  draft,
  open,
  onOpenChange,
  title = `${draft.count} değişiklik`,
  reason,
  onReason,
  placeholder,
  errors,
  problem,
  busy,
  submitLabel,
  onSubmit,
  onDiscard,
  children,
}: {
  draft: PermissionDraft
  open: boolean
  onOpenChange: (o: boolean) => void
  title?: string
  reason: string
  onReason: (v: string) => void
  placeholder: string
  errors: Record<string, string>
  problem: string | null
  busy: boolean
  submitLabel: string
  onSubmit: () => void
  onDiscard: () => void
  /** Süre ya da etkilenen kişiler */
  children?: React.ReactNode
}) {
  const personal = draft.added.filter((k) => PERSONAL.has(k))
  const sheet = useSheet(open, () => onOpenChange(false))
  return (
    <>
      {open && <div className="dk-scrim" aria-hidden onClick={() => onOpenChange(false)} />}
      <aside
        className="dk-side"
        data-pending
        data-open={open || undefined}
        aria-label="Kaydedilmemiş değişiklikler"
        {...sheet}
      >
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            if (!busy) onSubmit()
          }}
        >
          <header>
            <h2 aria-live="polite">{title}</h2>
            <DeskButton kind="plain" icon className="dk-narrow" aria-label="Kapat" onClick={() => onOpenChange(false)}>
              <XIcon aria-hidden />
            </DeskButton>
          </header>
          <div className="dk-side-body">
            {problem && (
              <p role="alert" className="dk-problem">
                {problem}
              </p>
            )}
            <ul className="dk-changes">
              {[...draft.added.map((k) => [k, true] as const), ...draft.removed.map((k) => [k, false] as const)].map(([key, on]) => (
                <li key={`${key}${on}`} data-off={on ? undefined : true}>
                  {on ? <PlusIcon aria-label="Eklenecek" /> : <MinusIcon aria-label="Kalkacak" />}
                  <span>{permissionLabel(key)}</span>
                  <DeskButton
                    kind="plain"
                    icon
                    size="sm"
                    title="Geri al"
                    aria-label={`${permissionLabel(key)}: geri al`}
                    disabled={busy}
                    onClick={() => draft.set([key], !on)}
                  >
                    <Undo2Icon aria-hidden />
                  </DeskButton>
                </li>
              ))}
            </ul>
            {personal.length > 0 && (
              <p className="dk-warn">
                <TriangleAlertIcon aria-hidden />
                <span>{personal.map(permissionLabel).join(', ')}: kişisel veri açar</span>
              </p>
            )}
            {children}
            <ReasonBox value={reason} onChange={onReason} error={errors.reason} placeholder={placeholder} />
          </div>
          <footer>
            <DeskButton disabled={busy} onClick={onDiscard}>
              Vazgeç
            </DeskButton>
            <DeskButton type="submit" kind="main" disabled={busy}>
              {busy ? 'Kaydediliyor…' : submitLabel}
            </DeskButton>
          </footer>
        </form>
      </aside>
    </>
  )
}

/** Dar ekranda listenin altındaki çubuk: değişiklik sayısı + levhayı açan düğme */
export function ChangeBar({ count, onDiscard, onOpen }: { count: number; onDiscard: () => void; onOpen: () => void }) {
  return (
    <div className="dk-bar" data-open={count > 0 || undefined} inert={count === 0}>
      <b>{count} değişiklik</b>
      <DeskButton onClick={onDiscard}>Vazgeç</DeskButton>
      <DeskButton kind="main" onClick={onOpen}>
        İncele
      </DeskButton>
    </div>
  )
}
