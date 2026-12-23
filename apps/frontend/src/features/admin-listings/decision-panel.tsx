import { toast } from 'sonner'
import { MODERATION_ACTION_LABELS, type AdminListingDetail, type ModerationAction } from '@sepotto/shared'
import { ApiRequestError } from '@/lib/api'
import { DecidePane, type DecideOption } from '@/features/admin/decide'
import { useListingDecision, useRefreshAdminListings } from './queries'

type Copy = Omit<DecideOption<ModerationAction>, 'key' | 'label'> & { success: string }

const COPY: Record<ModerationAction, Copy> = {
  APPROVE: { effect: 'Yayına alınır, herkes görür', busyLabel: 'Onaylanıyor…', success: 'İlan onaylandı ve yayına alındı.' },
  REJECT: {
    effect: 'Satıcı düzeltip yeniden gönderir',
    reason: {
      seenBy: 'Satıcı görür',
      placeholder: 'Neyi düzeltmesi gerektiğini yazın',
      presets: [
        {
          label: 'Fotoğraf',
          text: 'Fotoğraflar ürünü net göstermiyor veya ilanla uyuşmuyor; ürünün kendi fotoğraflarını ekleyin.',
        },
        {
          label: 'İletişim bilgisi',
          text: 'İlanda telefon veya e-posta var; iletişim bilgisini silin, alıcılar size mesajla ulaşır.',
        },
        { label: 'Açıklama', text: 'Açıklama yetersiz; ürünün durumunu ve önemli özelliklerini yazın.' },
        { label: 'Fiyat', text: 'Fiyat bilgisi açıklamayla çelişiyor; doğru fiyatı girin.' },
        { label: 'Kategori', text: 'İlan yanlış kategoride; uygun alt kategoriyi seçin.' },
      ],
    },
    busyLabel: 'Gönderiliyor…',
    success: 'Düzeltme istendi. Satıcı gerekçeyi görecek.',
  },
  REMOVE: {
    effect: 'Kesin karar, yeniden gönderilemez',
    danger: true,
    reason: {
      seenBy: 'Satıcı görür',
      placeholder: 'Hangi kurala aykırı olduğunu yazın',
      presets: [
        { label: 'İlaç, tıbbi malzeme', text: 'Yasaklı ilan: ilaç ve tıbbi malzeme satışı yapılamaz.' },
        { label: 'Silah', text: 'Yasaklı ilan: silah veya tehlikeli ürün.' },
        { label: 'Gizli bilgi', text: 'İlan kişisel veya gizli bilgi içeriyor.' },
        { label: 'Başkasına ait', text: 'Yasaklı ilan: size ait olmayan ürün satılamaz.' },
      ],
    },
    busyLabel: 'Kaldırılıyor…',
    success: 'İlan yayından kaldırıldı.',
  },
}
const ORDER: ModerationAction[] = ['APPROVE', 'REJECT', 'REMOVE']

/**
 * İlan kararı (karar #75): seçenekler sunucunun izin verdiği işlemlerden (`allowedActions`). Kapalı kategorideki ilanda "Onayla" görünür ama
 * seçilemez, nedeni yazar (karar #69). Karar ekranda incelenen SÜRÜME verilir; ilan bu arada değiştiyse (409) güncel hâli yüklenir (karar #42).
 */
export function DecisionPanel({
  listing,
  autoNext,
  onAutoNext,
  onDecided,
  skip,
  context,
}: {
  listing: AdminListingDetail
  autoNext: boolean
  onAutoNext: (value: boolean) => void
  onDecided: () => void
  skip?: { to: string; state?: unknown }
  context: React.ReactNode
}) {
  const decision = useListingDecision(listing)
  const refresh = useRefreshAdminListings()
  const pending = listing.status === 'PENDING_REVIEW'
  const closed = pending && listing.category !== null && !listing.category.isActive
  const options = ORDER.filter((a) => listing.allowedActions.includes(a) || (a === 'APPROVE' && closed)).map(
    (a): DecideOption<ModerationAction> => ({
      key: a,
      label: MODERATION_ACTION_LABELS[a],
      ...COPY[a],
      ...(!listing.allowedActions.includes(a) && { off: true, effect: 'Kategori kapalı; düzeltme isteyin, satıcı yenisini seçsin' }),
      ...(a === 'APPROVE' &&
        listing.owner.status === 'SUSPENDED' && { warning: 'Satıcının hesabı askıda. Hesap açılana kadar ilan listelerde görünmez.' }),
    }),
  )

  return (
    <DecidePane
      label="Karar ve satıcı"
      options={options}
      autoNext={autoNext}
      onAutoNext={pending ? onAutoNext : undefined}
      skip={skip}
      context={context}
      decide={async (action, reason) => {
        try {
          await decision.mutateAsync({ action, reason })
        } catch (error) {
          if (!(error instanceof ApiRequestError)) return { message: 'Beklenmeyen bir hata oluştu' }
          // Başka biri karar verdiyse ya da ilan değiştiyse: neden yazılır, güncel hâl yüklenir
          if ([403, 404, 409].includes(error.status)) {
            void refresh()
            return { message: `${error.message} Ekran güncel hâliyle yenilendi; yeniden inceleyin.`, reset: true }
          }
          return { message: error.fieldErrors?.reason?.[0] ?? error.message }
        }
        toast.success(COPY[action].success)
        onDecided()
        return null
      }}
    />
  )
}
