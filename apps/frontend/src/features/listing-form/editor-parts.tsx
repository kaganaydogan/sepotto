import { Loader2Icon, SendIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

/** İlan formunun pencereleri ve küçük yardımcıları. Mantık listing-editor.tsx'te; buradakiler yalnız gösterir. */

export type Busy = 'save' | 'submit' | null

export function LeaveDialog({
  open,
  saving,
  published,
  saveAndLeaveLabel,
  onStay,
  onLeave,
  onSaveAndLeave,
}: {
  open: boolean
  saving: boolean
  /** Yayındaki ilanın düzenlemesi: çıkınca değişiklikler atılır, ilan olduğu gibi yayında kalır */
  published: boolean
  /** null: pencerede "kaydet ve çık" yok (yayındaki ilanda kaydetmek onaya göndermek demektir) */
  saveAndLeaveLabel: string | null
  onStay: () => void
  onLeave: () => void
  onSaveAndLeave: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onStay()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Kaydedilmemiş değişiklikler var</DialogTitle>
          <DialogDescription>
            {published
              ? 'Kaydetmeden çıkarsanız yaptığınız değişiklikler (eklediğiniz fotoğraflar dahil) atılır. İlan olduğu gibi yayında kalır.'
              : 'Sayfadan ayrılırsanız son kayıttan sonra yaptığınız değişiklikler kaybolur.'}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:justify-between">
          <Button variant="ghost" size="lg" onClick={onLeave} disabled={saving}>
            {published ? 'Değişiklikleri at ve çık' : 'Kaydetmeden çık'}
          </Button>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button variant={saveAndLeaveLabel ? 'outline' : 'default'} size="lg" onClick={onStay} disabled={saving}>
              Formda kal
            </Button>
            {saveAndLeaveLabel && (
              <Button size="lg" onClick={onSaveAndLeave} disabled={saving}>
                {saving ? 'Kaydediliyor…' : saveAndLeaveLabel}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Yayındaki ilanın düzenlemesini kaydetmeden önce sonucu açıklar (karar #6, #49): ilan onaylanana kadar listelerden
 * çıkar. Değişenler, moderatörün inceleme ekranında göreceği listenin aynısıdır (`listingChanges`).
 */
export function PublishEditDialog({
  open,
  changes,
  busy,
  onCancel,
  onConfirm,
}: {
  open: boolean
  changes: string[]
  busy: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onCancel()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Değişiklikler onaya gönderilsin mi?</DialogTitle>
          <DialogDescription>Yayındaki ilan değişince yeniden moderatör onayından geçer.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <div>
            <p className="mb-1.5 font-medium">Değişenler</p>
            <ul className="flex flex-wrap gap-1.5" aria-label="Değişenler">
              {changes.map((c) => (
                <li key={c} className="rounded-md bg-primary/[0.07] px-2 py-1 text-[13px] font-medium text-primary">
                  {c}
                </li>
              ))}
            </ul>
          </div>
          <ul className="list-disc space-y-1.5 pl-5 text-muted-foreground">
            <li>İlan onaylanana kadar ana sayfada, aramada ve ilan sayfasında görünmez.</li>
            <li>İnceleme sürerken ilan değiştirilemez; sonucu İlanlarım sayfasından takip edebilirsiniz.</li>
            <li>İlan numarası ve ilk yayın tarihi değişmez.</li>
          </ul>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" size="lg" onClick={onCancel} disabled={busy}>
            Formda kal
          </Button>
          <Button variant="cta" size="lg" onClick={onConfirm} disabled={busy}>
            {busy ? <Loader2Icon className="animate-spin" aria-hidden /> : <SendIcon aria-hidden />}
            {busy ? 'Gönderiliyor…' : 'Kaydet ve onaya gönder'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
