import { useQuery } from '@tanstack/react-query'
import { LISTING_STATUS_LABELS, ROLE_LABELS } from '@sepotto/shared'
import { api } from '@/lib/api'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

interface Health {
  status: string
  database: string
}

/**
 * Geçici sayfa: frontend → backend → veritabanı zincirinin çalıştığını gösterir.
 * Sonra gerçek Ana Sayfa ile değiştirilecek.
 */
export function SetupCheckPage() {
  const health = useQuery({ queryKey: ['health'], queryFn: () => api<Health>('/health') })

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <h1 className="text-2xl font-semibold">Kurulum kontrolü</h1>
      <Card>
        <CardHeader>
          <CardTitle>Bağlantılar</CardTitle>
          <CardDescription>Web → API → PostgreSQL</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <Row label="Frontend (React)" ok />
          <Row label="Backend (NestJS)" ok={health.isSuccess} pending={health.isPending} />
          <Row label="Veritabanı (PostgreSQL)" ok={health.data?.database === 'ok'} pending={health.isPending} />
          <Row label="Ortak paket (@sepotto/shared)" ok={Object.keys(ROLE_LABELS).length === 3} />
          {health.isError && <p className="text-destructive">{health.error.message}</p>}
        </CardContent>
      </Card>
      <p className="text-xs text-muted-foreground">
        İlan durumları: {Object.values(LISTING_STATUS_LABELS).join(' · ')}
      </p>
    </div>
  )
}

function Row({ label, ok, pending }: { label: string; ok?: boolean; pending?: boolean }) {
  return (
    <div className="flex items-center justify-between">
      <span>{label}</span>
      {pending ? (
        <Badge variant="secondary">Kontrol ediliyor</Badge>
      ) : ok ? (
        <Badge>Çalışıyor</Badge>
      ) : (
        <Badge variant="destructive">Hata</Badge>
      )}
    </div>
  )
}
