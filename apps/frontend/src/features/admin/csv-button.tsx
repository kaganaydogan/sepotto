import { useState } from 'react'
import { DownloadIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'

/**
 * Yönetimde CSV indirme (karar #94): dosya sunucudan ekrandaki süzgeçle iner. `truncatedMessage`: satır sınırına takılınca
 * (`X-Export-Truncated`) söylenir. `path`: "/admin/audit/export?alan=ilan".
 */
export function CsvButton({ path, disabled, truncatedMessage }: { path: string; disabled?: boolean; truncatedMessage?: string }) {
  const [busy, setBusy] = useState(false)
  const download = async () => {
    setBusy(true)
    try {
      const res = await fetch(`/api/v1${path}`, { credentials: 'same-origin' })
      if (!res.ok) throw new Error(res.status === 429 ? 'Çok sık indirildi. Biraz sonra tekrar deneyin.' : 'İndirilemedi.')
      const blob = await res.blob()
      const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'sepotto.csv'
      const url = URL.createObjectURL(blob)
      const a = Object.assign(document.createElement('a'), { href: url, download: name })
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      if (truncatedMessage && res.headers.get('X-Export-Truncated') === '1') toast.warning(truncatedMessage)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'İndirilemedi.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Button variant="outline" size="sm" disabled={disabled || busy} onClick={() => void download()}>
      <DownloadIcon aria-hidden /> {busy ? 'Hazırlanıyor…' : 'CSV indir'}
    </Button>
  )
}
