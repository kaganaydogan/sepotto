import { toast } from 'sonner'
import { REPORT_ACTION_LABELS, type ReportCaseDetail, type ReportDecision, type ReportTarget } from '@sepotto/shared'
import { ApiRequestError } from '@/lib/api'
import { DecidePane, type DecideOption } from '@/features/admin/decide'
import { ReauthCancelled } from '@/features/admin/reauth'
import { useRefreshReportCase, useReportDecision } from './queries'

const ACTION_EFFECT: Record<ReportTarget, string> = {
  LISTING: 'İlan kalkar, satıcı yeniden gönderemez',
  REVIEW: 'Yayından kalkar, puandan düşer',
  QUESTION: 'Soru ve cevabı ilandan kalkar',
  CONVERSATION: 'Açık oturumları kapanır, giriş yapamaz',
}
const ACTION_DONE: Record<ReportTarget, string> = {
  LISTING: 'İlan yayından kaldırıldı.',
  REVIEW: 'Değerlendirme kaldırıldı.',
  QUESTION: 'Soru kaldırıldı.',
  CONVERSATION: 'Hesap askıya alındı.',
}
const BLOCK_TEXT: Record<NonNullable<ReportCaseDetail['actionBlock']>, string> = {
  OWN: 'Bu dosyayla ilginiz var',
  ROLE: 'Bu işlem için yetkiniz yok',
  STATE: 'İçerik zaten yayında değil ya da hesap askıda',
}
type Preset = { label: string; text: string }
const PRESETS: Record<ReportDecision, Record<ReportTarget, Preset[]>> = {
  CLOSE: {
    LISTING: [
      { label: 'Kurallara uygun', text: 'İlan kurallara uygun.' },
      { label: 'İlgisiz şikâyet', text: 'Şikâyet ilanla ilgili değil.' },
      { label: 'Daha önce incelendi', text: 'Aynı konu daha önce incelendi.' },
    ],
    REVIEW: [
      { label: 'Kurallara uygun', text: 'Değerlendirme kurallara uygun; olumsuz görüş tek başına ihlal değil.' },
      { label: 'İlgisiz şikâyet', text: 'Şikâyet değerlendirmeyle ilgili değil.' },
    ],
    QUESTION: [
      { label: 'Kurallara uygun', text: 'Soru ve cevap kurallara uygun.' },
      { label: 'İlgisiz şikâyet', text: 'Şikâyet soruyla ilgili değil.' },
    ],
    CONVERSATION: [
      { label: 'İhlal yok', text: 'Mesajlarda kural ihlali yok.' },
      { label: 'Anlaşmazlık', text: 'Taraflar arasındaki anlaşmazlık; ihlal yok.' },
    ],
  },
  ACTION: {
    LISTING: [
      { label: 'Dolandırıcılık', text: 'Dolandırıcılık şüphesi: kapora / site dışı ödeme istendi.' },
      { label: 'Taklit ürün', text: 'Sahte / taklit ürün satılamaz.' },
      { label: 'Yasaklı ürün', text: 'Yasaklı ürün satılamaz.' },
      { label: 'Yanıltıcı', text: 'İlan yanıltıcı: ürün açıklamayla uyuşmuyor.' },
    ],
    REVIEW: [
      { label: 'Hakaret', text: 'Hakaret ve uygunsuz dil içeriyor.' },
      { label: 'Ürünle ilgisiz', text: 'Ürünle ilgisi yok.' },
      { label: 'Reklam', text: 'Reklam / spam.' },
    ],
    QUESTION: [
      { label: 'Hakaret', text: 'Hakaret ve uygunsuz dil içeriyor.' },
      { label: 'Ürünle ilgisiz', text: 'Ürünle ilgisi yok.' },
      { label: 'Reklam', text: 'Reklam / spam.' },
    ],
    CONVERSATION: [
      { label: 'Site dışı ödeme', text: 'Site dışında ödeme istedi (dolandırıcılık şüphesi).' },
      { label: 'Hakaret', text: 'Hakaret ve taciz.' },
      { label: 'Spam', text: 'Tekrarlayan spam mesajlar.' },
    ],
  },
}

/**
 * Karar (karar #89): "Gerekçeyle kapat" ya da işlem (hedefe göre). Gerekçe zorunlu (5–500). Karar ekranda görülen şikâyetlere verilir
 * (`upTo`); bu arada yeni şikâyet geldiyse ya da içerik değiştiyse sunucu 409 döner, ekran güncel hâli yükler.
 */
export function CaseDecision({
  c,
  autoNext,
  onAutoNext,
  onDecided,
  skip,
  context,
}: {
  c: ReportCaseDetail
  autoNext: boolean
  onAutoNext: (v: boolean) => void
  onDecided: () => void
  skip?: { to: string; state?: unknown }
  context: React.ReactNode
}) {
  const mutation = useReportDecision(c)
  const refresh = useRefreshReportCase(c.type, c.targetId, c.person.id)
  const many = c.open.length > 1 ? `, ${c.open.length} şikâyet birlikte` : ''
  const options: DecideOption<ReportDecision>[] = [
    {
      key: 'CLOSE',
      label: 'Gerekçeyle kapat',
      effect: `İçerik kalır${many}`,
      reason: { seenBy: 'Yalnız yönetim görür', placeholder: 'Neden ihlal olmadığını yazın', presets: PRESETS.CLOSE[c.type] },
      busyLabel: 'Kapatılıyor…',
    },
    {
      key: 'ACTION',
      label: REPORT_ACTION_LABELS[c.type],
      effect: c.actionBlock ? BLOCK_TEXT[c.actionBlock] : `${ACTION_EFFECT[c.type]}${many}`,
      danger: true,
      off: c.actionBlock !== null,
      reason: {
        seenBy: c.type === 'LISTING' ? 'Satıcı görür' : 'Yalnız yönetim görür',
        placeholder: 'Hangi kurala aykırı olduğunu yazın',
        presets: PRESETS.ACTION[c.type],
      },
      busyLabel: 'Kaydediliyor…',
    },
  ]
  return (
    <DecidePane
      label="Karar ve kişi"
      options={options}
      autoNext={autoNext}
      onAutoNext={onAutoNext}
      skip={skip}
      context={context}
      decide={async (decision, reason = '') => {
        try {
          await mutation.mutateAsync({ decision, reason })
        } catch (error) {
          if (error instanceof ReauthCancelled) return undefined
          if (!(error instanceof ApiRequestError)) return { message: 'Karar kaydedilemedi. Tekrar deneyin.' }
          if ([403, 404, 409].includes(error.status)) {
            void refresh()
            return { message: `${error.message} Ekran güncel hâliyle yenilendi.`, reset: true }
          }
          return { message: error.fieldErrors?.reason?.[0] ?? error.message }
        }
        toast.success(decision === 'CLOSE' ? 'Şikâyetler kapatıldı.' : ACTION_DONE[c.type])
        onDecided()
        return null
      }}
    />
  )
}
